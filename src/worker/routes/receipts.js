import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, bumpCounter, first, nextDocNo, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, numberValue, str } from "../lib/validate.js";
import { orderBy } from "../lib/sort.js";
import { parseStatuses, statusLabel } from "../lib/status.js";

async function orderTrips(env, orderNo) {
  const rows = await all(
    env,
    `SELECT t.*, ot.supplied_amount AS order_target, ot.discount AS trip_discount,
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
  if (rows.length) return rows;
  return all(
    env,
    `SELECT t.*, t.supply_amount AS order_target, 0 AS received_for_order,
            d.name AS driver_name, tr.plate AS truck_plate
       FROM trips t
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE t.order_no = ? ORDER BY t.date, t.id`,
    orderNo
  );
}

async function getReceipt(env, receiptNo) {
  const receipt = await first(env, "SELECT * FROM receipts WHERE receipt_no = ?", receiptNo);
  if (!receipt) throw new HttpError(404, "سند الاستلام غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, rt.received_amount,
            COALESCE((
              SELECT SUM(rt2.received_amount)
                FROM receipt_trips rt2
               WHERE rt2.trip_id = t.id
            ), 0) AS total_received,
            d.name AS driver_name, tr.plate AS truck_plate
       FROM receipt_trips rt
       JOIN trips t ON t.id = rt.trip_id
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE rt.receipt_no = ?
      ORDER BY t.date, t.id`,
    receiptNo
  );
  const order = receipt.order_no
    ? await first(
      env,
      `SELECT o.*,
              COALESCE((SELECT SUM(ot.supplied_amount) FROM order_trips ot WHERE ot.order_no = o.order_no), 0) AS supply_total,
              COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.order_no = o.order_no), 0) AS received_total
         FROM orders o WHERE o.order_no = ?`,
      receipt.order_no
    )
    : null;
  const targets = receipt.order_no
    ? await all(env, "SELECT trip_id, supplied_amount FROM order_trips WHERE order_no = ?", receipt.order_no)
    : [];
  const targetMap = new Map(targets.map((row) => [Number(row.trip_id), Number(row.supplied_amount || 0)]));
  return {
    receipt,
    trips: trips.map((trip) => ({
      ...trip,
      order_target: targetMap.get(Number(trip.id)) ?? Number(trip.supply_amount || 0),
    })),
    order,
  };
}

async function refreshTripStatus(env, tripId) {
  const trip = await first(env, "SELECT * FROM trips WHERE id = ?", tripId);
  if (!trip) return;
  const row = await first(
    env,
    "SELECT COALESCE(SUM(received_amount),0) AS total FROM receipt_trips WHERE trip_id = ?",
    tripId
  );
  const received = Number(row?.total || 0);
  const target = Number(trip.supply_amount || 0);
  const status = target > 0 && received + 0.009 >= target
    ? "تم التوريد"
    : received > 0 ? "توريد جزئي" : "بانتظار الاستلام";
  const now = nowIso();
  if (status === "تم التوريد") {
    // Automatic completion when nothing remains due on the trip.
    await run(
      env,
      `UPDATE trips SET supply_status = ?, updated_at = ?,
          close_status = CASE WHEN COALESCE(close_status, '') = '' THEN 'مقفلة' ELSE close_status END,
          close_date = CASE WHEN COALESCE(close_status, '') = '' THEN ? ELSE close_date END,
          closed_by = CASE WHEN COALESCE(close_status, '') = '' THEN 'النظام' ELSE closed_by END
        WHERE id = ?`,
      status, now, now.slice(0, 10), tripId
    );
    return;
  }
  await run(
    env,
    `UPDATE trips SET supply_status = ?, updated_at = ?,
        close_status = CASE WHEN closed_by = 'النظام' THEN '' ELSE close_status END,
        close_date = CASE WHEN closed_by = 'النظام' THEN '' ELSE close_date END,
        closed_by = CASE WHEN closed_by = 'النظام' THEN '' ELSE closed_by END
      WHERE id = ?`,
    status, now, tripId
  );
}

