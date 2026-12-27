import { HttpError, cookie, clearCookie, getCookie } from "./http.js";
import { first, run, nowIso } from "./db.js";
import { PROGRAMMER_ONLY_PERMISSIONS } from "./permissions.js";

const SESSION_DAYS = 7;
const COOKIE = "sid";
// Cloudflare Workers rejects PBKDF2 iteration counts above 100000.
const PBKDF2_ITERATIONS = 100000;

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomHex(length = 32) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPassword(password, salt, algo = "sha256") {
  if (algo === "pbkdf2") {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(String(password)),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: new TextEncoder().encode(String(salt)),
        iterations: PBKDF2_ITERATIONS,
        hash: "SHA-256",
      },
      key,
      256
    );
    return bytesToHex(new Uint8Array(bits));
  }
  return sha256Hex(`${salt}::${password}`);
}

export async function verifyPassword(password, user) {
  const hash = await hashPassword(password, user.salt, user.password_algo || "sha256");
  return hash === user.password_hash;
}

function sessionPepper(env) {
  return env.SESSION_SECRET || "dev-only-change-me";
}

async function sessionTokenHash(env, token) {
  return sha256Hex(`${sessionPepper(env)}::${token}`);
}

export function sessionCookie(token, request, maxAge = SESSION_DAYS * 86400) {
  return cookie(COOKIE, token, {
    maxAge,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "Lax",
    httpOnly: true,
  });
}

export function clearSessionCookie() {
  return clearCookie(COOKIE);
}

export async function createSession(env, user, request) {
  const token = randomHex(32);
  const tokenHash = await sessionTokenHash(env, token);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400 * 1000);
  await run(
    env,
    `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    randomHex(16),
    user.id,
    tokenHash,
    now.toISOString(),
    expires.toISOString(),
    request.headers.get("cf-connecting-ip") || "",
    (request.headers.get("user-agent") || "").slice(0, 300)
  );
  return token;
}

export async function sessionUser(env, request) {
  const token = getCookie(request, COOKIE);
  if (!token) return null;
  const tokenHash = await sessionTokenHash(env, token);
  const row = await first(
    env,
    `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'نشط'`,
    tokenHash,
    nowIso()
  );
  return row || null;
}

export async function destroySession(env, request) {
  const token = getCookie(request, COOKIE);
  if (!token) return;
  await run(env, "DELETE FROM sessions WHERE token_hash = ?", await sessionTokenHash(env, token));
}

export async function requireUser(env, request) {
  const user = await sessionUser(env, request);
  if (!user) throw new HttpError(401, "انتهت الجلسة. سجّل الدخول مرة أخرى.", "unauthorized");
  return user;
}

export function isProgrammer(user) {
  if (!user) return false;
  return Number(user.is_programmer) === 1;
}

export async function permissionsFor(env, user) {
  // The hidden programmer account always receives every current and future
  // permission through the wildcard. Normal users inherit their level, while
  // the "admin" permission below covers only non-programmer permissions.
  if (isProgrammer(user)) return ["*"];
  const level = await first(env, "SELECT permissions FROM levels WHERE name = ?", user.role);
  const raw = String(level?.permissions || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && x !== "*");
  // Legacy: receiptAdd was replaced by the independent receiptReceive
  // permission. Existing accountant/manager levels keep receive access until
  // the level is next saved, and the legacy key is never returned.
  const mapped = raw.map((item) => (item === "receiptAdd" ? "receiptReceive" : item));
  return [...new Set(mapped)];
}

export function can(permissions, permission) {
  if (!permission) return true;
  if (permissions.includes("*")) return true;
  if (PROGRAMMER_ONLY_PERMISSIONS.has(permission)) return false;
  return permissions.includes("admin") || permissions.includes(permission);
}

export function canAny(permissions, required = []) {
  const list = Array.isArray(required) ? required : [required];
  return list.some((permission) => can(permissions, permission));
}

export async function requirePermission(env, request, permission) {
  const user = await requireUser(env, request);
  const permissions = await permissionsFor(env, user);
  if (!can(permissions, permission)) {
    throw new HttpError(403, "لا تملك صلاحية لهذا الإجراء.", "forbidden");
  }
  return { user, permissions };
}

export async function requireAnyPermission(env, request, required = []) {
  const user = await requireUser(env, request);
  const permissions = await permissionsFor(env, user);
  if (!canAny(permissions, required)) {
    throw new HttpError(403, "لا تملك صلاحية لهذا الإجراء.", "forbidden");
  }
  return { user, permissions };
}

export function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    login: user.login,
    name: user.name,
    email: user.email || "",
    phone: user.phone || "",
    role: user.role || "",
    manager_id: user.manager_id,
    driver_id: user.driver_id,
    status: user.status || "",
    default_rate: user.default_rate || 0,
    notes: user.notes || "",
    is_programmer: isProgrammer(user),
  };
}

export async function changePassword(env, user, oldPassword, newPassword) {
  if (!(await verifyPassword(oldPassword, user))) {
    throw new HttpError(400, "كلمة المرور الحالية غير صحيحة.", "bad_password");
  }
  if (String(newPassword || "").length < 8) {
    throw new HttpError(400, "كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.", "weak_password");
  }
  const salt = randomHex(8);
  const hash = await hashPassword(newPassword, salt, "pbkdf2");
  await run(
    env,
    "UPDATE users SET password_hash = ?, salt = ?, password_algo = 'pbkdf2', updated_at = ? WHERE id = ?",
    hash,
    salt,
    nowIso(),
    user.id
  );
}
