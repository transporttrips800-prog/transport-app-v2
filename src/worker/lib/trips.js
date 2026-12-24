import { first, money, num, setting } from "./db.js";
import { resolveTripPlaces, classifyPlaceKind, categoryToRuleKind } from "./places.js";
import {
  resolveIncentiveRule,
  computeIncentiveBase,
  nowDateTime,
  normalizePayoutCycle,
} from "./incentives.js";

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function yearOf(date) {
  const d = new Date(String(date || today()) + "T00:00:00Z");
  return Number.isFinite(d.getUTCFullYear()) ? d.getUTCFullYear() : new Date().getUTCFullYear();
}

export async function defaultIncType(env, tripCategory = "داخلي") {
  const active = await first(env, "SELECT * FROM inc_types WHERE active = 1 ORDER BY sort_order, id LIMIT 1");
  if (tripCategory === "دولي") {
    const foreign = await first(
      env,
      `SELECT * FROM inc_types WHERE active = 1
        AND (name LIKE '%5%' OR rate = 5)
        ORDER BY is_default = 0, sort_order, id LIMIT 1`
    );
    if (foreign) return foreign;
  }
  return (
    (await first(env, "SELECT * FROM inc_types WHERE is_default = 1 AND active = 1 ORDER BY sort_order, id LIMIT 1")) ||
    active
  );
}

function overrideValue(value) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

