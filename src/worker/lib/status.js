// Shared helpers for the unified receiving-status filters used by orders,
// receipts, reports, print and export.
export const RECEIVING_STATUSES = [
  { key: "pending", label: "بانتظار الاستلام" },
  { key: "partial", label: "استلام جزئي" },
  { key: "complete", label: "مكتمل" },
];

const LABEL_BY_KEY = Object.fromEntries(RECEIVING_STATUSES.map((s) => [s.key, s.label]));
const KEY_BY_LABEL = Object.fromEntries(RECEIVING_STATUSES.map((s) => [s.label, s.key]));

export function normalizeReceivingStatus(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (LABEL_BY_KEY[text]) return text;
  if (text === "بانتظار الاستلام") return "pending";
  if (text === "استلام جزئي") return "partial";
  if (text === "مكتمل" || text === "تم التوريد") return "complete";
  return "";
}

export function statusLabel(key) {
  return LABEL_BY_KEY[String(key || "").trim()] || "";
}

export function parseStatuses(url, param = "statuses") {
  const raw = [];
  for (const value of url.searchParams.getAll(param)) raw.push(value);
  if (!url.searchParams.has(param)) {
    for (const value of url.searchParams.getAll("status")) raw.push(value);
  }
  const keys = [];
  for (const chunk of raw) {
    for (const part of String(chunk || "").split(",")) {
      const key = normalizeReceivingStatus(part);
      if (key && !keys.includes(key)) keys.push(key);
    }
  }
  return keys;
}

export function statusLabels(keys) {
  return (keys || []).map(statusLabel).filter(Boolean);
}
