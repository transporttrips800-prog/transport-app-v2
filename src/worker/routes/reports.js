import { ok } from "../lib/http.js";
import { all, first } from "../lib/db.js";
import { requireUser } from "../lib/auth.js";
import { tripSearchFilter } from "../lib/trip-search.js";
import { orderBy } from "../lib/sort.js";
import { parseStatuses } from "../lib/status.js";

function range(url) {
  const from = url.searchParams.get("from") || "0000-01-01";
  const to = url.searchParams.get("to") || "9999-12-31";
  return { from, to };
}

function dayDiff(from, to = new Date().toISOString().slice(0, 10)) {
  const a = new Date(`${String(from || "").slice(0, 10)}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

function bucket(days) {
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  if (days <= 90) return "61-90";
  return "91+";
}

function previousRange(from, to) {
  if (!from || !to || from.startsWith("0000") || to.startsWith("9999")) return null;
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const days = Math.max(1, Math.round((end - start) / 86400000) + 1);
  const prevEnd = new Date(start.getTime() - 86400000);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86400000);
  return { from: prevStart.toISOString().slice(0, 10), to: prevEnd.toISOString().slice(0, 10) };
}

async function summarize(env, from, to) {
  const row = await first(
    env,
    `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount,
            COALESCE(SUM(expenses),0) AS expenses,
            COALESCE(SUM(incentive_value),0) AS incentives,
            COALESCE(SUM(net_amount),0) AS net,
            COALESCE(SUM(supply_amount),0) AS supply
       FROM trips
      WHERE date BETWEEN ? AND ? AND COALESCE(trip_status, '') != 'ملغاة'`,
    from, to
  );
  const receipts = await first(
    env,
    `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount, COALESCE(SUM(office_fee),0) AS office_fee
       FROM receipts WHERE date BETWEEN ? AND ?`,
    from, to
  );
  return {
    ...row,
    receipts_count: receipts?.count || 0,
    received: receipts?.amount || 0,
    office_fee: receipts?.office_fee || 0,
  };
}

export default function reportsRoutes(router) {
  router.get("/api/reports/summary", async ({ request, env, url }) => {
    await requireUser(env, request);
    const { from, to } = range(url);
    const [trips, orders, receipts, vouchers, byDay, byStatus] = await Promise.all([
      first(
        env,
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount,
                COALESCE(SUM(expenses),0) AS expenses,
                COALESCE(SUM(incentive_value),0) AS incentives,
                COALESCE(SUM(net_amount),0) AS net
           FROM trips WHERE date BETWEEN ? AND ? AND trip_status != 'ملغاة'`,
        from, to
      ),
      first(env, `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total FROM orders WHERE date BETWEEN ? AND ?`, from, to),
      first(env, `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM receipts WHERE date BETWEEN ? AND ?`, from, to),
      first(env, `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total FROM vouchers WHERE date BETWEEN ? AND ?`, from, to),
      all(
        env,
        `SELECT date, COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount
           FROM trips WHERE date BETWEEN ? AND ? AND trip_status != 'ملغاة'
          GROUP BY date ORDER BY date`,
        from, to
      ),
      all(
        env,
        `SELECT approval_status AS status, COUNT(*) AS count
           FROM trips WHERE date BETWEEN ? AND ? AND trip_status != 'ملغاة'
          GROUP BY approval_status`,
        from, to
      ),
    ]);
    return ok({ trips, orders, receipts, vouchers, by_day: byDay, by_status: byStatus });
  });

  router.get("/api/reports/drivers", async ({ request, env, url }) => {
    await requireUser(env, request);
    const { from, to } = range(url);
    const rows = await all(
      env,
      `SELECT d.id, d.name, COUNT(t.id) AS trips,
              COALESCE(SUM(t.amount),0) AS amount,
              COALESCE(SUM(t.expenses),0) AS expenses,
              COALESCE(SUM(t.incentive_value),0) AS incentives,
              COALESCE(SUM(t.net_amount),0) AS net
         FROM drivers d
         LEFT JOIN trips t ON t.driver_id = d.id
            AND t.date BETWEEN ? AND ? AND t.trip_status != 'ملغاة'
        GROUP BY d.id, d.name
       HAVING trips > 0
        ORDER BY net DESC`,
      from, to
    );
    return ok({ items: rows });
  });

  router.get("/api/reports/detail", async ({ request, env, url }) => {
    await requireUser(env, request);
    const { from, to } = range(url);
    const where = ["COALESCE(t.trip_status, '') != 'ملغاة'"];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      const search = tripSearchFilter(q, "t");
      where.push(search.sql);
      params.push(...search.params);
    }
    if (url.searchParams.get("from")) {
      where.push("t.date >= ?");
      params.push(url.searchParams.get("from"));
    }
    if (url.searchParams.get("to")) {
      where.push("t.date <= ?");
      params.push(url.searchParams.get("to"));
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
    const clientType = url.searchParams.get("client_type");
    if (clientType) {
      where.push("t.client_type = ?");
      params.push(clientType);
    }
    const supplyStatus = url.searchParams.get("supply_status");
    if (supplyStatus) {
      where.push("t.supply_status = ?");
      params.push(supplyStatus);
    }
    const approvalStatus = url.searchParams.get("approval_status");
    if (approvalStatus) {
      where.push("t.approval_status = ?");
      params.push(approvalStatus);
    }
    const receivingStatuses = parseStatuses(url);
    if (receivingStatuses.length) {
      const receivedSql = "COALESCE((SELECT SUM(rt.received_amount) FROM receipt_trips rt WHERE rt.trip_id = t.id), 0)";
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

    const sortOrder = orderBy(url.searchParams.get("sort"), ["t.date", "t.id"]);
    const rows = await all(
      env,
      `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name,
              (SELECT COALESCE(SUM(rt.received_amount),0) FROM receipt_trips rt WHERE rt.trip_id = t.id) AS received_amount
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
         LEFT JOIN customers c ON c.id = t.customer_id
        WHERE ${where.join(" AND ")}
        ORDER BY ${sortOrder}`,
      ...params
    ).catch(async (error) => {
      console.error("REPORT_QUERY_ERROR", error);
      // Older local databases may not have every optional table/view.
      return all(
        env,
        `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name
           FROM trips t
           LEFT JOIN drivers d ON d.id = t.driver_id
           LEFT JOIN trucks tr ON tr.id = t.truck_id
           LEFT JOIN customers c ON c.id = t.customer_id
          WHERE ${where.join(" AND ")}
          ORDER BY ${sortOrder}`,
        ...params
      );
    });

    const items = rows.map((trip) => {
      const received = Number(trip.received_amount || 0);
      const supply = Number(trip.supply_amount || 0);
      const remaining = Math.max(0, supply - received);
      const mode = received <= 0 ? "لم يتم" : remaining <= 0.009 ? "كلي" : "جزئي";
      return {
        ...trip,
        received_amount: received,
        remaining_supply: remaining,
        supply_mode: mode,
        age_days: dayDiff(trip.date),
      };
    });

    const summary = {
      count: items.length,
      amount: items.reduce((sum, t) => sum + Number(t.amount || 0), 0),
      expenses: items.reduce((sum, t) => sum + Number(t.expenses || 0), 0),
      incentives: items.reduce((sum, t) => sum + Number(t.incentive_value || 0), 0),
      net: items.reduce((sum, t) => sum + Number(t.net_amount || 0), 0),
      supply: items.reduce((sum, t) => sum + Number(t.supply_amount || 0), 0),
      received: items.reduce((sum, t) => sum + Number(t.received_amount || 0), 0),
      remaining: items.reduce((sum, t) => sum + Number(t.remaining_supply || 0), 0),
      pending_approval: items.filter((t) => t.approval_status === "بانتظار الاعتماد").length,
      full_supply: items.filter((t) => t.supply_mode === "كلي").length,
      partial_supply: items.filter((t) => t.supply_mode === "جزئي").length,
      no_supply: items.filter((t) => t.supply_mode === "لم يتم").length,
    };

    const byDriver = new Map();
    const byTruck = new Map();
    const byMonth = new Map();
    const byClient = new Map();
    const byRoute = new Map();
    for (const trip of items) {
      const driverKey = trip.driver_name || "بدون سائق";
      const truckKey = trip.truck_plate || "بدون شاحنة";
      const monthKey = String(trip.date || "").slice(0, 7) || "غير محدد";
      const clientKey = trip.client_type || "غير محدد";
      const routeKey = `${trip.from_place || "—"} ← ${trip.to_place || "—"}`;
      for (const [map, key] of [
        [byDriver, driverKey],
        [byTruck, truckKey],
        [byMonth, monthKey],
        [byClient, clientKey],
        [byRoute, routeKey],
      ]) {
        const row = map.get(key) || {
          name: key, trips: 0, amount: 0, expenses: 0, incentives: 0,
          net: 0, supply: 0, received: 0, remaining: 0,
        };
        row.trips += 1;
        row.amount += Number(trip.amount || 0);
        row.expenses += Number(trip.expenses || 0);
        row.incentives += Number(trip.incentive_value || 0);
        row.net += Number(trip.net_amount || 0);
        row.supply += Number(trip.supply_amount || 0);
        row.received += Number(trip.received_amount || 0);
        row.remaining += Number(trip.remaining_supply || 0);
        map.set(key, row);
      }
    }
    const sortMap = (map) => [...map.values()].sort((a, b) => b.net - a.net);

    const aging = { "0-30": 0, "31-60": 0, "61-90": 0, "91+": 0 };
    for (const trip of items) {
      if (trip.client_type === "خاص بالشركة") continue;
      if (trip.approval_status !== "معتمد") continue;
      if (trip.remaining_supply <= 0) continue;
      aging[bucket(trip.age_days)] += Number(trip.remaining_supply || 0);
    }

    const [orders, receipts, vouchers] = await Promise.all([
      first(env, `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total, COALESCE(SUM(discount),0) AS discount FROM orders WHERE date BETWEEN ? AND ?`, from, to),
      first(env, `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total, COALESCE(SUM(office_fee),0) AS office_fee FROM receipts WHERE date BETWEEN ? AND ?`, from, to),
      first(env, `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total FROM vouchers WHERE date BETWEEN ? AND ?`, from, to),
    ]);

    const prevRange = previousRange(url.searchParams.get("from"), url.searchParams.get("to"));
    const previous = prevRange ? await summarize(env, prevRange.from, prevRange.to) : null;

    return ok({
      range: { from: url.searchParams.get("from") || "", to: url.searchParams.get("to") || "" },
      previous_range: prevRange,
      summary,
      previous,
      rows: items,
      by_driver: sortMap(byDriver),
      by_truck: sortMap(byTruck),
      by_month: [...byMonth.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))),
      by_client: sortMap(byClient),
      by_route: sortMap(byRoute),
      aging,
      collections: {
        orders: orders || {},
        receipts: receipts || {},
        vouchers: vouchers || {},
        received_plus_fees: Number(receipts?.total || 0) + Number(receipts?.office_fee || 0),
      },
    });
  });
}
