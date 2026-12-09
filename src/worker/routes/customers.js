import { ok } from "../lib/http.js";
import { all } from "../lib/db.js";
import { requireUser } from "../lib/auth.js";
import { buildStatement } from "../lib/statements.js";

export default function customersRoutes(router) {
  router.get("/api/customers", async ({ request, env }) => {
    await requireUser(env, request);
    const items = await all(
      env,
      `SELECT c.*,
              (SELECT COUNT(*) FROM trips t
                WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة') AS trips_count,
              (SELECT COALESCE(SUM(t.supply_amount), 0) FROM trips t
                WHERE t.customer_id = c.id AND COALESCE(t.trip_status, '') != 'ملغاة') AS total_supply
         FROM customers c
        ORDER BY c.name`
    );
    return ok({ items, customers: items });
  });

  router.get("/api/customers/:id/statement", async ({ request, env, params, url }) => {
    await requireUser(env, request);
    const statement = await buildStatement(
      env,
      params.id,
      url.searchParams.get("from") || "",
      url.searchParams.get("to") || ""
    );
    return ok(statement);
  });
}
