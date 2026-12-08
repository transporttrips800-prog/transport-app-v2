export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function money(value, currency = "ر.س") {
  const n = Number(value || 0);
  const text = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
  return currency ? `${text} ${currency}` : text;
}

export function number(value) {
  const n = Number(value || 0);
  return new Intl.NumberFormat("en-US").format(Number.isFinite(n) ? n : 0);
}

export function date(value) {
  if (!value) return "—";
  const text = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return esc(text);
  return text;
}

export function dateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return esc(value);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function statusClass(status) {
  const s = String(status || "");
  if (s.includes("ملغ") || s.includes("مرفوض") || s.includes("خطأ")) return "danger";
  if (s.includes("بانتظار") || s.includes("لم ") || s.includes("جزئي") || s.includes("في انتظار")) return "warning";
  if (s.includes("تم") || s.includes("مكتمل") || s.includes("معتمد") || s.includes("نشط") || s.includes("صرف")) return "success";
  if (s.includes("جديد") || s.includes("جارية") || s.includes("مورد")) return "info";
  return "";
}

export function badge(status) {
  const s = String(status || "—");
  return `<span class="badge ${statusClass(s)}">${esc(s)}</span>`;
}

export function percent(value) {
  return `${number(value)}%`;
}
