import { HttpError } from "./http.js";
import { all, first, money } from "./db.js";

export function parseRange(fromValue, toValue) {
  const from = String(fromValue || "").trim();
  const to = String(toValue || "").trim();
  for (const [value, label] of [[from, "من تاريخ"], [to, "إلى تاريخ"]]) {
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new HttpError(400, `الحقل «${label}» يجب أن يكون تاريخًا بصيغة YYYY-MM-DD.`, "validation");
    }
  }
  if (from && to && from > to) {
    throw new HttpError(400, "تاريخ البداية يجب أن يكون قبل تاريخ النهاية.", "validation");
  }
  return { from, to };
}

function numberValue(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function uniqueJoin(values) {
  return [...new Set(values.map((x) => String(x || "").trim()).filter(Boolean))].join("، ");
}

export async function buildStatement(env, customerId, from = "", to = "") {
  const id = Number(customerId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, "رقم العميل غير صالح.", "validation");
  }
  const customer = await first(env, "SELECT * FROM customers WHERE id = ?", id);
  if (!customer) throw new HttpError(404, "العميل غير موجود.", "not_found");

  const range = parseRange(from, to);
  const conditions = ["t.customer_id = ?", "COALESCE(t.trip_status, '') != 'ملغاة'"];
  const params = [id];
  if (range.from) {
    conditions.push("t.date >= ?");
    params.push(range.from);
  }
  if (range.to) {
    conditions.push("t.date <= ?");
    params.push(range.to);
  }
  const where = conditions.join(" AND ");

  const [trips, orders, receipts] = await Promise.all([
    all(
      env,
      `SELECT t.id, t.trip_no, t.date, t.from_place, t.to_place, t.amount,
              t.net_amount, t.supply_amount, t.expenses, t.order_no, t.receipt_no,
              t.approval_status, t.supply_status, t.payment_method, t.notes,
              t.client_type, d.name AS driver_name, tr.plate AS truck_plate,
              COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0) AS received_amount
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
        WHERE ${where}
        ORDER BY t.date, t.trip_no, t.id`,
      ...params
    ),
    all(
      env,
      `SELECT DISTINCT o.order_no, o.date, o.accountant, o.total, o.discount,
              o.status, o.trip_count, o.notes,
              (SELECT COUNT(*) FROM order_trips ot2
                 JOIN trips t2 ON t2.id = ot2.trip_id
                WHERE ot2.order_no = o.order_no AND t2.customer_id = ?) AS customer_trip_count
         FROM orders o
         JOIN order_trips ot ON ot.order_no = o.order_no
         JOIN trips t ON t.id = ot.trip_id
        WHERE ${where}
        ORDER BY o.date, o.order_no`,
      id,
      ...params
    ),
    all(
      env,
      `SELECT DISTINCT r.receipt_no, r.date, r.order_no, r.amount, r.office_fee,
              r.payment_method, r.recipient, r.notes
         FROM receipts r
         JOIN receipt_trips rt ON rt.receipt_no = r.receipt_no
         JOIN trips t ON t.id = rt.trip_id
        WHERE ${where}
        ORDER BY r.date, r.receipt_no`,
      ...params
    ),
  ]);

  const openingBalance = money(customer.opening_balance || 0);
  let runningBalance = openingBalance;
  const rows = trips.map((trip) => {
    const supply = money(trip.supply_amount || 0);
    const received = money(trip.received_amount || 0);
    runningBalance = money(runningBalance + supply - received);
    return {
      ...trip,
      supply_amount: supply,
      received_amount: received,
      running_balance: runningBalance,
    };
  });

  const totalAmount = money(rows.reduce((sum, trip) => sum + numberValue(trip.amount), 0));
  const totalSupply = money(rows.reduce((sum, trip) => sum + numberValue(trip.supply_amount), 0));
  const totalExpenses = money(rows.reduce((sum, trip) => sum + numberValue(trip.expenses), 0));
  const totalReceived = money(rows.reduce((sum, trip) => sum + numberValue(trip.received_amount), 0));
  const totalDiscounts = money(orders.reduce((sum, order) => sum + numberValue(order.discount), 0));
  const closingBalance = money(openingBalance + totalSupply - totalReceived - totalDiscounts);

  return {
    customer,
    range,
    trips: rows,
    orders,
    receipts,
    summary: {
      opening_balance: openingBalance,
      opening_date: customer.opening_date || "",
      total_amount: totalAmount,
      total_supply: totalSupply,
      total_expenses: totalExpenses,
      total_received: totalReceived,
      total_discounts: totalDiscounts,
      closing_balance: closingBalance,
      trips_count: rows.length,
      orders_count: orders.length,
      receipts_count: receipts.length,
      customers_names: uniqueJoin([customer.name]),
    },
  };
}
