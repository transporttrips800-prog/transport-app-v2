import { first, money, num, setting } from "./db.js";

export function today() {
  return new Date().toISOString().slice(0, 10);
}

export function yearOf(date) {
  const d = new Date(String(date || today()) + "T00:00:00Z");
  return Number.isFinite(d.getUTCFullYear()) ? d.getUTCFullYear() : new Date().getUTCFullYear();
}

export async function defaultIncType(env) {
  return (
    (await first(env, "SELECT * FROM inc_types WHERE is_default = 1 AND active = 1 ORDER BY sort_order LIMIT 1")) ||
    (await first(env, "SELECT * FROM inc_types WHERE active = 1 ORDER BY sort_order LIMIT 1"))
  );
}

export async function calculateTrip(env, input, canApprove) {
  const amount = money(input.amount);
  const expenses = money(input.expenses);
  const date = String(input.date || today()).slice(0, 10);

  let incType = null;
  if (input.incentive_type) {
    incType = await first(env, "SELECT * FROM inc_types WHERE name = ? AND active = 1", input.incentive_type);
  }
  if (!incType) incType = await defaultIncType(env);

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
  const incentiveBase = Math.max(0, amount - expenses);
  const rate = isOwnClient ? 0 : num(incType?.rate);
  const pending = !canApprove;
  const incentiveValue = pending || isOwnClient ? 0 : money((incentiveBase * rate) / 100);
  const supervisorRate = num(await setting(env, "نسبة_المشرف", "0"));
  const managerRate = num(await setting(env, "نسبة_المدير", "0"));
  const afterDriver = Math.max(0, incentiveBase - incentiveValue);
  const supervisorIncentive = pending ? 0 : money((afterDriver * supervisorRate) / 100);
  const afterSupervisor = Math.max(0, afterDriver - supervisorIncentive);
  const managerIncentive = pending ? 0 : money((afterSupervisor * managerRate) / 100);
  const netAmount = money(amount - expenses - incentiveValue - supervisorIncentive - managerIncentive);
  const supplyAmount = isOwnClient ? 0 : money(amount - expenses);

  return {
    date,
    year: yearOf(date),
    driver_id: input.driver_id ? Number(input.driver_id) : null,
    truck_id: input.truck_id ? Number(input.truck_id) : null,
    customer_id: input.customer_id ? Number(input.customer_id) : null,
    from_place: String(input.from_place || "").trim(),
    to_place: String(input.to_place || "").trim(),
    client_type: clientType,
    amount,
    net_amount: netAmount,
    supply_amount: supplyAmount,
    expenses,
    incentive_type: isOwnClient ? "بدون حافز" : String(incType?.name || ""),
    incentive_rate: rate,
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
    fixed_rate: canApprove ? rate : null,
    fixed_manager_rate: canApprove ? managerRate : null,
    fixed_supervisor_rate: canApprove ? supervisorRate : null,
    fixed_client_type: canApprove ? clientType : null,
    notes: String(input.notes || ""),
  };
}
