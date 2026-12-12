import { api } from "../../core/api.js";
import { badge, date, esc, money, number } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { loadRefs, state } from "../../core/state.js";
import { emptyState, field, formToObject, loadingBlock, toast } from "../../core/ui.js";

let filters = { q: "", from: "", to: "", driver_id: "", truck_id: "", client_type: "", supply_status: "", approval_status: "" };
let currentRows = [];

function monthRange() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return { from, to };
}

function stat(label, value, hint = "", tone = "primary") {
  return `<div class="stat ${tone}"><div class="label"><span>${esc(label)}</span></div><div class="value">${value}</div><div class="hint">${esc(hint)}</div></div>`;
}

function deltaHint(current, previous, suffix = "") {
  if (previous === null || previous === undefined) return "لا توجد فترة سابقة";
  const c = Number(current || 0);
  const p = Number(previous || 0);
  if (!p) return c ? "الفترة السابقة صفر" : "لا تغيير";
  const pct = ((c - p) / p) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}% عن الفترة السابقة${suffix}`;
}

function options(items, valueKey, labelKey, selected = "") {
  return [`<option value="">الكل</option>`, ...(items || []).map((item) => {
    const value = String(item[valueKey] ?? "");
    return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(item[labelKey] ?? value)}</option>`;
  })].join("");
}