export async function calculateTrip(env, input, canApprove, options = {}) {
  const amount = money(input.amount);
  const expenses = money(input.expenses);
  const commission = money(input.commission_amount ?? input.commission);
  const date = String(input.date || today()).slice(0, 10);
  const preview = Boolean(options.preview);
  const user = options.user || input._user || null;

  let placeInfo;
  if (input._skip_places) {
    const fromKind = input.from_place_kind || await classifyPlaceKind(env, input.from_place);
    const toKind = input.to_place_kind || await classifyPlaceKind(env, input.to_place);
    placeInfo = {
      from: { name: String(input.from_place || "").trim(), kind: fromKind, pending: Boolean(input.places_pending) },
      to: { name: String(input.to_place || "").trim(), kind: toKind, pending: Boolean(input.places_pending) },
      category: fromKind === "foreign" || toKind === "foreign" ? "دولي" : "داخلي",
      pending: Number(input.places_pending || 0) === 1,
    };
  } else {
    placeInfo = await resolveTripPlaces(env, input.from_place, input.to_place, user, { create: !preview });
    if (preview) {
      // Never create entries during preview; still derive the category from the dictionary.
      placeInfo.from.pending = false;
      placeInfo.to.pending = false;
      placeInfo.pending = Number(input.places_pending || 0) === 1;
    }
  }
  const tripCategory = placeInfo.category;
  const ruleKind = categoryToRuleKind(tripCategory);

  let incType = null;
  if (input.incentive_type) {
    incType = await first(env, "SELECT * FROM inc_types WHERE name = ? AND active = 1", input.incentive_type);
  }
  if (!incType) incType = await defaultIncType(env, tripCategory);
  if (!incType) {
    incType = { name: "بدون حافز", rate: 0, payout_cycle: "monthly", payout_cycle_day: 1 };
  }

  let customer = null;
  let root = null;
  if (input.customer_id) {
    customer = await first(env, "SELECT * FROM customers WHERE id = ?", Number(input.customer_id));
    if (customer?.root_id) {
      root = await first(env, "SELECT * FROM customer_roots WHERE id = ?", Number(customer.root_id));
    }
  }
  const isOwnClient = String(root?.type || "").includes("خاص") || String(customer?.supply_account || "") === "لا يحسب";
  const clientType = isOwnClient ? "خاص بالشركة" : "خارجي";
  const pending = !canApprove;

  const driverRule = await resolveIncentiveRule(env, {
    beneficiary: "driver",
    incType: incType.name,
    category: ruleKind,
    date,
  });
  const driverOverride = overrideValue(input.driver_rate_override);
  let driverRate = driverRule ? num(driverRule.rate) : num(incType.rate);
  if (driverOverride !== null) driverRate = driverOverride;
  if (isOwnClient) driverRate = 0;
  let driverBaseMode = driverRule?.base_mode || "after_expenses_commission";
  if (["after_driver", "after_supervisor", "after_manager"].includes(driverBaseMode)) {
    driverBaseMode = "after_expenses_commission";
  }
  const driverBase = computeIncentiveBase(driverBaseMode, { amount, expenses, commission });
  const incentiveValue = pending || isOwnClient ? 0 : money((driverBase * driverRate) / 100);

  const supervisorRule = await resolveIncentiveRule(env, {
    beneficiary: "supervisor",
    incType: incType.name,
    category: ruleKind,
    date,
  });
  const supervisorOverride = overrideValue(input.supervisor_rate_override);
  const supervisorRate = supervisorOverride !== null
    ? supervisorOverride
    : supervisorRule ? num(supervisorRule.rate) : num(await setting(env, "نسبة_المشرف", "0"));
  const supervisorBaseMode = supervisorRule?.base_mode || "after_driver";
  const supervisorBase = computeIncentiveBase(supervisorBaseMode, {
    amount, expenses, commission, driverIncentive: incentiveValue,
  });
  const supervisorIncentive = pending ? 0 : money((supervisorBase * supervisorRate) / 100);

  const managerRule = await resolveIncentiveRule(env, {
    beneficiary: "manager",
    incType: incType.name,
    category: ruleKind,
    date,
  });
  const managerOverride = overrideValue(input.manager_rate_override);
  const managerRate = managerOverride !== null
    ? managerOverride
    : managerRule ? num(managerRule.rate) : num(await setting(env, "نسبة_المدير", "0"));
  const managerBaseMode = managerRule?.base_mode || "after_supervisor";
  const managerBase = computeIncentiveBase(managerBaseMode, {
    amount, expenses, commission, driverIncentive: incentiveValue, supervisorIncentive,
  });
  const managerIncentive = pending ? 0 : money((managerBase * managerRate) / 100);

  const netAmount = money(amount - expenses - commission - incentiveValue - supervisorIncentive - managerIncentive);
  const supplyAmount = isOwnClient ? 0 : money(amount - expenses);

  const payoutCycle = normalizePayoutCycle(incType.payout_cycle || driverRule?.payout_cycle || "monthly");
  const payoutCycleDay = Number(incType.payout_cycle_day || driverRule?.cycle_day || 1);
  const snapshot = {
    snapshot_version: 2,
    expense_policy: "excluded",
    calculated_at: nowDateTime(),
    trip_category: tripCategory,
    rule_category: ruleKind,
    commission_amount: commission,
    agent_name: String(input.agent_name || "").trim(),
    expenses,
    places: {
      from: { input: String(input.from_place || "").trim(), name: placeInfo.from.name, kind: placeInfo.from.kind, status: placeInfo.from.status || "" },
      to: { input: String(input.to_place || "").trim(), name: placeInfo.to.name, kind: placeInfo.to.kind, status: placeInfo.to.status || "" },
    },
    driver: {
      incentive_type: isOwnClient ? "بدون حافز" : incType.name,
      rate: driverRate,
      base_mode: driverBaseMode,
      base: driverBase,
      value: incentiveValue,
      rule_id: driverRule?.id || null,
      rule_rate: driverRule ? num(driverRule.rate) : num(incType.rate),
      rule_effective_from: driverRule?.effective_from || "",
      overridden: driverOverride !== null,
    },
    supervisor: {
      rate: supervisorRate,
      base_mode: supervisorBaseMode,
      base: supervisorBase,
      value: supervisorIncentive,
      rule_id: supervisorRule?.id || null,
      rule_rate: supervisorRule ? num(supervisorRule.rate) : null,
      rule_effective_from: supervisorRule?.effective_from || "",
      overridden: supervisorOverride !== null,
    },
    manager: {
      rate: managerRate,
      base_mode: managerBaseMode,
      base: managerBase,
      value: managerIncentive,
      rule_id: managerRule?.id || null,
      rule_rate: managerRule ? num(managerRule.rate) : null,
      rule_effective_from: managerRule?.effective_from || "",
      overridden: managerOverride !== null,
    },
    payout: {
      inc_type: isOwnClient ? "بدون حافز" : incType.name,
      payout_cycle: payoutCycle,
      payout_cycle_day: payoutCycleDay,
    },
  };

  return {
    date,
    year: yearOf(date),
    driver_id: input.driver_id ? Number(input.driver_id) : null,
    truck_id: input.truck_id ? Number(input.truck_id) : null,
    customer_id: input.customer_id ? Number(input.customer_id) : null,
    from_place: placeInfo.from.name || String(input.from_place || "").trim(),
    to_place: placeInfo.to.name || String(input.to_place || "").trim(),
    from_place_kind: placeInfo.from.kind || "domestic",
    to_place_kind: placeInfo.to.kind || "domestic",
    places_pending: placeInfo.pending ? 1 : 0,
    trip_category: tripCategory,
    client_type: clientType,
    amount,
    net_amount: netAmount,
    supply_amount: supplyAmount,
    expenses,
    commission_amount: commission,
    agent_name: String(input.agent_name || "").trim(),
    incentive_type: isOwnClient ? "بدون حافز" : String(incType.name || ""),
    incentive_rate: driverRate,
    incentive_value: incentiveValue,
    manager_incentive: managerIncentive,
    supervisor_incentive: supervisorIncentive,
    trip_status: String(input.trip_status || "جديدة"),
    approval_status: pending ? "بانتظار الاعتماد" : "معتمد",
    supply_status: isOwnClient ? "غير مطلوب" : "لم يتم التوريد",
    incentive_status: pending ? "بانتظار الاعتماد" : incentiveValue > 0 ? "لم تصرف" : "لا يوجد",
    close_status: "",
    payment_method: String(input.payment_method || "آجل"),
    driver_received: String(input.driver_received || "لا"),
    fixed_rate: canApprove ? driverRate : null,
    fixed_manager_rate: canApprove ? managerRate : null,
    fixed_supervisor_rate: canApprove ? supervisorRate : null,
    fixed_client_type: canApprove ? clientType : null,
    approval_snapshot: JSON.stringify(snapshot),
    notes: String(input.notes || ""),
  };
}
