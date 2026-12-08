import { api } from "../../core/api.js";
import { badge, date, esc, money, number } from "../../core/format.js";
import { field, formToObject, loadingBlock, toast } from "../../core/ui.js";

function monthRange() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return { from, to };
}

function stat(label, value, hint = "", tone = "primary") {
  return `<div class="stat ${tone}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="hint">${esc(hint)}</div></div>`;
}

async function loadReport(from, to) {
  const box = document.getElementById("report-content");
  box.innerHTML = loadingBlock();
  const query = new URLSearchParams({ from, to }).toString();
  const [summary, drivers] = await Promise.all([
    api.get(`/api/reports/summary?${query}`),
    api.get(`/api/reports/drivers?${query}`),
  ]);
  box.innerHTML = `
    <div class="stats">
      ${stat("الرحلات", number(summary.trips?.count), `${from} → ${to}`, "primary")}
      ${stat("إجمالي المبالغ", money(summary.trips?.amount), "قبل المصروفات", "info")}
      ${stat("المصروفات", money(summary.trips?.expenses), "مصروفات الرحلات", "warning")}
      ${stat("صافي الرحلات", money(summary.trips?.net), "بعد الحوافز", "success")}
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">الأداء حسب السائق</h3></div>
        <div class="table-wrap" style="border:0;border-radius:0"><table>
          <thead><tr><th>السائق</th><th>الرحلات</th><th>الإجمالي</th><th>الحوافز</th><th>الصافي</th></tr></thead>
          <tbody>${(drivers.items || []).map((d) => `<tr><td>${esc(d.driver_name || "—")}</td><td class="num">${number(d.trips_count)}</td><td class="num">${money(d.amount)}</td><td class="num">${money(d.incentives)}</td><td class="num">${money(d.net)}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">لا توجد بيانات</td></tr>`}</tbody>
        </table></div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">حالات الاعتماد</h3></div>
        <div class="card-body">
          <div class="pill-row">${(summary.by_status || []).map((s) => `<span class="badge ${s.status === "معتمد" ? "success" : "warning"}">${esc(s.status || "—")} · ${number(s.count)}</span>`).join("") || `<span class="muted">لا توجد بيانات</span>`}</div>
        </div>
      </div>
    </div>
    <div class="card"><div class="card-head"><h3 class="card-title">الحركة اليومية</h3></div>
      <div class="table-wrap" style="border:0;border-radius:0"><table>
        <thead><tr><th>التاريخ</th><th>عدد الرحلات</th><th>الإجمالي</th><th>الصافي</th></tr></thead>
        <tbody>${(summary.by_day || []).map((d) => `<tr><td>${date(d.date)}</td><td class="num">${number(d.count)}</td><td class="num">${money(d.amount)}</td><td class="num">${money(d.net)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">لا توجد بيانات</td></tr>`}</tbody>
      </table></div>
    </div>`;
}

export async function renderReports() {
  const outlet = document.getElementById("page-outlet");
  const defaultRange = monthRange();
  outlet.innerHTML = `<div class="page-head"><div><h3>التقارير</h3><p>ملخص مالي وتشغيلي حسب الفترة.</p></div></div>
    <div class="card"><div class="card-body">
      <form id="report-filters" class="toolbar"><div class="filters">
        <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${defaultRange.from}"></div>
        <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${defaultRange.to}"></div>
        <button class="btn btn-primary" type="submit">عرض التقرير</button>
      </div></form>
    </div></div>
    <div id="report-content"></div>`;
  const form = outlet.querySelector("#report-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = formToObject(form);
    if (!values.from || !values.to) {
      toast("حدد الفترة المطلوبة.", "warning");
      return;
    }
    try {
      await loadReport(values.from, values.to);
    } catch (error) {
      toast(error.message, "error");
    }
  });
  await loadReport(defaultRange.from, defaultRange.to);
}
