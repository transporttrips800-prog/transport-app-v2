import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, bumpCounter, first, nextDocNo, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";

async function getVoucher(env, voucherNo) {
  const voucher = await first(
    env,
    `SELECT v.*, d.name AS driver_name, d.phone AS driver_phone
       FROM vouchers v
       LEFT JOIN drivers d ON d.id = v.driver_id
      WHERE v.voucher_no = ?`,
    voucherNo
  );
  if (!voucher) throw new HttpError(404, "سند الحافز غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, vt.incentive_value AS voucher_incentive, d.name AS driver_name, tr.plate AS truck_plate
       FROM voucher_trips vt
       JOIN trips t ON t.id = vt.trip_id
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE vt.voucher_no = ?
      ORDER BY t.date, t.id`,
    voucherNo
  );
  return { voucher, trips };
}

export default function vouchersRoutes(router) {
  router.get("/api/vouchers", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(v.voucher_no LIKE ? OR v.accountant LIKE ? OR v.requested_by LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const status = url.searchParams.get("status");
    if (status) {
      where.push("v.status = ?");
      params.push(status);
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("v.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("v.date <= ?");
      params.push(to);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const [items, count] = await Promise.all([
      all(
        env,
        `SELECT v.*, d.name AS driver_name,
                (SELECT COUNT(*) FROM voucher_trips vt WHERE vt.voucher_no = v.voucher_no) AS trips_count
           FROM vouchers v LEFT JOIN drivers d ON d.id = v.driver_id
           ${whereSql} ORDER BY v.date DESC, v.voucher_no DESC LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count FROM vouchers v ${whereSql}`, ...params),
    ]);
    return ok({ items, total: count?.count || 0 });
  });

  router.get("/api/vouchers/candidates", async ({ request, env, url }) => {
    await requireUser(env, request);
    const driverId = url.searchParams.get("driver_id");
    const where = [
      "t.approval_status = 'معتمد'",
      "t.trip_status != 'ملغاة'",
      "t.incentive_value > 0",
      "(t.voucher_no IS NULL OR t.voucher_no = '')",
    ];
    const params = [];
    if (driverId) {
      where.push("t.driver_id = ?");
      params.push(Number(driverId));
    }
    const items = await all(
      env,
      `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
        WHERE ${where.join(" AND ")}
        ORDER BY t.date, t.id LIMIT 500`,
      ...params
    );
    return ok({ items });
  });

  router.get("/api/vouchers/:no", async ({ request, env, params }) => {
    await requireUser(env, request);
    return ok(await getVoucher(env, params.no));
  });

  router.post("/api/vouchers", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "voucherAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const driverId = integerValue(body.driver_id, "السائق", { required: true, min: 1 });
    const accountant = str(body.accountant, "المحاسب", { max: 100 });
    const notes = str(body.notes, "ملاحظات", { max: 1000 });
    let tripIds = Array.isArray(body.trip_ids) ? [...new Set(body.trip_ids.map(Number))] : [];

    let trips;
    if (tripIds.length) {
      const marks = tripIds.map(() => "?").join(",");
      trips = await all(env, `SELECT * FROM trips WHERE id IN (${marks}) ORDER BY date, id`, ...tripIds);
    } else {
      trips = await all(
        env,
        `SELECT * FROM trips
          WHERE driver_id = ? AND approval_status = 'معتمد' AND trip_status != 'ملغاة'
            AND incentive_value > 0 AND (voucher_no IS NULL OR voucher_no = '')
          ORDER BY date, id`,
        driverId
      );
    }
    if (!trips.length) throw new HttpError(400, "لا توجد رحلات مؤهلة لسند الحافز.", "validation");
    for (const trip of trips) {
      if (Number(trip.driver_id) !== Number(driverId)) {
        throw new HttpError(400, `الرحلة #${trip.trip_no} ليست لهذا السائق.`, "validation");
      }
      if (trip.voucher_no) {
        throw new HttpError(400, `الرحلة #${trip.trip_no} مرتبطة بسند آخر.`, "validation");
      }
    }

    const total = numberValue(
      trips.reduce((sum, t) => sum + Number(t.incentive_value || 0), 0),
      "الإجمالي"
    );
    const counter = await nextDocNo(env, 3, date);
    const statements = [
      env.DB.prepare(
        `INSERT INTO vouchers (voucher_no, date, driver_id, accountant, requested_by, total, trip_count, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'بانتظار الصرف', ?, ?)`
      ).bind(counter.no, date, driverId, accountant, user.name, total, trips.length, notes, nowIso()),
    ];
    for (const trip of trips) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO voucher_trips (voucher_no, trip_id, incentive_value) VALUES (?, ?, ?)"
        ).bind(counter.no, trip.id, trip.incentive_value || 0)
      );
      statements.push(
        env.DB.prepare(
          "UPDATE trips SET voucher_no = ?, incentive_status = 'في انتظار الصرف', updated_at = ? WHERE id = ?"
        ).bind(counter.no, nowIso(), trip.id)
      );
    }
    await batch(env, statements);
    await bumpCounter(env, counter);
    await audit(env, user, "سند حافز", "إنشاء سند", counter.no, `${trips.length} رحلة — ${total}`);
    return ok(await getVoucher(env, counter.no), 201);
  });

  router.post("/api/vouchers/:no/pay", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "voucherPay");
    const current = await getVoucher(env, params.no);
    if (current.voucher.status === "تم الصرف") return ok(current);
    const body = await readJson(request);
    const paymentNo = str(body.payment_no, "رقم سند الصرف", { max: 50 });
    const statements = [
      env.DB.prepare(
        `UPDATE vouchers SET status = 'تم الصرف', paid_at = ?, paid_by = ?, payment_no = ?, updated_at = ? WHERE voucher_no = ?`
      ).bind(dateStr(body.date || new Date().toISOString().slice(0, 10), "تاريخ الصرف"), user.name, paymentNo, nowIso(), current.voucher.voucher_no),
    ];
    for (const trip of current.trips) {
      statements.push(
        env.DB.prepare(
          "UPDATE trips SET incentive_status = 'تم الصرف', updated_at = ? WHERE id = ?"
        ).bind(nowIso(), trip.id)
      );
    }
    await batch(env, statements);
    await audit(env, user, "سند حافز", "صرف سند", current.voucher.voucher_no, `${current.voucher.total}`);
    return ok(await getVoucher(env, current.voucher.voucher_no));
  });
}
