import { api } from "../../core/api.js";
import { date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { ListPage, downloadCsv } from "../../core/list-page.js?v=20261227a";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { initTripPicker, tripPickerHtml } from "../../core/trip-picker.js?v=20261227a";
import { confirmDialog, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

let expensesPage = null;
let expenseCategories = [];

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

function categoryOptions(selected = "") {
  const values = [...new Set(["وقود", "صيانة", "غيار زيت", "إطارات", "رسوم", "أخرى", ...(expenseCategories || [])])];
  return values.map((value) => `<option value="${esc(value)}" ${selected === value ? "selected" : ""}>${esc(value)}</option>`).join("");
}

function openExpenseForm(item = null) {
  const isEdit = Boolean(item);
  const current = item || {};
  const tripLabel = current.trip_no
    ? `#${current.trip_no} — ${current.from_place || "—"} ← ${current.to_place || "—"}`
    : "";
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
      ${field("الرحلة", tripPickerHtml({ name: "trip_id", value: current.trip_id || "", label: tripLabel }))}
      ${field("الشاحنة", `<select name="truck_id">${truckOptions(current.truck_id)}</select>`)}
      ${field("السائق", `<select name="driver_id">${driverOptions(current.driver_id)}</select>`)}
    </div>
    <div class="field-row">
      ${field("التحمل", `<select name="borne_by">${["الشركة", "العميل", "السائق", "مشترك"].map((v) => `<option value="${v}" ${current.borne_by === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
      <div class="field"><label>الخصائص</label>
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><input type="checkbox" name="deduct_from_customer" ${current.deduct_from_customer ? "checked" : ""} style="width:auto"> يخصم من العميل</label>
        <label style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><input type="checkbox" name="customer_collected" ${current.customer_collected ? "checked" : ""} style="width:auto"> تم تحصيله من العميل</label>
        <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="affects_incentive" ${current.affects_incentive ? "checked" : ""} style="width:auto"> ضمن المصروفات التشغيلية (لا يخصم من الحافز)</label>
      </div>
    </div>
    <div class="field-row-3">
      ${field("حالة الاسترداد", `<select name="reimbursement_status">${["", "غير مسترد", "قيد الاسترداد", "مسترد", "محصل", "غير محصل"].map((v) => `<option value="${v}" ${current.reimbursement_status === v ? "selected" : ""}>${v || "—"}</option>`).join("")}</select>`)}
      ${field("المبلغ المسترد", `<input name="reimbursed_amount" type="number" min="0" step="0.01" value="${esc(current.reimbursed_amount ?? 0)}">`)}
      ${field("تاريخ الاسترداد", `<input name="reimbursed_date" type="date" value="${esc(current.reimbursed_date || "")}">`)}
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
  initTripPicker(modalBody.querySelector("[data-trip-picker]"));
  modalBody.querySelector("#expense-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(event.currentTarget);
      payload.deduct_from_customer = event.currentTarget.querySelector("[name=deduct_from_customer]").checked ? "1" : "0";
      payload.customer_collected = event.currentTarget.querySelector("[name=customer_collected]").checked ? "1" : "0";
      payload.affects_incentive = event.currentTarget.querySelector("[name=affects_incentive]").checked ? "1" : "0";
      if (isEdit) await api.patch(`/api/expenses/${current.id}`, payload);
      else await api.post("/api/expenses", payload);
      toast(isEdit ? "تم تحديث المصروف." : "تم تسجيل المصروف.", "success");
      close();
      await expensesPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

const columns = [
  { key: "date", label: "التاريخ", always: true, className: "hide-sm", width: "96px" },
  { key: "category", label: "الفئة", always: true, width: "118px" },
  { key: "amount", label: "المبلغ", always: true, className: "amount-cell", width: "108px" },
  { key: "scope", label: "النطاق", className: "hide-lg", width: "88px" },
  { key: "trip_no", label: "الرحلة", className: "hide-md num", width: "84px" },
  { key: "driver_name", label: "السائق", className: "hide-lg", width: "125px" },
  { key: "truck_plate", label: "الشاحنة", className: "hide-md", width: "105px" },
  { key: "payment_method", label: "طريقة الدفع", className: "hide-lg", width: "98px" },
  { key: "flags", label: "خصائص", className: "hide-md", width: "160px" },
  { key: "reimbursement", label: "التحصيل/الاسترداد", className: "hide-lg", width: "140px" },
  { key: "notes", label: "ملاحظات", className: "hide-sm" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function expenseCell(item, column) {
  switch (column.key) {
    case "date":
      return date(item.date);
    case "category":
      return `<div class="trip-no">${esc(item.category || "—")}
        <small class="mobile-only">${date(item.date)}</small>
      </div>`;
    case "amount":
      return money(item.amount);
    case "scope":
      return esc(item.scope || "—");
    case "trip_no":
      return item.trip_no ? `#${esc(item.trip_no)}` : "—";
    case "driver_name":
      return esc(item.driver_name || "—");
    case "truck_plate":
      return esc(item.truck_plate || "—");
    case "payment_method":
      return esc(item.payment_method || "—");
    case "flags":
      return `<div class="pill-row">
        ${item.deduct_from_customer ? `<span class="badge warning">يخصم من العميل</span>` : ""}
        ${item.affects_incentive ? `<span class="badge info">مصروف تشغيلي</span>` : ""}
        ${!item.deduct_from_customer && !item.affects_incentive ? `<span class="muted">—</span>` : ""}
      </div>`;
    case "notes":
      return `<span class="muted">${esc(item.notes || "—")}</span>`;
    case "reimbursement":
      return `<div class="pill-row">
        ${item.deduct_from_customer ? `<span class="badge ${item.customer_collected ? "success" : "warning"}">${item.customer_collected ? "محصل من العميل" : "غير محصل"}</span>` : ""}
        ${item.reimbursement_status ? `<span class="badge info">${esc(item.reimbursement_status)}</span>` : ""}
        ${Number(item.reimbursed_amount || 0) > 0 ? `<span class="muted">${money(item.reimbursed_amount)}</span>` : ""}
        ${!item.deduct_from_customer && !item.reimbursement_status && !Number(item.reimbursed_amount || 0) ? `<span class="muted">—</span>` : ""}
      </div>`;
    default:
      return "";
  }
}

function expenseActions(item) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    hasPerm("expenseUpdate")
      ? { label: "تعديل المصروف", action: "edit", icon: "✏️" }
      : null,
    hasPerm("expenseDelete")
      ? { label: "حذف المصروف", action: "delete", icon: "🗑️", danger: true }
      : null,
  ].filter(Boolean);
}

function expenseDetail(item) {
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">مصروف</span><h4>#${esc(item.id)} — ${esc(item.category || "—")}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("expenseUpdate") ? `<button class="btn btn-ghost" type="button" data-action="edit" data-id="${esc(item.id)}">تعديل</button>` : ""}
      ${hasPerm("expenseDelete") ? `<button class="btn btn-ghost" type="button" data-action="delete" data-id="${esc(item.id)}">حذف</button>` : ""}
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>التاريخ</span><strong>${date(item.date)}</strong></div>
    <div class="detail-kv"><span>الفئة</span><strong>${esc(item.category || "—")}</strong></div>
    <div class="detail-kv"><span>المبلغ</span><strong>${money(item.amount)}</strong></div>
    <div class="detail-kv"><span>النطاق</span><strong>${esc(item.scope || "—")}</strong></div>
    <div class="detail-kv"><span>الرحلة</span><strong>${item.trip_no ? `#${esc(item.trip_no)}` : "—"}</strong></div>
    <div class="detail-kv"><span>السائق</span><strong>${esc(item.driver_name || "—")}</strong></div>
    <div class="detail-kv"><span>الشاحنة</span><strong>${esc(item.truck_plate || "—")}</strong></div>
    <div class="detail-kv"><span>طريقة الدفع</span><strong>${esc(item.payment_method || "—")}</strong></div>
    <div class="detail-kv"><span>المرجع</span><strong>${esc(item.reference || "—")}</strong></div>
    <div class="detail-kv"><span>التحمل</span><strong>${esc(item.borne_by || "—")}</strong></div>
    <div class="detail-kv"><span>خصائص</span><strong>${item.deduct_from_customer ? "يخصم من العميل" : "—"}${item.affects_incentive ? " · مصروف تشغيلي" : ""}</strong></div>
    <div class="detail-kv"><span>تحصيل العميل</span><strong>${item.deduct_from_customer ? (item.customer_collected ? "محصل" : "غير محصل") : "—"}</strong></div>
    <div class="detail-kv"><span>حالة الاسترداد</span><strong>${esc(item.reimbursement_status || "—")}</strong></div>
    <div class="detail-kv"><span>المبلغ المسترد</span><strong>${money(item.reimbursed_amount)}</strong></div>
    <div class="detail-kv"><span>تاريخ الاسترداد</span><strong>${item.reimbursed_date ? date(item.reimbursed_date) : "—"}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(item.notes || "—")}</strong></div>
  </div>`;
}

async function deleteExpense(page, item) {
  if (!(await confirmDialog({ title: "حذف المصروف", message: "هل تريد حذف هذا المصروف؟", confirmText: "حذف", danger: true }))) return;
  try {
    await api.delete(`/api/expenses/${item.id}`);
    toast("تم حذف المصروف.", "success");
    await page.reload();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function exportExpenses(page) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(page.filters)) if (value) params.set(key, value);
  params.set("limit", "500");
  try {
    const data = await api.get(`/api/expenses?${params.toString()}`);
    downloadCsv(`expenses-${today()}.csv`, [
      ["التاريخ", "الفئة", "المبلغ", "النطاق", "الرحلة", "السائق", "الشاحنة", "طريقة الدفع", "يخصم من العميل", "تحصيل العميل", "حالة الاسترداد", "المسترد", "مصروف تشغيلي", "ملاحظات"],
      ...(data.items || []).map((item) => [
        item.date, item.category, item.amount, item.scope, item.trip_no, item.driver_name,
        item.truck_plate, item.payment_method, item.deduct_from_customer ? "نعم" : "لا",
        item.customer_collected ? "محصل" : "غير محصل", item.reimbursement_status,
        item.reimbursed_amount, item.affects_incentive ? "نعم" : "لا", item.notes,
      ]),
    ]);
    toast("تم تنزيل ملف CSV.", "success");
  } catch (error) {
    toast(error.message, "error");
  }
}

export async function renderExpenses() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  try {
    expenseCategories = (await api.get("/api/expenses?limit=1")).categories || [];
  } catch {
    expenseCategories = [];
  }
  expensesPage = new ListPage({
    root: outlet,
    id: "expenses",
    storageKey: "transport-expenses",
    sortable: true,
    title: "المصروفات",
    subtitle: "تسجيل المصروفات التشغيلية للرحلات والشاحنات والسائقين وربطها بالعملاء. المصروفات التشغيلية لا تُخصم من أساس الحافز.",
    addButton: hasPerm("expenseAdd") ? `<button class="btn btn-primary" type="button" data-list-add>+ مصروف جديد</button>` : "",
    toolbarExtra: `<button class="btn btn-ghost" type="button" data-print-list>طباعة القائمة</button>
      <button class="btn btn-ghost" type="button" data-export>CSV</button>`,
    searchPlaceholder: "الفئة، المرجع، السائق، الشاحنة...",
    filters: { q: "", from: "", to: "", scope: "", category: "", truck_id: "" },
    filterTitle: "تصفية المصروفات",
    filterLabels: { from: "من تاريخ", to: "إلى تاريخ", scope: "النطاق", category: "الفئة", truck_id: "الشاحنة" },
    filterDisplay: (key, value) => key === "truck_id"
      ? (state.refs?.trucks?.find((truck) => String(truck.id) === String(value))?.plate || value)
      : value,
    filterBody: (page) => `<details class="filter-group" open>
      <summary>النطاق والفئة <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("النطاق", `<select name="scope">${["", "عام", "رحلة", "شاحنة", "سائق", "ورشة"].map((v) => `<option value="${v}" ${page.filters.scope === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}</select>`)}</div>
        <div class="filter-field">${field("الفئة", `<select name="category"><option value="">الكل</option>${(expenseCategories || []).map((c) => `<option value="${esc(c)}" ${page.filters.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`)}</div>
        <div class="filter-field">${field("الشاحنة", `<select name="truck_id">${truckOptions(page.filters.truck_id)}</select>`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(page.filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(page.filters.to)}">`)}</div>
      </div>
    </details>`,
    summaryHtml: (summary, page) => `<span class="status-chip">المصروفات <b>${number(page.total)}</b></span>
      <span class="status-chip">الإجمالي <b>${money(summary?.total || 0)}</b></span>
      <span class="status-chip">يخصم من العميل <b>${money(summary?.deducted || 0)}</b></span>
      <span class="status-chip">محصل <b>${money(summary?.collected || 0)}</b></span>
      <span class="status-chip">غير محصل <b>${money(summary?.uncollected || 0)}</b></span>
      <span class="status-chip">المسترد <b>${money(summary?.reimbursed || 0)}</b></span>
      <span class="status-chip">مصروفات تشغيلية <b>${money(summary?.incentive_effect || 0)}</b></span>`,
    columns,
    rowId: (item) => item.id,
    cell: expenseCell,
    actions: expenseActions,
    actionLabel: (item) => `إجراءات المصروف ${item.id}`,
    detail: expenseDetail,
    totalSuffix: "مصروف",
    clientPagination: true,
    fetchLimit: 500,
    empty: {
      icon: "🧮",
      title: "لا توجد مصروفات مطابقة",
      text: "سجّل مصروفًا جديدًا أو غيّر الفلاتر.",
    },
    fetch: async (page, params) => {
      const data = await api.get(`/api/expenses?${params.toString()}`);
      return {
        items: data.items || [],
        total: Number(data.total ?? 0),
        summary: data.summary || { total: 0, deducted: 0, incentive_effect: 0 },
      };
    },
    onAction: async (action, item, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(item)));
        if (row) await page.toggleDetail(row, item);
        return;
      }
      if (action === "edit") {
        openExpenseForm(item);
        return;
      }
      if (action === "delete") await deleteExpense(page, item);
    },
    onMount: (page) => {
      page.root.querySelector("[data-list-add]")?.addEventListener("click", () => openExpenseForm());
      page.root.querySelector("[data-print-list]")?.addEventListener("click", () => openPrint("expenses", "", page.filters));
      page.root.querySelector("[data-export]")?.addEventListener("click", () => exportExpenses(page));
    },
  });
  await expensesPage.mount();
}
