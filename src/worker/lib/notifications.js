import { all, first, setting } from "./db.js";

const OFFICE_PERMISSIONS = new Set([
  "admin", "tripEdit", "tripDelete", "tripApprove", "orderView", "orderEdit",
  "orderDelete", "receiptAdd", "receiptView", "receiptEdit", "allowView",
  "allowEdit", "allowDelete", "allowPay", "expenseView", "expenseAdd",
  "expenseUpdate", "expenseDelete", "reportView", "reportSettings",
]);

function dayDiff(from, to = new Date().toISOString().slice(0, 10)) {
  const a = new Date(`${String(from || "").slice(0, 10)}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

function group(key, title, tone, items, hint = "") {
  return {
    key,
    title,
    tone,
    hint,
    count: items.length,
    items: items.slice(0, 50),
  };
}

export async function buildNotifications(env, user, permissions = []) {
  const driverScope = user?.driver_id && !permissions.some((p) => OFFICE_PERMISSIONS.has(p) || p === "*")
    ? Number(user.driver_id)
    : null;
  const supplyDays = Number(await setting(env, "تنبيه_تأخير_التوريد", "10")) || 10;
  const incentiveDays = Number(await setting(env, "تنبيه_تأخير_البدل", "33")) || 33;
  const oilEarly = Number(await setting(env, "تنبيه_مبكر", "500")) || 500;

  const tripWhere = ["COALESCE(t.trip_status, '') != 'ملغاة'"];
  const tripParams = [];
  if (driverScope) {
    tripWhere.push("t.driver_id = ?");
    tripParams.push(driverScope);
  }

  const trips = await all(
    env,
    `SELECT t.id, t.trip_no, t.date, t.driver_id, t.from_place, t.to_place, t.amount,
            t.supply_amount, t.incentive_value, t.approval_status, t.supply_status,
            t.incentive_status, t.order_no, t.receipt_no, t.voucher_no,
            d.name AS driver_name, tr.plate AS truck_plate
       FROM trips t
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE ${tripWhere.join(" AND ")}
      ORDER BY t.date, t.id`,
    ...tripParams
  );

  const pendingApproval = trips
    .filter((t) => t.approval_status === "بانتظار الاعتماد")
    .map((t) => ({
      id: t.id,
      ref: t.trip_no,
      date: t.date,
      title: `رحلة #${t.trip_no} — ${t.driver_name || "بدون سائق"}`,
      detail: `${t.from_place || "—"} ← ${t.to_place || "—"}`,
      amount: Number(t.amount || 0),
      days: dayDiff(t.date),
      link: "#/trips?status=بانتظار الاعتماد",
    }));

  const overdueSupply = trips
    .filter((t) => t.approval_status === "معتمد"
      && !["تم التوريد", "غير مطلوب", "ملغاة"].includes(t.supply_status)
      && dayDiff(t.date) >= supplyDays)
    .map((t) => ({
      id: t.id,
      ref: t.trip_no,
      date: t.date,
      title: `رحلة #${t.trip_no} — ${t.driver_name || "بدون سائق"}`,
      detail: t.supply_status === "توريد جزئي"
        ? `توريد جزئي — متبقٍ ${Number(t.supply_amount || 0).toLocaleString("en-US")}`
        : t.order_no ? `إذن ${t.order_no} بانتظار الاستلام` : "لم يُنشأ إذن توريد بعد",
      amount: Number(t.supply_amount || 0),
      days: dayDiff(t.date),
      link: t.supply_status === "توريد جزئي" ? "#/trips?supply_status=توريد جزئي" : "#/trips?supply_status=لم يتم التوريد",
    }));

  const overdueIncentive = trips
    .filter((t) => t.approval_status === "معتمد"
      && !t.voucher_no
      && Number(t.incentive_value || 0) > 0
      && t.incentive_status === "لم تصرف"
      && dayDiff(t.date) >= incentiveDays)
    .map((t) => ({
      id: t.id,
      ref: t.trip_no,
      date: t.date,
      title: `حافز رحلة #${t.trip_no} — ${t.driver_name || "بدون سائق"}`,
      detail: "حافز معتمد لم يصرف",
      amount: Number(t.incentive_value || 0),
      days: dayDiff(t.date),
      link: "#/vouchers",
    }));

  const pendingOrders = await all(
    env,
    `SELECT order_no, date, accountant, total, status
       FROM orders WHERE status IN ('بانتظار الاستلام', 'استلام جزئي')
      ORDER BY date, order_no`
  );
  const orderItems = pendingOrders.map((o) => ({
    id: o.order_no,
    ref: o.order_no,
    date: o.date,
    title: `إذن توريد ${o.order_no}`,
    detail: `${o.accountant || "بدون محاسب"} — ${o.status === "استلام جزئي" ? "استلام جزئي" : "بانتظار سند الاستلام"}`,
    amount: Number(o.total || 0),
    days: dayDiff(o.date),
    link: "#/receipts",
  }));

  const vouchers = await all(
    env,
    `SELECT v.voucher_no, v.date, v.total, v.driver_id, d.name AS driver_name
       FROM vouchers v LEFT JOIN drivers d ON d.id = v.driver_id
      WHERE v.status = 'بانتظار الصرف'
      ORDER BY v.date, v.voucher_no`
  );
  const voucherItems = vouchers.map((v) => ({
    id: v.voucher_no,
    ref: v.voucher_no,
    date: v.date,
    title: `سند حافز ${v.voucher_no} — ${v.driver_name || "بدون سائق"}`,
    detail: "سند حافز بانتظار الصرف",
    amount: Number(v.total || 0),
    days: dayDiff(v.date),
    link: "#/vouchers",
  }));

  const oilRows = await all(
    env,
    `SELECT o.*, tr.plate AS truck_plate, tr.make, tr.model
       FROM oil o LEFT JOIN trucks tr ON tr.id = o.plate
      WHERE o.id IN (SELECT MAX(id) FROM oil GROUP BY plate)
      ORDER BY o.next_reading`
  );
  const odometers = await all(env, "SELECT truck_id, MAX(reading) AS reading FROM odometer GROUP BY truck_id");
  const odoMap = new Map(odometers.map((r) => [Number(r.truck_id), Number(r.reading || 0)]));
  const oilItems = [];
  for (const row of oilRows) {
    const current = Math.max(Number(row.odometer_reading || 0), odoMap.get(Number(row.plate)) || 0);
    const next = Number(row.next_reading || current + Number(row.interval || 0));
    const remain = next - current;
    if (remain <= oilEarly) {
      oilItems.push({
        id: row.id,
        ref: row.truck_plate || row.plate,
        date: row.date,
        title: `غيار زيت — ${row.truck_plate || row.plate}`,
        detail: remain <= 0 ? `تجاوز الموعد بـ ${Math.abs(remain).toLocaleString("en-US")} كم` : `متبقي ${remain.toLocaleString("en-US")} كم`,
        amount: Number(row.cost || 0),
        days: dayDiff(row.date),
        link: "#/oil",
      });
    }
  }

  const groups = [
    group("pending_approval", "رحلات بانتظار الاعتماد", "warning", pendingApproval),
    group("overdue_supply", "توريد متأخر", "danger", overdueSupply, `تجاوز ${supplyDays} يومًا`),
    group("overdue_incentive", "حوافز متأخرة", "danger", overdueIncentive, `تجاوز ${incentiveDays} يومًا`),
    group("pending_orders", "أذون بانتظار الاستلام", "warning", orderItems),
    group("pending_vouchers", "سندات حوافز بانتظار الصرف", "warning", voucherItems),
    group("oil_due", "غيارات زيت مستحقة", "danger", oilItems, `حد التنبيه ${oilEarly} كم`),
  ];
  const counts = Object.fromEntries(groups.map((g) => [g.key, g.count]));
  return {
    generated_at: new Date().toISOString(),
    total: groups.reduce((sum, g) => sum + g.count, 0),
    counts,
    groups,
    thresholds: { supply_days: supplyDays, incentive_days: incentiveDays, oil_early: oilEarly },
  };
}
