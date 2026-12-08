import { nowIso, run } from "./db.js";

export async function audit(env, user, type, operation, ref = "", details = "") {
  await run(
    env,
    `INSERT INTO audit (user, type, operation, ref, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    String(user?.name || user?.login || "النظام"),
    String(type || ""),
    String(operation || ""),
    String(ref || ""),
    String(details || ""),
    nowIso()
  );
}
