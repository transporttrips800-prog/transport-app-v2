import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, nextId, nowIso, run } from "../lib/db.js";
import { isProgrammer, requireAnyPermission, requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { NORMAL_PERMISSIONS } from "../lib/permissions.js";

const ASSIGNABLE_PERMISSIONS = new Set(NORMAL_PERMISSIONS);

function str(value, max = 1000) {
  return String(value ?? "").trim().slice(0, max);
}
function int(value, fallback = null) {
  if (value === "" || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}
function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function bool(value) {
  return ["1", "true", "on", "نعم", "yes"].includes(String(value ?? "").toLowerCase()) ? 1 : 0;
}

const REFS = {
  drivers: {
    table: "drivers",
    label: "السائقون",
    fields: {
      name: { type: "str", required: true, max: 100 },
      phone: { type: "str", max: 50 },
      supervisor_id: { type: "int" },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [
      { table: "trips", column: "driver_id", label: "رحلات" },
      { table: "users", column: "driver_id", label: "مستخدمين" },
      { table: "assignments", column: "driver_id", label: "تسكينات" },
      { table: "vouchers", column: "driver_id", label: "سندات حوافز" },
    ],
  },
  trucks: {
    table: "trucks",
    label: "الشاحنات",
    fields: {
      plate: { type: "str", required: true, max: 50 },
      make: { type: "str", max: 100 },
      model: { type: "str", max: 100 },
      year: { type: "int" },
      registration: { type: "str", max: 100 },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [
      { table: "trips", column: "truck_id", label: "رحلات" },
      { table: "assignments", column: "truck_id", label: "تسكينات" },
      { table: "expenses", column: "truck_id", label: "مصروفات" },
      { table: "oil", column: "plate", label: "غيارات زيت" },
    ],
  },
  customers: {
    table: "customers",
    label: "العملاء",
    fields: {
      name: { type: "str", required: true, max: 200 },
      root_id: { type: "int" },
      opening_balance: { type: "num" },
      opening_date: { type: "str", max: 10 },
      grace_days: { type: "int", default: 0 },
      supply_account: { type: "str", max: 100 },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [{ table: "trips", column: "customer_id", label: "رحلات" }],
  },
  customer_roots: {
    table: "customer_roots",
    label: "أنواع العملاء",
    fields: {
      name: { type: "str", required: true, max: 100 },
      type: { type: "str", max: 100 },
      status: { type: "str", max: 50, default: "نشط" },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [{ table: "customers", column: "root_id", label: "عملاء" }],
  },
  accountants: {
    table: "accountants",
    label: "المحاسبون",
    fields: {
      name: { type: "str", required: true, max: 100 },
      email: { type: "str", max: 200 },
      phone: { type: "str", max: 50 },
      branch: { type: "str", max: 100 },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [],
  },
  prices: {
    table: "prices",
    label: "الأسعار",
    fields: {
      from_place: { type: "str", required: true, max: 200 },
      to_place: { type: "str", required: true, max: 200 },
      price: { type: "num" },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [],
  },
  inc_types: {
    table: "inc_types",
    label: "أنواع الحوافز",
    fields: {
      name: { type: "str", required: true, max: 100 },
      rate: { type: "num" },
      active: { type: "bool", default: 1 },
      is_default: { type: "bool", default: 0 },
      sort_order: { type: "int", default: 0 },
      payout_cycle: { type: "str", max: 20, default: "monthly" },
      payout_cycle_day: { type: "int", default: 1 },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [{ table: "trips", column: "incentive_type", label: "رحلات", value: "name" }],
  },
  place_dictionary: {
    table: "place_dictionary",
    label: "قاموس الأماكن",
    fields: {
      name: { type: "str", required: true, max: 200 },
      kind: { type: "str", max: 20, default: "domestic" },
      country: { type: "str", max: 100 },
      status: { type: "str", max: 20, default: "معتمد" },
      aliases: { type: "str", max: 500 },
    },
    dependencies: [],
  },
  assignments: {
    table: "assignments",
    label: "التسكين",
    fields: {
      driver_id: { type: "int", required: true },
      truck_id: { type: "int", required: true },
      from_date: { type: "str", max: 10 },
      to_date: { type: "str", max: 10 },
      status: { type: "str", max: 50, default: "نشط" },
      notes: { type: "str", max: 1000 },
    },
    dependencies: [],
  },
};

function coerce(spec, value) {
  if (spec.type === "int") return int(value);
  if (spec.type === "num") return num(value);
  if (spec.type === "bool") return bool(value);
  const text = str(value, spec.max || 1000);
  if (spec.required && !text) throw new HttpError(400, "هذا الحقل مطلوب.", "validation");
  return text;
}

function normalizePermissions(value) {
  const list = (Array.isArray(value)
    ? value.map((x) => String(x).trim())
    : String(value ?? "").split(",").map((x) => x.trim()))
    .map((item) => item === "receiptAdd" ? "receiptReceive" : item);
  // Only normal, assignable permissions from the catalog are stored. This
  // blocks wildcard "*" and programmer-only keys even through direct API calls.
  return [...new Set(list.filter((item) => ASSIGNABLE_PERMISSIONS.has(item)))].join(",");
}

async function requireAdmin(env, request, permission) {
  return await requirePermission(env, request, permission);
}

async function listRows(env, type) {
  const config = REFS[type];
  if (!config) throw new HttpError(404, "نوع البيانات غير معروف.", "not_found");
  if (type === "assignments") {
    const rows = await all(
      env,
      `SELECT a.*, d.name AS driver_name, tr.plate AS truck_plate, tr.make, tr.model
         FROM assignments a
         LEFT JOIN drivers d ON d.id = a.driver_id
         LEFT JOIN trucks tr ON tr.id = a.truck_id
        ORDER BY a.from_date DESC, a.id DESC`
    );
    return rows.map((row) => ({
      ...row,
      effective_status: row.status === "ملغي" ? "ملغي" : row.to_date && row.to_date < new Date().toISOString().slice(0, 10) ? "منتهي" : "ساري",
    }));
  }
  if (type === "customers") {
    return all(
      env,
      `SELECT c.*, r.name AS root_name,
              (SELECT COUNT(*) FROM trips t WHERE t.customer_id = c.id) AS trips_count
         FROM customers c LEFT JOIN customer_roots r ON r.id = c.root_id
        ORDER BY c.name`
    );
  }
  if (type === "drivers") {
    return all(
      env,
      `SELECT d.*,
              (SELECT GROUP_CONCAT(tr.plate, '، ') FROM assignments a JOIN trucks tr ON tr.id = a.truck_id
                WHERE a.driver_id = d.id AND a.status != 'ملغي') AS trucks
         FROM drivers d ORDER BY d.name`
    );
  }
  return all(env, `SELECT * FROM ${config.table} ORDER BY id`);
}

export default function adminRefsRoutes(router) {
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

  router.post("/api/admin/levels", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminLevels");
    const body = await readJson(request);
    const name = str(body.name, 50);
    if (!name) throw new HttpError(400, "اسم المستوى مطلوب.", "validation");
    const exists = await first(env, "SELECT name FROM levels WHERE name = ?", name);
    if (exists) throw new HttpError(400, "اسم المستوى مستخدم بالفعل.", "duplicate");
    await run(
      env,
      "INSERT INTO levels (name, permissions, description) VALUES (?, ?, ?)",
      name, normalizePermissions(body.permissions), str(body.description, 500)
    );
    await audit(env, user, "إدارة", "إضافة مستوى", name, "");
    return ok({ level: await first(env, "SELECT * FROM levels WHERE name = ?", name) }, 201);
  });

  router.patch("/api/admin/levels/:name", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminLevels");
    const current = await first(env, "SELECT * FROM levels WHERE name = ?", params.name);
    if (!current) throw new HttpError(404, "المستوى غير موجود.", "not_found");
    const body = await readJson(request);
    const name = body.name !== undefined ? str(body.name, 50) : current.name;
    if (!name) throw new HttpError(400, "اسم المستوى مطلوب.", "validation");
    if (name !== current.name) {
      const exists = await first(env, "SELECT name FROM levels WHERE name = ?", name);
      if (exists) throw new HttpError(400, "اسم المستوى مستخدم بالفعل.", "duplicate");
      const programmer = await first(
        env,
        "SELECT id FROM users WHERE role = ? AND COALESCE(is_programmer, 0) = 1 LIMIT 1",
        current.name
      );
      if (programmer) {
        throw new HttpError(403, "لا يمكن تغيير اسم المستوى المرتبط بحساب المبرمج المحمي.", "protected_user");
      }
      await run(env, "UPDATE levels SET name = ?, permissions = ?, description = ? WHERE name = ?",
        name, normalizePermissions(body.permissions ?? current.permissions), str(body.description ?? current.description, 500), current.name);
      await run(env, "UPDATE users SET role = ? WHERE role = ?", name, current.name);
    } else {
      await run(env, "UPDATE levels SET permissions = ?, description = ? WHERE name = ?",
        normalizePermissions(body.permissions ?? current.permissions), str(body.description ?? current.description, 500), current.name);
    }
    await audit(env, user, "إدارة", "تعديل مستوى", name, "");
    return ok({ level: await first(env, "SELECT * FROM levels WHERE name = ?", name) });
  });

  router.delete("/api/admin/levels/:name", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminLevels");
    const current = await first(env, "SELECT * FROM levels WHERE name = ?", params.name);
    if (!current) throw new HttpError(404, "المستوى غير موجود.", "not_found");
    const users = await first(
      env,
      "SELECT COUNT(*) AS count FROM users WHERE role = ? AND COALESCE(is_programmer, 0) = 0",
      current.name
    );
    if (Number(users?.count || 0) > 0) {
      throw new HttpError(409, `لا يمكن حذف المستوى لأنه مرتبط بـ ${users.count} مستخدم.`, "linked");
    }
    await run(env, "DELETE FROM levels WHERE name = ?", current.name);
    await audit(env, user, "إدارة", "حذف مستوى", current.name, "");
    return ok({ deleted: true });
  });

  router.get("/api/admin/refs/:type", async ({ request, env, params }) => {
    // The assignments list is readable by print-settings admins so the
    // "قائمة التسكين" preview works without requiring full refs access.
    if (params.type === "assignments") await requireAnyPermission(env, request, ["adminRefs", "adminPrint"]);
    else await requireAdmin(env, request, "adminRefs");
    if (!REFS[params.type]) throw new HttpError(404, "نوع البيانات غير معروف.", "not_found");
    return ok({ type: params.type, items: await listRows(env, params.type) });
  });

  router.post("/api/admin/refs/:type", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminRefs");
    const config = REFS[params.type];
    if (!config) throw new HttpError(404, "نوع البيانات غير معروف.", "not_found");
    const body = await readJson(request);
    const columns = [];
    const values = [];
    for (const [field, spec] of Object.entries(config.fields)) {
      const value = body[field] !== undefined ? coerce(spec, body[field]) : spec.default !== undefined ? spec.default : (spec.type === "str" ? "" : null);
      columns.push(field);
      values.push(value);
    }
    const id = await nextId(env, config.table);
    const placeholders = columns.map(() => "?").join(", ");
    await run(
      env,
      `INSERT INTO ${config.table} (id, ${columns.join(", ")}) VALUES (?, ${placeholders})`,
      id, ...values
    );
    await audit(env, user, "بيانات مرجعية", `إضافة ${config.label}`, String(id), body.name || body.plate || "");
    return ok({ item: await first(env, `SELECT * FROM ${config.table} WHERE id = ?`, id) }, 201);
  });

  router.patch("/api/admin/refs/:type/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminRefs");
    const config = REFS[params.type];
    if (!config) throw new HttpError(404, "نوع البيانات غير معروف.", "not_found");
    const current = await first(env, `SELECT * FROM ${config.table} WHERE id = ?`, Number(params.id));
    if (!current) throw new HttpError(404, "السجل غير موجود.", "not_found");
    const body = await readJson(request);
    const columns = [];
    const values = [];
    for (const [field, spec] of Object.entries(config.fields)) {
      if (body[field] === undefined) continue;
      columns.push(`${field} = ?`);
      values.push(coerce(spec, body[field]));
    }
    if (!columns.length) throw new HttpError(400, "لا توجد بيانات للتحديث.", "validation");
    await run(env, `UPDATE ${config.table} SET ${columns.join(", ")} WHERE id = ?`, ...values, current.id);
    await audit(env, user, "بيانات مرجعية", `تعديل ${config.label}`, String(current.id), body.name || body.plate || "");
    return ok({ item: await first(env, `SELECT * FROM ${config.table} WHERE id = ?`, current.id) });
  });

  router.delete("/api/admin/refs/:type/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAdmin(env, request, "adminRefs");
    const config = REFS[params.type];
    if (!config) throw new HttpError(404, "نوع البيانات غير معروف.", "not_found");
    const current = await first(env, `SELECT * FROM ${config.table} WHERE id = ?`, Number(params.id));
    if (!current) throw new HttpError(404, "السجل غير موجود.", "not_found");
    for (const dependency of config.dependencies || []) {
      const value = dependency.value ? current[dependency.value] : current.id;
      const row = await first(
        env,
        `SELECT COUNT(*) AS count FROM ${dependency.table} WHERE ${dependency.column} = ?`,
        value
      );
      if (Number(row?.count || 0) > 0) {
        throw new HttpError(409, `لا يمكن الحذف: مرتبط بـ ${row.count} ${dependency.label}.`, "linked");
      }
    }
    await run(env, `DELETE FROM ${config.table} WHERE id = ?`, current.id);
    await audit(env, user, "بيانات مرجعية", `حذف ${config.label}`, String(current.id), current.name || current.plate || "");
    return ok({ deleted: true });
  });
}
