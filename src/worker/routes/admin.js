import { HttpError, json, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, first, nextId, nowIso, run } from "../lib/db.js";
import { hashPassword, isProgrammer, randomHex, requireAnyPermission, requirePermission, safeUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { NON_PROGRAMMER_GROUPS, NORMAL_PERMISSIONS } from "../lib/permissions.js";
import { str } from "../lib/validate.js";

async function requireAdmin(env, request, permission = "adminPanel") {
  return await requirePermission(env, request, permission);
}

const SETTINGS_PERMISSIONS = ["adminSettings", "adminCompany", "adminPrint", "adminAnnouncements"];

function assertCanManageUser(actor, target) {
  if (!isProgrammer(target)) return;
  if (isProgrammer(actor) && Number(actor.id) === Number(target.id)) return;
  // Hide the programmer account completely from every other account.
  throw new HttpError(404, "المستخدم غير موجود.", "not_found");
}

export default function adminRoutes(router) {
  router.get("/api/admin/users", async ({ request, env }) => {
    const { user } = await requireAdmin(env, request, "adminUsers");
    const users = isProgrammer(user)
      ? await all(env, "SELECT * FROM users ORDER BY id")
      : await all(env, "SELECT * FROM users WHERE COALESCE(is_programmer, 0) = 0 ORDER BY id");
    return ok({ users: users.map(safeUser) });
  });

  router.post("/api/admin/users", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminUsers");
    const body = await readJson(request);
    if (body.is_programmer) {
      throw new HttpError(403, "لا يمكن إنشاء حساب مبرمج من هذه الواجهة.", "forbidden");
    }
    const login = str(body.login, "اسم الدخول", { required: true, max: 100 });
    const name = str(body.name, "الاسم", { required: true, max: 100 });
    const role = str(body.role, "المستوى", { required: true, max: 50 });
    const password = str(body.password, "كلمة المرور", { required: true, max: 200 });
    if (password.length < 8) throw new HttpError(400, "كلمة المرور يجب أن تكون 8 أحرف على الأقل.", "validation");
    const exists = await first(env, "SELECT id FROM users WHERE CAST(login AS TEXT) = ?", login);
    if (exists) throw new HttpError(400, "اسم الدخول مستخدم بالفعل.", "duplicate");
    const id = await nextId(env, "users");
    const salt = randomHex(8);
    const hash = await hashPassword(password, salt, "pbkdf2");
    await run(
      env,
      `INSERT INTO users (id, login, name, email, phone, role, manager_id, driver_id, status,
        password_hash, salt, password_algo, default_rate, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pbkdf2', ?, ?, ?, ?)`,
      id, login, name, str(body.email, "البريد", { max: 200 }), str(body.phone, "الجوال", { max: 50 }),
      role, body.manager_id || null, body.driver_id || null, str(body.status, "الحالة", { max: 50 }) || "نشط",
      hash, salt, Number(body.default_rate || 0), str(body.notes, "ملاحظات", { max: 1000 }), nowIso(), nowIso()
    );
    await audit(env, user, "إدارة", "إضافة مستخدم", String(id), `${name} (${login})`);
    return ok({ user: safeUser(await first(env, "SELECT * FROM users WHERE id = ?", id)) }, 201);
  });

  router.patch("/api/admin/users/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminUsers");
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM users WHERE id = ?", id);
    if (!current) throw new HttpError(404, "المستخدم غير موجود.", "not_found");
    assertCanManageUser(user, current);
    const body = await readJson(request);
    if (isProgrammer(current)) {
      if (body.role !== undefined && String(body.role) !== String(current.role)) {
        throw new HttpError(403, "لا يمكن تغيير مستوى حساب المبرمج المحمي.", "protected_user");
      }
      if (body.status !== undefined && String(body.status) !== String(current.status)) {
        throw new HttpError(403, "لا يمكن إيقاف أو تعطيل حساب المبرمج المحمي.", "protected_user");
      }
    }
    const name = body.name !== undefined ? str(body.name, "الاسم", { required: true, max: 100 }) : current.name;
    const role = body.role !== undefined ? str(body.role, "المستوى", { required: true, max: 50 }) : current.role;
    const status = body.status !== undefined ? str(body.status, "الحالة", { max: 50 }) : current.status;
    const email = body.email !== undefined ? str(body.email, "البريد", { max: 200 }) : current.email;
    const phone = body.phone !== undefined ? str(body.phone, "الجوال", { max: 50 }) : current.phone;
    const notes = body.notes !== undefined ? str(body.notes, "ملاحظات", { max: 1000 }) : current.notes;
    let hash = current.password_hash;
    let salt = current.salt;
    let algo = current.password_algo;
    let passwordChanged = false;
    if (body.password) {
      const password = str(body.password, "كلمة المرور", { required: true, max: 200 });
      if (password.length < 8) throw new HttpError(400, "كلمة المرور يجب أن تكون 8 أحرف على الأقل.", "validation");
      salt = randomHex(8);
      hash = await hashPassword(password, salt, "pbkdf2");
      algo = "pbkdf2";
      passwordChanged = true;
    }
    await run(
      env,
      `UPDATE users SET name = ?, role = ?, status = ?, email = ?, phone = ?, notes = ?,
        password_hash = ?, salt = ?, password_algo = ?, manager_id = ?, driver_id = ?,
        default_rate = ?, updated_at = ? WHERE id = ?`,
      name, role, status, email, phone, notes, hash, salt, algo,
      body.manager_id ?? current.manager_id, body.driver_id ?? current.driver_id,
      Number(body.default_rate ?? current.default_rate ?? 0), nowIso(), id
    );
    if (passwordChanged && Number(id) !== Number(user.id)) {
      await run(env, "DELETE FROM sessions WHERE user_id = ?", id);
    }
    await audit(env, user, "إدارة", passwordChanged ? "تغيير كلمة مرور مستخدم" : "تعديل مستخدم", String(id), name);
    return ok({ user: safeUser(await first(env, "SELECT * FROM users WHERE id = ?", id)) });
  });

  router.get("/api/admin/settings", async ({ request, env }) => {
    await requireAnyPermission(env, request, SETTINGS_PERMISSIONS);
    const rows = await all(env, "SELECT * FROM settings ORDER BY key");
    return ok({ settings: rows });
  });

  router.put("/api/admin/settings", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireAnyPermission(env, request, SETTINGS_PERMISSIONS);
    const body = await readJson(request);
    const entries = body.settings && typeof body.settings === "object" ? Object.entries(body.settings) : [];
    if (!entries.length) throw new HttpError(400, "لا توجد إعدادات للحفظ.", "validation");
    const statements = entries.map(([key, value]) =>
      env.DB.prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).bind(String(key), String(value ?? ""))
    );
    await batch(env, statements);
    await audit(env, user, "إدارة", "حفظ الإعدادات", "settings", `${entries.length} مفتاح`);
    return ok({ saved: entries.length });
  });

  router.get("/api/admin/counters", async ({ request, env }) => {
    await requireAnyPermission(env, request, ["adminCounters", "adminSettings"]);
    const counters = await all(env, "SELECT * FROM counters ORDER BY type, period");
    const actual = {
      orders: await all(env, "SELECT substr(order_no,1,5) AS period, MAX(CAST(substr(order_no,-3) AS INTEGER)) AS max_seq FROM orders GROUP BY period"),
      receipts: await all(env, "SELECT substr(receipt_no,1,5) AS period, MAX(CAST(substr(receipt_no,-3) AS INTEGER)) AS max_seq FROM receipts GROUP BY period"),
      vouchers: await all(env, "SELECT substr(voucher_no,1,5) AS period, MAX(CAST(substr(voucher_no,-3) AS INTEGER)) AS max_seq FROM vouchers GROUP BY period"),
    };
    return ok({ counters, actual });
  });

  router.post("/api/admin/counters/rebuild", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireAnyPermission(env, request, ["adminCounters", "adminSettings"]);
    const groups = [
      { type: 1, table: "orders", column: "order_no" },
      { type: 2, table: "receipts", column: "receipt_no" },
      { type: 3, table: "vouchers", column: "voucher_no" },
    ];
    const statements = [env.DB.prepare("DELETE FROM counters")];
    for (const group of groups) {
      const rows = await all(
        env,
        `SELECT substr(${group.column},1,5) AS period, MAX(CAST(substr(${group.column},-3) AS INTEGER)) AS max_seq
           FROM ${group.table} GROUP BY period`
      );
      for (const row of rows) {
        const period = Number(String(row.period).slice(1));
        statements.push(
          env.DB.prepare("INSERT INTO counters (key, type, period, last_seq) VALUES (?, ?, ?, ?)")
            .bind(String(row.period), group.type, period, Number(row.max_seq || 0))
        );
      }
    }
    await batch(env, statements);
    await audit(env, user, "إدارة", "إعادة بناء العدادات", "counters", `${statements.length - 1} عداد`);
    return ok({ rebuilt: statements.length - 1 });
  });

  router.get("/api/admin/audit", async ({ request, env, url }) => {
    const { user } = await requireAdmin(env, request, "adminAudit");
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const q = String(url.searchParams.get("q") || "").trim();
    const conditions = [];
    const params = [];
    if (!isProgrammer(user)) conditions.push("COALESCE(actor_is_programmer, 0) = 0");
    if (q) {
      conditions.push("(user LIKE ? OR operation LIKE ? OR details LIKE ? OR ref LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const [items, count] = await Promise.all([
      all(env, `SELECT * FROM audit ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, limit, offset),
      first(env, `SELECT COUNT(*) AS count FROM audit ${where}`, ...params),
    ]);
    return ok({ items, total: count?.count || 0 });
  });

  router.get("/api/admin/integrity", async ({ request, env }) => {
    const { user } = await requireAnyPermission(env, request, ["adminIntegrity", "adminSettings"]);
    const issues = [];
    const userScope = isProgrammer(user) ? "" : "WHERE COALESCE(is_programmer, 0) = 0";
    const duplicateUsers = await all(
      env,
      `SELECT login, COUNT(*) AS count FROM users ${userScope} GROUP BY login HAVING COUNT(*) > 1`
    );
    if (duplicateUsers.length) issues.push({ code: "duplicate_users", severity: "high", rows: duplicateUsers });
    const orphanTrips = await first(
      env,
      `SELECT COUNT(*) AS count FROM trips t
        LEFT JOIN drivers d ON d.id = t.driver_id
        LEFT JOIN trucks tr ON tr.id = t.truck_id
       WHERE (t.driver_id IS NOT NULL AND d.id IS NULL) OR (t.truck_id IS NOT NULL AND tr.id IS NULL)`
    );
    if (orphanTrips?.count) issues.push({ code: "orphan_trips", severity: "high", count: orphanTrips.count });
    const badAmounts = await first(env, "SELECT COUNT(*) AS count FROM trips WHERE amount < 0 OR expenses < 0");
    if (badAmounts?.count) issues.push({ code: "negative_amounts", severity: "high", count: badAmounts.count });
    const behind = await all(
      env,
      `SELECT c.key, c.last_seq,
              COALESCE((SELECT MAX(CAST(substr(o.order_no,-3) AS INTEGER)) FROM orders o
                         WHERE substr(o.order_no,1,5) = c.key), 0) AS actual
         FROM counters c WHERE c.type = 1`
    );
    const behindRows = behind.filter((x) => Number(x.last_seq) < Number(x.actual));
    if (behindRows.length) issues.push({ code: "counters_behind", severity: "medium", rows: behindRows });
    return ok({ ok: issues.length === 0, issues });
  });

  router.post("/api/admin/integrity/rebuild-counters", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireAnyPermission(env, request, ["adminIntegrity", "adminSettings"]);
    const groups = [
      { type: 1, table: "orders", column: "order_no" },
      { type: 2, table: "receipts", column: "receipt_no" },
      { type: 3, table: "vouchers", column: "voucher_no" },
    ];
    const statements = [env.DB.prepare("DELETE FROM counters")];
    for (const group of groups) {
      const rows = await all(
        env,
        `SELECT substr(${group.column},1,5) AS period, MAX(CAST(substr(${group.column},-3) AS INTEGER)) AS max_seq
           FROM ${group.table} GROUP BY period`
      );
      for (const row of rows) {
        statements.push(
          env.DB.prepare("INSERT INTO counters (key, type, period, last_seq) VALUES (?, ?, ?, ?)")
            .bind(String(row.period), group.type, Number(String(row.period).slice(1)), Number(row.max_seq || 0))
        );
      }
    }
    await batch(env, statements);
    await audit(env, user, "إدارة", "إصلاح العدادات", "counters", `${statements.length - 1}`);
    return ok({ rebuilt: statements.length - 1 });
  });

  router.get("/api/admin/export", async ({ request, env }) => {
    const { user } = await requireAdmin(env, request, "adminBackup");
    const programmer = isProgrammer(user);
    const tables = [
      "users", "settings", "counters", "levels", "drivers", "trucks", "customers",
      "customer_roots", "accountants", "prices", "inc_types", "orders", "order_trips",
      "trips", "receipts", "receipt_trips", "vouchers", "voucher_trips",
      "incentive_diffs", "expenses", "oil", "odometer", "assignments",
      "approval_log", "audit", "wa_templates",
    ];
    const data = { app: "Transport trips v2", exported_at: nowIso(), tables: {} };
    for (const table of tables) {
      if (!programmer && table === "users") {
        data.tables[table] = await all(env, "SELECT * FROM users WHERE COALESCE(is_programmer, 0) = 0");
      } else if (!programmer && table === "audit") {
        data.tables[table] = await all(env, "SELECT * FROM audit WHERE COALESCE(actor_is_programmer, 0) = 0");
      } else {
        data.tables[table] = await all(env, `SELECT * FROM ${table}`);
      }
    }
    return json(data, 200, {
      "content-disposition": `attachment; filename="transport-backup-${nowIso().slice(0, 10)}.json"`,
    });
  });

  router.get("/api/admin/levels", async ({ request, env }) => {
    const { user } = await requireAdmin(env, request, "adminLevels");
    const userFilter = isProgrammer(user) ? "" : " AND COALESCE(u.is_programmer, 0) = 0";
    const levels = await all(
      env,
      `SELECT l.*, (SELECT COUNT(*) FROM users u WHERE u.role = l.name${userFilter}) AS users_count
         FROM levels l ORDER BY l.name`
    );
    return ok({ levels });
  });

  router.get("/api/admin/permissions", async ({ request, env }) => {
    await requireAdmin(env, request, "adminLevels");
    return ok({
      groups: NON_PROGRAMMER_GROUPS.map((group) => ({ title: group.title, items: group.items })),
      permissions: NORMAL_PERMISSIONS,
    });
  });
}
