import { ok } from "../lib/http.js";
import { all, first } from "../lib/db.js";
import { requireUser } from "../lib/auth.js";

export default function refsRoutes(router) {
  router.get("/api/refs", async ({ request, env }) => {
    await requireUser(env, request);
    const [drivers, trucks, customers, roots, accountants, incTypes, settings] = await Promise.all([
      all(env, "SELECT * FROM drivers ORDER BY name"),
      all(env, "SELECT * FROM trucks ORDER BY plate"),
      all(env, "SELECT * FROM customers ORDER BY name"),
      all(env, "SELECT * FROM customer_roots ORDER BY name"),
      all(env, "SELECT * FROM accountants ORDER BY name"),
      all(env, "SELECT * FROM inc_types WHERE active = 1 ORDER BY sort_order, name"),
      all(env, "SELECT key, value FROM settings ORDER BY key"),
    ]);
    const settingMap = {};
    for (const row of settings) settingMap[row.key] = row.value;
    return ok({
      drivers,
      trucks,
      customers,
      roots,
      accountants,
      inc_types: incTypes,
      settings: settingMap,
    });
  });

  router.get("/api/refs/settings", async ({ request, env }) => {
    await requireUser(env, request);
    const rows = await all(env, "SELECT key, value FROM settings ORDER BY key");
    return ok({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  });

  router.get("/api/refs/drivers", async ({ request, env }) => {
    await requireUser(env, request);
    return ok({ drivers: await all(env, "SELECT * FROM drivers ORDER BY name") });
  });

  router.get("/api/refs/trucks", async ({ request, env }) => {
    await requireUser(env, request);
    return ok({ trucks: await all(env, "SELECT * FROM trucks ORDER BY plate") });
  });

  router.get("/api/refs/customers", async ({ request, env }) => {
    await requireUser(env, request);
    return ok({ customers: await all(env, "SELECT * FROM customers ORDER BY name") });
  });
}
