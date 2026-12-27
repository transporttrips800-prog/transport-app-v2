import { ok } from "../lib/http.js";
import { all, first, setting } from "../lib/db.js";
import { permissionsFor, requireUser } from "../lib/auth.js";
import { buildNotifications } from "../lib/notifications.js";

function monthKey() {
  return new Date().toISOString().slice(0, 7);
}

export default function dashboardRoutes(router) {
  router.get("/api/dashboard", async ({ request, env }) => {
    const user = await requireUser(env, request);
    const permissions = await permissionsFor(env, user);
    const can = (permission) => permissions.includes("*") || permissions.includes("admin") || permissions.includes(permission);
    const canTrips = can("tripView") || can("tripAdd") || can("tripEdit") || can("tripApprove") || can("tripDelete");
    const canOrders = can("orderView") || can("orderAdd") || can("orderEdit");
    const canReceipts = can("receiptView") || can("receiptReceive") || can("receiptEdit");
    const canVouchers = can("allowView") || can("allowAdd") || can("allowEdit") || can("allowPay");
    const canReports = can("reportView");
    const canOil = can("oilView") || can("oilAdd") || can("oilEdit");
    const canExpenses = can("expenseView") || can("expenseAdd") || can("expenseUpdate");
    const features = { trips: canTrips, orders: canOrders, receipts: canReceipts, vouchers: canVouchers, reports: canReports, oil: canOil, expenses: canExpenses };
    const month = monthKey();
    const [trips, orders, receipts, vouchers, pending, latest, statuses, notifications] = await Promise.all([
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
        `SELECT COUNT(*) AS count FROM orders WHERE status IN ('بانتظار الاستلام', 'استلام جزئي')`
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
      buildNotifications(env, user, permissions),
    ]);

    const announcement = {
      text: await setting(env, "اعلان_نص", ""),
      enabled: (await setting(env, "اعلان_مفعل", "0")) === "1",
      speed: Number(await setting(env, "اعلان_سرعة", "28")) || 28,
      color: await setting(env, "اعلان_لون", "#0f766e"),
    };

    return ok({
      month,
      features,
      trips: canTrips ? trips : null,
      orders: canOrders ? orders : null,
      receipts: canReceipts ? receipts : null,
      vouchers: canVouchers ? vouchers : null,
      pending_orders: canOrders ? (pending?.count || 0) : 0,
      latest_trips: canTrips ? latest : [],
      trip_statuses: canTrips ? statuses : [],
      notifications,
      announcement,
    });
  });
}
