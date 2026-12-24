import { nowIso, run } from "./db.js";
import { isProgrammer } from "./auth.js";

export async function audit(env, user, type, operation, ref = "", details = "") {
  const actorId = Number(user?.id);
  await run(
    env,
    `INSERT INTO audit (user, type, operation, ref, details, actor_user_id, actor_is_programmer, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    String(user?.name || user?.login || "النظام"),
    String(type || ""),
    String(operation || ""),
    String(ref || ""),
    String(details || ""),
    Number.isFinite(actorId) && actorId > 0 ? actorId : null,
    isProgrammer(user) ? 1 : 0,
    nowIso()
  );
}