function breakdownCard(title, rows, keyLabel = "الاسم") {
  return `<div class="card"><div class="card-head"><h3 class="card-title">${esc(title)}</h3></div>
    <div class="table-wrap" style="border:0;border-radius:0"><table class="mini-table">
      <thead><tr><th>${esc(keyLabel)}</th><th>الرحلات</th><th>المبلغ</th><th>الصافي</th><th>التوريد</th><th>المستلم</th><th>المتبقي</th></tr></thead>
      <tbody>${(rows || []).length ? rows.slice(0, 25).map((row) => `<tr>
        <td>${esc(row.name)}</td><td class="num">${number(row.trips)}</td><td class="num">${money(row.amount)}</td>
        <td class="num">${money(row.net)}</td><td class="num">${money(row.supply)}</td><td class="num">${money(row.received)}</td><td class="num">${money(row.remaining)}</td>
      </tr>`).join("") : `<tr><td colspan="7">${emptyState("لا توجد بيانات")}</td></tr>`}</tbody>
    </table></div>
  </div>`;
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function exportCsv() {
  const rows = [
    ["التاريخ", "رقم الرحلة", "السائق", "الشاحنة", "من", "إلى", "العميل", "نوع العميل", "المبلغ", "المصروفات", "الصافي", "الحافز", "التوريد", "المستلم", "المتبقي", "نوع التوريد", "الاعتماد", "حالة التوريد", "العمر بالأيام"],
    ...currentRows.map((row) => [
      row.date, row.trip_no, row.driver_name, row.truck_plate, row.from_place, row.to_place,
      row.customer_name, row.client_type, row.amount, row.expenses, row.net_amount,
      row.incentive_value, row.supply_amount, row.received_amount, row.remaining_supply,
      row.supply_mode, row.approval_status, row.supply_status, row.age_days,
    ]),
  ];
  const content = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `report-${filters.from || "start"}-${filters.to || "end"}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

function reportTable(rows) {
  const visible = rows.slice(0, 500);
  return `<div class="table-wrap"><table class="trip-table">
    <thead><tr>
      <th>التاريخ</th><th>#</th><th>السائق</th><th>المسار</th><th>العميل</th><th>المبلغ</th><th>المصروفات</th><th>الصافي</th><th>التوريد</th><th>المستلم</th><th>المتبقي</th><th>نوع التوريد</th><th>الاعتماد</th><th>العمر</th>
    </tr></thead>
    <tbody>${visible.length ? visible.map((row) => `<tr>
      <td>${date(row.date)}</td>
      <td class="num">${esc(row.trip_no)}</td>
      <td>${esc(row.driver_name || "—")}</td>
      <td>${esc(row.from_place)} ← ${esc(row.to_place)}</td>
      <td>${esc(row.customer_name || row.client_type || "—")}</td>
      <td class="num">${money(row.amount)}</td>
      <td class="num">${money(row.expenses)}</td>
      <td class="num">${money(row.net_amount)}</td>
      <td class="num">${money(row.supply_amount)}</td>
      <td class="num">${money(row.received_amount)}</td>
      <td class="num">${money(row.remaining_supply)}</td>
      <td>${badge(row.supply_mode)}</td>
      <td>${badge(row.approval_status)}</td>
      <td class="num">${number(row.age_days)}</td>
    </tr>`).join("") : `<tr><td colspan="14">${emptyState("لا توجد رحلات مطابقة")}</td></tr>`}</tbody>
  </table></div>${rows.length > visible.length ? `<p class="muted">يُعرض أول 500 سجل من ${number(rows.length)}. استخدم الطباعة أو CSV للكل.</p>` : ""}`;
}

async function loadReport() {
  const box = document.getElementById("report-content");
  if (!box) return;
  box.innerHTML = loadingBlock("جارٍ تجهيز التقرير...");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const data = await api.get(`/api/reports/detail?${params.toString()}`);
  currentRows = data.rows || [];
  const s = data.summary || {};
  const prev = data.previous;
  const aging = data.aging || {};
  const collections = data.collections || {};
  box.innerHTML = `<div class="stats">
    ${stat("الرحلات", number(s.count), `من ${filters.from || "البداية"} إلى ${filters.to || "النهاية"}`, "primary")}
    ${stat("إجمالي المبالغ", money(s.amount), deltaHint(s.amount, prev?.amount), "info")}
    ${stat("صافي الرحلات", money(s.net), deltaHint(s.net, prev?.net), "success")}
    ${stat("المصروفات", money(s.expenses), deltaHint(s.expenses, prev?.expenses), "warning")}
    ${stat("التوريد المطلوب", money(s.supply), "إجمالي مبالغ التوريد", "info")}
    ${stat("المستلم", money(s.received), deltaHint(s.received, prev?.received), "success")}
    ${stat("المتبقي", money(s.remaining), "مبالغ لم تُحصّل بعد", "danger")}
    ${stat("بانتظار الاعتماد", number(s.pending_approval), "رحلات تحتاج اعتماد", "warning")}
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3 class="card-title">أعمار المبالغ المتبقية</h3></div><div class="card-body">
      <div class="stats" style="grid-template-columns:repeat(4,minmax(0,1fr))">
        ${["0-30", "31-60", "61-90", "91+"].map((key, index) => `<div class="stat ${index < 2 ? "info" : index === 2 ? "warning" : "danger"}"><div class="label"><span>${key} يوم</span></div><div class="value">${money(aging[key])}</div><div class="hint">متبقي توريد</div></div>`).join("")}
      </div>
    </div></div>
    <div class="card"><div class="card-head"><h3 class="card-title">التحصيل والمستندات</h3></div><div class="card-body">
      <div class="detail-grid">
        <div class="item"><span>أذون التوريد</span><strong class="num">${number(collections.orders?.count)} — ${money(collections.orders?.total)}</strong></div>
        <div class="item"><span>سندات الاستلام</span><strong class="num">${number(collections.receipts?.count)} — ${money(collections.receipts?.total)}</strong></div>
        <div class="item"><span>اتعاب المكتب</span><strong class="num">${money(collections.receipts?.office_fee)}</strong></div>
        <div class="item"><span>سندات الحوافز</span><strong class="num">${number(collections.vouchers?.count)} — ${money(collections.vouchers?.total)}</strong></div>
        <div class="item"><span>كلي</span><strong class="num">${number(s.full_supply)}</strong></div>
        <div class="item"><span>جزئي</span><strong class="num">${number(s.partial_supply)}</strong></div>
        <div class="item"><span>لم يتم التوريد</span><strong class="num">${number(s.no_supply)}</strong></div>
        <div class="item"><span>المستلم + الاتعاب</span><strong class="num">${money(collections.received_plus_fees)}</strong></div>
      </div>
    </div></div>
  </div>
  <div class="grid-2">
    ${breakdownCard("حسب السائق", data.by_driver, "السائق")}
    ${breakdownCard("حسب الشاحنة", data.by_truck, "الشاحنة")}
  </div>
  <div class="grid-2">
    ${breakdownCard("حسب العميل", data.by_client, "نوع العميل")}
    ${breakdownCard("حسب المسار", data.by_route, "المسار")}
  </div>
  <div class="card"><div class="card-head"><h3 class="card-title">التفصيل حسب الشهر</h3></div>
    <div class="table-wrap" style="border:0;border-radius:0"><table class="mini-table">
      <thead><tr><th>الشهر</th><th>الرحلات</th><th>المبلغ</th><th>المصروفات</th><th>الحوافز</th><th>الصافي</th><th>التوريد</th><th>المستلم</th><th>المتبقي</th></tr></thead>
      <tbody>${(data.by_month || []).length ? data.by_month.map((row) => `<tr>
        <td>${esc(row.name)}</td><td class="num">${number(row.trips)}</td><td class="num">${money(row.amount)}</td>
        <td class="num">${money(row.expenses)}</td><td class="num">${money(row.incentives)}</td><td class="num">${money(row.net)}</td>
        <td class="num">${money(row.supply)}</td><td class="num">${money(row.received)}</td><td class="num">${money(row.remaining)}</td>
      </tr>`).join("") : `<tr><td colspan="9">${emptyState("لا توجد بيانات")}</td></tr>`}</tbody>
    </table></div>
  </div>
  <div class="card"><div class="card-head"><h3 class="card-title">تفصيل الرحلات</h3><span class="muted">${number(currentRows.length)} رحلة</span></div>
    ${reportTable(currentRows)}
  </div>`;
}

export async function renderReports() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  const defaultRange = monthRange();
  if (!filters.from) filters.from = defaultRange.from;
  if (!filters.to) filters.to = defaultRange.to;
  outlet.innerHTML = `<div class="page-head">
    <div><h3>التقارير التفصيلية</h3><p>تحليل الرحلات والتوريد والتحصيل والأعمار حسب الفترة والفلاتر.</p></div>
    <div class="pill-row">
      <button class="btn btn-ghost" type="button" id="print-report">طباعة التقرير</button>
      <button class="btn btn-ghost" type="button" id="csv-report">تصدير CSV</button>
    </div>
  </div>
  <div class="card"><div class="card-body">
    <form id="report-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="رقم الرحلة، المسار، السائق، العميل..."></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <div class="field"><label>السائق</label><select name="driver_id">${options(state.refs?.drivers, "id", "name", filters.driver_id)}</select></div>
      <div class="field"><label>الشاحنة</label><select name="truck_id">${options(state.refs?.trucks, "id", "plate", filters.truck_id)}</select></div>
      <div class="field"><label>نوع العميل</label><select name="client_type">${["", "خاص بالشركة", "عميل", "تسويق"].map((v) => `<option value="${esc(v)}" ${filters.client_type === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}</select></div>
      <div class="field"><label>حالة التوريد</label><select name="supply_status">${["", "لم يتم التوريد", "بانتظار الاستلام", "استلام جزئي", "تم التوريد", "غير مطلوب", "ملغاة"].map((v) => `<option value="${esc(v)}" ${filters.supply_status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}</select></div>
      <div class="field"><label>الاعتماد</label><select name="approval_status">${["", "بانتظار الاعتماد", "معتمد", "ملغي"].map((v) => `<option value="${esc(v)}" ${filters.approval_status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}</select></div>
      <button class="btn btn-primary" type="submit">عرض التقرير</button>
      <button class="btn btn-ghost" type="button" id="clear-report-filters">مسح</button>
    </div></form>
  </div></div>
  <div id="report-content"></div>`;
  const form = outlet.querySelector("#report-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(form) };
    if (!filters.from || !filters.to) {
      toast("حدد الفترة المطلوبة.", "warning");
      return;
    }
    try {
      await loadReport();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  outlet.querySelector("#clear-report-filters").addEventListener("click", async () => {
    filters = { q: "", from: defaultRange.from, to: defaultRange.to, driver_id: "", truck_id: "", client_type: "", supply_status: "", approval_status: "" };
    form.reset();
    form.querySelector("[name=from]").value = filters.from;
    form.querySelector("[name=to]").value = filters.to;
    await loadReport();
  });
  outlet.querySelector("#print-report").addEventListener("click", () => openPrint("report", "", filters));
  outlet.querySelector("#csv-report").addEventListener("click", exportCsv);
  await loadReport();
}
