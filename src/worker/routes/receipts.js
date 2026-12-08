import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, bumpCounter, first, nextDocNo, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, numberValue, str } from "../lib/validate.js";

async function getReceipt(env, receiptNo) {
  const receipt = await first(env, "SELECT * FROM receipts WHERE receipt_no = ?", receiptNo);
  if (!receipt) throw new HttpError(404, "سند الاستلام غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, rt.received_amount, d.name AS driver_name, tr.plate AS truck_plate
       FROM receipt_trips rt
       JOIN trips t ON t.id = rt.trip_id
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE rt.receipt_no = ?
      ORDER BY t.date, t.id`,
    receiptNo
  );
  return { receipt, trips };
}

export default function receiptsRoutes(router) {
  router.get("/api/receipts", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(r.receipt_no LIKE ? OR r.order_no LIKE ? OR r.recipient LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("r.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("r.date <= ?");
      params.push(to);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const [items, count] = await Promise.all([
      all(
        env,
        `SELECT r.*, (SELECT COUNT(*) FROM receipt_trips rt WHERE rt.receipt_no = r.receipt_no) AS trips_count
           FROM receipts r ${whereSql} ORDER BY r.date DESC, r.receipt_no DESC LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count FROM receipts r ${whereSql}`, ...params),
    ]);
    return ok({ items, total: count?.count || 0 });
  });

  router.get("/api/receipts/:no", async ({ request, env, params }) => {
    await requireUser(env, request);
    return ok(await getReceipt(env, params.no));
  });

  router.post("/api/receipts", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "receiptAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const orderNo = str(body.order_no, "رقم الإذن", { required: true, max: 50 });
    const amount = numberValue(body.amount, "المبلغ", { required: true, min: 0 });
    const officeFee = numberValue(body.office_fee, "اتعاب المكتب", { min: 0 });
    const paymentMethod = str(body.payment_method, "طريقة الدفع", { max: 50 });
    const recipient = str(body.recipient, "المستلم", { max: 100 });
    const notes = str(body.notes, "ملاحظات", { max: 1000 });

    const order = await first(env, "SELECT * FROM orders WHERE order_no = ?", orderNo);
    if (!order) throw new HttpError(404, "إذن التوريد غير موجود.", "not_found");
    const trips = await all(env, "SELECT * FROM trips WHERE order_no = ? ORDER BY id", orderNo);
    if (!trips.length) throw new HttpError(400, "لا توجد رحلات مرتبطة بهذا الإذن.", "validation");

    const counter = await nextDocNo(env, 2, date);
    const statements = [
      env.DB.prepare(
        `INSERT INTO receipts (receipt_no, date, order_no, amount, office_fee, payment_method, recipient, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(counter.no, date, orderNo, amount, officeFee, paymentMethod, recipient, notes, user.name, nowIso()),
    ];
    for (const trip of trips) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO receipt_trips (receipt_no, trip_id, received_amount) VALUES (?, ?, ?)`
        ).bind(counter.no, trip.id, trip.supply_amount || 0)
      );
      statements.push(
        env.DB.prepare(
          `UPDATE trips SET receipt_no = ?, supply_status = 'تم التوريد', updated_at = ? WHERE id = ?`
        ).bind(counter.no, nowIso(), trip.id)
      );
    }
    statements.push(
      env.DB.prepare("UPDATE orders SET status = 'مكتمل', updated_at = ? WHERE order_no = ?")
        .bind(nowIso(), orderNo)
    );
    await batch(env, statements);
    await bumpCounter(env, counter);
    await audit(env, user, "سند استلام", "إنشاء سند", counter.no, `${orderNo} — ${amount}`);
    return ok(await getReceipt(env, counter.no), 201);
  });
}
