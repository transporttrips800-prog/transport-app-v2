import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { actionMenu, rowViewButton } from "../../core/actions.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import {
  confirmDialog,
  emptyState,
  field,
  formToObject,
  loadingBlock,
  openModal,
  setBusy,
  toast,
} from "../../core/ui.js";

let filters = { q: "", from: "", to: "", scope: "", category: "", truck_id: "" };
let tripChoices = [];

function truckOptions(selected = "") {
  return [`<option value="">—</option>`, ...(state.refs?.trucks || []).map((truck) => {
    const value = String(truck.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(truck.plate)}</option>`;
  })].join("");
}

function driverOptions(selected = "") {
  return [`<option value="">—</option>`, ...(state.refs?.drivers || []).map((driver) => {
    const value = String(driver.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(driver.name)}</option>`;
  })].join("");
}

function tripOptions(selected = "") {
  return [`<option value="">— بدون رحلة —</option>`, ...tripChoices.map((trip) => {
    const value = String(trip.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>#${esc(trip.trip_no)} — ${esc(trip.from_place)} ← ${esc(trip.to_place)}</option>`;
  })].join("");
}

function categoryOptions(selected = "") {
  const values = [...new Set(["وقود", "صيانة", "غيار زيت", "إطارات", "رسوم", "أخرى", ...(tripChoices.categories || [])])];
  return values.map((value) => `<option value="${esc(value)}" ${selected === value ? "selected" : ""}>${esc(value)}</option>`).join("");
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadCsv(rows) {
  const content = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `expenses-${today()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

function openExpenseForm(item = null) {
  const isEdit = Boolean(item);
  const current = item || {};
  const body = `<form id="expense-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${esc(current.date || today())}">`)}
      ${field("الفئة", `<select name="category" required>${categoryOptions(current.category || "أخرى")}</select>`)}
      ${field("المبلغ", `<input name="amount" type="number" min="0" step="0.01" required value="${esc(current.amount ?? "")}">`)}
    </div>
    <div class="field-row-3">
      ${field("طريقة الدفع", `<select name="payment_method">${["نقدي", "تحويل", "شيك", "آجل"].map((v) => `<option value="${v}" ${current.payment_method === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
      ${field("النطاق", `<select name="scope">${["عام", "رحلة", "شاحنة", "سائق", "ورشة"].map((v) => `<option value="${v}" ${current.scope === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
      ${field("المرجع", `<input name="reference" maxlength="100" value="${esc(current.reference || "")}">`)}
    </div>
    <div class="field-row-3">
      ${field("الرحلة", `<select name="trip_id">${tripOptions(current.trip_id)}</select>`)}
      ${field("الشاحنة", `<select name="truck_id">${truckOptions(current.truck_id)}</select>`)}
      ${field("السائق", `<select name="driver_id">${driverOptions(current.driver_id)}</select>`)}
    </div>
    <div class="field-row">
      ${field("التحمل", `<select name="borne_by">${["الشركة", "العميل", "السائق", "مشترك"].map((v) => `<option value="${v}" ${current.borne_by === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
      <div class="field"><label>الخصائص</label>
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><input type="checkbox" name="deduct_from_customer" ${current.deduct_from_customer ? "checked" : ""} style="width:auto"> يخصم من العميل</label>
        <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="affects_incentive" ${current.affects_incentive ? "checked" : ""} style="width:auto"> يؤثر على الحافز</label>
      </div>
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(current.notes || "")}</textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: isEdit ? `تعديل مصروف #${current.id}` : "مصروف جديد",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="expense-form">${isEdit ? "حفظ التعديل" : "حفظ المصروف"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  modalBody.querySelector("#expense-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(event.currentTarget);
      payload.deduct_from_customer = event.currentTarget.querySelector("[name=deduct_from_customer]").checked ? "1" : "0";
      payload.affects_incentive = event.currentTarget.querySelector("[name=affects_incentive]").checked ? "1" : "0";
      if (isEdit) await api.patch(`/api/expenses/${current.id}`, payload);
      else await api.post("/api/expenses", payload);
      toast(isEdit ? "تم تحديث المصروف." : "تم تسجيل المصروف.", "success");
      close();
      await renderExpenses();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function showExpense(item) {
  openModal({
    title: `تفاصيل المصروف #${item.id}`,
    body: `<div class="detail-grid">
      <div class="item"><span>التاريخ</span><strong>${date(item.date)}</strong></div>
      <div class="item"><span>الفئة</span><strong>${esc(item.category || "—")}</strong></div>
      <div class="item"><span>المبلغ</span><strong class="num">${money(item.amount)}</strong></div>
      <div class="item"><span>النطاق</span><strong>${esc(item.scope || "—")}</strong></div>
      <div class="item"><span>الرحلة</span><strong class="num">${item.trip_no ? `#${esc(item.trip_no)}` : "—"}</strong></div>
      <div class="item"><span>السائق</span><strong>${esc(item.driver_name || "—")}</strong></div>
      <div class="item"><span>الشاحنة</span><strong>${esc(item.truck_plate || "—")}</strong></div>
      <div class="item"><span>طريقة الدفع</span><strong>${esc(item.payment_method || "—")}</strong></div>
      <div class="item"><span>المرجع</span><strong>${esc(item.reference || "—")}</strong></div>
      <div class="item"><span>التحمل</span><strong>${esc(item.borne_by || "—")}</strong></div>
      <div class="item"><span>خصائص</span><strong>${item.deduct_from_customer ? "يخصم من العميل" : "—"}${item.affects_incentive ? " · يؤثر على الحافز" : ""}</strong></div>
      <div class="item"><span>ملاحظات</span><strong>${esc(item.notes || "—")}</strong></div>
    </div>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
    onMount: ({ wrap, close }) => wrap.querySelector("[data-close]")?.addEventListener("click", close),
  });
}

async function loadExpenses() {
  const box = document.getElementById("expenses-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set("limit", "300");
  const data = await api.get(`/api/expenses?${params.toString()}`);
  const items = data.items || [];
  const summary = data.summary || {};
  box.innerHTML = `<div class="stats" style="margin-bottom:12px">
    ${`<div class="stat primary"><div class="label"><span>عدد المصروفات</span></div><div class="value">${number(data.total || 0)}</div><div class="hint">نتائج مطابقة</div></div>`}
    ${`<div class="stat info"><div class="label"><span>إجمالي المصروفات</span></div><div class="value">${money(summary.total)}</div><div class="hint">ضمن الفلاتر الحالية</div></div>`}
    ${`<div class="stat warning"><div class="label"><span>يخصم من العميل</span></div><div class="value">${money(summary.deducted)}</div><div class="hint">مبالغ محمّلة على العملاء</div></div>`}
    ${`<div class="stat success"><div class="label"><span>يؤثر على الحافز</span></div><div class="value">${money(summary.incentive_effect)}</div><div class="hint">مبالغ مؤثرة في الحوافز</div></div>`}
  </div>
  <div class="table-wrap"><table>
    <thead><tr><th>التاريخ</th><th>الفئة</th><th>المبلغ</th><th>النطاق</th><th>الرحلة</th><th>السائق</th><th>الشاحنة</th><th>طريقة الدفع</th><th>خصائص</th><th>ملاحظات</th><th>إجراءات</th></tr></thead>
    <tbody>${items.length ? items.map((item) => `<tr>
      <td>${date(item.date)}</td>
      <td><strong>${esc(item.category || "—")}</strong></td>
      <td class="num">${money(item.amount)}</td>
      <td>${esc(item.scope || "—")}</td>
      <td class="num">${item.trip_no ? `#${esc(item.trip_no)}` : "—"}</td>
      <td>${esc(item.driver_name || "—")}</td>
      <td>${esc(item.truck_plate || "—")}</td>
      <td>${esc(item.payment_method || "—")}</td>
      <td><div class="pill-row">
        ${item.deduct_from_customer ? `<span class="badge warning">يخصم من العميل</span>` : ""}
        ${item.affects_incentive ? `<span class="badge info">يؤثر على الحافز</span>` : ""}
        ${!item.deduct_from_customer && !item.affects_incentive ? `<span class="muted">—</span>` : ""}
      </div></td>
      <td>${esc(item.notes || "—")}</td>
      <td><div class="actions">${rowViewButton(`data-expense-view="${item.id}"`, `عرض تفاصيل المصروف ${item.id}`)}${actionMenu([
        hasPerm("expenseUpdate") || hasPerm("expenseEdit") ? { label: "تعديل المصروف", action: "expense-edit", attrs: `data-expense-edit="${item.id}"`, icon: "✏️" } : null,
        hasPerm("expenseDelete") ? { label: "حذف المصروف", action: "expense-delete", attrs: `data-expense-delete="${item.id}"`, icon: "🗑️", danger: true } : null,
      ], { label: `إجراءات المصروف ${item.id}` })}</div></td>
    </tr>`).join("") : `<tr><td colspan="11">${emptyState("لا توجد مصروفات مطابقة")}</td></tr>`}</tbody>
  </table></div>`;
  box.querySelectorAll("[data-expense-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = items.find((row) => Number(row.id) === Number(button.dataset.expenseView));
      if (item) showExpense(item);
    });
  });
  box.querySelectorAll("[data-expense-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = items.find((row) => Number(row.id) === Number(button.dataset.expenseEdit));
      if (item) openExpenseForm(item);
    });
  });
  box.querySelectorAll("[data-expense-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!(await confirmDialog({ title: "حذف المصروف", message: "هل تريد حذف هذا المصروف؟", confirmText: "حذف", danger: true }))) return;
      try {
        await api.delete(`/api/expenses/${button.dataset.expenseDelete}`);
        toast("تم حذف المصروف.", "success");
        await loadExpenses();
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
  const printButton = document.getElementById("print-expenses");
  if (printButton) printButton.dataset.items = JSON.stringify(items);
}

export async function renderExpenses() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  try {
    const trips = await api.get("/api/trips?limit=500");
    tripChoices = trips.items || [];
    tripChoices.categories = (await api.get("/api/expenses?limit=1")).categories || [];
  } catch {
    tripChoices = [];
  }
  outlet.innerHTML = `<div class="page-head">
    <div><h3>المصروفات</h3><p>تسجيل مصروفات الرحلات والشاحنات والسائقين وربطها بالحوافز والعملاء.</p></div>
    <div class="pill-row">
      ${hasPerm("expenseAdd") ? `<button class="btn btn-primary" type="button" id="add-expense">+ مصروف جديد</button>` : ""}
      <button class="btn btn-ghost" type="button" id="print-expenses">طباعة القائمة</button>
      <button class="btn btn-ghost" type="button" id="csv-expenses">تصدير CSV</button>
    </div>
  </div>
  <div class="card"><div class="card-body">
    <form id="expense-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="الفئة، المرجع، السائق، الشاحنة..."></div>
      <div class="field"><label>النطاق</label><select name="scope">${["", "عام", "رحلة", "شاحنة", "سائق", "ورشة"].map((v) => `<option value="${v}" ${filters.scope === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}</select></div>
      <div class="field"><label>الفئة</label><select name="category"><option value="">الكل</option>${(tripChoices.categories || []).map((c) => `<option value="${esc(c)}" ${filters.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
      <div class="field"><label>الشاحنة</label><select name="truck_id">${truckOptions(filters.truck_id)}</select></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <button class="btn btn-soft" type="submit">تصفية</button>
      <button class="btn btn-ghost" type="button" id="clear-expense-filters">مسح</button>
    </div></form>
  </div></div>
  <div id="expenses-table"></div>`;
  outlet.querySelector("#add-expense")?.addEventListener("click", () => openExpenseForm());
  const form = outlet.querySelector("#expense-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(form) };
    await loadExpenses();
  });
  outlet.querySelector("#clear-expense-filters").addEventListener("click", async () => {
    filters = { q: "", from: "", to: "", scope: "", category: "", truck_id: "" };
    form.reset();
    await loadExpenses();
  });
  outlet.querySelector("#print-expenses").addEventListener("click", () => openPrint("expenses", "", filters));
  outlet.querySelector("#csv-expenses").addEventListener("click", async () => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    params.set("limit", "500");
    const data = await api.get(`/api/expenses?${params.toString()}`);
    downloadCsv([
      ["التاريخ", "الفئة", "المبلغ", "النطاق", "الرحلة", "السائق", "الشاحنة", "طريقة الدفع", "يخصم من العميل", "يؤثر على الحافز", "ملاحظات"],
      ...(data.items || []).map((item) => [
        item.date, item.category, item.amount, item.scope, item.trip_no, item.driver_name,
        item.truck_plate, item.payment_method, item.deduct_from_customer ? "نعم" : "لا",
        item.affects_incentive ? "نعم" : "لا", item.notes,
      ]),
    ]);
  });
  await loadExpenses();
}
