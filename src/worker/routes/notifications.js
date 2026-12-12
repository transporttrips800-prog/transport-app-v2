import { ok } from "../lib/http.js";
import { permissionsFor, requireUser } from "../lib/auth.js";
import { buildNotifications } from "../lib/notifications.js";

export default function notificationsRoutes(router) {
  router.get("/api/notifications", async ({ request, env }) => {
    const user = await requireUser(env, request);
    const permissions = await permissionsFor(env, user);
    return ok(await buildNotifications(env, user, permissions));
  });
}
