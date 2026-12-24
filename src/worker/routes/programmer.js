import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, first, nowIso } from "../lib/db.js";
import { isProgrammer, requireUser, verifyPassword } from "../lib/auth.js";
import { audit } from "../lib/audit.js";

// Operational tables removed by a database reset. Child tables are listed
// before their parents so foreign keys (where enabled) are respected.
const RESET_TABLES = [
  "order_trips",
  "receipt_trips",
  "voucher_trips",
  "voucher_adjustments",
  "damage_installments",
  "approval_log",
  "incentive_diffs",
  "oil",
  "odometer",
  "assignments",
  "expenses",
  "damage_claims",
  "audit_notes",
  "audit_settlements",
  "settlement_vouchers",
  "orders",
  "receipts",
  "vouchers",
  "trips",
  "customers",
  "drivers",
  "trucks",
  "counters",
  "audit",
  "legacy_records",
];

// Reference/configuration tables that intentionally survive a reset.
export const RESET_KEEP_TABLES = [
  "users",
  "levels",
  "settings",
  "wa_templates",
  "place_dictionary",
  "customer_roots",
  "accountants",
  "inc_types",
  "incentive_rules",
  "prices",
];

async function requireProgrammer(env, request) {
  const user = await requireUser(env, request);
  if (!isProgrammer(user)) {
    throw new HttpError(404, "المسار غير موجود.", "not_found");
  }
  return user;
}

export default function programmerRoutes(router) {
  router.post("/api/programmer/reset-database", async ({ request, env }) => {
    requireSameOrigin(request);
    const user = await requireProgrammer(env, request);
    const body = await readJson(request);
    const password = String(body.password || "");
    if (!password) {
      throw new HttpError(400, "أدخل كلمة مرور حساب المبرمج.", "validation");
    }

    // Re-read the account so the reset always validates the current password
    // and current programmer flag from the database.
    const current = await first(env, "SELECT * FROM users WHERE id = ?", user.id);
    if (!current || !isProgrammer(current) || !(await verifyPassword(password, current))) {
      // Use 400 (not 401) so the frontend does not treat a mistyped password
      // as an expired session and log the programmer out.
      throw new HttpError(400, "كلمة مرور المبرمج غير صحيحة.", "bad_password");
    }

    const existingTables = new Set(
      (await all(env, "SELECT name FROM sqlite_master WHERE type = 'table'")).map((row) => row.name)
    );
    const tables = RESET_TABLES.filter((table) => existingTables.has(table));
    const deleted = {};
    for (const table of tables) {
      const row = await first(env, `SELECT COUNT(*) AS count FROM "${table}"`);
      deleted[table] = Number(row?.count || 0);
    }

    const statements = [];
    for (const table of tables) {
      statements.push(env.DB.prepare(`DELETE FROM "${table}"`));
    }
    statements.push(env.DB.prepare("UPDATE users SET driver_id = NULL"));
    statements.push(env.DB.prepare("DELETE FROM sessions WHERE user_id != ?").bind(user.id));
    if (existingTables.has("sqlite_sequence")) {
      // Restart AUTOINCREMENT numbering from the beginning as well.
      statements.push(env.DB.prepare("UPDATE sqlite_sequence SET seq = 0"));
    }
    await batch(env, statements);

    // This entry is written after the reset so it becomes the first record in
    // the clean audit log; it is only visible to the programmer account.
    await audit(
      env,
      current,
      "نظام",
      "تصفير قاعدة البيانات",
      "database",
      "تم تصفير البيانات التشغيلية مع الاحتفاظ بالمستخدمين والصلاحيات والإعدادات والبيانات المرجعية"
    );

    return ok({
      message: "تم تصفير قاعدة البيانات بنجاح.",
      reset_at: nowIso(),
      deleted,
      kept: RESET_KEEP_TABLES.filter((table) => existingTables.has(table)),
    });
  });
}
