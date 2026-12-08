import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, run, nextId, nextTripNo, nowIso } from "../lib/db.js";
import { can, requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { calculateTrip } from "../lib/trips.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";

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
    incentive_type: trip.incentive_type,
    payment_method: trip.payment_method,
    driver_received: trip.driver_received,
    trip_status: trip.trip_status,
    notes: trip.notes,
  };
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

export default function tripsRoutes(router) {
  router.get("/api/trips", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push(`(
        CAST(t.trip_no AS TEXT) LIKE ? OR t.from_place LIKE ? OR t.to_place LIKE ? OR
        d.name LIKE ? OR tr.plate LIKE ? OR c.name LIKE ?
      )`);
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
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
    const status = url.searchParams.get("status");
    if (status) {
      where.push("t.approval_status = ?");
      params.push(status);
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
    const orderNo = url.searchParams.get("order_no");
    if (orderNo) {
      where.push("t.order_no = ?");
      params.push(orderNo);
    }
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const baseFrom = `FROM trips t
      LEFT JOIN drivers d ON d.id = t.driver_id
      LEFT JOIN trucks tr ON tr.id = t.truck_id
      LEFT JOIN customers c ON c.id = t.customer_id`;
    const [items, countRow] = await Promise.all([
      all(
        env,
        `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name
         ${baseFrom} ${whereSql}
         ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count ${baseFrom} ${whereSql}`, ...params),
    ]);
    return ok({ items, total: countRow?.count || 0, limit, offset });
  });

  router.get("/api/trips/:id", async ({ request, env, params }) => {
    await requireUser(env, request);
    const trip = await getTrip(env, params.id);
    const expenses = await all(env, "SELECT * FROM expenses WHERE trip_id = ? ORDER BY date, id", trip.id);
    return ok({ trip, expenses });
  });

  router.post("/api/trips", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user, permissions } = await requirePermission(env, request, "tripAdd");
    const body = await readJson(request);
    const canApprove = can(permissions, "tripApprove");
    const id = await nextId(env, "trips");
    const tripNo = body.trip_no ? Number(body.trip_no) : await nextTripNo(env);
    const date = dateStr(body.date, "التاريخ");
    const driverId = integerValue(body.driver_id, "السائق", { required: true, min: 1 });
    const truckId = integerValue(body.truck_id, "الشاحنة", { required: true, min: 1 });
    const amount = numberValue(body.amount, "مبلغ الرحلة", { required: true, min: 0 });
    const expenses = numberValue(body.expenses, "المصروفات", { min: 0 });
    const from = str(body.from_place, "من", { required: true, max: 200 });
    const to = str(body.to_place, "إلى", { required: true, max: 200 });
    if (expenses > amount) throw new HttpError(400, "المصروفات أكبر من مبلغ الرحلة.", "validation");

    const calc = await calculateTrip(
      env,
      {
        date,
        driver_id: driverId,
        truck_id: truckId,
        customer_id: body.customer_id || null,
        from_place: from,
        to_place: to,
        amount,
        expenses,
        incentive_type: body.incentive_type,
        payment_method: body.payment_method,
        driver_received: body.driver_received,
        trip_status: body.trip_status,
        notes: body.notes,
      },
      canApprove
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
        approval_date, approved_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, tripNo, calc.date, calc.year, calc.driver_id, calc.truck_id, calc.customer_id,
      calc.from_place, calc.to_place, calc.client_type, calc.amount, calc.net_amount,
      calc.supply_amount, calc.expenses, calc.incentive_type, calc.incentive_rate,
      calc.incentive_value, calc.manager_incentive, calc.supervisor_incentive,
      calc.trip_status, calc.approval_status, calc.supply_status, calc.incentive_status,
      calc.close_status, calc.payment_method, calc.driver_received, calc.fixed_rate,
      calc.fixed_manager_rate, calc.fixed_supervisor_rate, calc.fixed_client_type,
      calc.notes, user.name, nowIso(), canApprove ? nowIso() : "", canApprove ? user.name : ""
    );
    await audit(env, user, "رحلة", "إضافة رحلة", String(id), `#${tripNo} ${from} → ${to}`);
    return ok({ trip: await getTrip(env, id) }, 201);
  });

  router.patch("/api/trips/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user, permissions } = await requirePermission(env, request, "tripEdit");
    const current = await getTrip(env, params.id);
    const body = await readJson(request);
    const merged = { ...toInput(current), ...body };
    const canApprove = can(permissions, "tripApprove");
    const calc = await calculateTrip(env, merged, canApprove || current.approval_status === "معتمد");
    await run(
      env,
      `UPDATE trips SET date = ?, year = ?, driver_id = ?, truck_id = ?, customer_id = ?,
        from_place = ?, to_place = ?, client_type = ?, amount = ?, net_amount = ?,
        supply_amount = ?, expenses = ?, incentive_type = ?, incentive_rate = ?,
        incentive_value = ?, manager_incentive = ?, supervisor_incentive = ?,
        trip_status = ?, approval_status = ?, supply_status = ?, incentive_status = ?,
        payment_method = ?, driver_received = ?, fixed_rate = ?, fixed_manager_rate = ?,
        fixed_supervisor_rate = ?, fixed_client_type = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      calc.date, calc.year, calc.driver_id, calc.truck_id, calc.customer_id,
      calc.from_place, calc.to_place, calc.client_type, calc.amount, calc.net_amount,
      calc.supply_amount, calc.expenses, calc.incentive_type, calc.incentive_rate,
      calc.incentive_value, calc.manager_incentive, calc.supervisor_incentive,
      calc.trip_status, current.approval_status === "معتمد" ? "معتمد" : calc.approval_status,
      calc.supply_status, calc.incentive_status, calc.payment_method, calc.driver_received,
      calc.fixed_rate, calc.fixed_manager_rate, calc.fixed_supervisor_rate,
      calc.fixed_client_type, calc.notes, nowIso(), current.id
    );
    await audit(env, user, "رحلة", "تعديل رحلة", String(current.id), `#${current.trip_no}`);
    return ok({ trip: await getTrip(env, current.id) });
  });

  router.post("/api/trips/:id/approve", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripApprove");
    const current = await getTrip(env, params.id);
    if (current.approval_status === "معتمد") return ok({ trip: current });
    const calc = await calculateTrip(env, toInput(current), true);
    await run(
      env,
      `UPDATE trips SET approval_status = 'معتمد', approval_date = ?, approved_by = ?,
        incentive_type = ?, incentive_rate = ?, incentive_value = ?, manager_incentive = ?,
        supervisor_incentive = ?, net_amount = ?, incentive_status = ?, fixed_rate = ?,
        fixed_manager_rate = ?, fixed_supervisor_rate = ?, fixed_client_type = ?, updated_at = ?
       WHERE id = ?`,
      nowIso(), user.name, calc.incentive_type, calc.incentive_rate, calc.incentive_value,
      calc.manager_incentive, calc.supervisor_incentive, calc.net_amount,
      calc.incentive_status, calc.fixed_rate, calc.fixed_manager_rate,
      calc.fixed_supervisor_rate, calc.fixed_client_type, nowIso(), current.id
    );
    await audit(env, user, "رحلة", "اعتماد رحلة", String(current.id), `#${current.trip_no}`);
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
}
