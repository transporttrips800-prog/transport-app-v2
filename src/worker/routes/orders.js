import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, bumpCounter, first, nextDocNo, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, numberValue, str } from "../lib/validate.js";

async function getOrder(env, orderNo) {
  const order = await first(env, "SELECT * FROM orders WHERE order_no = ?", orderNo);
  if (!order) throw new HttpError(404, "إذن التوريد غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate
       FROM order_trips ot
       JOIN trips t ON t.id = ot.trip_id
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE ot.order_no = ?
      ORDER BY t.date, t.id`,
    orderNo
  );
  return { order, trips };
}

export default function ordersRoutes(router) {
  router.get("/api/orders", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(o.order_no LIKE ? OR o.accountant LIKE ? OR o.notes LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const status = url.searchParams.get("status");
    if (status) {
      where.push("o.status = ?");
      params.push(status);
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("o.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("o.date <= ?");
      params.push(to);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const [items, count] = await Promise.all([
      all(
        env,
        `SELECT o.*, (SELECT COUNT(*) FROM order_trips ot WHERE ot.order_no = o.order_no) AS trips_count
           FROM orders o ${whereSql} ORDER BY o.date DESC, o.order_no DESC LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count FROM orders o ${whereSql}`, ...params),
    ]);
    return ok({ items, total: count?.count || 0 });
  });

  router.get("/api/orders/candidates", async ({ request, env }) => {
    await requireUser(env, request);
    const items = await all(
      env,
      `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
        WHERE (t.order_no IS NULL OR t.order_no = '')
          AND t.approval_status = 'معتمد'
          AND t.trip_status != 'ملغاة'
        ORDER BY t.date, t.id LIMIT 300`
    );
    return ok({ items });
  });

  router.get("/api/orders/:no", async ({ request, env, params }) => {
    await requireUser(env, request);
    return ok(await getOrder(env, params.no));
  });

  router.post("/api/orders", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "orderAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const accountant = str(body.accountant, "المحاسب", { max: 100 });
    const notes = str(body.notes, "ملاحظات", { max: 1000 });
    const tripIds = Array.isArray(body.trip_ids) ? [...new Set(body.trip_ids.map(Number))] : [];
    if (!tripIds.length) throw new HttpError(400, "اختر رحلة واحدة على الأقل.", "validation");

    const trips = [];
    for (const id of tripIds) {
      const trip = await first(env, "SELECT * FROM trips WHERE id = ?", id);
      if (!trip) throw new HttpError(404, `الرحلة ${id} غير موجودة.`, "not_found");
      if (trip.order_no) throw new HttpError(400, `الرحلة #${trip.trip_no} مرتبطة بإذن آخر.`, "validation");
      if (trip.approval_status !== "معتمد") throw new HttpError(400, `الرحلة #${trip.trip_no} غير معتمدة.`, "validation");
      trips.push(trip);
    }

    const counter = await nextDocNo(env, 1, date);
    const total = numberValue(
      trips.reduce((sum, t) => sum + Number(t.supply_amount || 0), 0),
      "الإجمالي"
    );
    const discount = numberValue(body.discount, "الخصم");
    const statements = [
      env.DB.prepare(
        `INSERT INTO orders (order_no, date, accountant, created_by, total, discount, status, trip_count, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'بانتظار الاستلام', ?, ?, ?)`
      ).bind(counter.no, date, accountant, user.name, total, discount, trips.length, notes, nowIso()),
    ];
    for (const trip of trips) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO order_trips (order_no, trip_id, supplied_amount, discount) VALUES (?, ?, ?, 0)`
        ).bind(counter.no, trip.id, trip.supply_amount || 0)
      );
      statements.push(
        env.DB.prepare(
          `UPDATE trips SET order_no = ?, supply_status = 'بانتظار الاستلام', updated_at = ? WHERE id = ?`
        ).bind(counter.no, nowIso(), trip.id)
      );
    }
    await batch(env, statements);
    await bumpCounter(env, counter);
    await audit(env, user, "إذن توريد", "إنشاء إذن", counter.no, `${trips.length} رحلة — ${total}`);
    return ok(await getOrder(env, counter.no), 201);
  });

  router.patch("/api/orders/:no", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "orderEdit");
    const current = await getOrder(env, params.no);
    const body = await readJson(request);
    const date = body.date ? dateStr(body.date, "التاريخ") : current.order.date;
    const accountant = body.accountant !== undefined ? str(body.accountant, "المحاسب", { max: 100 }) : current.order.accountant;
    const notes = body.notes !== undefined ? str(body.notes, "ملاحظات", { max: 1000 }) : current.order.notes;
    await run(
      env,
      "UPDATE orders SET date = ?, accountant = ?, notes = ?, updated_at = ? WHERE order_no = ?",
      date, accountant, notes, nowIso(), current.order.order_no
    );
    await audit(env, user, "إذن توريد", "تعديل إذن", current.order.order_no, "");
    return ok(await getOrder(env, current.order.order_no));
  });

  router.post("/api/orders/:no/cancel", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "orderDelete");
    const current = await getOrder(env, params.no);
    if (current.order.status === "ملغي") return ok(await getOrder(env, current.order.order_no));
    const statements = [
      env.DB.prepare("UPDATE orders SET status = 'ملغي', updated_at = ? WHERE order_no = ?")
        .bind(nowIso(), current.order.order_no),
    ];
    for (const trip of current.trips) {
      statements.push(
        env.DB.prepare(
          "UPDATE trips SET order_no = NULL, supply_status = 'لم يتم التوريد', updated_at = ? WHERE id = ?"
        ).bind(nowIso(), trip.id)
      );
    }
    await batch(env, statements);
    await audit(env, user, "إذن توريد", "إلغاء إذن", current.order.order_no, "");
    return ok(await getOrder(env, current.order.order_no));
  });
}
