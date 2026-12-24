import { HttpError } from "./http.js";
import { all, first, nextId, nowIso, run } from "./db.js";

export function normalizeArabic(value) {
  let text = String(value ?? "").trim();
  text = text.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "");
  text = text.replace(/[أإآٱ]/g, "ا");
  text = text.replace(/ى/g, "ي").replace(/ة/g, "ه");
  text = text.replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/ء/g, "");
  text = text.replace(/[-‐‑‒–—_/\\،,.;:()\[\]{}]/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  return text;
}

function levenshtein(a, b) {
  const s = String(a || "");
  const t = String(b || "");
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const prev = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i += 1) {
    let left = i;
    let diag = i - 1;
    for (let j = 1; j <= t.length; j += 1) {
      const up = prev[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      const val = Math.min(up + 1, left + 1, diag + cost);
      diag = up;
      left = val;
      prev[j] = val;
    }
  }
  return prev[t.length];
}

function scorePlace(row, normQuery) {
  const target = row.normalized || normalizeArabic(row.name);
  if (!normQuery) return { score: 10, distance: 0, near: false };
  if (target === normQuery) return { score: 0, distance: 0, near: false };
  const distance = levenshtein(target, normQuery);
  if (target.startsWith(normQuery)) return { score: 1, distance, near: false };
  if (target.includes(normQuery) || normQuery.includes(target)) return { score: 2, distance, near: false };
  const aliases = String(row.aliases || "")
    .split(/[,،;|]/)
    .map((x) => normalizeArabic(x))
    .filter(Boolean);
  if (aliases.some((a) => a === normQuery || a.startsWith(normQuery) || a.includes(normQuery))) {
    return { score: 1.5, distance: 0, near: false };
  }
  const maxDistance = Math.max(1, Math.min(3, Math.floor(Math.max(target.length, normQuery.length) / 3)));
  if (distance <= maxDistance) return { score: 3, distance, near: true };
  // Common prefix/suffix similarity.
  let common = 0;
  for (let i = 0; i < Math.min(target.length, normQuery.length); i += 1) {
    if (target[i] === normQuery[i]) common += 1;
    else break;
  }
  const ratio = common / Math.max(target.length, normQuery.length, 1);
  if (ratio >= 0.6) return { score: 4, distance, near: true };
  return null;
}

export async function suggestPlaces(env, q = "", kind = "all", limit = 20) {
  const rows = await all(
    env,
    `SELECT id, name, normalized, kind, country, status, aliases
       FROM place_dictionary
      ORDER BY CASE status WHEN 'معتمد' THEN 0 WHEN 'مقترح' THEN 1 ELSE 2 END, name`
  );
  const normQ = normalizeArabic(q);
  const wantedKind = ["domestic", "foreign"].includes(kind) ? kind : "";
  const scored = [];
  for (const row of rows) {
    if (wantedKind && row.kind !== wantedKind) continue;
    const result = scorePlace(row, normQ);
    if (!result) continue;
    scored.push({ ...row, ...result });
  }
  scored.sort((a, b) =>
    a.score - b.score || a.distance - b.distance ||
    Number(String(a.status) !== "معتمد") - Number(String(b.status) !== "معتمد") ||
    String(a.name).localeCompare(String(b.name), "ar")
  );
  const domestic = scored.filter((row) => row.kind === "domestic").slice(0, limit);
  const foreign = scored.filter((row) => row.kind === "foreign").slice(0, limit);
  return { domestic, foreign, near: scored.filter((row) => row.near).slice(0, limit) };
}

export async function findPlace(env, name) {
  const norm = normalizeArabic(name);
  if (!norm) return null;
  return await first(
    env,
    `SELECT * FROM place_dictionary WHERE normalized = ?
      ORDER BY CASE status WHEN 'معتمد' THEN 0 WHEN 'مقترح' THEN 1 ELSE 2 END,
               CASE kind WHEN 'foreign' THEN 0 ELSE 1 END, id
      LIMIT 1`,
    norm
  );
}

