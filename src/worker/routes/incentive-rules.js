import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, money, nextId, num, nowIso, run } from "../lib/db.js";
import { requirePermission } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import {
  computeIncentiveBase,
  incentiveRuleBaseModes,
  normalizePayoutCycle,
  payoutCycleLabel,
  resolveIncentiveRule,
  toIsoDateTime,
} from "../lib/incentives.js";
import { integerValue, numberValue, str } from "../lib/validate.js";

function normalizeCategory(value) {
  const text = String(value || "").trim().toLowerCase();
  return ["domestic", "foreign", "all", "داخلي", "دولي", "الكل"].includes(text)
    ? (text === "داخلي" ? "domestic" : text === "دولي" ? "foreign" : text === "الكل" ? "all" : text)
    : "all";
}

function normalizeBeneficiary(value) {
  const text = String(value || "").trim();
  return ["driver", "supervisor", "manager"].includes(text) ? text : "driver";
}

function normalizeBaseMode(value) {
  const allowed = incentiveRuleBaseModes().map(([key]) => key);
  return allowed.includes(String(value || "")) ? String(value) : "after_expenses_commission";
}

export default function incentiveRulesRoutes(router) {
  router.get("/api/incentive-rules", async ({ request, env, url }) => {
    await requirePermission(env, request, "adminIncentiveRules");
    const baseWhere = [];
    const baseParams = [];
    const beneficiary = url.searchParams.get("beneficiary");
    if (beneficiary) {
      baseWhere.push("beneficiary_type = ?");
      baseParams.push(normalizeBeneficiary(beneficiary));
    }
    const category = url.searchParams.get("category");
    if (category) {
      baseWhere.push("category = ?");
      baseParams.push(normalizeCategory(category));
    }
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      baseWhere.push("(inc_type LIKE ? OR name LIKE ? OR notes LIKE ? OR base_mode LIKE ? OR beneficiary_type LIKE ? OR category LIKE ?)");
      const like = `%${q}%`;
      baseParams.push(like, like, like, like, like, like);
    }
    const baseSql = baseWhere.length ? `WHERE ${baseWhere.join(" AND ")}` : "";

    const countRows = await all(
      env,
      `SELECT active, COUNT(*) AS count FROM incentive_rules ${baseSql} GROUP BY active`,
      ...baseParams
    );
    const counts = { "": 0, "1": 0, "0": 0 };
    for (const row of countRows) {
      const count = Number(row.count || 0);
      const key = Number(row.active) ? "1" : "0";
      counts[key] += count;
      counts[""] += count;
    }

    const where = [...baseWhere];
    const params = [...baseParams];
    const rawActive = url.searchParams.has("active") ? url.searchParams.get("active") : url.searchParams.get("status");
    const active = rawActive === null || rawActive === undefined ? "" : String(rawActive);
    if (active === "1" || active === "0") {
      where.push("active = ?");
      params.push(Number(active));
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const totalRow = await first(env, `SELECT COUNT(*) AS total FROM incentive_rules ${whereSql}`, ...params);
    const total = Number(totalRow?.total || 0);

    const limitParam = url.searchParams.get("limit");
    const offsetParam = url.searchParams.get("offset");
    const hasPaging = limitParam !== null || offsetParam !== null;
    let pagingSql = "";
    const itemParams = [...params];
    if (hasPaging) {
      const limit = Math.min(1000, Math.max(1, Number(limitParam || 500) || 500));
      const offset = Math.max(0, Number(offsetParam || 0) || 0);
      pagingSql = " LIMIT ? OFFSET ?";
      itemParams.push(limit, offset);
    }
    const items = await all(
      env,
      `SELECT * FROM incentive_rules ${whereSql}
        ORDER BY beneficiary_type, category, effective_from DESC, id DESC${pagingSql}`,
      ...itemParams
    );
    const incTypes = await all(env, "SELECT DISTINCT inc_type FROM incentive_rules WHERE inc_type IS NOT NULL AND inc_type != '' ORDER BY inc_type");
    return ok({
      items,
      total,
      counts,
      inc_types: incTypes.map((row) => row.inc_type),
      base_modes: incentiveRuleBaseModes().map(([value, label]) => ({ value, label })),
      cycles: [
        { value: "monthly", label: payoutCycleLabel("monthly") },
        { value: "semimonthly", label: payoutCycleLabel("semimonthly") },
      ],
    });
  });

  router.get("/api/incentive-diffs", async ({ request, env, url }) => {
    await requirePermission(env, request, "reportView");
    const where = [];
    const params = [];
    const from = String(url.searchParams.get("from") || "").trim();
    const to = String(url.searchParams.get("to") || "").trim();
    const driverId = url.searchParams.get("driver_id");
    const status = String(url.searchParams.get("status") || "").trim();
    if (from) { where.push("t.date >= ?"); params.push(from); }
    if (to) { where.push("t.date <= ?"); params.push(to); }
    if (driverId) { where.push("t.driver_id = ?"); params.push(Number(driverId)); }
    if (status) { where.push("d.status = ?"); params.push(status); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const items = await all(
      env,
      `SELECT d.*, t.trip_no, t.date, t.customer_id, t.driver_id,
              c.name AS customer_name, dr.name AS driver_name,
              v.status AS voucher_status
         FROM incentive_diffs d
         LEFT JOIN trips t ON t.id = d.trip_id
         LEFT JOIN customers c ON c.id = t.customer_id
         LEFT JOIN drivers dr ON dr.id = t.driver_id
         LEFT JOIN vouchers v ON v.voucher_no = d.voucher_no
         ${whereSql}
        ORDER BY t.date DESC, d.id DESC
        LIMIT 500`,
      ...params
    );
    const summary = items.reduce((acc, item) => {
      const value = money(item.amount);
      acc.total = money(acc.total + value);
      acc.count += 1;
      if (String(item.status || "") !== "مسدد") acc.pending = money(acc.pending + value);
      return acc;
    }, { total: 0, count: 0, pending: 0 });
    return ok({ items, summary });
  });

  router.get("/api/incentive-rules/preview", async ({ request, env, url }) => {
    await requirePermission(env, request, "adminIncentiveRules");
    const beneficiary = normalizeBeneficiary(url.searchParams.get("beneficiary"));
    const incType = String(url.searchParams.get("inc_type") || "*");
    const category = normalizeCategory(url.searchParams.get("category"));
    const date = String(url.searchParams.get("date") || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const rate = num(url.searchParams.get("rate"));
    const baseMode = normalizeBaseMode(url.searchParams.get("base_mode"));
    const amount = num(url.searchParams.get("amount") || 1000);
    const expenses = num(url.searchParams.get("expenses") || 100);
    const commission = num(url.searchParams.get("commission") || 200);
    const current = await resolveIncentiveRule(env, {
      beneficiary,
      incType,
      category: category === "all" ? "domestic" : category,
      date,
    });
    const currentMode = current?.base_mode || baseMode;
    const currentRate = current ? num(current.rate) : 0;
    const base = computeIncentiveBase(baseMode, { amount, expenses, commission });
    return ok({
      date,
      current: current
        ? { rule_id: current.id, rate: currentRate, base_mode: currentMode, effective_from: current.effective_from }
        : null,
      proposed: { rate, base_mode: baseMode, category, inc_type: incType },
      sample: {
        amount,
        expenses,
        commission,
        base,
        current_value: money((computeIncentiveBase(currentMode, { amount, expenses, commission }) * currentRate) / 100),
        proposed_value: money((base * rate) / 100),
      },
    });
  });

  router.post("/api/incentive-rules", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "adminIncentiveRules");
    const body = await readJson(request);
    const beneficiary = normalizeBeneficiary(body.beneficiary_type);
    const incType = str(body.inc_type, "نوع الحافز", { max: 100 }) || "*";
    const category = normalizeCategory(body.category);
    const rate = numberValue(body.rate, "النسبة", { required: true, min: 0 });
    if (rate > 100) throw new HttpError(400, "النسبة لا تكون أكبر من 100.", "validation");
    const baseMode = normalizeBaseMode(body.base_mode);
    const effectiveFrom = toIsoDateTime(body.effective_from || nowIso(), nowIso());
    const effectiveTo = body.effective_to ? toIsoDateTime(body.effective_to, "") : "";
    if (effectiveTo && effectiveTo < effectiveFrom) {
      throw new HttpError(400, "تاريخ نهاية السريان يجب أن يكون بعد تاريخ البداية.", "validation");
    }
    const duplicate = await first(
      env,
      `SELECT id FROM incentive_rules
        WHERE beneficiary_type = ? AND inc_type = ? AND category = ? AND effective_from = ?`,
      beneficiary, incType, category, effectiveFrom
    );
    if (duplicate) {
      throw new HttpError(409, "توجد قاعدة أخرى بنفس النوع والفئة وتاريخ السريان. اختر تاريخًا مختلفًا.", "duplicate");
    }
    const id = await nextId(env, "incentive_rules");
    const payoutCycle = normalizePayoutCycle(body.payout_cycle || body.cycle);
    const cycleDay = Math.min(28, Math.max(1, Number(body.cycle_day || body.payout_cycle_day || 1)));
    await run(
      env,
      `INSERT INTO incentive_rules
        (id, beneficiary_type, inc_type, name, category, rate, base_mode, active, effective_from,
         effective_to, payout_cycle, cycle_day, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, beneficiary, incType,
      str(body.name, "الاسم", { max: 150 }) || (beneficiary === "driver" ? incType : beneficiary),
      category, rate, baseMode, body.active === undefined ? 1 : (Number(body.active) ? 1 : 0),
      effectiveFrom, effectiveTo, payoutCycle, cycleDay,
      str(body.notes, "ملاحظات", { max: 1000 }), user.name, nowIso(), nowIso()
    );
    // Versioning: any earlier version of the same rule stops at the new version's
    // effective date so history keeps using the old terms and the new terms
    // (including deactivation) apply only from effectiveFrom onward.
    await run(
      env,
      `UPDATE incentive_rules
          SET effective_to = ?, updated_at = ?
        WHERE id != ? AND beneficiary_type = ? AND inc_type = ? AND category = ?
          AND effective_from < ?
          AND (COALESCE(effective_to, '') = '' OR effective_to > ?)`,
      effectiveFrom, nowIso(), id, beneficiary, incType, category, effectiveFrom, effectiveFrom
    );
    await audit(env, user, "حوافز", "إضافة نسخة قاعدة حافز", String(id), `${beneficiary} · ${category} · ${rate}% · ${baseMode}`);
    return ok({ item: await first(env, "SELECT * FROM incentive_rules WHERE id = ?", id) }, 201);
  });

  router.patch("/api/incentive-rules/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "adminIncentiveRules");
    const current = await first(env, "SELECT * FROM incentive_rules WHERE id = ?", Number(params.id));
    if (!current) throw new HttpError(404, "قاعدة الحافز غير موجودة.", "not_found");
    const body = await readJson(request);
    const beneficiary = body.beneficiary_type !== undefined ? normalizeBeneficiary(body.beneficiary_type) : current.beneficiary_type;
    const incType = body.inc_type !== undefined ? (str(body.inc_type, "نوع الحافز", { max: 100 }) || "*") : current.inc_type;
    const category = body.category !== undefined ? normalizeCategory(body.category) : current.category;
    const rate = body.rate !== undefined ? numberValue(body.rate, "النسبة", { min: 0 }) : num(current.rate);
    if (rate > 100) throw new HttpError(400, "النسبة لا تكون أكبر من 100.", "validation");
    const baseMode = body.base_mode !== undefined ? normalizeBaseMode(body.base_mode) : current.base_mode;
    const effectiveFrom = body.effective_from !== undefined ? toIsoDateTime(body.effective_from, current.effective_from) : current.effective_from;
    const effectiveTo = body.effective_to !== undefined ? (body.effective_to ? toIsoDateTime(body.effective_to, "") : "") : (current.effective_to || "");
    if (effectiveTo && effectiveTo < effectiveFrom) {
      throw new HttpError(400, "تاريخ نهاية السريان يجب أن يكون بعد تاريخ البداية.", "validation");
    }
    await run(
      env,
      `UPDATE incentive_rules SET beneficiary_type = ?, inc_type = ?, name = ?, category = ?,
        rate = ?, base_mode = ?, active = ?, effective_from = ?, effective_to = ?,
        payout_cycle = ?, cycle_day = ?, notes = ?, updated_at = ? WHERE id = ?`,
      beneficiary, incType,
      body.name !== undefined ? str(body.name, "الاسم", { max: 150 }) : current.name,
      category, rate, baseMode,
      body.active !== undefined ? (Number(body.active) ? 1 : 0) : current.active,
      effectiveFrom, effectiveTo,
      body.payout_cycle !== undefined ? normalizePayoutCycle(body.payout_cycle) : current.payout_cycle,
      body.cycle_day !== undefined ? Math.min(28, Math.max(1, integerValue(body.cycle_day, "يوم الصرف", { min: 1 }))) : current.cycle_day,
      body.notes !== undefined ? str(body.notes, "ملاحظات", { max: 1000 }) : current.notes,
      nowIso(), current.id
    );
    await audit(env, user, "حوافز", "تعديل قاعدة حافز", String(current.id), `${beneficiary} · ${category} · ${rate}%`);
    return ok({ item: await first(env, "SELECT * FROM incentive_rules WHERE id = ?", current.id) });
  });
}
