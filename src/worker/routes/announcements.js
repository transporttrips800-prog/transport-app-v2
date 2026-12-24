import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, nextId, nowIso, run } from "../lib/db.js";
import { permissionsFor, requireAnyPermission, requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { str } from "../lib/validate.js";
import { ensureFeatureSchema } from "../lib/feature-schema.js";

function boolValue(value, fallback = 1) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "on", "نعم", "yes", "مفعل"].includes(String(value).trim().toLowerCase()) ? 1 : 0;
}

function normalizeIso(value, label) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, `الحقل «${label}» يجب أن يكون تاريخًا ووقتًا صحيحًا.`, "validation");
  }
  return parsed.toISOString();
}

function speedValue(value, fallback = 28) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(120, Math.max(8, Math.round(n)));
}

function matchesAudience(audience, user, permissions = []) {
  const raw = String(audience || "all").trim().toLowerCase();
  if (!raw || ["all", "الجميع", "عام", "*"].includes(raw)) return true;
  const tokens = raw.split(/[,،\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!tokens.length) return true;
  const role = String(user?.role || "").toLowerCase();
  const perms = new Set(permissions || []);
  const isAdmin = perms.has("*") || perms.has("admin");
  for (const token of tokens) {
    if (["all", "الجميع", "عام", "*"].includes(token)) return true;
    if (role && (role === token || role.includes(token))) return true;
    if (["accountants", "accountant", "محاسبون", "محاسب", "المحاسبون", "المحاسبين"].includes(token)) {
      if (role.includes("محاسب") || perms.has("receiptReceive") || perms.has("orderAdd") || perms.has("reportView")) return true;
    }
    if (["supervisors", "supervisor", "مشرفون", "مشرف", "المشرفون", "المشرفين"].includes(token)) {
      if (role.includes("مشرف") || perms.has("tripApprove")) return true;
    }
    if (["drivers", "driver", "سائقون", "سائق", "السائقون", "السائقين"].includes(token)) {
      if (Number(user?.driver_id || 0) > 0 || role.includes("سائق")) return true;
    }
    if (["managers", "manager", "مديرون", "مدير", "المديرون"].includes(token)) {
      if (role.includes("مدير") || perms.has("admin")) return true;
    }
    if (["admins", "admin", "إدارة", "الإدارة", "لوحة التحكم"].includes(token)) {
      if (isAdmin || perms.has("adminPanel")) return true;
    }
  }
  return false;
}

export async function activeAnnouncements(env, user, permissions = []) {
  await ensureFeatureSchema(env);
  const rows = await all(env, "SELECT * FROM announcements ORDER BY id DESC");
  const now = Date.now();
  const items = rows.filter((row) => {
    if (Number(row.enabled || 0) !== 1) return false;
    const starts = row.start_at ? Date.parse(row.start_at) : -Infinity;
    const ends = row.end_at ? Date.parse(row.end_at) : Infinity;
    if (Number.isNaN(starts) || Number.isNaN(ends)) return false;
    if (starts > now || ends <= now) return false;
    return matchesAudience(row.audience, user, permissions);
  }).map((row) => ({
    id: row.id,
    text: row.text,
    start_at: row.start_at || "",
    end_at: row.end_at || "",
    speed: speedValue(row.speed),
    color: row.color || "#0f766e",
    audience: row.audience || "all",
  }));

  if (!items.length && !rows.length) {
    const settings = await all(env, "SELECT key, value FROM settings WHERE key IN ('اعلان_نص','اعلان_مفعل','اعلان_سرعة','اعلان_لون')");
    const map = Object.fromEntries(settings.map((row) => [row.key, row.value]));
    const text = String(map["اعلان_نص"] || "").trim();
    const enabled = String(map["اعلان_مفعل"] ?? "0").trim() === "1";
    if (text && enabled) {
      items.push({
        id: 0,
        text,
        start_at: "",
        end_at: "",
        speed: speedValue(map["اعلان_سرعة"] || 28),
        color: map["اعلان_لون"] || "#0f766e",
        audience: "all",
        legacy: true,
      });
    }
  }
  return items;
}

function validatePayload(body, current = null) {
  const text = body.text !== undefined
    ? str(body.text, "نص التعميم", { required: true, max: 1000 })
    : String(current?.text || "");
  if (!text) throw new HttpError(400, "نص التعميم مطلوب.", "validation");
  const startAt = body.start_at !== undefined ? normalizeIso(body.start_at, "بداية الظهور") : String(current?.start_at || "");
  const endAt = body.end_at !== undefined ? normalizeIso(body.end_at, "نهاية الظهور") : String(current?.end_at || "");
  if (startAt && endAt && endAt <= startAt) {
    throw new HttpError(400, "وقت النهاية يجب أن يكون بعد وقت البداية.", "validation");
  }
  const enabled = body.enabled !== undefined ? boolValue(body.enabled, 1) : Number(current?.enabled ?? 1);
  const speed = speedValue(body.speed !== undefined ? body.speed : current?.speed, 28);
  const audience = body.audience !== undefined
    ? (str(body.audience, "الفئة المستهدفة", { max: 200 }) || "all")
    : (String(current?.audience || "all"));
  const color = body.color !== undefined
    ? (str(body.color, "اللون", { max: 30 }) || "#0f766e")
    : (String(current?.color || "#0f766e"));
  return { text, startAt, endAt, enabled, speed, audience, color };
}

export default function announcementsRoutes(router) {
  router.get("/api/announcements/active", async ({ request, env }) => {
    const user = await requireUser(env, request);
    const permissions = await permissionsFor(env, user);
    return ok({ items: await activeAnnouncements(env, user, permissions) });
  });

  router.get("/api/admin/announcements", async ({ request, env }) => {
    await requireAnyPermission(env, request, ["adminAnnouncements", "adminSettings"]);
    await ensureFeatureSchema(env);
    const items = await all(env, "SELECT * FROM announcements ORDER BY id DESC");
    const legacy = await all(env, "SELECT key, value FROM settings WHERE key IN ('اعلان_نص','اعلان_مفعل','اعلان_سرعة','اعلان_لون')");
    const legacyMap = Object.fromEntries(legacy.map((row) => [row.key, row.value]));
    return ok({
      items,
      legacy: {
        text: legacyMap["اعلان_نص"] || "",
        enabled: String(legacyMap["اعلان_مفعل"] ?? "0") === "1",
        speed: Number(legacyMap["اعلان_سرعة"] || 28) || 28,
        color: legacyMap["اعلان_لون"] || "#0f766e",
      },
    });
  });

  router.post("/api/admin/announcements", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireAnyPermission(env, request, ["adminAnnouncements", "adminSettings"]);
    await ensureFeatureSchema(env);
    const body = await readJson(request);
    const data = validatePayload(body);
    const id = await nextId(env, "announcements");
    const now = nowIso();
    await run(
      env,
      `INSERT INTO announcements (id, text, start_at, end_at, enabled, audience, speed, color,
        created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, data.text, data.startAt, data.endAt, data.enabled, data.audience, data.speed, data.color,
      user.name || "", now, now
    );
    await audit(env, user, "إدارة", "إضافة تعميم إداري", String(id), data.text.slice(0, 120));
    return ok({ item: await first(env, "SELECT * FROM announcements WHERE id = ?", id) }, 201);
  });

  router.patch("/api/admin/announcements/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requireAnyPermission(env, request, ["adminAnnouncements", "adminSettings"]);
    await ensureFeatureSchema(env);
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM announcements WHERE id = ?", id);
    if (!current) throw new HttpError(404, "التعميم غير موجود.", "not_found");
    const body = await readJson(request);
    const data = validatePayload(body, current);
    await run(
      env,
      `UPDATE announcements SET text = ?, start_at = ?, end_at = ?, enabled = ?, audience = ?,
        speed = ?, color = ?, updated_at = ? WHERE id = ?`,
      data.text, data.startAt, data.endAt, data.enabled, data.audience, data.speed, data.color,
      nowIso(), id
    );
    await audit(env, user, "إدارة", "تعديل تعميم إداري", String(id), data.text.slice(0, 120));
    return ok({ item: await first(env, "SELECT * FROM announcements WHERE id = ?", id) });
  });

  router.delete("/api/admin/announcements/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "adminAnnouncements");
    await ensureFeatureSchema(env);
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM announcements WHERE id = ?", id);
    if (!current) throw new HttpError(404, "التعميم غير موجود.", "not_found");
    await run(env, "DELETE FROM announcements WHERE id = ?", id);
    await audit(env, user, "إدارة", "حذف تعميم إداري", String(id), String(current.text || "").slice(0, 120));
    return ok({ deleted: true });
  });
}
