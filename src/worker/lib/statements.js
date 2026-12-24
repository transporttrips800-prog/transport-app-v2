import { HttpError } from "./http.js";
import { all, first, money } from "./db.js";
import { ensureFeatureSchema } from "./feature-schema.js";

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

function lineDescription(base, status = "") {
  return status ? `${base} — ${status}` : base;
}

async function buildUnifiedLedger(env, customerId, from = "", to = "") {
  const id = Number(customerId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, "رقم العميل غير صالح.", "validation");
  }
  const customer = await first(env, "SELECT * FROM customers WHERE id = ?", id);
  if (!customer) throw new HttpError(404, "العميل غير موجود.", "not_found");
  await ensureFeatureSchema(env);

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

  const [trips, orders, receipts, customerExpenses, settlements] = await Promise.all([
    all(
      env,
      `SELECT t.id, t.trip_no, t.date, t.from_place, t.to_place, t.amount,
              t.net_amount, t.supply_amount, t.expenses, t.order_no, t.receipt_no,
              t.approval_status, t.supply_status, t.close_status, t.closed_by,
              t.payment_method, t.notes, t.client_type, d.name AS driver_name,
              tr.plate AS truck_plate,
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
    all(
      env,
      `SELECT e.id, e.trip_id, e.date, e.category, e.amount, e.reference,
              COALESCE(e.customer_collected, 0) AS customer_collected,
              e.reimbursement_status, e.notes, t.trip_no, t.date AS trip_date
         FROM expenses e
         JOIN trips t ON t.id = e.trip_id
        WHERE ${where}
          AND e.deduct_from_customer = 1
          AND COALESCE(e.reference, '') NOT LIKE 'TRIP-SETTLE-%'
        ORDER BY e.date, e.id`,
      ...params
    ),
    all(
      env,
      `SELECT ts.id, ts.trip_id, ts.settlement_type, ts.amount, ts.category,
              ts.reason, ts.notes, ts.expense_id, ts.closed_by, ts.closed_at,
              t.trip_no, t.date AS trip_date
         FROM trip_settlements ts
         JOIN trips t ON t.id = ts.trip_id
        WHERE ${where} AND ts.active = 1
        ORDER BY t.date, ts.id`,
      ...params
    ),
  ]);

  const normalizedTrips = trips.map((trip) => ({
    ...trip,
    supply_amount: money(trip.supply_amount || 0),
    received_amount: money(trip.received_amount || 0),
  }));

  const tripCustomerExpense = new Map();
  for (const settlement of settlements) {
    if (settlement.settlement_type !== "customer_expense") continue;
    const key = Number(settlement.trip_id);
    tripCustomerExpense.set(key, money((tripCustomerExpense.get(key) || 0) + numberValue(settlement.amount)));
  }

  const entries = [];
  let sequence = 0;
  const addEntry = (entry) => {
    sequence += 1;
    entries.push({ sequence, ...entry });
  };

  for (const trip of normalizedTrips) {
    const supply = money(trip.supply_amount);
    const reclassified = Math.min(supply, money(tripCustomerExpense.get(Number(trip.id)) || 0));
    const baseCharge = money(Math.max(0, supply - reclassified));
    if (baseCharge > 0) {
      addEntry({
        date: trip.date,
        document: `رحلة #${trip.trip_no}`,
        description: `${trip.from_place || ""} ← ${trip.to_place || ""}${trip.driver_name ? ` — ${trip.driver_name}` : ""}`,
        debit: baseCharge,
        credit: 0,
        type: "trip",
        reference: String(trip.trip_no),
        status: trip.approval_status || "",
        customer_collected: 0,
        trip_id: trip.id,
        trip_no: trip.trip_no,
        sort: 10,
      });
    }
    const received = money(trip.received_amount);
    if (received > 0) {
      addEntry({
        date: trip.date,
        document: `استلام رحلة #${trip.trip_no}`,
        description: `المستلم من العميل عن رحلة #${trip.trip_no}${trip.payment_method ? ` — ${trip.payment_method}` : ""}`,
        debit: 0,
        credit: received,
        type: "receipt",
        reference: String(trip.trip_no),
        status: "محصل",
        customer_collected: 1,
        trip_id: trip.id,
        trip_no: trip.trip_no,
        sort: 20,
      });
    }
  }

  for (const expense of customerExpenses) {
    const amount = money(expense.amount);
    if (!amount) continue;
    const collected = Number(expense.customer_collected || 0) === 1;
    addEntry({
      date: expense.trip_date || expense.date,
      document: expense.reference || `مصروف #${expense.id}`,
      description: `مصروف محمّل على العميل — ${expense.category || ""}${expense.trip_no ? ` (رحلة #${expense.trip_no})` : ""} — ${collected ? "محصل" : "غير محصل"}`,
      debit: amount,
      credit: collected ? amount : 0,
      type: "expense",
      reference: String(expense.id),
      status: collected ? "محصل" : "غير محصل",
      customer_collected: collected ? 1 : 0,
      trip_id: expense.trip_id,
      trip_no: expense.trip_no,
      sort: 15,
    });
  }

  for (const settlement of settlements) {
    const amount = money(settlement.amount);
    if (!amount) continue;
    const type = String(settlement.settlement_type || "");
    const tripNo = settlement.trip_no;
    const reference = `تسوية #${settlement.id}`;
    if (type === "customer_expense") {
      addEntry({
        date: settlement.trip_date,
        document: reference,
        description: `مصروف محمّل على العميل — تسوية عجز توريد (رحلة #${tripNo})${settlement.reason ? ` — ${settlement.reason}` : ""}`,
        debit: amount,
        credit: 0,
        type: "settlement",
        settlement_type: type,
        reference: String(settlement.id),
        status: "محمّل على العميل",
        customer_collected: 0,
        trip_id: settlement.trip_id,
        trip_no: tripNo,
        sort: 11,
      });
    } else if (type === "internal_expense") {
      addEntry({
        date: settlement.trip_date,
        document: reference,
        description: `تسوية عجز توريد — مصروف داخلي على الشركة (رحلة #${tripNo})${settlement.reason ? ` — ${settlement.reason}` : ""}`,
        debit: 0,
        credit: amount,
        type: "settlement",
        settlement_type: type,
        reference: String(settlement.id),
        status: "مصروف داخلي",
        customer_collected: 0,
        trip_id: settlement.trip_id,
        trip_no: tripNo,
        sort: 30,
      });
    } else if (type === "discount") {
      addEntry({
        date: settlement.trip_date,
        document: reference,
        description: `خصم / مسامحة — تسوية عجز توريد (رحلة #${tripNo})${settlement.reason ? ` — ${settlement.reason}` : ""}`,
        debit: 0,
        credit: amount,
        type: "settlement",
        settlement_type: type,
        reference: String(settlement.id),
        status: "خصم تسوية",
        customer_collected: 0,
        trip_id: settlement.trip_id,
        trip_no: tripNo,
        sort: 30,
      });
    }
  }

  for (const order of orders) {
    const discount = money(order.discount);
    if (!discount) continue;
    addEntry({
      date: order.date,
      document: `إذن ${order.order_no}`,
      description: `خصم إذن التوريد${order.accountant ? ` — ${order.accountant}` : ""}`,
      debit: 0,
      credit: discount,
      type: "order_discount",
      reference: String(order.order_no),
      status: "خصم إذن",
      customer_collected: 0,
      trip_id: null,
      trip_no: null,
      sort: 25,
    });
  }

  entries.sort((a, b) => {
    const dateCompare = String(a.date || "").localeCompare(String(b.date || ""));
    if (dateCompare) return dateCompare;
    if (a.sort !== b.sort) return a.sort - b.sort;
    if ((a.trip_no || 0) !== (b.trip_no || 0)) return Number(a.trip_no || 0) - Number(b.trip_no || 0);
    return a.sequence - b.sequence;
  });

  const openingBalance = money(customer.opening_balance || 0);
  let balance = openingBalance;
  const rows = [{
    date: customer.opening_date || range.from || "",
    document: "—",
    description: "رصيد افتتاحي",
    debit: 0,
    credit: 0,
    balance: openingBalance,
    type: "opening",
    reference: "",
    status: "",
    customer_collected: 0,
  }];
  for (const entry of entries) {
    balance = money(balance + numberValue(entry.debit) - numberValue(entry.credit));
    rows.push({ ...entry, balance });
  }

  const tripBalances = new Map();
  for (const row of rows) {
    if (row.trip_id !== null && row.trip_id !== undefined) {
      tripBalances.set(Number(row.trip_id), row.balance);
    }
  }
  const statementTrips = normalizedTrips.map((trip) => ({
    ...trip,
    running_balance: Number.isFinite(tripBalances.get(Number(trip.id)))
      ? tripBalances.get(Number(trip.id))
      : openingBalance,
  }));

  const totalDebit = money(entries.reduce((sum, entry) => sum + Number(entry.debit || 0), 0));
  const totalCredit = money(entries.reduce((sum, entry) => sum + Number(entry.credit || 0), 0));
  const closingBalance = money(openingBalance + totalDebit - totalCredit);
  const totalAmount = money(normalizedTrips.reduce((sum, trip) => sum + numberValue(trip.amount), 0));
  const totalSupply = money(normalizedTrips.reduce((sum, trip) => sum + numberValue(trip.supply_amount), 0));
  const totalTripExpenses = money(normalizedTrips.reduce((sum, trip) => sum + numberValue(trip.expenses), 0));
  const totalReceived = money(normalizedTrips.reduce((sum, trip) => sum + numberValue(trip.received_amount), 0));
  const totalCustomerExpenses = money(customerExpenses.reduce((sum, row) => sum + numberValue(row.amount), 0));
  const totalOrderDiscounts = money(orders.reduce((sum, order) => sum + numberValue(order.discount), 0));
  const totalSettlementCustomer = money(settlements
    .filter((row) => row.settlement_type === "customer_expense")
    .reduce((sum, row) => sum + numberValue(row.amount), 0));
  const totalSettlementInternal = money(settlements
    .filter((row) => row.settlement_type === "internal_expense")
    .reduce((sum, row) => sum + numberValue(row.amount), 0));
  const totalSettlementDiscount = money(settlements
    .filter((row) => row.settlement_type === "discount")
    .reduce((sum, row) => sum + numberValue(row.amount), 0));
  const totalDiscounts = money(totalOrderDiscounts + totalSettlementDiscount);
  const uncollectedExpenses = money(
    customerExpenses
      .filter((row) => Number(row.customer_collected || 0) !== 1)
      .reduce((sum, row) => sum + numberValue(row.amount), 0) + totalSettlementCustomer
  );

  const summary = {
    opening_balance: openingBalance,
    opening_date: customer.opening_date || "",
    total_amount: totalAmount,
    total_supply: totalSupply,
    total_trip_expenses: totalTripExpenses,
    total_expenses: totalTripExpenses,
    total_customer_expenses: totalCustomerExpenses,
    total_settlement_customer: totalSettlementCustomer,
    total_settlement_internal: totalSettlementInternal,
    total_settlement_discount: totalSettlementDiscount,
    total_settlements: money(totalSettlementCustomer + totalSettlementInternal + totalSettlementDiscount),
    total_received: totalReceived,
    total_order_discounts: totalOrderDiscounts,
    total_discounts: totalDiscounts,
    closing_balance: closingBalance,
    trips_count: normalizedTrips.length,
    orders_count: orders.length,
    receipts_count: receipts.length,
    expenses_count: customerExpenses.length,
    settlements_count: settlements.length,
    customers_names: uniqueJoin([customer.name]),
  };

  const totals = {
    opening_balance: openingBalance,
    total_debit: totalDebit,
    total_credit: totalCredit,
    closing_balance: closingBalance,
    trips_count: entries.filter((entry) => entry.type === "trip").length,
    receipts_count: entries.filter((entry) => entry.type === "receipt").length,
    expenses_count: entries.filter((entry) => entry.type === "expense").length,
    settlements_count: entries.filter((entry) => entry.type === "settlement").length,
    uncollected_expenses: uncollectedExpenses,
  };

  return {
    customer,
    range,
    trips: statementTrips,
    orders,
    receipts,
    expenses: customerExpenses,
    settlements,
    rows,
    totals,
    summary,
  };
}

