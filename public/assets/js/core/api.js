export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request(path, options = {}) {
  const headers = {
    "X-Requested-With": "fetch",
    ...(options.body ? { "content-type": "application/json" } : {}),
    ...(options.headers || {}),
  };
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers,
  });
  if (response.status === 401 && !path.endsWith("/auth/login")) {
    window.dispatchEvent(new CustomEvent("auth:expired"));
  }
  const type = response.headers.get("content-type") || "";
  const data = type.includes("application/json") ? await response.json() : null;
  if (!response.ok || (data && data.ok === false)) {
    throw new ApiError(data?.error || `تعذر تنفيذ الطلب (${response.status}).`, response.status, data?.code || "error");
  }
  return data;
}

export const api = {
  get(path) {
    return request(path);
  },
  post(path, body = {}) {
    return request(path, { method: "POST", body: JSON.stringify(body) });
  },
  patch(path, body = {}) {
    return request(path, { method: "PATCH", body: JSON.stringify(body) });
  },
  put(path, body = {}) {
    return request(path, { method: "PUT", body: JSON.stringify(body) });
  },
  delete(path) {
    return request(path, { method: "DELETE" });
  },
  async download(path, filename) {
    const response = await fetch(path, { credentials: "same-origin" });
    if (!response.ok) throw new ApiError("تعذر تنزيل الملف.", response.status, "download");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
