import { all, first, money, num, setting } from "./db.js";

export function nowDateTime() {
  return new Date().toISOString();
}

export function toIsoDateTime(value, fallback = "") {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw}T00:00:00.000Z`;
  // <input type="datetime-local"> values are local wall-clock times. Parse them
  // as local time (no trailing Z) and persist the equivalent UTC instant.
  const local = raw.replace(" ", "T");
  let candidate = local;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) candidate = `${local}:00`;
  else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(local)) candidate = `${local}.000`;
  const parsed = new Date(candidate);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return raw;
}

export function effectiveAtForDate(date) {
  const day = String(date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return `${day}T23:59:59.999Z`;
}

export function normalizePayoutCycle(value) {
  const text = String(value || "").trim().toLowerCase();
  if (["semimonthly", "15", "15days", "biweekly", "نصف شهري", "كل 15 يوم", "كل 15 يومًا"].includes(text)) return "semimonthly";
  return "monthly";
}

export function payoutCycleLabel(value) {
  return normalizePayoutCycle(value) === "semimonthly" ? "كل 15 يومًا" : "شهري";
}

export function payoutCycleText(value) {
  const cycle = normalizePayoutCycle(value);
  return cycle === "semimonthly" ? "15 يومًا (نصف شهري — 1-15 و16-نهاية الشهر)" : "شهري (فاتورة كل شهر)";
}

export function incentiveRuleBaseModes() {
  return [
    ["trip_amount", "مبلغ الرحلة كاملًا"],
    ["after_commission", "بعد عمولة المكتب"],
    ["after_expenses", "مبلغ الرحلة (المصروفات التشغيلية لا تُخصم)"],
    ["after_expenses_commission", "بعد عمولة المكتب (المصروفات التشغيلية لا تُخصم)"],
    ["after_driver", "بعد عمولة المكتب وحافز السائق"],
    ["after_supervisor", "بعد عمولة المكتب وحافز السائق والمشرف"],
    ["after_manager", "بعد عمولة المكتب وحوافز السائق والمشرف والمدير"],
  ];
}

export async function resolveIncentiveRule(env, { beneficiary, incType = "*", category = "domestic", date }) {
  const at = effectiveAtForDate(date);
  const cat = category === "foreign" ? "foreign" : "domestic";
  return await first(
    env,
    `SELECT * FROM incentive_rules
      WHERE beneficiary_type = ? AND active = 1
        AND effective_from <= ?
        AND (COALESCE(effective_to, '') = '' OR effective_to >= ?)
        AND category IN (?, 'all')
        AND (inc_type = ? OR inc_type = '*' OR COALESCE(inc_type, '') = '')
      ORDER BY CASE WHEN inc_type = ? THEN 0 WHEN inc_type = '*' THEN 1 ELSE 2 END,
               CASE WHEN category = ? THEN 0 ELSE 1 END,
               effective_from DESC, id DESC
      LIMIT 1`,
    beneficiary,
    at, at,
    cat,
    incType,
    incType,
    cat
  );
}

export function periodClosedForDate(tripDate, cycle, todayDate = new Date().toISOString().slice(0, 10)) {
  const date = String(tripDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  const normalized = normalizePayoutCycle(cycle);
  let end;
  if (normalized === "semimonthly") {
    if (d <= 15) end = new Date(Date.UTC(y, m - 1, 15));
    else end = new Date(Date.UTC(y, m, 0));
  } else {
    end = new Date(Date.UTC(y, m, 0));
  }
  return end.toISOString().slice(0, 10) < String(todayDate).slice(0, 10);
}

export function periodLabelForDate(tripDate, cycle) {
  const date = String(tripDate || "").slice(0, 10);
  const normalized = normalizePayoutCycle(cycle);
  if (normalized === "semimonthly") {
    const [y, m, d] = date.split("-").map(Number);
    return `${y}-${String(m).padStart(2, "0")} (${d <= 15 ? "1-15" : "16-نهاية الشهر"})`;
  }
  return date.slice(0, 7);
}

export function computeIncentiveBase(mode, ctx) {
  const amount = num(ctx.amount);
  const commission = num(ctx.commission);
  const driver = num(ctx.driverIncentive);
  const supervisor = num(ctx.supervisorIncentive);
  const manager = num(ctx.managerIncentive);
  // Operational expenses (trip-level or general) never reduce the driver
  // incentive base or the supervisor/manager ladder. Only the office
  // commission and previously earned incentives are deducted, according to
  // the chosen mode. ctx.expenses is intentionally ignored here.
  switch (mode) {
    case "trip_amount": return Math.max(0, amount);
    case "after_commission": return Math.max(0, amount - commission);
    case "after_expenses": return Math.max(0, amount);
    case "after_driver": return Math.max(0, amount - commission - driver);
    case "after_supervisor": return Math.max(0, amount - commission - driver - supervisor);
    case "after_manager": return Math.max(0, amount - commission - driver - supervisor - manager);
    case "after_expenses_commission":
    default: return Math.max(0, amount - commission);
  }
}

export async function seedOrUpdateDefaultRules(env) {
  const incTypes = await all(env, "SELECT * FROM inc_types");
  for (const it of incTypes) {
    const existing = await first(
      env,
      `SELECT id FROM incentive_rules WHERE beneficiary_type = 'driver' AND inc_type = ? AND category = 'all' LIMIT 1`,
      it.name
    );
    if (!existing) {
      const next = await first(env, "SELECT COALESCE(MAX(id),0)+1 AS id FROM incentive_rules").then((r) => r.id);
      await env.DB.prepare(
        `INSERT INTO incentive_rules (id, beneficiary_type, inc_type, name, category, rate, base_mode, active, effective_from, payout_cycle, cycle_day, notes)
         VALUES (?, 'driver', ?, ?, 'all', ?, 'after_expenses_commission', ?, '2026-01-01T00:00:00.000Z', ?, ?, 'قاعدة افتراضية')`
      ).bind(next, it.name, it.name, num(it.rate), it.active ? 1 : 0, normalizePayoutCycle(it.payout_cycle), Number(it.payout_cycle_day || 1)).run();
    }
  }
  const sup = await first(env, "SELECT id FROM incentive_rules WHERE beneficiary_type = 'supervisor' AND inc_type = '*' AND category = 'all' LIMIT 1");
  if (!sup) {
    const id = await first(env, "SELECT COALESCE(MAX(id),0)+1 AS id FROM incentive_rules").then((r) => r.id);
    await env.DB.prepare(
      `INSERT INTO incentive_rules (id, beneficiary_type, inc_type, name, category, rate, base_mode, active, effective_from, payout_cycle, cycle_day, notes)
       VALUES (?, 'supervisor', '*', 'حافز المشرف', 'all', ?, 'after_driver', 1, '2026-01-01T00:00:00.000Z', 'monthly', 1, 'قاعدة افتراضية')`
    ).bind(id, num(await setting(env, "نسبة_المشرف", "0"))).run();
  }
  const mgr = await first(env, "SELECT id FROM incentive_rules WHERE beneficiary_type = 'manager' AND inc_type = '*' AND category = 'all' LIMIT 1");
  if (!mgr) {
    const id = await first(env, "SELECT COALESCE(MAX(id),0)+1 AS id FROM incentive_rules").then((r) => r.id);
    await env.DB.prepare(
      `INSERT INTO incentive_rules (id, beneficiary_type, inc_type, name, category, rate, base_mode, active, effective_from, payout_cycle, cycle_day, notes)
       VALUES (?, 'manager', '*', 'حافز المدير', 'all', ?, 'after_supervisor', 1, '2026-01-01T00:00:00.000Z', 'monthly', 1, 'قاعدة افتراضية')`
    ).bind(id, num(await setting(env, "نسبة_المدير", "0"))).run();
  }
}
