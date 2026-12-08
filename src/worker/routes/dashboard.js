import { ok } from "../lib/http.js";
import { all, first } from "../lib/db.js";
import { requireUser } from "../lib/auth.js";

function monthKey() {
  return new Date().toISOString().slice(0, 7);
}

export default function dashboardRoutes(router) {
  router.get("/api/dashboard", async ({ request, env }) => {
    await requireUser(env, request);
    const month = monthKey();
    const [trips, orders, receipts, vouchers, pending, latest, statuses] = await Promise.all([
      first(
        env,
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount,
                COALESCE(SUM(net_amount),0) AS net
           FROM trips WHERE substr(date,1,7) = ?`,
        month
      ),
      first(
        env,
        `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total
           FROM orders WHERE substr(date,1,7) = ?`,
        month
      ),
      first(
        env,
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total
           FROM receipts WHERE substr(date,1,7) = ?`,
        month
      ),
      first(
        env,
        `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total
           FROM vouchers WHERE status = 'بانتظار الصرف'`
      ),
      first(
        env,
        `SELECT COUNT(*) AS count FROM orders WHERE status = 'بانتظار الاستلام'`
      ),
      all(
        env,
        `SELECT t.id, t.trip_no, t.date, t.from_place, t.to_place, t.amount, t.net_amount,
                t.approval_status, t.supply_status, t.incentive_status,
                d.name AS driver_name, tr.plate AS truck_plate
           FROM trips t
           LEFT JOIN drivers d ON d.id = t.driver_id
           LEFT JOIN trucks tr ON tr.id = t.truck_id
          ORDER BY t.date DESC, t.id DESC LIMIT 8`
      ),
      all(
        env,
        `SELECT approval_status AS status, COUNT(*) AS count
           FROM trips GROUP BY approval_status ORDER BY count DESC`
      ),
    ]);

    return ok({
      month,
      trips,
      orders,
      receipts,
      vouchers,
      pending_orders: pending?.count || 0,
      latest_trips: latest,
      trip_statuses: statuses,
    });
  });
}
