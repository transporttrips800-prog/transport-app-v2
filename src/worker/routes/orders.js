import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, bumpCounter, first, nextDocNo, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, numberValue, str } from "../lib/validate.js";
import { orderBy } from "../lib/sort.js";
import { tripSearchFilter } from "../lib/trip-search.js";
import { parseStatuses, statusLabel } from "../lib/status.js";

async function getOrder(env, orderNo) {
  const order = await first(env, "SELECT * FROM orders WHERE order_no = ?", orderNo);
  if (!order) throw new HttpError(404, "إذن التوريد غير موجود.", "not_found");
  const receipts = await all(
    env,
    `SELECT r.*, (SELECT COUNT(*) FROM receipt_trips rt WHERE rt.receipt_no = r.receipt_no) AS trips_count
       FROM receipts r WHERE r.order_no = ? ORDER BY r.date, r.receipt_no`,
    orderNo
  );
  const receivedTotal = receipts.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  order.received_amount = Math.round(receivedTotal * 100) / 100;
  order.remaining_amount = Math.max(0, Math.round((Number(order.total || 0) - receivedTotal) * 100) / 100);
  order.receipts_count = receipts.length;
  const trips = await all(
    env,
    `SELECT t.*, ot.supplied_amount AS allocated_amount, ot.discount AS trip_discount,
            COALESCE((
              SELECT SUM(rt.received_amount)
                FROM receipt_trips rt
                JOIN receipts r ON r.receipt_no = rt.receipt_no
               WHERE rt.trip_id = t.id AND r.order_no = ot.order_no
            ), 0) AS received_for_order,
            d.name AS driver_name, tr.plate AS truck_plate
       FROM order_trips ot
       JOIN trips t ON t.id = ot.trip_id
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE ot.order_no = ?
      ORDER BY t.date, t.id`,
    orderNo
  );
  return {
    order,
    trips: trips.map((trip) => ({
      ...trip,
      supply_mode: Number(trip.allocated_amount || 0) + 0.009 >= Number(trip.supply_amount || 0) ? "كلي" : "جزئي",
      remaining_for_order: Math.max(0, Number(trip.allocated_amount || 0) - Number(trip.received_for_order || 0)),
    })),
    receipts,
  };
}

