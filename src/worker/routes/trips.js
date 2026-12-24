import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, money, nextId, nextTripNo, nowIso, run } from "../lib/db.js";
import { can, requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { calculateTrip, today } from "../lib/trips.js";
import { tripSearchFilter } from "../lib/trip-search.js";
import { confirmPlaces } from "../lib/places.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";
import { orderBy, sortDirection } from "../lib/sort.js";
import { parseStatuses } from "../lib/status.js";
import { ensureFeatureSchema } from "../lib/feature-schema.js";

function parseBool(value) {
  return ["1", "true", "on", "نعم", "yes"].includes(String(value ?? "").toLowerCase());
}

function toInput(trip) {
  return {
    date: trip.date,
    driver_id: trip.driver_id,
    truck_id: trip.truck_id,
    customer_id: trip.customer_id,
    from_place: trip.from_place,
    to_place: trip.to_place,
    amount: trip.amount,
    expenses: trip.expenses,
    commission_amount: trip.commission_amount,
    agent_name: trip.agent_name,
    incentive_type: trip.incentive_type,
    payment_method: trip.payment_method,
    driver_received: trip.driver_received,
    trip_status: trip.trip_status,
    notes: trip.notes,
  };
}

function parseSnapshot(value) {
  try {
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function assertNotFuture(date) {
  if (String(date) > today()) {
    throw new HttpError(400, "لا يمكن تسجيل رحلة بتاريخ مستقبلي. اختر تاريخ اليوم أو تاريخًا سابقًا.", "validation");
  }
}

async function getTrip(env, id) {
  const trip = await first(
    env,
    `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name
       FROM trips t
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
       LEFT JOIN customers c ON c.id = t.customer_id
      WHERE t.id = ?`,
    Number(id)
  );
  if (!trip) throw new HttpError(404, "الرحلة غير موجودة.", "not_found");
  return trip;
}

async function supplyDetail(env, trip) {
  const orders = await all(
    env,
    `SELECT ot.order_no, ot.supplied_amount AS allocated_amount, ot.discount AS trip_discount,
            o.date AS order_date, o.accountant, o.status AS order_status,
            o.total AS order_total, o.discount AS order_discount, o.notes AS order_notes,
            COALESCE((
              SELECT SUM(rt.received_amount)
                FROM receipt_trips rt
                JOIN receipts r ON r.receipt_no = rt.receipt_no
               WHERE rt.trip_id = ot.trip_id AND r.order_no = ot.order_no
            ), 0) AS received_for_order
       FROM order_trips ot
       JOIN orders o ON o.order_no = ot.order_no
      WHERE ot.trip_id = ?
      ORDER BY o.date DESC, o.order_no DESC`,
    trip.id
  );
  const receipts = await all(
    env,
    `SELECT r.receipt_no, r.order_no, r.date, r.amount, r.office_fee, r.payment_method, r.recipient,
            r.notes, r.created_by, rt.received_amount
       FROM receipt_trips rt
       JOIN receipts r ON r.receipt_no = rt.receipt_no
      WHERE rt.trip_id = ?
      ORDER BY r.date, r.receipt_no`,
    trip.id
  );
  const received = receipts.reduce((sum, row) => sum + Number(row.received_amount || 0), 0);
  const target = Number(trip.supply_amount || 0);
  const remaining = Math.max(0, target - received);
  const mappedOrders = orders.map((order) => ({
    ...order,
    remaining_for_order: Math.max(0, Number(order.allocated_amount || 0) - Number(order.received_for_order || 0)),
    supply_mode: Number(order.allocated_amount || 0) + 0.009 >= Number(trip.supply_amount || 0) ? "كلي" : "جزئي",
  }));
  return {
    target,
    received,
    remaining,
    mode: received <= 0 ? "لم يتم" : remaining <= 0.009 ? "كلي" : "جزئي",
    order: mappedOrders[0] || null,
    orders: mappedOrders,
    receipts,
  };
}

async function tripDetail(env, id) {
  const trip = await getTrip(env, id);
  await ensureFeatureSchema(env);
  const [expenses, supply, approvalLog, diffs, damages, settlements] = await Promise.all([
    all(env, "SELECT * FROM expenses WHERE trip_id = ? ORDER BY date, id", trip.id),
    supplyDetail(env, trip),
    all(env, "SELECT * FROM approval_log WHERE trip_id = ? ORDER BY date DESC, id DESC LIMIT 20", trip.id),
    all(env, "SELECT * FROM incentive_diffs WHERE trip_id = ? ORDER BY id DESC", trip.id),
    all(env, "SELECT * FROM damage_claims WHERE trip_id = ? ORDER BY id DESC", trip.id),
    all(env, "SELECT * FROM trip_settlements WHERE trip_id = ? ORDER BY id DESC", trip.id),
  ]);
  const activeSettlement = settlements.find((row) => Number(row.active) === 1) || null;
  return {
    trip: {
      ...trip,
      approval_snapshot_data: parseSnapshot(trip.approval_snapshot),
      settlement: activeSettlement,
      settlement_type: activeSettlement?.settlement_type || "",
      settled_amount: activeSettlement?.amount || 0,
      is_settled: Boolean(activeSettlement),
    },
    expenses,
    supply,
    approval_log: approvalLog,
    incentive_diffs: diffs,
    damages,
    settlements,
  };
}

function mergedInput(current, body) {
  return { ...toInput(current), ...body };
}

async function createIncentiveDiff(env, { trip, oldValue, newValue, voucherNo = "", diffType, notes = "" }) {
  const amount = money(Number(newValue || 0) - Number(oldValue || 0));
  if (!amount) return null;
  const id = await nextId(env, "incentive_diffs");
  await run(
    env,
    `INSERT INTO incentive_diffs (id, voucher_no, trip_id, amount, diff_type, status, notes, created_at)
     VALUES (?, ?, ?, ?, ?, 'معلق', ?, ?)`,
    id,
    voucherNo || "",
    trip.id,
    amount,
    diffType || "فرق حافز",
    notes,
    nowIso()
  );
  return id;
}

async function approveTrip(env, user, current, body = {}) {
  const merged = mergedInput(current, body);
  assertNotFuture(merged.date);
  const calc = await calculateTrip(env, merged, true, { user });
  await confirmPlaces(env, [calc.from_place, calc.to_place]);
  const approvalDate = nowIso();
  await run(
    env,
    `UPDATE trips SET date = ?, year = ?, driver_id = ?, truck_id = ?, customer_id = ?,
      from_place = ?, to_place = ?, client_type = ?, amount = ?, net_amount = ?, supply_amount = ?,
      expenses = ?, commission_amount = ?, agent_name = ?, incentive_type = ?, incentive_rate = ?,
      incentive_value = ?, manager_incentive = ?, supervisor_incentive = ?, approval_status = 'معتمد',
      supply_status = ?, incentive_status = ?, payment_method = ?, driver_received = ?,
      fixed_rate = ?, fixed_manager_rate = ?, fixed_supervisor_rate = ?, fixed_client_type = ?,
      trip_category = ?, from_place_kind = ?, to_place_kind = ?, places_pending = ?, approval_snapshot = ?,
      notes = ?, approval_date = ?, approved_by = ?, updated_at = ? WHERE id = ?`,
    calc.date, calc.year, calc.driver_id, calc.truck_id, calc.customer_id,
    calc.from_place, calc.to_place, calc.client_type, calc.amount, calc.net_amount,
    calc.supply_amount, calc.expenses, calc.commission_amount, calc.agent_name,
    calc.incentive_type, calc.incentive_rate,
    calc.incentive_value, calc.manager_incentive, calc.supervisor_incentive,
    calc.supply_status, calc.incentive_status, calc.payment_method, calc.driver_received,
    calc.fixed_rate, calc.fixed_manager_rate, calc.fixed_supervisor_rate, calc.fixed_client_type,
    calc.trip_category, calc.from_place_kind, calc.to_place_kind, calc.places_pending,
    calc.approval_snapshot,
    calc.notes, approvalDate, user.name, nowIso(), current.id
  );
  await run(
    env,
    `INSERT INTO approval_log (trip_id, trip_no, action, incentive, expenses, notes, date, by_user)
     VALUES (?, ?, 'اعتماد', ?, ?, ?, ?, ?)`,
    current.id, current.trip_no, calc.incentive_value, calc.expenses,
    str(body.approval_notes, "ملاحظات الاعتماد", { max: 1000 }), approvalDate.slice(0, 10), user.name
  );
  return getTrip(env, current.id);
}

async function ensureDeletable(env, trip) {
  if (trip.order_no || trip.receipt_no || trip.voucher_no) {
    throw new HttpError(409, `الرحلة #${trip.trip_no} مرتبطة بمستندات ولا يمكن حذفها.`, "linked");
  }
  const expense = await first(env, "SELECT COUNT(*) AS count FROM expenses WHERE trip_id = ?", trip.id);
  if (Number(expense?.count || 0) > 0) {
    throw new HttpError(409, `الرحلة #${trip.trip_no} مرتبطة بمصروفات ولا يمكن حذفها.`, "linked");
  }
}

export default function tripsRoutes(router) {
  router.get("/api/trips", async ({ request, env, url }) => {
    await requireUser(env, request);
    await ensureFeatureSchema(env);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      const search = tripSearchFilter(q, "t");
      where.push(search.sql);
      params.push(...search.params);
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("t.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("t.date <= ?");
      params.push(to);
    }
    const supplyStatus = url.searchParams.get("supply_status");
    if (supplyStatus) {
      where.push("t.supply_status = ?");
      params.push(supplyStatus);
    }
    const incentiveStatus = url.searchParams.get("incentive_status");
    if (incentiveStatus) {
      where.push("t.incentive_status = ?");
      params.push(incentiveStatus);
    }
    const driverId = url.searchParams.get("driver_id");
    if (driverId) {
      where.push("t.driver_id = ?");
      params.push(Number(driverId));
    }
    const truckId = url.searchParams.get("truck_id");
    if (truckId) {
      where.push("t.truck_id = ?");
      params.push(Number(truckId));
    }
    const customerId = url.searchParams.get("customer_id");
    if (customerId) {
      where.push("t.customer_id = ?");
      params.push(Number(customerId));
    }
    const orderNo = url.searchParams.get("order_no");
    if (orderNo) {
      where.push("t.order_no = ?");
      params.push(orderNo);
    }
    const tripCategory = url.searchParams.get("trip_category");
    if (tripCategory) {
      where.push("t.trip_category = ?");
      params.push(tripCategory);
    }
    const ids = String(url.searchParams.get("ids") || "").split(",").map(Number).filter(Boolean);
    if (ids.length) {
      where.push(`t.id IN (${ids.map(() => "?").join(",")})`);
      params.push(...ids);
    }
    const receivedSql = "COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0)";
    const receivingStatuses = parseStatuses(url);
    if (receivingStatuses.length) {
      const conditions = [];
      if (receivingStatuses.includes("pending")) {
        conditions.push(`(t.supply_amount > 0.009 AND ${receivedSql} <= 0.009)`);
      }
      if (receivingStatuses.includes("partial")) {
        conditions.push(`(${receivedSql} > 0.009 AND ${receivedSql} + 0.009 < t.supply_amount)`);
      }
      if (receivingStatuses.includes("complete")) {
        conditions.push(`(t.supply_amount > 0.009 AND ${receivedSql} + 0.009 >= t.supply_amount)`);
      }
      if (conditions.length) where.push(`(${conditions.join(" OR ")})`);
    }

    // Status tabs show counts for every approval state using the same
    // search/date/driver filters, so the tabs behave like a real workspace.
    const status = url.searchParams.get("approval_status") || url.searchParams.get("status");
    const baseWhere = [...where];
    const baseParams = [...params];
    if (status) {
      where.push("t.approval_status = ?");
      params.push(status);
    }

    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const sort = sortDirection(url.searchParams.get("sort"), "desc");
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const baseWhereSql = baseWhere.length ? `WHERE ${baseWhere.join(" AND ")}` : "";
    const baseFrom = `FROM trips t
      LEFT JOIN drivers d ON d.id = t.driver_id
      LEFT JOIN trucks tr ON tr.id = t.truck_id
      LEFT JOIN customers c ON c.id = t.customer_id`;
    const [items, countRow, statusRows] = await Promise.all([
      all(
        env,
        `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name,
                COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0) AS received_amount,
                COALESCE((SELECT ts.settlement_type FROM trip_settlements ts
                           WHERE ts.trip_id = t.id AND ts.active = 1 ORDER BY ts.id DESC LIMIT 1), '') AS settlement_type,
                COALESCE((SELECT ts.amount FROM trip_settlements ts
                           WHERE ts.trip_id = t.id AND ts.active = 1 ORDER BY ts.id DESC LIMIT 1), 0) AS settled_amount
         ${baseFrom} ${whereSql}
         ORDER BY ${orderBy(sort, ["t.date", "t.id"])} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count ${baseFrom} ${whereSql}`, ...params),
      all(
        env,
        `SELECT t.approval_status AS status, COUNT(*) AS count
         ${baseFrom} ${baseWhereSql}
         GROUP BY t.approval_status`,
        ...baseParams
      ),
    ]);
    const counts = {};
    let allCount = 0;
    for (const row of statusRows) {
      const key = String(row.status || "");
      const value = Number(row.count || 0);
      counts[key] = value;
      allCount += value;
    }
    counts[""] = allCount;
    const mappedItems = items.map((trip) => {
      const supply = Number(trip.supply_amount || 0);
      const received = Number(trip.received_amount || 0);
      return {
        ...trip,
        received_amount: money(received),
        remaining_supply: money(Math.max(0, supply - received)),
        is_settled: Boolean(trip.settlement_type) || Number(trip.settled_amount || 0) > 0,
      };
    });
    return ok({ items: mappedItems, total: countRow?.count || 0, limit, offset, counts });
  });

  // Lightweight search endpoint used by instant trip pickers (expenses, damages...).
  // Registered before /api/trips/:id so "lookup" is never treated as an id.
  router.get("/api/trips/lookup", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      const search = tripSearchFilter(q, "t");
      where.push(search.sql);
      params.push(...search.params);
    }
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const sortOrder = orderBy(url.searchParams.get("sort"), ["t.date", "t.id"]);
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const items = await all(
      env,
      `SELECT t.id, t.trip_no, t.date, t.from_place, t.to_place, t.amount, t.client_type,
              t.approval_status, t.supply_status, t.trip_status,
              d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
         LEFT JOIN customers c ON c.id = t.customer_id
         ${whereSql}
        ORDER BY ${sortOrder} LIMIT ?`,
      ...params,
      limit
    );
    return ok({ items });
  });

  router.get("/api/trips/:id", async ({ request, env, params }) => {
    await requireUser(env, request);
    return ok(await tripDetail(env, params.id));
  });

  router.get("/api/trips/:id/approval-preview", async ({ request, env, params, url }) => {
    const { user } = await requirePermission(env, request, "tripApprove");
    const current = await getTrip(env, params.id);
    const overrides = {};
    for (const key of ["amount", "expenses", "commission_amount", "agent_name", "incentive_type", "payment_method", "driver_id", "truck_id", "customer_id", "from_place", "to_place", "notes"]) {
      const value = url.searchParams.get(key);
      if (value !== null) overrides[key] = value;
    }
    const calc = await calculateTrip(env, { ...toInput(current), ...overrides }, true, { preview: true, user });
    const snapshot = parseSnapshot(calc.approval_snapshot);
    return ok({
      trip: current,
      preview: snapshot,
      suggested: {
        amount: calc.amount,
        expenses: calc.expenses,
        commission_amount: calc.commission_amount,
        agent_name: calc.agent_name,
        incentive_type: calc.incentive_type,
        trip_category: calc.trip_category,
        client_type: calc.client_type,
        from_place: calc.from_place,
        to_place: calc.to_place,
        places_pending: calc.places_pending,
        incentive_value: calc.incentive_value,
        supervisor_incentive: calc.supervisor_incentive,
        manager_incentive: calc.manager_incentive,
        net_amount: calc.net_amount,
      },
    });
  });

  router.post("/api/trips", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user, permissions } = await requirePermission(env, request, "tripAdd");
    const body = await readJson(request);
    const canApprove = can(permissions, "tripApprove");
    const willApprove = canApprove && parseBool(body.auto_approve);
    const id = await nextId(env, "trips");
    const tripNo = body.trip_no ? Number(body.trip_no) : await nextTripNo(env);
    const date = dateStr(body.date, "التاريخ");
    assertNotFuture(date);
    const driverId = integerValue(body.driver_id, "السائق", { required: true, min: 1 });
    const truckId = integerValue(body.truck_id, "الشاحنة", { required: true, min: 1 });
    const customerId = integerValue(body.customer_id, "العميل", { required: true, min: 1 });
    const amount = numberValue(body.amount, "مبلغ الرحلة", { required: true, min: 0 });
    const expenses = numberValue(body.expenses ?? 0, "المصروفات", { min: 0 });
    const commission = numberValue(body.commission_amount ?? body.commission ?? 0, "عمولة المكتب", { min: 0 });
    const from = str(body.from_place, "من", { required: true, max: 200 });
    const to = str(body.to_place, "إلى", { required: true, max: 200 });
    if (expenses > amount) throw new HttpError(400, "المصروفات أكبر من مبلغ الرحلة.", "validation");

    const calc = await calculateTrip(
      env,
      {
        date,
        driver_id: driverId,
        truck_id: truckId,
        customer_id: customerId,
        from_place: from,
        to_place: to,
        amount,
        expenses,
        commission_amount: commission,
        agent_name: body.agent_name,
        incentive_type: body.incentive_type,
        payment_method: body.payment_method,
        driver_received: body.driver_received,
        trip_status: body.trip_status,
        notes: body.notes,
      },
      willApprove,
      { user }
    );

    await run(
      env,
      `INSERT INTO trips (
        id, trip_no, date, year, driver_id, truck_id, customer_id, from_place, to_place,
        client_type, amount, net_amount, supply_amount, expenses, incentive_type,
        incentive_rate, incentive_value, manager_incentive, supervisor_incentive,
        trip_status, approval_status, supply_status, incentive_status, close_status,
        payment_method, driver_received, fixed_rate, fixed_manager_rate,
        fixed_supervisor_rate, fixed_client_type, notes, created_by, created_at,
        approval_date, approved_by, trip_category, commission_amount, agent_name,
        from_place_kind, to_place_kind, places_pending, approval_snapshot
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, tripNo, calc.date, calc.year, calc.driver_id, calc.truck_id, calc.customer_id,
      calc.from_place, calc.to_place, calc.client_type, calc.amount, calc.net_amount,
      calc.supply_amount, calc.expenses, calc.incentive_type, calc.incentive_rate,
      calc.incentive_value, calc.manager_incentive, calc.supervisor_incentive,
      calc.trip_status, calc.approval_status, calc.supply_status, calc.incentive_status,
      calc.close_status, calc.payment_method, calc.driver_received, calc.fixed_rate,
      calc.fixed_manager_rate, calc.fixed_supervisor_rate, calc.fixed_client_type,
      calc.notes, user.name, nowIso(), willApprove ? nowIso() : "", willApprove ? user.name : "",
      calc.trip_category, calc.commission_amount, calc.agent_name,
      calc.from_place_kind, calc.to_place_kind, calc.places_pending, calc.approval_snapshot
    );
    await audit(env, user, "رحلة", willApprove ? "إضافة رحلة واعتمادها" : "إضافة رحلة", String(id), `#${tripNo} ${from} → ${to}`);
    return ok({ trip: await getTrip(env, id) }, 201);
  });

  router.patch("/api/trips/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user, permissions } = await requirePermission(env, request, "tripEdit");
    const current = await getTrip(env, params.id);
    const body = await readJson(request);
    const merged = mergedInput(current, body);
    assertNotFuture(merged.date);
    const canApprove = can(permissions, "tripApprove") || current.approval_status === "معتمد";
    const commissionChanged = body.commission_amount !== undefined && money(body.commission_amount) !== money(current.commission_amount);
    if (commissionChanged && current.approval_status === "معتمد" && !can(permissions, "commissionEdit")) {
      throw new HttpError(403, "تعديل عمولة المكتب بعد الاعتماد يحتاج صلاحية خاصة.", "forbidden");
    }
    const calc = await calculateTrip(env, merged, canApprove, { user });
    const supplyStatus = current.receipt_no || current.order_no ? current.supply_status : calc.supply_status;
    const incentiveStatus = current.voucher_no ? current.incentive_status : calc.incentive_status;
    const wasPaid = Boolean(current.voucher_no) && current.incentive_status === "تم الصرف";
    await run(
      env,
      `UPDATE trips SET date = ?, year = ?, driver_id = ?, truck_id = ?, customer_id = ?,
        from_place = ?, to_place = ?, client_type = ?, amount = ?, net_amount = ?,
        supply_amount = ?, expenses = ?, commission_amount = ?, agent_name = ?,
        incentive_type = ?, incentive_rate = ?,
        incentive_value = ?, manager_incentive = ?, supervisor_incentive = ?,
        trip_status = ?, approval_status = ?, supply_status = ?, incentive_status = ?,
        payment_method = ?, driver_received = ?, fixed_rate = ?, fixed_manager_rate = ?,
        fixed_supervisor_rate = ?, fixed_client_type = ?, trip_category = ?,
        from_place_kind = ?, to_place_kind = ?, places_pending = ?, approval_snapshot = ?,
        notes = ?, updated_at = ?
       WHERE id = ?`,
      calc.date, calc.year, calc.driver_id, calc.truck_id, calc.customer_id,
      calc.from_place, calc.to_place, calc.client_type, calc.amount, calc.net_amount,
      calc.supply_amount, calc.expenses, calc.commission_amount, calc.agent_name,
      calc.incentive_type, calc.incentive_rate,
      calc.incentive_value, calc.manager_incentive, calc.supervisor_incentive,
      calc.trip_status, current.approval_status === "معتمد" ? "معتمد" : calc.approval_status,
      supplyStatus, incentiveStatus, calc.payment_method, calc.driver_received,
      calc.fixed_rate, calc.fixed_manager_rate, calc.fixed_supervisor_rate,
      calc.fixed_client_type, calc.trip_category, calc.from_place_kind, calc.to_place_kind,
      calc.places_pending, calc.approval_snapshot, calc.notes, nowIso(), current.id
    );
    if (wasPaid && money(calc.incentive_value) !== money(current.incentive_value)) {
      await createIncentiveDiff(env, {
        trip: current,
        oldValue: current.incentive_value,
        newValue: calc.incentive_value,
        voucherNo: current.voucher_no,
        diffType: "فرق حافز بعد الصرف",
        notes: "تعديل بيانات الرحلة بعد صرف الحافز",
      });
    }
    await audit(env, user, "رحلة", "تعديل رحلة", String(current.id), `#${current.trip_no}`);
    return ok({ trip: await getTrip(env, current.id) });
  });

  router.post("/api/trips/:id/commission", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "commissionEdit");
    const current = await getTrip(env, params.id);
    const body = await readJson(request);
    const commission = numberValue(body.commission_amount ?? body.commission ?? 0, "عمولة المكتب", { min: 0 });
    const agentName = str(body.agent_name, "اسم المكتب / الوسيط", { max: 200 });
    const merged = {
      ...toInput(current),
      commission_amount: commission,
      agent_name: agentName,
    };
    const approved = current.approval_status === "معتمد";
    const calc = await calculateTrip(env, merged, approved, { user });
    await run(
      env,
      `UPDATE trips SET commission_amount = ?, agent_name = ?, net_amount = ?,
        incentive_rate = ?, incentive_value = ?, manager_incentive = ?, supervisor_incentive = ?,
        approval_snapshot = ?, updated_at = ? WHERE id = ?`,
      commission, agentName, calc.net_amount, calc.incentive_rate, calc.incentive_value,
      calc.manager_incentive, calc.supervisor_incentive, calc.approval_snapshot,
      nowIso(), current.id
    );
    if (approved && current.voucher_no && current.incentive_status === "تم الصرف" &&
        money(calc.incentive_value) !== money(current.incentive_value)) {
      await createIncentiveDiff(env, {
        trip: current,
        oldValue: current.incentive_value,
        newValue: calc.incentive_value,
        voucherNo: current.voucher_no,
        diffType: "فرق عمولة مكتب بعد الصرف",
        notes: `عمولة ${commission}${agentName ? ` — ${agentName}` : ""}`,
      });
    }
    await run(
      env,
      `INSERT INTO approval_log (trip_id, trip_no, action, incentive, expenses, notes, date, by_user)
       VALUES (?, ?, 'تعديل عمولة', ?, ?, ?, ?, ?)`,
      current.id, current.trip_no, calc.incentive_value, calc.expenses,
      `عمولة المكتب: ${commission}${agentName ? ` — ${agentName}` : ""}`,
      nowIso().slice(0, 10), user.name
    );
    await audit(env, user, "رحلة", "تعديل عمولة المكتب", String(current.id), `#${current.trip_no} — ${commission}`);
    return ok({ trip: await getTrip(env, current.id) });
  });

  router.post("/api/trips/:id/approve", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripApprove");
    const current = await getTrip(env, params.id);
    if (current.trip_status === "ملغاة") throw new HttpError(400, "لا يمكن اعتماد رحلة ملغاة.", "validation");
    if (current.approval_status === "معتمد") return ok({ trip: current });
    const body = await readJson(request).catch(() => ({}));
    const trip = await approveTrip(env, user, current, body);
    await audit(env, user, "رحلة", "اعتماد رحلة", String(current.id), `#${current.trip_no}`);
    return ok({ trip });
  });

  router.post("/api/trips/:id/unapprove", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripApprove");
    const current = await getTrip(env, params.id);
    if (current.order_no || current.receipt_no || current.voucher_no) {
      throw new HttpError(409, "لا يمكن إلغاء اعتماد رحلة مرتبطة بمستندات.", "linked");
    }
    await run(
      env,
      `UPDATE trips SET approval_status = 'بانتظار الاعتماد', approval_date = '', approved_by = '',
        incentive_value = 0, manager_incentive = 0, supervisor_incentive = 0,
        incentive_status = 'بانتظار الاعتماد', net_amount = amount - expenses - commission_amount, updated_at = ?
       WHERE id = ?`,
      nowIso(), current.id
    );
    await run(
      env,
      `INSERT INTO approval_log (trip_id, trip_no, action, incentive, expenses, notes, date, by_user)
       VALUES (?, ?, 'إلغاء اعتماد', 0, ?, '', ?, ?)`,
      current.id, current.trip_no, current.expenses, nowIso().slice(0, 10), user.name
    );
    await audit(env, user, "رحلة", "إلغاء اعتماد", String(current.id), `#${current.trip_no}`);
    return ok({ trip: await getTrip(env, current.id) });
  });

  router.post("/api/trips/:id/cancel", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripCancel");
    const current = await getTrip(env, params.id);
    const body = await readJson(request);
    const reason = str(body.reason, "سبب الإلغاء", { max: 500 });
    await run(
      env,
      `UPDATE trips SET previous_status = trip_status, trip_status = 'ملغاة',
        cancel_reason = ?, cancel_date = ?, canceled_by = ?, approval_status = 'ملغي',
        supply_status = 'ملغاة', incentive_status = 'ملغاة', updated_at = ? WHERE id = ?`,
      reason, nowIso().slice(0, 10), user.name, nowIso(), current.id
    );
    await audit(env, user, "رحلة", "إلغاء رحلة", String(current.id), `#${current.trip_no} — ${reason}`);
    return ok({ trip: await getTrip(env, current.id) });
  });

  router.post("/api/trips/:id/close", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripClose");
    await ensureFeatureSchema(env);
    const trip = await getTrip(env, params.id);
    if (trip.trip_status === "ملغاة") {
      throw new HttpError(400, "لا يمكن تسوية رحلة ملغاة.", "validation");
    }
    const existing = await first(
      env,
      "SELECT * FROM trip_settlements WHERE trip_id = ? AND active = 1 ORDER BY id DESC LIMIT 1",
      trip.id
    );
    if (existing) {
      throw new HttpError(409, "الرحلة مغلقة بتسوية نشطة بالفعل. أعد فتح الرحلة أولًا لتعديل التسوية.", "linked");
    }
    const receivedRow = await first(
      env,
      "SELECT COALESCE(SUM(received_amount), 0) AS total FROM receipt_trips WHERE trip_id = ?",
      trip.id
    );
    const supply = money(trip.supply_amount || 0);
    const received = money(receivedRow?.total || 0);
    const remaining = money(Math.max(0, supply - received));
    if (remaining <= 0.009) {
      throw new HttpError(400, "لا يوجد متبقٍ على الرحلة يستوجب التسوية (التوريد مكتمل أو الرحلة غير مطلوبة).", "validation");
    }
    const body = await readJson(request);
    const rawType = String(body.settlement_type ?? body.type ?? "").trim();
    const typeAliases = {
      internal_expense: "internal_expense",
      internal: "internal_expense",
      customer_expense: "customer_expense",
      customer: "customer_expense",
      customer_billable: "customer_expense",
      customer_billable_expense: "customer_expense",
      discount: "discount",
      settlement: "discount",
    };
    const settlementType = typeAliases[rawType];
    if (!settlementType) {
      throw new HttpError(400, "نوع التسوية غير صالح. اختر: مصروف داخلي، مصروف محمّل على العميل، أو خصم/تسوية.", "validation");
    }
    const requestedAmount = body.amount !== undefined && body.amount !== null && body.amount !== ""
      ? numberValue(body.amount, "مبلغ التسوية", { min: 0 })
      : remaining;
    if (Math.abs(requestedAmount - remaining) > 0.009) {
      throw new HttpError(
        400,
        `يجب أن تغطي التسوية كامل المتبقي على الرحلة (${remaining.toLocaleString("en-US")}).`,
        "validation"
      );
    }
    const amount = remaining;
    const defaultCategory = settlementType === "customer_expense"
      ? "تسوية عجز توريد — محمّل على العميل"
      : settlementType === "internal_expense"
        ? "تسوية عجز توريد — مصروف داخلي"
        : "خصم / مسامحة على عجز توريد";
    const category = str(body.category, "تصنيف التسوية", { max: 100 }) || defaultCategory;
    const reason = str(body.reason, "سبب التسوية", { max: 500 });
    const notes = str(body.notes, "ملاحظات التسوية", { max: 1000 });
    const closedAt = nowIso();
    const closeDate = closedAt.slice(0, 10);
    const settlementId = await nextId(env, "trip_settlements");
    let expenseId = null;

    if (settlementType !== "discount") {
      expenseId = await nextId(env, "expenses");
      const deductFromCustomer = settlementType === "customer_expense" ? 1 : 0;
      const reference = `TRIP-SETTLE-${trip.id}-${settlementId}`;
      const expenseNotes = [
        `تسوية آلية للرحلة #${trip.trip_no}`,
        reason || category,
        notes,
      ].filter(Boolean).join(" — ");
      await run(
        env,
        `INSERT INTO expenses (id, trip_id, category, payment_method, affects_incentive,
          amount, truck_id, reference, date, deduct_from_customer, driver_id, scope,
          borne_by, reimbursement_status, reimbursed_amount, reimbursed_date,
          customer_collected, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'تسوية رحلة', ?, ?, 0, '', 0, ?, ?, ?)`,
        expenseId,
        trip.id,
        category,
        trip.payment_method || "",
        amount,
        trip.truck_id || null,
        reference,
        closeDate,
        deductFromCustomer,
        trip.driver_id || null,
        deductFromCustomer ? "العميل" : "الشركة",
        deductFromCustomer ? "غير محصل" : "معتمد",
        expenseNotes,
        user.name,
        closedAt
      );
    }

    await run(
      env,
      `INSERT INTO trip_settlements (id, trip_id, settlement_type, amount, category, reason, notes,
        active, expense_id, closed_by, closed_at, reverted_by, reverted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, '', '')`,
      settlementId,
      trip.id,
      settlementType,
      amount,
      category,
      reason,
      notes,
      expenseId,
      user.name,
      closedAt
    );
    await run(
      env,
      `UPDATE trips SET close_status = 'مقفلة', close_date = ?, closed_by = ?, updated_at = ? WHERE id = ?`,
      closeDate,
      user.name,
      nowIso(),
      trip.id
    );
    await audit(
      env,
      user,
      "رحلة",
      "إقفال رحلة بتسوية",
      String(trip.id),
      `#${trip.trip_no} — ${settlementType} — ${amount}`
    );
    return ok(await tripDetail(env, trip.id));
  });

  router.post("/api/trips/:id/reopen", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripReopen");
    await ensureFeatureSchema(env);
    const trip = await getTrip(env, params.id);
    const active = await first(
      env,
      "SELECT * FROM trip_settlements WHERE trip_id = ? AND active = 1 ORDER BY id DESC LIMIT 1",
      trip.id
    );
    if (!active) {
      if (String(trip.closed_by || "") === "النظام") {
        throw new HttpError(
          409,
          "الرحلة مكتملة التوريد ومقفلة تلقائيًا. احذف سند الاستلام لإعادة فتحها.",
          "linked"
        );
      }
      throw new HttpError(400, "الرحلة غير مغلقة بتسوية نشطة.", "validation");
    }
    const now = nowIso();
    await run(
      env,
      "UPDATE trip_settlements SET active = 0, reverted_by = ?, reverted_at = ? WHERE id = ?",
      user.name,
      now,
      active.id
    );
    if (active.expense_id) {
      await run(
        env,
        "DELETE FROM expenses WHERE id = ? AND reference LIKE 'TRIP-SETTLE-%'",
        active.expense_id
      );
    }
    const receivedRow = await first(
      env,
      "SELECT COALESCE(SUM(received_amount), 0) AS total FROM receipt_trips WHERE trip_id = ?",
      trip.id
    );
    const supply = Number(trip.supply_amount || 0);
    const received = Number(receivedRow?.total || 0);
    const stillComplete = supply > 0 && received + 0.009 >= supply;
    if (stillComplete) {
      await run(
        env,
        `UPDATE trips SET close_status = 'مقفلة', close_date = ?, closed_by = 'النظام',
          updated_at = ? WHERE id = ?`,
        trip.close_date || now.slice(0, 10),
        now,
        trip.id
      );
    } else {
      await run(
        env,
        `UPDATE trips SET close_status = '', close_date = '', closed_by = '', updated_at = ? WHERE id = ?`,
        now,
        trip.id
      );
    }
    await audit(env, user, "رحلة", "إعادة فتح رحلة", String(trip.id), `#${trip.trip_no}`);
    return ok(await tripDetail(env, trip.id));
  });

  router.post("/api/trips/bulk/approve", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripApprove");
    const body = await readJson(request);
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number).filter(Boolean))] : [];
    if (!ids.length) throw new HttpError(400, "اختر رحلة واحدة على الأقل.", "validation");
    const approved = [];
    const skipped = [];
    for (const id of ids) {
      const current = await getTrip(env, id);
      if (current.trip_status === "ملغاة" || current.approval_status === "معتمد") {
        skipped.push({ id, trip_no: current.trip_no, reason: current.approval_status === "معتمد" ? "معتمدة" : "ملغاة" });
        continue;
      }
      await approveTrip(env, user, current, {});
      approved.push(current.trip_no);
    }
    await audit(env, user, "رحلة", "اعتماد جماعي", "trips", `${approved.length} رحلة`);
    return ok({ approved, skipped, count: approved.length });
  });

  router.post("/api/trips/bulk/delete", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripDelete");
    const body = await readJson(request);
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number).filter(Boolean))] : [];
    if (!ids.length) throw new HttpError(400, "اختر رحلة واحدة على الأقل.", "validation");
    const deleted = [];
    const skipped = [];
    for (const id of ids) {
      const trip = await getTrip(env, id);
      try {
        await ensureDeletable(env, trip);
        await run(env, "DELETE FROM approval_log WHERE trip_id = ?", id);
        await run(env, "DELETE FROM trips WHERE id = ?", id);
        deleted.push(trip.trip_no);
      } catch (error) {
        skipped.push({ id, trip_no: trip.trip_no, reason: error.message });
      }
    }
    await audit(env, user, "رحلة", "حذف جماعي", "trips", `${deleted.length} رحلة`);
    return ok({ deleted, skipped, count: deleted.length });
  });

  router.delete("/api/trips/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripDelete");
    const current = await getTrip(env, params.id);
    await ensureDeletable(env, current);
    await run(env, "DELETE FROM approval_log WHERE trip_id = ?", current.id);
    await run(env, "DELETE FROM trips WHERE id = ?", current.id);
    await audit(env, user, "رحلة", "حذف رحلة", String(current.id), `#${current.trip_no}`);
    return ok({ deleted: true });
  });
}
