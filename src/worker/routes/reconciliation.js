import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, money, nextId, nowIso, run } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { computeIncentiveBase, normalizePayoutCycle, periodClosedForDate } from "../lib/incentives.js";
import { ensureFeatureSchema } from "../lib/feature-schema.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";

const FAMILIES = [
  ["supply_receipts", "التوريدات مقابل الاستلامات", "period"],
  ["receipts_trips", "الاستلامات مقابل مبالغ الرحلات", "trip"],
  ["incentive_unpaid", "حوافز مستحقة غير مصروفة", "trip"],
  ["incentive_paid", "حوافز مصروفة لا تطابق الرحلات", "trip"],
  ["incentive_base", "أساس احتساب الحافز", "trip"],
  ["expense_incentive", "المصروفات وأثرها على الحافز", "trip"],
  ["customer_balance", "أرصدة العملاء", "customer"],
  ["duplicate_missing", "مستندات مكررة أو ناقصة", "person"],
  ["agent_commission", "عمولات المكاتب والوسطاء", "person"],
  ["date_anomalies", "تواريخ غير منطقية", "period"],
];
const FAMILY_LABEL = new Map(FAMILIES.map(([key, label]) => [key, label]));
const LEVELS = [
  ["trip", "الرحلة"],
  ["customer", "العميل"],
  ["period", "الفترة"],
  ["person", "الشخص / الوسيط"],
];

