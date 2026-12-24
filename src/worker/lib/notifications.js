import { all, first } from "./db.js";
import { computeOilStatuses, oilAlertKind, oilTickerConfig, oilTickerVisible } from "./oil.js";

const OFFICE_PERMISSIONS = new Set([
  "admin", "tripEdit", "tripDelete", "tripApprove", "orderView", "orderEdit",
  "orderDelete", "receiptReceive", "receiptView", "receiptEdit", "allowView",
  "allowEdit", "allowDelete", "allowPay", "expenseView", "expenseAdd",
  "expenseUpdate", "expenseDelete", "reportView", "reportSettings", "messageSend",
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
  const supplyDays = Number(await first(env, "SELECT value FROM settings WHERE key = 'تنبيه_تأخير_التوريد'"))?.value || 10;
  const incentiveDays = Number(await first(env, "SELECT value FROM settings WHERE key = 'تنبيه_تأخير_البدل'"))?.value || 33;
  const oilEarlyRaw = Number((await first(env, "SELECT value FROM settings WHERE key = 'تنبيه_مبكر'"))?.value || 500);
  const oilEarly = Number.isFinite(oilEarlyRaw) ? oilEarlyRaw : 500;
  const oilTicker = await oilTickerConfig(env);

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
    `SELECT o.order_no, o.date, o.accountant, o.total, o.status,
            COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.order_no = o.order_no), 0) AS received
       FROM orders o WHERE o.status IN ('بانتظار الاستلام', 'استلام جزئي')
      ORDER BY o.date, o.order_no`
  );
  const orderItems = pendingOrders.map((o) => ({
    id: o.order_no,
    ref: o.order_no,
    date: o.date,
    title: `إذن توريد ${o.order_no}`,
    detail: `${o.accountant || "بدون محاسب"} — ${o.status === "استلام جزئي"
      ? `استلم ${Number(o.received || 0).toLocaleString("en-US")} من ${Number(o.total || 0).toLocaleString("en-US")}`
      : "بانتظار إنشاء سند الاستلام"}`,
    amount: Number(o.total || 0),
    days: dayDiff(o.date),
    link: `#/receipts?tab=pending&order_no=${encodeURIComponent(o.order_no)}`,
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

  const oil = await computeOilStatuses(env);
  const oilItems = oil.rows
    .filter((row) => row.status !== "سليم")
    .map((row) => ({
      id: row.truck_id,
      ref: row.plate,
      date: row.last_date,
      title: `زيت الشاحنة ${row.plate}`,
      detail: row.status === "لا يوجد سجل"
        ? "لا يوجد سجل غيار زيت لهذه الشاحنة"
        : row.remain <= 0
          ? `متأخر — تجاوز الموعد بـ ${Math.abs(row.remain).toLocaleString("en-US")} كم`
          : `قريب من الموعد — متبقٍ ${row.remain.toLocaleString("en-US")} كم`,
      amount: Number(row.cost || 0),
      days: row.last_date ? dayDiff(row.last_date) : 0,
      link: "#/oil",
      status: row.status,
      alert_kind: row.alert_kind || oilAlertKind(row.status),
      remain: row.remain,
    }));
  const oilCounts = {
    overdue: oilItems.filter((item) => item.alert_kind === "overdue").length,
    approaching: oilItems.filter((item) => item.alert_kind === "approaching").length,
    no_record: oilItems.filter((item) => item.alert_kind === "no_record").length,
  };

  const groups = [
    group("pending_approval", "رحلات بانتظار الاعتماد", "warning", pendingApproval),
    group("overdue_supply", "توريد متأخر", "danger", overdueSupply, `تجاوز ${supplyDays} يومًا`),
    group("overdue_incentive", "حوافز متأخرة", "danger", overdueIncentive, `تجاوز ${incentiveDays} يومًا`),
    group("pending_orders", "أذون بانتظار الاستلام", "warning", orderItems, "أنشئ سند استلام واستلم المبلغ الفعلي"),
    group("pending_vouchers", "سندات حوافز بانتظار الصرف", "warning", voucherItems),
    group("oil_due", "تنبيهات غيارات الزيت", "danger", oilItems, `حد التنبيه ${oilEarly} كم`),
  ];
  const counts = Object.fromEntries(groups.map((g) => [g.key, g.count]));
  return {
    generated_at: new Date().toISOString(),
    total: groups.reduce((sum, g) => sum + g.count, 0),
    counts,
    groups,
    oil_alerts: { early: oilTicker.early, counts: oilCounts, items: oilItems },
    oil_ticker: {
      enabled: oilTicker.enabled,
      types: oilTicker.types,
      speed: oilTicker.speed,
      scope: oilTicker.scope,
      early: oilTicker.early,
      visible: oilTickerVisible(oilTicker, user, permissions),
    },
    thresholds: { supply_days: supplyDays, incentive_days: incentiveDays, oil_early: oilTicker.early },
  };
}
