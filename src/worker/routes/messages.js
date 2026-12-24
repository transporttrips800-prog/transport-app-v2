import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, first, nextId, nowIso, run } from "../lib/db.js";
import { can, permissionsFor, requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { str } from "../lib/validate.js";
import { ensureFeatureSchema } from "../lib/feature-schema.js";
import { isProgrammer } from "../lib/auth.js";

const PRIORITIES = {
  normal: "normal",
  عادي: "normal",
  important: "important",
  مهم: "important",
  مهمة: "important",
  strict: "strict",
  صارم: "strict",
  حاسم: "strict",
  هام: "strict",
};

const GROUP_LABELS = {
  accountants: "المحاسبون",
  supervisors: "المشرفون",
  drivers: "السائقون",
};

function parsePriority(value) {
  const raw = String(value || "normal").trim().toLowerCase();
  return PRIORITIES[raw] || "normal";
}

async function loadVisibleUsers(env, actor) {
  const users = await all(
    env,
    `SELECT id, login, name, role, driver_id, status, is_programmer
       FROM users ORDER BY name, id`
  );
  const levels = await all(env, "SELECT name, permissions FROM levels");
  const levelMap = new Map(levels.map((row) => [String(row.name || ""), String(row.permissions || "")]));
  const actorIsProgrammer = isProgrammer(actor);
  const result = [];
  for (const user of users) {
    if (!actorIsProgrammer && Number(user.is_programmer || 0) === 1) continue;
    const rawPerms = String(levelMap.get(String(user.role || "")) || "")
      .split(",").map((x) => x.trim()).filter(Boolean);
    const perms = rawPerms.includes("receiptAdd") && !rawPerms.includes("receiptReceive")
      ? [...rawPerms, "receiptReceive"]
      : rawPerms;
    result.push({
      id: Number(user.id),
      login: user.login || "",
      name: user.name || "",
      role: user.role || "",
      driver_id: user.driver_id || null,
      status: user.status || "",
      is_programmer: Number(user.is_programmer || 0) === 1,
      permissions: perms,
    });
  }
  return result;
}

function groupMatches(user, group) {
  const role = String(user.role || "").toLowerCase();
  const perms = new Set(user.permissions || []);
  if (group === "drivers") {
    return Number(user.driver_id || 0) > 0 || role.includes("سائق") || role.includes("driver");
  }
  if (group === "supervisors") {
    return role.includes("مشرف") || role.includes("supervisor") || perms.has("tripApprove");
  }
  if (group === "accountants") {
    return role.includes("محاسب") || role.includes("accountant")
      || perms.has("receiptReceive") || perms.has("orderAdd") || perms.has("reportView");
  }
  return false;
}

function resolveGroupIds(users, group, actorId) {
  return users
    .filter((user) => Number(user.id) !== Number(actorId) && groupMatches(user, group))
    .map((user) => Number(user.id));
}

function summaryFromRecipient(row) {
  const priority = row.priority || "normal";
  const strictPending = priority === "strict"
    && !String(row.replied_at || "").trim()
    && !String(row.ack_at || "").trim();
  return {
    ...row,
    priority,
    is_unread: !String(row.read_at || "").trim(),
    strict_pending: strictPending,
  };
}

export default function messagesRoutes(router) {
  router.get("/api/messages/meta", async ({ request, env }) => {
    const { user } = await requirePermission(env, request, "messageSend");
    const users = await loadVisibleUsers(env, user);
    const groups = Object.entries(GROUP_LABELS).map(([key, label]) => ({
      key,
      label,
      count: users.filter((entry) => Number(entry.id) !== Number(user.id) && groupMatches(entry, key)).length,
    }));
    return ok({
      users: users.map((entry) => ({
        id: entry.id,
        name: entry.name,
        login: entry.login,
        role: entry.role,
        status: entry.status,
        driver_id: entry.driver_id,
      })).filter((entry) => entry.id !== Number(user.id)),
      groups,
    });
  });

  router.get("/api/messages/summary", async ({ request, env }) => {
    const user = await requireUser(env, request);
    await ensureFeatureSchema(env);
    const [unread, strictPending, total] = await Promise.all([
      first(
        env,
        "SELECT COUNT(*) AS count FROM message_recipients WHERE user_id = ? AND COALESCE(read_at, '') = ''",
        user.id
      ),
      first(
        env,
        `SELECT COUNT(*) AS count
           FROM message_recipients mr
           JOIN messages m ON m.id = mr.message_id
          WHERE mr.user_id = ? AND m.priority = 'strict'
            AND COALESCE(mr.replied_at, '') = '' AND COALESCE(mr.ack_at, '') = ''`,
        user.id
      ),
      first(env, "SELECT COUNT(*) AS count FROM message_recipients WHERE user_id = ?", user.id),
    ]);
    return ok({
      unread: Number(unread?.count || 0),
      strict_pending: Number(strictPending?.count || 0),
      total: Number(total?.count || 0),
    });
  });

  router.get("/api/messages", async ({ request, env, url }) => {
    const user = await requireUser(env, request);
    await ensureFeatureSchema(env);
    const box = url.searchParams.get("box") === "sent" ? "sent" : "inbox";
    if (box === "sent") {
      const permissions = await permissionsFor(env, user);
      if (!can(permissions, "messageSend")) {
        throw new HttpError(403, "لا تملك صلاحية عرض الرسائل المرسلة.", "forbidden");
      }
      const messages = await all(
        env,
        `SELECT m.*,
                (SELECT COUNT(*) FROM message_recipients mr WHERE mr.message_id = m.id) AS total_recipients,
                (SELECT COUNT(*) FROM message_recipients mr WHERE mr.message_id = m.id AND COALESCE(mr.read_at, '') != '') AS read_count,
                (SELECT COUNT(*) FROM message_recipients mr WHERE mr.message_id = m.id AND COALESCE(mr.replied_at, '') != '') AS replied_count,
                (SELECT COUNT(*) FROM message_recipients mr WHERE mr.message_id = m.id AND COALESCE(mr.ack_at, '') != '') AS ack_count
           FROM messages m
          WHERE m.created_by = ?
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT 300`,
        user.id
      );
      if (!messages.length) return ok({ items: [], box });
      const placeholders = messages.map(() => "?").join(",");
      const recipients = await all(
        env,
        `SELECT mr.message_id, mr.user_id, mr.read_at, mr.replied_at, mr.reply_text,
                mr.ack_at, mr.ack_text, u.name AS user_name, u.role AS user_role
           FROM message_recipients mr
           LEFT JOIN users u ON u.id = mr.user_id
          WHERE mr.message_id IN (${placeholders})
          ORDER BY mr.id`,
        ...messages.map((m) => m.id)
      );
      const byMessage = new Map();
      for (const rec of recipients) {
        const key = Number(rec.message_id);
        if (!byMessage.has(key)) byMessage.set(key, []);
        byMessage.get(key).push(rec);
      }
      const items = messages.map((m) => ({
        ...m,
        priority: m.priority || "normal",
        recipients: (byMessage.get(Number(m.id)) || []).map((rec) => ({
          ...rec,
          status_label: rec.ack_at ? rec.ack_text || "تم الاطلاع"
            : rec.replied_at ? "تم الرد"
              : rec.read_at ? "تم الاطلاع" : "لم يُقرأ",
        })),
      }));
      return ok({ items, box });
    }

    const rows = await all(
      env,
      `SELECT m.id, m.title, m.body, m.priority, m.link, m.created_by, m.created_by_name,
              m.created_at, mr.id AS recipient_id, mr.read_at, mr.replied_at,
              mr.reply_text, mr.ack_at, mr.ack_text
         FROM messages m
         JOIN message_recipients mr ON mr.message_id = m.id
        WHERE mr.user_id = ?
        ORDER BY CASE
                   WHEN m.priority = 'strict' AND COALESCE(mr.replied_at, '') = ''
                    AND COALESCE(mr.ack_at, '') = '' THEN 0
                   WHEN COALESCE(mr.read_at, '') = '' THEN 1
                   ELSE 2
                 END,
                 m.created_at DESC, m.id DESC
        LIMIT 300`,
      user.id
    );
    return ok({ items: rows.map(summaryFromRecipient), box });
  });

  router.post("/api/messages", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "messageSend");
    await ensureFeatureSchema(env);
    const body = await readJson(request);
    const title = str(body.title, "عنوان الرسالة", { required: true, max: 200 });
    const content = str(body.body ?? body.message ?? body.text, "نص الرسالة", { required: true, max: 2000 });
    const priority = parsePriority(body.priority);
    const link = str(body.link, "الرابط", { max: 500 });
    if (link && !/^#\/[A-Za-z0-9_\-/?=&.%~]*$/.test(link)) {
      throw new HttpError(400, "الرابط يجب أن يكون رابطًا داخليًا يبدأ بـ #/.", "validation");
    }

    const users = await loadVisibleUsers(env, user);
    const byId = new Map(users.map((entry) => [Number(entry.id), entry]));
    const rawIds = Array.isArray(body.user_ids)
      ? body.user_ids
      : Array.isArray(body.recipient_ids)
        ? body.recipient_ids
        : String(body.user_ids ?? body.recipient_ids ?? "").split(/[,،\s]+/);
    const explicitIds = rawIds.map((value) => Number(value)).filter((n) => Number.isInteger(n) && n > 0);
    if (explicitIds.some((id) => !byId.has(id))) {
      throw new HttpError(400, "بعض المستلمين المحددين غير موجودين أو غير متاحين.", "validation");
    }
    const groups = Array.isArray(body.groups)
      ? body.groups
      : body.group ? [body.group] : [];
    const ids = new Set(explicitIds);
    for (const group of groups) {
      const key = String(group || "").trim();
      if (!GROUP_LABELS[key]) continue;
      for (const id of resolveGroupIds(users, key, user.id)) ids.add(id);
    }
    if (!ids.size) {
      throw new HttpError(400, "اختر مستلمًا واحدًا على الأقل أو مجموعة سريعة.", "validation");
    }
    const now = nowIso();
    const messageId = await nextId(env, "messages");
    const statements = [
      env.DB.prepare(
        `INSERT INTO messages (id, title, body, priority, link, created_by, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(messageId, title, content, priority, link, user.id, user.name || "", now),
    ];
    for (const userId of ids) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO message_recipients (message_id, user_id, created_at) VALUES (?, ?, ?)"
        ).bind(messageId, userId, now)
      );
    }
    await batch(env, statements);
    await audit(env, user, "رسائل", "إرسال رسالة", String(messageId), `${title} — ${ids.size} مستلم`);
    const item = await first(env, "SELECT * FROM messages WHERE id = ?", messageId);
    return ok({ item: { ...item, recipients_count: ids.size, recipient_ids: [...ids] } }, 201);
  });

  async function ownRecipient(env, messageId, userId) {
    const row = await first(
      env,
      `SELECT mr.*, m.priority, m.title
         FROM message_recipients mr
         JOIN messages m ON m.id = mr.message_id
        WHERE mr.message_id = ? AND mr.user_id = ?`,
      messageId,
      userId
    );
    if (!row) throw new HttpError(404, "الرسالة غير موجودة في صندوقك.", "not_found");
    return row;
  }

  router.post("/api/messages/:id/read", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const user = await requireUser(env, request);
    await ensureFeatureSchema(env);
    const id = Number(params.id);
    await ownRecipient(env, id, user.id);
    await run(
      env,
      "UPDATE message_recipients SET read_at = ? WHERE message_id = ? AND user_id = ? AND COALESCE(read_at, '') = ''",
      nowIso(),
      id,
      user.id
    );
    const updated = await first(
      env,
      `SELECT mr.*, m.priority FROM message_recipients mr JOIN messages m ON m.id = mr.message_id
        WHERE mr.message_id = ? AND mr.user_id = ?`,
      id,
      user.id
    );
    return ok({ recipient: summaryFromRecipient(updated) });
  });

  router.post("/api/messages/:id/reply", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const user = await requireUser(env, request);
    await ensureFeatureSchema(env);
    const id = Number(params.id);
    await ownRecipient(env, id, user.id);
    const body = await readJson(request);
    const text = str(body.text ?? body.reply_text ?? body.reply, "نص الرد", { required: true, max: 1000 });
    const now = nowIso();
    await run(
      env,
      `UPDATE message_recipients
          SET read_at = CASE WHEN COALESCE(read_at, '') = '' THEN ? ELSE read_at END,
              replied_at = ?, reply_text = ?
        WHERE message_id = ? AND user_id = ?`,
      now,
      now,
      text,
      id,
      user.id
    );
    const updated = await first(
      env,
      `SELECT mr.*, m.priority FROM message_recipients mr JOIN messages m ON m.id = mr.message_id
        WHERE mr.message_id = ? AND mr.user_id = ?`,
      id,
      user.id
    );
    return ok({ recipient: summaryFromRecipient(updated) });
  });

  router.post("/api/messages/:id/ack", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const user = await requireUser(env, request);
    await ensureFeatureSchema(env);
    const id = Number(params.id);
    await ownRecipient(env, id, user.id);
    const body = await readJson(request);
    const raw = String(body.ack_text ?? body.text ?? body.reply_text ?? "").trim();
    const action = String(body.action ?? body.ack_type ?? "").trim();
    const text = raw
      || (action === "done" ? "تم التنفيذ" : action === "seen" ? "تم الاطلاع" : "")
      || "تم الاطلاع";
    if (text.length > 200) throw new HttpError(400, "نص الإقرار طويل جدًا.", "validation");
    const now = nowIso();
    await run(
      env,
      `UPDATE message_recipients
          SET read_at = CASE WHEN COALESCE(read_at, '') = '' THEN ? ELSE read_at END,
              ack_at = ?, ack_text = ?
        WHERE message_id = ? AND user_id = ?`,
      now,
      now,
      text,
      id,
      user.id
    );
    const updated = await first(
      env,
      `SELECT mr.*, m.priority FROM message_recipients mr JOIN messages m ON m.id = mr.message_id
        WHERE mr.message_id = ? AND mr.user_id = ?`,
      id,
      user.id
    );
    return ok({ recipient: summaryFromRecipient(updated) });
  });
}