export async function resolvePlace(env, rawName, user = null, { create = true } = {}) {
  const cleaned = String(rawName ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!cleaned) throw new HttpError(400, "اسم المكان مطلوب.", "validation");
  const norm = normalizeArabic(cleaned);
  let row = await findPlace(env, cleaned);
  if (row) {
    await run(env, "UPDATE place_dictionary SET usage_count = COALESCE(usage_count, 0) + 1, updated_at = ? WHERE id = ?", nowIso(), row.id).catch(() => {});
    return {
      id: row.id,
      input: cleaned,
      name: row.name,
      kind: row.kind || "domestic",
      status: row.status || "معتمد",
      pending: String(row.status || "معتمد") !== "معتمد",
      created: false,
    };
  }
  if (!create) {
    return { id: null, input: cleaned, name: cleaned, kind: "domestic", status: "مقترح", pending: false, created: false, missing: true };
  }
  const id = await nextId(env, "place_dictionary");
  const country = "السعودية";
  await run(
    env,
    `INSERT INTO place_dictionary (id, name, normalized, kind, country, status, aliases, usage_count, created_by, created_at, updated_at)
     VALUES (?, ?, ?, 'domestic', ?, 'مقترح', '', 1, ?, ?, ?)`,
    id, cleaned, norm, country, user?.name || "", nowIso(), nowIso()
  );
  return {
    id,
    input: cleaned,
    name: cleaned,
    kind: "domestic",
    status: "مقترح",
    pending: true,
    created: true,
  };
}

export async function createPlace(env, { name, kind, country = "", aliases = "", status = "مقترح", user = null } = {}) {
  const cleaned = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!cleaned) throw new HttpError(400, "اسم المدينة أو الدولة مطلوب.", "validation");
  const normalized = normalizeArabic(cleaned);
  if (!normalized) throw new HttpError(400, "اسم المدينة أو الدولة غير صالح.", "validation");
  const placeKind = kind === "foreign" ? "foreign" : "domestic";
  const existing = await first(
    env,
    `SELECT * FROM place_dictionary WHERE normalized = ? AND kind = ? LIMIT 1`,
    normalized, placeKind
  );
  if (existing) {
    throw new HttpError(409, `المكان «${existing.name}» موجود بالفعل في قاموس ${placeKind === "foreign" ? "الدول الخارجية" : "المدن المحلية"}.`, "duplicate");
  }
  const other = await first(env, "SELECT * FROM place_dictionary WHERE normalized = ? LIMIT 1", normalized);
  if (other) {
    throw new HttpError(409, `الاسم موجود في القائمة الأخرى باسم «${other.name}» (${other.kind === "foreign" ? "دولة خارجية" : "مدينة محلية"}).`, "duplicate");
  }
  const id = await nextId(env, "place_dictionary");
  const countryValue = placeKind === "foreign" ? (String(country || "").trim() || cleaned) : (String(country || "").trim() || "السعودية");
  await run(
    env,
    `INSERT INTO place_dictionary (id, name, normalized, kind, country, status, aliases, usage_count, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    id, cleaned, normalized, placeKind, countryValue, status === "معتمد" ? "معتمد" : "مقترح",
    String(aliases || "").trim().slice(0, 500), user?.name || "", nowIso(), nowIso()
  );
  return await first(env, "SELECT * FROM place_dictionary WHERE id = ?", id);
}

export async function resolveTripPlaces(env, fromPlace, toPlace, user = null, { create = true } = {}) {
  const from = await resolvePlace(env, fromPlace, user, { create });
  const to = await resolvePlace(env, toPlace, user, { create });
  const category = ["foreign"].includes(from.kind) || ["foreign"].includes(to.kind) ? "دولي" : "داخلي";
  return {
    from,
    to,
    category,
    pending: Boolean(from.pending || to.pending),
  };
}

export async function confirmPlaces(env, names = []) {
  for (const name of names) {
    const norm = normalizeArabic(name);
    if (!norm) continue;
    // Confirm both domestic and foreign proposed entries sharing the normalized name
    // only when unambiguous; normally normalized names are unique across kinds.
    await run(env, "UPDATE place_dictionary SET status = 'معتمد', updated_at = ? WHERE normalized = ? AND status = 'مقترح'", nowIso(), norm);
  }
}

export async function classifyPlaceKind(env, name) {
  const row = await findPlace(env, name);
  return row?.kind === "foreign" ? "foreign" : "domestic";
}

export function categoryToRuleKind(category) {
  return String(category || "") === "دولي" ? "foreign" : "domestic";
}