async function refreshOrderStatus(env, orderNo) {
  const rows = await all(
    env,
    `SELECT ot.trip_id, ot.supplied_amount,
            COALESCE((
              SELECT SUM(rt.received_amount)
                FROM receipt_trips rt
                JOIN receipts r ON r.receipt_no = rt.receipt_no
               WHERE rt.trip_id = ot.trip_id AND r.order_no = ot.order_no
            ), 0) AS received
       FROM order_trips ot WHERE ot.order_no = ?`,
    orderNo
  );
  if (!rows.length) return "بانتظار الاستلام";
  const totalTarget = rows.reduce((sum, row) => sum + Number(row.supplied_amount || 0), 0);
  const totalReceived = rows.reduce((sum, row) => sum + Number(row.received || 0), 0);
  const complete = rows.every((row) => Number(row.received || 0) + 0.009 >= Number(row.supplied_amount || 0));
  const status = complete ? "مكتمل" : totalReceived > 0 ? "استلام جزئي" : "بانتظار الاستلام";
  await run(env, "UPDATE orders SET status = ?, updated_at = ? WHERE order_no = ?", status, nowIso(), orderNo);
  return status;
}

export default function receiptsRoutes(router) {
  router.get("/api/receipts", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(r.receipt_no LIKE ? OR r.order_no LIKE ? OR r.recipient LIKE ? OR r.notes LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like);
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
    const statusKeys = parseStatuses(url);
    const statuses = statusKeys.map(statusLabel);
    if (statuses.length) {
      where.push(`COALESCE(o.status, '') IN (${statuses.map(() => "?").join(", ")})`);
      params.push(...statuses);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const fromSql = "FROM receipts r LEFT JOIN orders o ON o.order_no = r.order_no";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const sortOrder = orderBy(url.searchParams.get("sort"), ["r.date", "r.receipt_no"]);
    const [items, count, totals] = await Promise.all([
      all(
        env,
        `SELECT r.*, o.status AS order_status,
                (SELECT COUNT(*) FROM receipt_trips rt WHERE rt.receipt_no = r.receipt_no) AS trips_count,
                COALESCE((SELECT SUM(ot.supplied_amount) FROM order_trips ot WHERE ot.order_no = r.order_no), 0) AS supply_total,
                COALESCE((SELECT SUM(rr.amount) FROM receipts rr WHERE rr.order_no = r.order_no), 0) AS order_received
           ${fromSql} ${whereSql} ORDER BY ${sortOrder} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count ${fromSql} ${whereSql}`, ...params),
      first(env, `SELECT COALESCE(SUM(r.amount), 0) AS amount, COALESCE(SUM(r.office_fee), 0) AS office_fee ${fromSql} ${whereSql}`, ...params),
    ]);
    return ok({
      items,
      total: count?.count || 0,
      summary: { amount: Number(totals?.amount || 0), office_fee: Number(totals?.office_fee || 0) },
    });
  });

  router.get("/api/receipts/:no", async ({ request, env, params }) => {
    await requireUser(env, request);
    return ok(await getReceipt(env, params.no));
  });

  router.post("/api/receipts", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "receiptReceive");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const orderNo = str(body.order_no, "رقم الإذن", { required: true, max: 50 });
    const paymentMethod = str(body.payment_method, "طريقة الدفع", { max: 50 });
    const recipient = str(body.recipient, "المستلم", { max: 100 });
    const notes = str(body.notes, "ملاحظات", { max: 1000 });

    const order = await first(env, "SELECT * FROM orders WHERE order_no = ?", orderNo);
    if (!order) throw new HttpError(404, "إذن التوريد غير موجود.", "not_found");
    const trips = await orderTrips(env, orderNo);
    if (!trips.length) throw new HttpError(400, "لا توجد رحلات مرتبطة بهذا الإذن.", "validation");

    const allocations = {};
    const allocationText = typeof body.allocations === "string" ? body.allocations.trim() : "";
    if (Array.isArray(body.allocations)) {
      for (const row of body.allocations) {
        const id = Number(row.trip_id || row.id);
        if (id) allocations[id] = Math.max(0, Number(row.amount ?? row.received_amount ?? 0));
      }
    } else if (allocationText) {
      try {
        const parsed = JSON.parse(allocationText);
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            const id = Number(row.trip_id || row.id);
            if (id) allocations[id] = Math.max(0, Number(row.amount ?? row.received_amount ?? 0));
          }
        }
      } catch {
        throw new HttpError(400, "توزيع المبالغ غير صالح.", "validation");
      }
    }
    const hasAllocations = Array.isArray(body.allocations) || Boolean(allocationText);
    const entries = [];
    let amount = 0;

    if (hasAllocations) {
      for (const trip of trips) {
        const target = Number(trip.order_target ?? trip.supply_amount ?? 0);
        const previous = Number(trip.received_for_order || 0);
        const remaining = Math.max(0, target - previous);
        const requested = Number(allocations[trip.id] || 0);
        if (requested < 0) throw new HttpError(400, "لا يمكن أن يكون المبلغ المستلم سالبًا.", "validation");
        const nextAmount = Math.min(requested, remaining);
        if (nextAmount > 0.009) {
          entries.push({ trip, amount: Math.round(nextAmount * 100) / 100 });
        }
      }
      if (!entries.length) {
        throw new HttpError(400, "حدد مبلغًا مستلمًا لرحلة واحدة على الأقل.", "validation");
      }
      amount = entries.reduce((sum, entry) => sum + entry.amount, 0);
    } else {
      amount = numberValue(body.amount, "المبلغ", { required: true, min: 0 });
      if (amount <= 0.009) throw new HttpError(400, "المبلغ المستلم يجب أن يكون أكبر من صفر.", "validation");
      let left = amount;
      for (const trip of trips) {
        if (left <= 0.009) break;
        const target = Number(trip.order_target ?? trip.supply_amount ?? 0);
        const previous = Number(trip.received_for_order || 0);
        const remaining = Math.max(0, target - previous);
        const nextAmount = Math.min(left, remaining);
        if (nextAmount > 0.009) {
          entries.push({ trip, amount: Math.round(nextAmount * 100) / 100 });
          left -= nextAmount;
        }
      }
      if (left > 0.009) {
        const available = entries.reduce((sum, entry) => sum + entry.amount, 0);
        throw new HttpError(400, `المبلغ أكبر من المتبقي في الإذن (${available}).`, "validation");
      }
      if (!entries.length) throw new HttpError(400, "لا يوجد مبلغ متبقٍ في هذا الإذن.", "validation");
      amount = entries.reduce((sum, entry) => sum + entry.amount, 0);
    }

    const officeFee = numberValue(body.office_fee, "اتعاب المكتب", { min: 0 });
    const counter = await nextDocNo(env, 2, date);
    const statements = [
      env.DB.prepare(
        `INSERT INTO receipts (receipt_no, date, order_no, amount, office_fee, payment_method, recipient, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(counter.no, date, orderNo, amount, officeFee, paymentMethod, recipient, notes, user.name, nowIso()),
    ];

    for (const entry of entries) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO receipt_trips (receipt_no, trip_id, received_amount) VALUES (?, ?, ?)`
        ).bind(counter.no, entry.trip.id, entry.amount)
      );
      statements.push(
        env.DB.prepare(
          `UPDATE trips SET receipt_no = ?, order_no = ?, updated_at = ? WHERE id = ?`
        ).bind(counter.no, orderNo, nowIso(), entry.trip.id)
      );
    }
    await batch(env, statements);
    for (const entry of entries) await refreshTripStatus(env, entry.trip.id);
    await refreshOrderStatus(env, orderNo);
    await bumpCounter(env, counter);
    await audit(env, user, "سند استلام", "إنشاء سند", counter.no, `${orderNo} — ${amount}`);
    return ok(await getReceipt(env, counter.no), 201);
  });

  router.delete("/api/receipts/:no", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "receiptDelete");
    const current = await getReceipt(env, params.no);
    const statements = [];
    for (const trip of current.trips) {
      const prior = await first(
        env,
        "SELECT COALESCE(SUM(received_amount),0) AS total FROM receipt_trips WHERE trip_id = ? AND receipt_no != ?",
        trip.id, current.receipt.receipt_no
      );
      const total = Number(prior?.total || 0);
      const status = total > 0 ? "توريد جزئي" : "بانتظار الاستلام";
      statements.push(
        env.DB.prepare("UPDATE trips SET receipt_no = NULL, supply_status = ?, updated_at = ? WHERE id = ?")
          .bind(status, nowIso(), trip.id)
      );
    }
    statements.push(env.DB.prepare("DELETE FROM receipts WHERE receipt_no = ?").bind(current.receipt.receipt_no));
    await batch(env, statements);
    for (const trip of current.trips) await refreshTripStatus(env, trip.id);
    if (current.receipt.order_no) await refreshOrderStatus(env, current.receipt.order_no);
    await audit(env, user, "سند استلام", "حذف سند", current.receipt.receipt_no, "");
    return ok({ deleted: true });
  });
}
