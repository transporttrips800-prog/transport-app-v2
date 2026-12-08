export class HttpError extends Error {
  constructor(status, message, code = "error") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

export function ok(data = {}, status = 200, headers = {}) {
  return json({ ok: true, ...data }, status, headers);
}

export function fail(message, status = 400, code = "bad_request") {
  return json({ ok: false, error: message, code }, status);
}

export async function readJson(request) {
  const type = request.headers.get("content-type") || "";
  if (!type.includes("application/json")) {
    throw new HttpError(415, "يجب إرسال البيانات بصيغة JSON.", "unsupported_media_type");
  }
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "صيغة JSON غير صالحة.", "invalid_json");
  }
}

export function cookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
  parts.push(`Path=${options.path || "/"}`);
  if (options.httpOnly !== false) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  parts.push(`SameSite=${options.sameSite || "Lax"}`);
  return parts.join("; ");
}

export function getCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function clearCookie(name) {
  return cookie(name, "", { maxAge: 0 });
}

export function noContent() {
  return new Response(null, { status: 204 });
}

export function methodNotAllowed() {
  return fail("الطريقة غير مسموحة.", 405, "method_not_allowed");
}

export function requireSameOrigin(request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin) return;
  const url = new URL(request.url);
  if (origin !== url.origin) {
    throw new HttpError(403, "طلب غير مسموح من مصدر آخر.", "bad_origin");
  }
}

export function clientIp(request) {
  return request.headers.get("cf-connecting-ip") || "";
}
