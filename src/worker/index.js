import { Router } from "./router.js";
import { HttpError, fail, json } from "./lib/http.js";
import authRoutes from "./routes/auth.js";
import dashboardRoutes from "./routes/dashboard.js";
import refsRoutes from "./routes/refs.js";
import tripsRoutes from "./routes/trips.js";
import ordersRoutes from "./routes/orders.js";
import receiptsRoutes from "./routes/receipts.js";
import vouchersRoutes from "./routes/vouchers.js";
import reportsRoutes from "./routes/reports.js";
import customersRoutes from "./routes/customers.js";
import waRoutes from "./routes/wa.js";
import adminRoutes from "./routes/admin.js";
import adminRefsRoutes from "./routes/admin-refs.js";
import oilRoutes from "./routes/oil.js";
import expensesRoutes from "./routes/expenses.js";
import notificationsRoutes from "./routes/notifications.js";
import announcementsRoutes from "./routes/announcements.js";
import messagesRoutes from "./routes/messages.js";
import placesRoutes from "./routes/places.js";
import incentiveRulesRoutes from "./routes/incentive-rules.js";
import damagesRoutes from "./routes/damages.js";
import reconciliationRoutes from "./routes/reconciliation.js";
import programmerRoutes from "./routes/programmer.js";

const router = new Router();
router.get("/api/health", async () => json({ ok: true, app: "transport-v2", time: new Date().toISOString() }));
authRoutes(router);
dashboardRoutes(router);
refsRoutes(router);
tripsRoutes(router);
ordersRoutes(router);
receiptsRoutes(router);
vouchersRoutes(router);
reportsRoutes(router);
customersRoutes(router);
waRoutes(router);
oilRoutes(router);
expensesRoutes(router);
notificationsRoutes(router);
announcementsRoutes(router);
messagesRoutes(router);
placesRoutes(router);
incentiveRulesRoutes(router);
damagesRoutes(router);
reconciliationRoutes(router);
adminRoutes(router);
adminRefsRoutes(router);
programmerRoutes(router);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await router.handle(request, env, ctx);
      } catch (error) {
        if (error instanceof HttpError) {
          return fail(error.message, error.status, error.code);
        }
        console.error("API_ERROR", error?.stack || error);
        return fail("حدث خطأ غير متوقع. حاول مرة أخرى.", 500, "internal_error");
      }
    }
    if (!env.ASSETS) {
      return fail("ملفات الواجهة غير مرتبطة. راجع إعدادات assets في wrangler.jsonc.", 500, "no_assets");
    }
    return env.ASSETS.fetch(request);
  },
};
