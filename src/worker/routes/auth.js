import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { first, run } from "../lib/db.js";
import {
  changePassword,
  clearSessionCookie,
  createSession,
  destroySession,
  permissionsFor,
  requireUser,
  safeUser,
  sessionCookie,
  verifyPassword,
} from "../lib/auth.js";
import { audit } from "../lib/audit.js";

export default function authRoutes(router) {
  router.post("/api/auth/login", async ({ request, env }) => {
    requireSameOrigin(request);
    const body = await readJson(request);
    const login = String(body.login || "").trim();
    const password = String(body.password || "");
    if (!login || !password) throw new HttpError(400, "أدخل اسم الدخول وكلمة المرور.", "validation");

    const user = await first(
      env,
      "SELECT * FROM users WHERE CAST(login AS TEXT) = ? AND status = 'نشط'",
      login
    );
    if (!user || !(await verifyPassword(password, user))) {
      throw new HttpError(401, "اسم الدخول أو كلمة المرور غير صحيحة.", "bad_credentials");
    }

    const token = await createSession(env, user, request);
    const permissions = await permissionsFor(env, user);
    await audit(env, user, "نظام", "تسجيل دخول", "مستخدم", `${user.name} (${user.login})`);

    return ok(
      { user: safeUser(user), permissions },
      200,
      { "set-cookie": sessionCookie(token, request) }
    );
  });

  router.post("/api/auth/logout", async ({ request, env }) => {
    requireSameOrigin(request);
    const user = await requireUser(env, request);
    await destroySession(env, request);
    await audit(env, user, "نظام", "تسجيل خروج", "مستخدم", user.name);
    return ok({}, 200, { "set-cookie": clearSessionCookie() });
  });

  router.get("/api/auth/me", async ({ request, env }) => {
    const user = await requireUser(env, request);
    return ok({ user: safeUser(user), permissions: await permissionsFor(env, user) });
  });

  router.post("/api/auth/change-password", async ({ request, env }) => {
    requireSameOrigin(request);
    const user = await requireUser(env, request);
    const body = await readJson(request);
    await changePassword(env, user, String(body.old_password || ""), String(body.new_password || ""));
    await run(env, "DELETE FROM sessions WHERE user_id = ?", user.id);
    await audit(env, user, "نظام", "تغيير كلمة المرور", "مستخدم", user.name);
    return ok({ message: "تم تغيير كلمة المرور. سجّل الدخول مرة أخرى." }, 200, {
      "set-cookie": clearSessionCookie(),
    });
  });
}