export async function buildStatement(env, customerId, from = "", to = "") {
  const ledger = await buildUnifiedLedger(env, customerId, from, to);
  return {
    kind: "combined",
    customer: ledger.customer,
    range: ledger.range,
    trips: ledger.trips,
    orders: ledger.orders,
    receipts: ledger.receipts,
    expenses: ledger.expenses,
    settlements: ledger.settlements,
    rows: ledger.rows,
    totals: ledger.totals,
    summary: ledger.summary,
  };
}

export async function buildStatementKind(env, customerId, kind, from = "", to = "") {
  const requested = String(kind || "").trim();
  const ledger = await buildUnifiedLedger(env, customerId, from, to);
  if (requested === "trips") {
    return {
      kind: "trips",
      customer: ledger.customer,
      range: ledger.range,
      trips: ledger.trips,
      orders: [],
      receipts: [],
      expenses: [],
      settlements: [],
      rows: ledger.rows,
      totals: ledger.totals,
      summary: { ...ledger.summary, orders_count: 0, receipts_count: 0 },
    };
  }
  if (requested === "orders") {
    return {
      kind: "orders",
      customer: ledger.customer,
      range: ledger.range,
      trips: [],
      orders: ledger.orders,
      receipts: [],
      expenses: [],
      settlements: [],
      rows: ledger.rows,
      totals: ledger.totals,
      summary: { ...ledger.summary, trips_count: 0, receipts_count: 0 },
    };
  }
  if (requested === "receipts") {
    return {
      kind: "receipts",
      customer: ledger.customer,
      range: ledger.range,
      trips: [],
      orders: [],
      receipts: ledger.receipts,
      expenses: [],
      settlements: [],
      rows: ledger.rows,
      totals: ledger.totals,
      summary: { ...ledger.summary, trips_count: 0, orders_count: 0 },
    };
  }
  if (requested === "accounting") {
    return buildAccountingStatement(env, ledger.customer, ledger.range);
  }
  return { ...ledger, kind: "combined" };
}

export async function buildAccountingStatement(env, customer, range, _trips = null) {
  // Both the normal customer statement and the accounting statement now use
  // the same unified ledger, so balances, settlement lines and customer
  // expenses always match between the two views.
  const customerId = Number(customer?.id || customer);
  const ledger = await buildUnifiedLedger(env, customerId, range?.from || "", range?.to || "");
  return {
    kind: "accounting",
    customer: ledger.customer,
    range: ledger.range,
    rows: ledger.rows,
    totals: ledger.totals,
    summary: ledger.summary,
  };
}