function allocationMap(body) {
  const map = {};
  if (Array.isArray(body.allocations)) {
    for (const row of body.allocations) {
      const id = Number(row.trip_id || row.id);
      if (id) map[id] = Math.max(0, Number(row.amount ?? row.supplied_amount ?? 0));
    }
  } else if (body.allocations && typeof body.allocations === "object") {
    for (const [id, amount] of Object.entries(body.allocations)) {
      if (Number(id)) map[Number(id)] = Math.max(0, Number(amount || 0));
    }
  }
  return map;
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
    // Counts ignore the status chip itself but respect the other filters, so
    // the strip keeps showing the number of results for every status.
    const countWhere = [...where];
    const countParams = [...params];
    const statuses = parseStatuses(url).map(statusLabel);
    if (statuses.length) {
      where.push(`o.status IN (${statuses.map(() => "?").join(", ")})`);
      params.push(...statuses);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const countWhereSql = countWhere.length ? `WHERE ${countWhere.join(" AND ")}` : "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const sortOrder = orderBy(url.searchParams.get("sort"), ["o.date", "o.order_no"]);
    const [items, count, statusRows, totals] = await Promise.all([
      all(
        env,
        `SELECT o.*, (SELECT COUNT(*) FROM order_trips ot WHERE ot.order_no = o.order_no) AS trips_count,
                COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.order_no = o.order_no), 0) AS received_amount,
                MAX(0, COALESCE(o.total, 0) - COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.order_no = o.order_no), 0)) AS remaining_amount,
                (SELECT COUNT(*) FROM receipts r WHERE r.order_no = o.order_no) AS receipts_count
           FROM orders o ${whereSql} ORDER BY ${sortOrder} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count FROM orders o ${whereSql}`, ...params),
      all(env, `SELECT COALESCE(NULLIF(o.status, ''), '') AS status, COUNT(*) AS count FROM orders o ${countWhereSql} GROUP BY o.status`, ...countParams),
      first(
        env,
        `SELECT COALESCE(SUM(COALESCE(o.total, 0)), 0) AS total,
                COALESCE(SUM(COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.order_no = o.order_no), 0)), 0) AS received
           FROM orders o ${whereSql}`,
        ...params
      ),
    ]);
    const counts = { "": 0 };
    for (const row of statusRows) {
      counts[row.status || ""] = Number(row.count || 0);
      counts[""] += Number(row.count || 0);
    }
    const totalAmount = Number(totals?.total || 0);
    const receivedAmount = Number(totals?.received || 0);
    return ok({
      items,
      total: count?.count || 0,
      counts,
      summary: {
        total: totalAmount,
        received: receivedAmount,
        remaining: Math.max(0, totalAmount - receivedAmount),
      },
    });
  });

  router.get("/api/orders/candidates", async ({ request, env, url }) => {
    await requireUser(env, request);
    const sortOrder = orderBy(url.searchParams.get("sort"), ["t.date", "t.id"]);
    const where = [
      "t.approval_status = 'معتمد'",
      "COALESCE(t.trip_status, '') != 'ملغاة'",
      "COALESCE(t.client_type, '') != 'خاص بالشركة'",
      "COALESCE(t.supply_amount, 0) - COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0) > 0.009",
      `NOT EXISTS (
        SELECT 1 FROM order_trips ot
        JOIN orders o ON o.order_no = ot.order_no
        WHERE ot.trip_id = t.id AND o.status IN ('بانتظار الاستلام', 'استلام جزئي')
      )`,
    ];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      const search = tripSearchFilter(q, "t");
      where.push(search.sql);
      params.push(...search.params);
    }
    const items = await all(
      env,
      `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name,
              COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0) AS received_amount
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
         LEFT JOIN customers c ON c.id = t.customer_id
        WHERE ${where.join(" AND ")}
        ORDER BY ${sortOrder} LIMIT 300`,
      ...params
    );
    return ok({
      items: items.map((trip) => ({
        ...trip,
        remaining_supply: Math.max(0, Number(trip.supply_amount || 0) - Number(trip.received_amount || 0)),
      })),
    });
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
    const requested = allocationMap(body);
    const tripIds = Array.isArray(body.trip_ids) ? [...new Set(body.trip_ids.map(Number))] : Object.keys(requested).map(Number);
    const ids = [...new Set([...tripIds, ...Object.keys(requested).map(Number)])].filter(Boolean);
    if (!ids.length) throw new HttpError(400, "اختر رحلة واحدة على الأقل.", "validation");

    const trips = [];
    for (const id of ids) {
      const trip = await first(env, "SELECT * FROM trips WHERE id = ?", id);
      if (!trip) throw new HttpError(404, `الرحلة ${id} غير موجودة.`, "not_found");
      if (trip.approval_status !== "معتمد") throw new HttpError(400, `الرحلة #${trip.trip_no} غير معتمدة.`, "validation");
      if (trip.trip_status === "ملغاة") throw new HttpError(400, `الرحلة #${trip.trip_no} ملغاة.`, "validation");
      if (trip.client_type === "خاص بالشركة") throw new HttpError(400, `الرحلة #${trip.trip_no} خاصة بالشركة ولا تحتاج توريدًا.`, "validation");
      const previous = await first(
        env,
        "SELECT COALESCE(SUM(received_amount),0) AS total FROM receipt_trips WHERE trip_id = ?",
        trip.id
      );
      const remaining = Math.max(0, Number(trip.supply_amount || 0) - Number(previous?.total || 0));
      if (remaining <= 0.009) throw new HttpError(400, `الرحلة #${trip.trip_no} تم توريدها بالكامل.`, "validation");
      const openOrder = await first(
        env,
        `SELECT o.order_no FROM order_trips ot JOIN orders o ON o.order_no = ot.order_no
          WHERE ot.trip_id = ? AND o.status IN ('بانتظار الاستلام', 'استلام جزئي') LIMIT 1`,
        trip.id
      );
      if (openOrder) throw new HttpError(400, `الرحلة #${trip.trip_no} مرتبطة بإذن مفتوح (${openOrder.order_no}).`, "validation");
      const amount = requested[trip.id] !== undefined ? requested[trip.id] : remaining;
      if (amount <= 0.009) throw new HttpError(400, `حدد مبلغ توريد صحيحًا للرحلة #${trip.trip_no}.`, "validation");
      if (amount > remaining + 0.009) {
        throw new HttpError(400, `مبلغ توريد الرحلة #${trip.trip_no} أكبر من المتبقي (${remaining}).`, "validation");
      }
      trips.push({ ...trip, order_amount: Math.min(amount, remaining) });
    }

    const total = trips.reduce((sum, trip) => sum + Number(trip.order_amount || 0), 0);
    const discount = numberValue(body.discount, "الخصم", { min: 0 });
    const counter = await nextDocNo(env, 1, date);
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
        ).bind(counter.no, trip.id, trip.order_amount)
      );
      statements.push(
        env.DB.prepare(
          `UPDATE trips SET order_no = ?,
             supply_status = CASE WHEN COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = trips.id),0) > 0
                                  THEN 'توريد جزئي' ELSE 'بانتظار الاستلام' END,
             updated_at = ? WHERE id = ?`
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
    const receipts = await first(env, "SELECT COUNT(*) AS count FROM receipts WHERE order_no = ?", current.order.order_no);
    if (Number(receipts?.count || 0) > 0) {
      throw new HttpError(409, "لا يمكن إلغاء إذن مرتبط بسندات استلام. احذف السندات أولًا.", "linked");
    }
    const statements = [
      env.DB.prepare("UPDATE orders SET status = 'ملغي', updated_at = ? WHERE order_no = ?")
        .bind(nowIso(), current.order.order_no),
    ];
    for (const trip of current.trips) {
      const received = await first(
        env,
        "SELECT COALESCE(SUM(received_amount),0) AS total FROM receipt_trips WHERE trip_id = ?",
        trip.id
      );
      const status = Number(received?.total || 0) > 0 ? "توريد جزئي" : "لم يتم التوريد";
      statements.push(
        env.DB.prepare(
          `UPDATE trips SET order_no = CASE WHEN order_no = ? THEN NULL ELSE order_no END,
             supply_status = ?, updated_at = ? WHERE id = ?`
        ).bind(current.order.order_no, status, nowIso(), trip.id)
      );
    }
    await batch(env, statements);
    await audit(env, user, "إذن توريد", "إلغاء إذن", current.order.order_no, "");
    return ok(await getOrder(env, current.order.order_no));
  });
}
