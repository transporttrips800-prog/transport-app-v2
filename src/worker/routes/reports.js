import { ok } from "../lib/http.js";
import { all, first } from "../lib/db.js";
import { requireUser } from "../lib/auth.js";

function range(url) {
  const from = url.searchParams.get("from") || "0000-01-01";
  const to = url.searchParams.get("to") || "9999-12-31";
  return { from, to };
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
        `SELECT date, COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount, COALESCE(SUM(net_amount),0) AS net
           FROM trips WHERE date BETWEEN ? AND ? AND trip_status != 'ملغاة'
          GROUP BY date ORDER BY date`,
        from, to
      ),
      all(
        env,
        `SELECT approval_status AS status, COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount
           FROM trips WHERE date BETWEEN ? AND ? GROUP BY approval_status ORDER BY count DESC`,
        from, to
      ),
    ]);
    return ok({ from, to, trips, orders, receipts, vouchers, by_day: byDay, by_status: byStatus });
  });

  router.get("/api/reports/drivers", async ({ request, env, url }) => {
    await requireUser(env, request);
    const { from, to } = range(url);
    const items = await all(
      env,
      `SELECT t.driver_id, d.name AS driver_name, COUNT(*) AS trips_count,
              COALESCE(SUM(t.amount),0) AS amount, COALESCE(SUM(t.incentive_value),0) AS incentives,
              COALESCE(SUM(t.net_amount),0) AS net
         FROM trips t LEFT JOIN drivers d ON d.id = t.driver_id
        WHERE t.date BETWEEN ? AND ? AND t.trip_status != 'ملغاة'
        GROUP BY t.driver_id, d.name ORDER BY amount DESC`,
      from, to
    );
    return ok({ items });
  });
}