function parseSnapshot(value) {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function dayDiff(from, to) {
  if (!from || !to) return 0;
  const a = new Date(`${from}T00:00:00Z`).getTime();
  const b = new Date(`${to}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

function makeFinding({ family, level, key, ref, title, detail, date = "", customer = "", driver = "", expected = 0, actual = 0, severity = "medium", extra = {} }) {
  const difference = money(Number(actual || 0) - Number(expected || 0));
  return {
    key,
    family,
    family_label: FAMILY_LABEL.get(family) || family,
    level,
    ref: String(ref || ""),
    title,
    detail,
    date,
    customer,
    driver,
    expected: money(expected),
    actual: money(actual),
    difference,
    severity,
    ...extra,
  };
}

export default function reconciliationRoutes(router) {
  router.get("/api/audit/checks", async ({ request, env, url }) => {
    await requirePermission(env, request, "auditCenter");
    await ensureFeatureSchema(env);
    const from = String(url.searchParams.get("from") || "").trim();
    const to = String(url.searchParams.get("to") || "").trim();
    const familyFilter = String(url.searchParams.get("family") || "").trim();
    const levelFilter = String(url.searchParams.get("level") || "").trim();
    const severityFilter = String(url.searchParams.get("severity") || "").trim();
    const customerId = Number(url.searchParams.get("customer_id") || 0);
    const driverId = Number(url.searchParams.get("driver_id") || 0);
    const q = String(url.searchParams.get("q") || "").trim();
    if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new HttpError(400, "تاريخ البداية غير صحيح.", "validation");
    if (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new HttpError(400, "تاريخ النهاية غير صحيح.", "validation");
    if (from && to && from > to) throw new HttpError(400, "تاريخ البداية يجب أن يسبق تاريخ النهاية.", "validation");

    const tripWhere = ["COALESCE(t.trip_status,'') != 'ملغاة'"];
    const tripParams = [];
    if (from) { tripWhere.push("t.date >= ?"); tripParams.push(from); }
    if (to) { tripWhere.push("t.date <= ?"); tripParams.push(to); }
    if (customerId) { tripWhere.push("t.customer_id = ?"); tripParams.push(customerId); }
    if (driverId) { tripWhere.push("t.driver_id = ?"); tripParams.push(driverId); }
    const tripWhereSql = tripWhere.join(" AND ");

    const orderWhere = [];
    const orderParams = [];
    if (from) { orderWhere.push("o.date >= ?"); orderParams.push(from); }
    if (to) { orderWhere.push("o.date <= ?"); orderParams.push(to); }
    const orderWhereSql = orderWhere.length ? `WHERE ${orderWhere.join(" AND ")}` : "";

    const [orders, tripReceipts, receiptHeads, incentiveTrips, paidTrips, baseTrips, expenseTrips, customers, duplicateTrips, pendingDiffs, approvedDamages, receiptIssues, incTypes] = await Promise.all([
      all(
        env,
        `SELECT o.order_no, o.date, o.total, o.discount, o.status, o.accountant,
                COALESCE((SELECT SUM(r.amount) FROM receipts r WHERE r.order_no = o.order_no), 0) AS received,
                COALESCE((SELECT SUM(ot.supplied_amount) FROM order_trips ot WHERE ot.order_no = o.order_no), 0) AS allocated,
                (SELECT COUNT(*) FROM order_trips ot WHERE ot.order_no = o.order_no) AS trips_count
           FROM orders o ${orderWhereSql}
          ORDER BY o.date, o.order_no LIMIT 500`,
        ...orderParams
      ),
      all(
        env,
        `SELECT t.id, t.trip_no, t.date, t.customer_id, c.name AS customer_name,
                t.driver_id, d.name AS driver_name, t.supply_amount, t.amount, t.client_type,
                COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0) AS received,
                COALESCE((SELECT SUM(ot.supplied_amount) FROM order_trips ot WHERE ot.trip_id = t.id), 0) AS allocated
           FROM trips t
           LEFT JOIN customers c ON c.id = t.customer_id
           LEFT JOIN drivers d ON d.id = t.driver_id
          WHERE ${tripWhereSql} AND COALESCE(t.client_type,'') != 'خاص بالشركة'
          ORDER BY t.date, t.trip_no LIMIT 500`,
        ...tripParams
      ),
      all(
        env,
        `SELECT r.receipt_no, r.date, r.order_no, r.amount,
                COALESCE(SUM(rt.received_amount), 0) AS allocated,
                COUNT(rt.trip_id) AS trips_count
           FROM receipts r
           LEFT JOIN receipt_trips rt ON rt.receipt_no = r.receipt_no
          ${from || to ? `WHERE ${[from ? "r.date >= ?" : "", to ? "r.date <= ?" : ""].filter(Boolean).join(" AND ")}` : ""}
          GROUP BY r.receipt_no
         HAVING ABS(COALESCE(r.amount,0) - COALESCE(SUM(rt.received_amount),0)) > 0.01 OR COUNT(rt.trip_id) = 0
          ORDER BY r.date LIMIT 300`,
        ...[from, to].filter(Boolean)
      ),
      all(
        env,
        `SELECT t.id, t.trip_no, t.date, t.incentive_value, t.incentive_type, t.customer_id,
                c.name AS customer_name, t.driver_id, d.name AS driver_name, t.approval_snapshot
           FROM trips t
           LEFT JOIN customers c ON c.id = t.customer_id
           LEFT JOIN drivers d ON d.id = t.driver_id
          WHERE ${tripWhereSql} AND t.approval_status = 'معتمد'
            AND t.incentive_value > 0 AND COALESCE(t.voucher_no,'') = ''
          ORDER BY t.date LIMIT 500`,
        ...tripParams
      ),
      all(
        env,
        `SELECT vt.voucher_no, vt.trip_id, vt.incentive_value AS voucher_incentive,
                t.trip_no, t.date, t.incentive_value AS trip_incentive, t.incentive_status,
                t.customer_id, c.name AS customer_name, t.driver_id, d.name AS driver_name
           FROM voucher_trips vt
           JOIN vouchers v ON v.voucher_no = vt.voucher_no
           JOIN trips t ON t.id = vt.trip_id
           LEFT JOIN customers c ON c.id = t.customer_id
           LEFT JOIN drivers d ON d.id = t.driver_id
          WHERE v.status = 'تم الصرف'
            AND ABS(COALESCE(vt.incentive_value,0) - COALESCE(t.incentive_value,0)) > 0.01
          ORDER BY v.date, vt.voucher_no LIMIT 300`
      ),
      all(
        env,
        `SELECT t.id, t.trip_no, t.date, t.amount, t.expenses, t.commission_amount,
                t.incentive_value, t.incentive_rate, t.fixed_rate, t.approval_snapshot,
                t.customer_id, c.name AS customer_name, t.driver_id, d.name AS driver_name
           FROM trips t
           LEFT JOIN customers c ON c.id = t.customer_id
           LEFT JOIN drivers d ON d.id = t.driver_id
          WHERE ${tripWhereSql} AND t.approval_status = 'معتمد'
            AND COALESCE(t.approval_snapshot,'') != ''
          ORDER BY t.date LIMIT 400`,
        ...tripParams
      ),
      all(
        env,
        `SELECT t.id, t.trip_no, t.date, t.expenses,
                COALESCE(SUM(CASE WHEN e.affects_incentive = 1 THEN e.amount ELSE 0 END), 0) AS incentive_expenses,
                COUNT(e.id) AS expense_count,
                t.customer_id, c.name AS customer_name, t.driver_id, d.name AS driver_name
           FROM trips t
           LEFT JOIN expenses e ON e.trip_id = t.id
           LEFT JOIN customers c ON c.id = t.customer_id
           LEFT JOIN drivers d ON d.id = t.driver_id
          WHERE ${tripWhereSql} AND t.approval_status = 'معتمد'
          GROUP BY t.id
         HAVING ABS(COALESCE(t.expenses,0) - COALESCE(SUM(CASE WHEN e.affects_incentive = 1 THEN e.amount ELSE 0 END),0)) > 0.01
             OR (COUNT(e.id) > 0 AND ABS(COALESCE(t.expenses,0) - COALESCE(SUM(CASE WHEN e.affects_incentive = 1 THEN e.amount ELSE 0 END),0)) <= 0.01
                 AND COALESCE(t.expenses,0) = 0)
          ORDER BY t.date LIMIT 300`,
        ...tripParams
      ),
      all(
        env,
        `SELECT c.id, c.name, c.opening_balance,
                COALESCE((SELECT SUM(t.supply_amount) FROM trips t
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'), 0) AS trips_supply,
                COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt
                  JOIN trips t ON t.id = rt.trip_id
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'), 0) AS received,
                COALESCE((SELECT SUM(e.amount) FROM expenses e
                  JOIN trips t ON t.id = e.trip_id
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'
                    AND e.deduct_from_customer = 1
                    AND COALESCE(e.reference, '') NOT LIKE 'TRIP-SETTLE-%'), 0) AS customer_expenses,
                COALESCE((SELECT SUM(e.amount) FROM expenses e
                  JOIN trips t ON t.id = e.trip_id
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'
                    AND e.deduct_from_customer = 1 AND e.customer_collected = 1
                    AND COALESCE(e.reference, '') NOT LIKE 'TRIP-SETTLE-%'), 0) AS customer_expenses_collected,
                COALESCE((SELECT SUM(o.discount) FROM orders o
                  WHERE o.order_no IN (
                    SELECT ot.order_no FROM order_trips ot
                    JOIN trips t ON t.id = ot.trip_id
                    WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'
                  )), 0) AS order_discounts,
                COALESCE((SELECT SUM(ts.amount) FROM trip_settlements ts
                  JOIN trips t ON t.id = ts.trip_id
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'
                    AND ts.active = 1 AND ts.settlement_type = 'customer_expense'), 0) AS settlements_customer,
                COALESCE((SELECT SUM(ts.amount) FROM trip_settlements ts
                  JOIN trips t ON t.id = ts.trip_id
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'
                    AND ts.active = 1 AND ts.settlement_type = 'internal_expense'), 0) AS settlements_internal,
                COALESCE((SELECT SUM(ts.amount) FROM trip_settlements ts
                  JOIN trips t ON t.id = ts.trip_id
                  WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة'
                    AND ts.active = 1 AND ts.settlement_type = 'discount'), 0) AS settlements_discount
           FROM customers c
          ORDER BY c.name`
      ),
      all(
        env,
        `SELECT t.date, t.driver_id, t.truck_id, t.from_place, t.to_place, t.amount, t.customer_id,
                COUNT(*) AS duplicates, GROUP_CONCAT(t.trip_no) AS trip_numbers
           FROM trips t
          WHERE ${tripWhereSql}
          GROUP BY t.date, t.driver_id, t.truck_id, t.from_place, t.to_place, t.amount, t.customer_id
         HAVING COUNT(*) > 1
          ORDER BY t.date DESC LIMIT 100`,
        ...tripParams
      ),
      all(
        env,
        `SELECT d.id, d.amount, d.diff_type, d.created_at, d.status, t.trip_no, t.date,
                t.customer_id, c.name AS customer_name, t.driver_id, d2.name AS driver_name
           FROM incentive_diffs d
           JOIN trips t ON t.id = d.trip_id
           LEFT JOIN customers c ON c.id = t.customer_id
           LEFT JOIN drivers d2 ON d2.id = t.driver_id
          WHERE COALESCE(d.status,'') != 'مسدد' AND COALESCE(d.settled_voucher_no,'') = ''
          ORDER BY d.id DESC LIMIT 200`
      ),
      all(
        env,
        `SELECT dc.id, dc.claim_no, dc.date, dc.driver_share, dc.status, dc.driver_id,
                d.name AS driver_name
           FROM damage_claims dc
           LEFT JOIN drivers d ON d.id = dc.driver_id
          WHERE dc.status = 'معتمد' AND COALESCE(dc.driver_share,0) > 0
            AND NOT EXISTS (SELECT 1 FROM damage_installments di WHERE di.claim_id = dc.id)
          ORDER BY dc.date DESC LIMIT 100`
      ),
      all(
        env,
        `SELECT 'voucher' AS issue_type, v.voucher_no AS ref, v.date, v.total, v.status,
                (SELECT COUNT(*) FROM voucher_trips vt WHERE vt.voucher_no = v.voucher_no) AS lines
           FROM vouchers v
          WHERE COALESCE(v.total,0) = 0
             OR NOT EXISTS (SELECT 1 FROM voucher_trips vt WHERE vt.voucher_no = v.voucher_no)
         UNION ALL
         SELECT 'receipt' AS issue_type, r.receipt_no AS ref, r.date, r.amount AS total, '' AS status,
                (SELECT COUNT(*) FROM receipt_trips rt WHERE rt.receipt_no = r.receipt_no) AS lines
           FROM receipts r
          WHERE NOT EXISTS (SELECT 1 FROM receipt_trips rt WHERE rt.receipt_no = r.receipt_no)
         UNION ALL
         SELECT 'order' AS issue_type, o.order_no AS ref, o.date, o.total, o.status,
                (SELECT COUNT(*) FROM order_trips ot WHERE ot.order_no = o.order_no) AS lines
           FROM orders o
          WHERE NOT EXISTS (SELECT 1 FROM order_trips ot WHERE ot.order_no = o.order_no)
         LIMIT 200`
      ),
      all(env, "SELECT name, payout_cycle FROM inc_types"),
    ]);

    const cycleMap = new Map(incTypes.map((row) => [row.name, normalizePayoutCycle(row.payout_cycle)]));
    const today = new Date().toISOString().slice(0, 10);
    const findings = [];

    for (const order of orders) {
      const total = money(order.total);
      const received = money(order.received);
      const allocated = money(order.allocated);
      const base = {
        family: "supply_receipts",
        level: "period",
        date: order.date,
        expected: total,
        actual: received,
      };
      if (received > total + 0.01) {
        findings.push(makeFinding({
          ...base,
          key: `supply_receipts:over:${order.order_no}`,
          ref: order.order_no,
          title: "استلام أكبر من قيمة إذن التوريد",
          detail: `الإذن ${order.order_no} بقيمة ${total} والمستلم ${received}.`,
          severity: "high",
        }));
      } else if (received < total - 0.01 && String(order.status || "") !== "ملغي") {
        findings.push(makeFinding({
          ...base,
          key: `supply_receipts:open:${order.order_no}`,
          ref: order.order_no,
          title: "إذن توريد غير مغلق بالكامل",
          detail: `المتبقي ${money(total - received)} من الإذن ${order.order_no}.`,
          severity: "low",
        }));
      }
      if (Math.abs(allocated - total) > 0.01) {
        findings.push(makeFinding({
          key: `supply_receipts:alloc:${order.order_no}`,
          family: "supply_receipts",
          level: "period",
          ref: order.order_no,
          date: order.date,
          title: "توزيع الإذن على الرحلات لا يطابق إجماليه",
          detail: `إجمالي الإذن ${total} والموزع ${allocated}.`,
          expected: total,
          actual: allocated,
          severity: "medium",
        }));
      }
      if (Number(order.trips_count || 0) === 0) {
        findings.push(makeFinding({
          key: `supply_receipts:empty:${order.order_no}`,
          family: "supply_receipts",
          level: "period",
          ref: order.order_no,
          date: order.date,
          title: "إذن توريد بدون رحلات",
          detail: `الإذن ${order.order_no} لا يحتوي أي رحلة.`,
          expected: total,
          actual: 0,
          severity: "high",
        }));
      }
    }

    for (const trip of tripReceipts) {
      const supply = money(trip.supply_amount);
      const received = money(trip.received);
      const allocated = money(trip.allocated);
      if (received > supply + 0.01) {
        findings.push(makeFinding({
          key: `receipts_trips:over:${trip.trip_no}`,
          family: "receipts_trips",
          level: "trip",
          ref: trip.trip_no,
          date: trip.date,
          customer: trip.customer_name || "",
          driver: trip.driver_name || "",
          title: "استلام أكبر من مبلغ توريد الرحلة",
          detail: `الرحلة #${trip.trip_no} توريدها ${supply} والمستلم ${received}.`,
          expected: supply,
          actual: received,
          severity: "high",
        }));
      }
      if (received > 0.01 && allocated <= 0.01) {
        findings.push(makeFinding({
          key: `receipts_trips:no_order:${trip.trip_no}`,
          family: "receipts_trips",
          level: "trip",
          ref: trip.trip_no,
          date: trip.date,
          customer: trip.customer_name || "",
          driver: trip.driver_name || "",
          title: "استلام بدون إذن توريد",
          detail: `الرحلة #${trip.trip_no} مستلمة بمبلغ ${received} دون توزيع على إذن توريد.`,
          expected: 0,
          actual: received,
          severity: "high",
        }));
      }
    }

    for (const receipt of receiptHeads) {
      findings.push(makeFinding({
        key: `receipts_trips:head:${receipt.receipt_no}`,
        family: "receipts_trips",
        level: "trip",
        ref: receipt.receipt_no,
        date: receipt.date,
        title: Number(receipt.trips_count || 0) === 0 ? "سند استلام بدون رحلات" : "سند استلام لا يطابق توزيعه",
        detail: `قيمة السند ${money(receipt.amount)} والموزع ${money(receipt.allocated)}.`,
        expected: money(receipt.amount),
        actual: money(receipt.allocated),
        severity: "high",
      }));
    }

    for (const trip of incentiveTrips) {
      const cycle = cycleMap.get(trip.incentive_type) || "monthly";
      if (!periodClosedForDate(trip.date, cycle)) continue;
      findings.push(makeFinding({
        key: `incentive_unpaid:${trip.trip_no}`,
        family: "incentive_unpaid",
        level: "trip",
        ref: trip.trip_no,
        date: trip.date,
        customer: trip.customer_name || "",
        driver: trip.driver_name || "",
        title: "حافز مستحق لم يصرف",
        detail: `الرحلة #${trip.trip_no} حافزها ${money(trip.incentive_value)} وفترتها مغلقة دون سند صرف.`,
        expected: money(trip.incentive_value),
        actual: 0,
        severity: "medium",
      }));
    }

    for (const row of paidTrips) {
      findings.push(makeFinding({
        key: `incentive_paid:${row.voucher_no}:${row.trip_no}`,
        family: "incentive_paid",
        level: "trip",
        ref: `${row.voucher_no} / ${row.trip_no}`,
        date: row.date,
        customer: row.customer_name || "",
        driver: row.driver_name || "",
        title: "حافز السند لا يطابق حافز الرحلة الحالي",
        detail: `السند ${row.voucher_no} صرف ${money(row.voucher_incentive)} والرحلة #${row.trip_no} حافزها الحالي ${money(row.trip_incentive)}.`,
        expected: money(row.trip_incentive),
        actual: money(row.voucher_incentive),
        severity: "high",
      }));
    }

    for (const trip of baseTrips) {
      const snapshot = parseSnapshot(trip.approval_snapshot);
      if (!snapshot?.driver) continue;
      const mode = snapshot.driver.base_mode || "after_expenses_commission";
      const expectedBase = computeIncentiveBase(mode, {
        amount: trip.amount,
        expenses: trip.expenses,
        commission: trip.commission_amount,
      });
      // Snapshots approved before the expense-exclusion policy carry no
      // expense_policy marker. Their recorded base may legitimately include
      // operating expenses; never flag or rewrite those historical approvals.
      const legacySnapshot = snapshot.expense_policy !== "excluded";
      const amount = Number(trip.amount || 0);
      const commission = Number(trip.commission_amount || 0);
      const expenses = Number(trip.expenses || 0);
      const legacyBase = mode === "after_expenses"
        ? Math.max(0, amount - expenses)
        : mode === "after_expenses_commission"
          ? Math.max(0, amount - commission - expenses)
          : expectedBase;
      const legacyAccepted = legacySnapshot
        && Math.abs(money(legacyBase) - money(snapshot.driver.base)) <= 0.01;
      const comparisonBase = legacyAccepted ? money(legacyBase) : expectedBase;
      if (Math.abs(money(comparisonBase) - money(snapshot.driver.base)) > 0.01) {
        findings.push(makeFinding({
          key: `incentive_base:base:${trip.trip_no}`,
          family: "incentive_base",
          level: "trip",
          ref: trip.trip_no,
          date: trip.date,
          customer: trip.customer_name || "",
          driver: trip.driver_name || "",
          title: "أساس الحافز في اللقطة يخالف بيانات الرحلة",
          detail: `الأساس المحفوظ ${money(snapshot.driver.base)} والمحسوب ${money(comparisonBase)} (${mode}).`,
          expected: comparisonBase,
          actual: snapshot.driver.base,
          severity: "medium",
        }));
      }
      const expectedValue = money((Number(comparisonBase) * Number(snapshot.driver.rate || 0)) / 100);
      if (Math.abs(expectedValue - money(trip.incentive_value)) > 0.01) {
        findings.push(makeFinding({
          key: `incentive_base:value:${trip.trip_no}`,
          family: "incentive_base",
          level: "trip",
          ref: trip.trip_no,
          date: trip.date,
          customer: trip.customer_name || "",
          driver: trip.driver_name || "",
          title: "قيمة الحافز لا تساوي الأساس × النسبة",
          detail: `المتوقع ${expectedValue} والمسجل ${money(trip.incentive_value)} بنسبة ${snapshot.driver.rate}%.`,
          expected: expectedValue,
          actual: trip.incentive_value,
          severity: "high",
        }));
      }
    }

    for (const trip of expenseTrips) {
      findings.push(makeFinding({
        key: `expense_incentive:${trip.trip_no}`,
        family: "expense_incentive",
        level: "trip",
        ref: trip.trip_no,
        date: trip.date,
        customer: trip.customer_name || "",
        driver: trip.driver_name || "",
        title: "مصروفات الرحلة لا تطابق سجلات المصروفات",
        detail: `مصروفات الرحلة ${money(trip.expenses)} والمصروفات المؤثرة على الحافز ${money(trip.incentive_expenses)}.`,
        expected: money(trip.expenses),
        actual: money(trip.incentive_expenses),
        severity: "medium",
      }));
    }

    for (const customer of customers) {
      const tripsSupply = money(customer.trips_supply);
      const received = money(customer.received);
      const customerExpenses = money(customer.customer_expenses);
      const collectedExpenses = money(customer.customer_expenses_collected);
      const orderDiscounts = money(customer.order_discounts);
      const settlementCustomer = money(customer.settlements_customer);
      const settlementInternal = money(customer.settlements_internal);
      const settlementDiscount = money(customer.settlements_discount);
      const opening = money(customer.opening_balance);
      const netSupply = money(tripsSupply - settlementCustomer);
      const netCustomerExpenses = money(customerExpenses - collectedExpenses);
      const totalDebits = money(opening + netSupply + settlementCustomer + netCustomerExpenses);
      const totalCredits = money(received + settlementInternal + settlementDiscount + orderDiscounts);
      const balance = money(totalDebits - totalCredits);
      if (Math.abs(balance) <= 0.01) continue;
      if (String(customer.name).includes("خاص بالشركة")) continue;
      findings.push(makeFinding({
        key: `customer_balance:${customer.id}`,
        family: "customer_balance",
        level: "customer",
        ref: customer.name,
        customer: customer.name,
        title: balance > 0 ? "رصيد عميل مستحق" : "رصيد عميل دائن",
        detail: `افتتاحي ${opening} + صافي التوريد ${netSupply} + تسوية محمّلة على العميل ${settlementCustomer} + مصروفات محمّلة غير محصلة ${netCustomerExpenses} − مستلم ${received} − تسويات داخلية ${settlementInternal} − خصومات تسوية ${settlementDiscount} − خصومات أذون ${orderDiscounts} = ${balance}.`,
        expected: totalCredits,
        actual: totalDebits,
        severity: "medium",
        extra: { balance },
      }));
    }

    for (const row of duplicateTrips) {
      findings.push(makeFinding({
        key: `duplicate_missing:duplicate_trip:${row.date}:${row.trip_numbers}`,
        family: "duplicate_missing",
        level: "person",
        ref: row.trip_numbers,
        date: row.date,
        title: "رحلات مكررة محتملة",
        detail: `${row.duplicates} رحلات بنفس التاريخ والسائق والشاحنة والمسار والمبلغ (${row.trip_numbers}).`,
        expected: row.amount,
        actual: money(Number(row.amount) * Number(row.duplicates)),
        severity: "high",
      }));
    }

    for (const row of receiptIssues) {
      findings.push(makeFinding({
        key: `duplicate_missing:${row.issue_type}:${row.ref}`,
        family: "duplicate_missing",
        level: "person",
        ref: row.ref,
        date: row.date,
        title: row.issue_type === "voucher"
          ? "سند حافز بدون بنود أو بقيمة صفر"
          : row.issue_type === "receipt"
            ? "سند استلام بدون رحلات"
            : "إذن توريد بدون رحلات",
        detail: `المستند ${row.ref} — عدد البنود ${row.lines} — القيمة ${money(row.total)}.`,
        expected: money(row.total),
        actual: 0,
        severity: "high",
      }));
    }

    for (const row of approvedDamages) {
      findings.push(makeFinding({
        key: `duplicate_missing:damage:${row.claim_no}`,
        family: "duplicate_missing",
        level: "person",
        ref: row.claim_no,
        date: row.date,
        driver: row.driver_name || "",
        title: "تلفية معتمدة بدون أقساط خصم",
        detail: `المطالبة ${row.claim_no} على السائق بمبلغ ${money(row.driver_share)} دون أقساط.`,
        expected: money(row.driver_share),
        actual: 0,
        severity: "high",
      }));
    }

    for (const diff of pendingDiffs) {
      findings.push(makeFinding({
        key: `agent_commission:diff:${diff.id}`,
        family: "agent_commission",
        level: "person",
        ref: diff.trip_no,
        date: String(diff.date || "").slice(0, 10),
        driver: diff.driver_name || "",
        customer: diff.customer_name || "",
        title: "فرق حافز أو عمولة لم تتم تسويته",
        detail: `${diff.diff_type || "فرق"} بمبلغ ${money(diff.amount)} على الرحلة #${diff.trip_no} لم يُدرج في سند صرف.`,
        expected: 0,
        actual: diff.amount,
        severity: "medium",
      }));
    }

    for (const trip of baseTrips) {
      const snapshot = parseSnapshot(trip.approval_snapshot);
      if (Number(trip.commission_amount || 0) > 0 && !String(snapshot?.agent_name || "").trim()) {
        findings.push(makeFinding({
          key: `agent_commission:no_agent:${trip.trip_no}`,
          family: "agent_commission",
          level: "person",
          ref: trip.trip_no,
          date: trip.date,
          driver: trip.driver_name || "",
          customer: trip.customer_name || "",
          title: "عمولة مكتب بدون اسم وسيط",
          detail: `الرحلة #${trip.trip_no} عليها عمولة ${money(trip.commission_amount)} دون تسجيل اسم المكتب أو الوسيط.`,
          expected: trip.commission_amount,
          actual: 0,
          severity: "low",
        }));
      }
    }

    for (const trip of baseTrips) {
      const snapshot = parseSnapshot(trip.approval_snapshot);
      if (String(trip.date || "") > today) {
        findings.push(makeFinding({
          key: `date_anomalies:future:${trip.trip_no}`,
          family: "date_anomalies",
          level: "period",
          ref: trip.trip_no,
          date: trip.date,
          customer: trip.customer_name || "",
          driver: trip.driver_name || "",
          title: "رحلة بتاريخ مستقبلي",
          detail: `تاريخ الرحلة #${trip.trip_no} ${trip.date} بعد تاريخ اليوم ${today}.`,
          expected: trip.date,
          actual: today,
          severity: "high",
        }));
      }
      if (snapshot?.calculated_at && String(snapshot.calculated_at).slice(0, 10) < String(trip.date)) {
        findings.push(makeFinding({
          key: `date_anomalies:approval:${trip.trip_no}`,
          family: "date_anomalies",
          level: "period",
          ref: trip.trip_no,
          date: trip.date,
          customer: trip.customer_name || "",
          driver: trip.driver_name || "",
          title: "اعتماد الرحلة قبل تاريخها",
          detail: `لقطة الاعتماد ${String(snapshot.calculated_at).slice(0, 10)} قبل تاريخ الرحلة ${trip.date}.`,
          expected: trip.date,
          actual: String(snapshot.calculated_at).slice(0, 10),
          severity: "medium",
        }));
      }
    }

    const allNotes = await all(env, "SELECT * FROM audit_notes ORDER BY id DESC LIMIT 1000");
    const notesByKey = new Map();
    for (const note of allNotes) {
      const list = notesByKey.get(note.finding_key) || [];
      list.push(note);
      notesByKey.set(note.finding_key, list);
    }
    let items = findings.map((finding) => ({
      ...finding,
      notes: notesByKey.get(finding.key) || [],
    }));
    if (familyFilter) items = items.filter((item) => item.family === familyFilter);
    if (levelFilter) items = items.filter((item) => item.level === levelFilter);
    if (q) {
      const needle = q.toLowerCase();
      items = items.filter((item) =>
        [item.title, item.detail, item.ref, item.customer, item.driver]
          .some((value) => String(value || "").toLowerCase().includes(needle))
      );
    }

    // Severity counts are calculated before applying the severity tab filter so
    // every status tab shows how many findings it contains.
    const counts = { "": items.length };
    for (const item of items) {
      counts[item.severity] = (counts[item.severity] || 0) + 1;
    }
    if (severityFilter) items = items.filter((item) => item.severity === severityFilter);

    const byFamily = {};
    const byLevel = {};
    const bySeverity = {};
    let differenceTotal = 0;
    for (const item of items) {
      byFamily[item.family] = (byFamily[item.family] || 0) + 1;
      byLevel[item.level] = (byLevel[item.level] || 0) + 1;
      bySeverity[item.severity] = (bySeverity[item.severity] || 0) + 1;
      differenceTotal = money(differenceTotal + Math.abs(Number(item.difference || 0)));
    }
    return ok({
      items,
      counts,
      summary: {
        total: items.length,
        difference_total: differenceTotal,
        by_family: byFamily,
        by_level: byLevel,
        by_severity: bySeverity,
      },
      families: FAMILIES.map(([value, label, level]) => ({ value, label, level })),
      levels: LEVELS.map(([value, label]) => ({ value, label })),
      range: { from, to },
    });
  });

  router.get("/api/audit/notes", async ({ request, env, url }) => {
    await requirePermission(env, request, "auditCenter");
    const findingKey = String(url.searchParams.get("finding_key") || "").trim();
    const items = findingKey
      ? await all(env, "SELECT * FROM audit_notes WHERE finding_key = ? ORDER BY id DESC", findingKey)
      : await all(env, "SELECT * FROM audit_notes ORDER BY id DESC LIMIT 500");
    return ok({ items });
  });

  router.post("/api/audit/notes", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "auditNote");
    const body = await readJson(request);
    const id = await nextId(env, "audit_notes");
    await run(
      env,
      `INSERT INTO audit_notes (id, finding_key, family, level, note, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      str(body.finding_key, "مفتاح الملاحظة", { required: true, max: 200 }),
      str(body.family, "العائلة", { max: 50 }),
      str(body.level, "المستوى", { max: 50 }),
      str(body.note, "الملاحظة", { required: true, max: 2000 }),
      str(body.status, "الحالة", { max: 50 }) || "ملاحظة",
      user.name,
      nowIso()
    );
    await audit(env, user, "تدقيق", "إضافة ملاحظة تدقيق", String(id), body.finding_key || "");
    return ok({ item: await first(env, "SELECT * FROM audit_notes WHERE id = ?", id) }, 201);
  });

  router.get("/api/audit/settlements", async ({ request, env }) => {
    await requirePermission(env, request, "auditCenter");
    const items = await all(env, "SELECT * FROM audit_settlements ORDER BY date DESC, id DESC LIMIT 500");
    return ok({ items });
  });

  router.post("/api/audit/settlements", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "auditSettle");
    const body = await readJson(request);
    const date = dateStr(body.date || new Date().toISOString().slice(0, 10), "التاريخ");
    const amount = numberValue(body.amount, "المبلغ", { required: true, min: 0 });
    const id = await nextId(env, "audit_settlements");
    const serial = String(id).padStart(4, "0");
    const settlementNo = `AUD-${date.replace(/-/g, "").slice(0, 6)}-${serial}`;
    await run(
      env,
      `INSERT INTO audit_settlements
        (id, settlement_no, date, finding_key, family, ref, description,
         debit_account, credit_account, amount, notes, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'مسجل', ?, ?)`,
      id, settlementNo, date,
      str(body.finding_key, "مفتاح الملاحظة", { max: 200 }),
      str(body.family, "العائلة", { max: 50 }),
      str(body.ref, "المرجع", { max: 200 }),
      str(body.description, "البيان", { required: true, max: 1000 }),
      str(body.debit_account, "الحساب المدين", { max: 100 }) || "حساب التسويات",
      str(body.credit_account, "الحساب الدائن", { max: 100 }) || "حساب التسويات",
      amount,
      str(body.notes, "ملاحظات", { max: 1000 }),
      user.name, nowIso()
    );
    await run(
      env,
      `INSERT INTO audit_notes (id, finding_key, family, level, note, status, created_by, created_at)
       VALUES (?, ?, ?, '', ?, 'تمت التسوية', ?, ?)`,
      await nextId(env, "audit_notes"),
      str(body.finding_key, "مفتاح الملاحظة", { max: 200 }),
      str(body.family, "العائلة", { max: 50 }),
      `قيد تسوية ${settlementNo} بمبلغ ${amount}`,
      user.name, nowIso()
    );
    await audit(env, user, "تدقيق", "قيد تسوية تدقيق", settlementNo, `${amount}`);
    return ok({ item: await first(env, "SELECT * FROM audit_settlements WHERE id = ?", id) }, 201);
  });
}
