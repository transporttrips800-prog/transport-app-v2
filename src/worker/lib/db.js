export function nowIso() {
  return new Date().toISOString();
}

export function today() {
  return nowIso().slice(0, 10);
}

export async function all(env, sql, ...params) {
  const result = await env.DB.prepare(sql).bind(...params).all();
  return result.results || [];
}

export async function first(env, sql, ...params) {
  return await env.DB.prepare(sql).bind(...params).first();
}

export async function run(env, sql, ...params) {
  return await env.DB.prepare(sql).bind(...params).run();
}

export async function batch(env, statements) {
  return await env.DB.batch(statements);
}

export function placeholders(count) {
  return Array.from({ length: count }, () => "?").join(", ");
}

export function bool(value) {
  return value ? 1 : 0;
}

export function money(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function num(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

export function asInt(value, fallback = 0) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeSearch(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ");
}

export async function nextId(env, table, column = "id") {
  const row = await first(env, `SELECT COALESCE(MAX(${column}), 0) + 1 AS next FROM ${table}`);
  return row?.next || 1;
}

export async function setting(env, key, fallback = "") {
  const row = await first(env, "SELECT value FROM settings WHERE key = ?", key);
  return row?.value ?? fallback;
}

export async function nextTripNo(env) {
  const row = await first(env, "SELECT COALESCE(MAX(trip_no), 0) + 1 AS next FROM trips");
  return row?.next || 1;
}

export async function nextDocNo(env, type, date) {
  const d = new Date(date || today());
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const period = Number(yy + mm);
  const key = String(type) + String(period);
  const row = await first(env, "SELECT last_seq FROM counters WHERE key = ?", key);
  let seq = Number(row?.last_seq || 0);
  const maxRow = await first(
    env,
    `SELECT MAX(CAST(substr(${type === 1 ? "order_no" : type === 2 ? "receipt_no" : "voucher_no"}, -3) AS INTEGER)) AS max_seq
       FROM ${type === 1 ? "orders" : type === 2 ? "receipts" : "vouchers"}
      WHERE substr(${type === 1 ? "order_no" : type === 2 ? "receipt_no" : "voucher_no"}, 1, 5) = ?`,
    String(type) + String(period)
  );
  seq = Math.max(seq, Number(maxRow?.max_seq || 0));
  const next = seq + 1;
  return {
    key,
    type,
    period,
    next,
    no: String(type) + String(period) + String(next).padStart(3, "0"),
  };
}

export async function bumpCounter(env, counter) {
  await run(
    env,
    `INSERT INTO counters (key, type, period, last_seq) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET last_seq = excluded.last_seq`,
    counter.key,
    counter.type,
    counter.period,
    counter.next
  );
}
