import { api } from "../../core/api.js";
import { date, esc, money } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { actionMenu, rowViewButton } from "../../core/actions.js";
import { loadRefs, state } from "../../core/state.js";
import {
  confirmDialog,
  emptyState,
  field,
  loadingBlock,
  openModal,
  setBusy,
  toast,
} from "../../core/ui.js";

const TABS = [
  ["drivers", "السائقون"],
  ["trucks", "الشاحنات"],
  ["customers", "العملاء"],
  ["customer_roots", "أنواع العملاء"],
  ["accountants", "المحاسبون"],
  ["prices", "الأسعار"],
  ["place_dictionary", "قاموس الأماكن"],
  ["inc_types", "أنواع الحوافز"],
  ["assignments", "التسكين"],
];

let activeTab = "drivers";
let items = [];

function options(rows, valueKey, labelKey, selected = "") {
  return [`<option value="">—</option>`, ...(rows || []).map((row) => {
    const value = String(row[valueKey] ?? "");
    return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(row[labelKey] ?? value)}</option>`;
  })].join("");
}

function activeLabel(type) {
  return (TABS.find(([key]) => key === type) || [])[1] || type;
}

function defaultValues(type) {
  if (type === "customer_roots") return { status: "نشط", type: "خارجي" };
  if (type === "inc_types") return { active: 1, is_default: 0, sort_order: 0, rate: 10, payout_cycle: "monthly", payout_cycle_day: 1 };
  if (type === "place_dictionary") return { kind: "domestic", status: "معتمد", country: "السعودية" };
  if (type === "assignments") return { status: "نشط" };
  if (type === "trucks") return { year: new Date().getFullYear() };
  return {};
}

function formFields(type, row = {}) {
  const v = { ...defaultValues(type), ...row };
  if (type === "drivers") {
    return `<div class="field-row">${field("الاسم", `<input name="name" required maxlength="100" value="${esc(v.name || "")}">`)}${field("الجوال", `<input name="phone" maxlength="50" value="${esc(v.phone || "")}">`)}</div>${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(v.notes || "")}</textarea>`)}`;
  }
  if (type === "trucks") {
    return `<div class="field-row-3">${field("رقم اللوحة", `<input name="plate" required maxlength="50" value="${esc(v.plate || "")}">`)}${field("الماركة", `<input name="make" maxlength="100" value="${esc(v.make || "")}">`)}${field("الطراز", `<input name="model" maxlength="100" value="${esc(v.model || "")}">`)}</div>
      <div class="field-row">${field("سنة الصنع", `<input name="year" type="number" min="1950" max="2100" value="${esc(v.year ?? "")}">`)}${field("رقم التسجيل", `<input name="registration" maxlength="100" value="${esc(v.registration || "")}">`)}</div>
      ${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(v.notes || "")}</textarea>`)}`;
  }
  if (type === "customers") {
    return `<div class="field-row">${field("اسم العميل", `<input name="name" required maxlength="200" value="${esc(v.name || "")}">`)}${field("نوع العميل", `<select name="root_id">${options(state.refs?.roots, "id", "name", v.root_id)}</select>`)}</div>
      <div class="field-row-3">${field("الرصيد الافتتاحي", `<input name="opening_balance" type="number" step="0.01" value="${esc(v.opening_balance ?? 0)}">`)}${field("تاريخ الافتتاحي", `<input name="opening_date" type="date" value="${esc(v.opening_date || "")}">`)}${field("مدة السماح (يوم)", `<input name="grace_days" type="number" min="0" value="${esc(v.grace_days ?? 0)}">`)}</div>
      <div class="field-row">${field("حساب التوريد", `<input name="supply_account" maxlength="100" value="${esc(v.supply_account || "")}">`)}${field("ملاحظات", `<input name="notes" maxlength="1000" value="${esc(v.notes || "")}">`)}</div>`;
  }
  if (type === "customer_roots") {
    return `<div class="field-row">${field("الاسم", `<input name="name" required maxlength="100" value="${esc(v.name || "")}">`)}${field("النوع", `<select name="type">${["خارجي", "خاص بالشركة"].map((x) => `<option value="${x}" ${v.type === x ? "selected" : ""}>${x}</option>`).join("")}</select>`)}</div>
      <div class="field-row">${field("الحالة", `<select name="status">${["نشط", "موقوف"].map((x) => `<option value="${x}" ${v.status === x ? "selected" : ""}>${x}</option>`).join("")}</select>`)}${field("ملاحظات", `<input name="notes" maxlength="1000" value="${esc(v.notes || "")}">`)}</div>`;
  }
  if (type === "accountants") {
    return `<div class="field-row">${field("الاسم", `<input name="name" required maxlength="100" value="${esc(v.name || "")}">`)}${field("الفرع", `<input name="branch" maxlength="100" value="${esc(v.branch || "")}">`)}</div>
      <div class="field-row">${field("البريد", `<input name="email" type="email" maxlength="200" value="${esc(v.email || "")}">`)}${field("الجوال", `<input name="phone" maxlength="50" value="${esc(v.phone || "")}">`)}</div>
      ${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(v.notes || "")}</textarea>`)}`;
  }
  if (type === "prices") {
    return `<div class="field-row-3">${field("من", `<input name="from_place" required maxlength="200" value="${esc(v.from_place || "")}">`)}${field("إلى", `<input name="to_place" required maxlength="200" value="${esc(v.to_place || "")}">`)}${field("السعر", `<input name="price" type="number" min="0" step="0.01" value="${esc(v.price ?? 0)}">`)}</div>${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(v.notes || "")}</textarea>`)}`;
  }
  if (type === "inc_types") {
    return `<div class="field-row-3">${field("الاسم", `<input name="name" required maxlength="100" value="${esc(v.name || "")}">`)}${field("النسبة %", `<input name="rate" type="number" min="0" max="100" step="0.01" value="${esc(v.rate ?? 0)}">`)}${field("الترتيب", `<input name="sort_order" type="number" value="${esc(v.sort_order ?? 0)}">`)}</div>
      <div class="field-row-3">${field("نشط", `<select name="active"><option value="1" ${Number(v.active) ? "selected" : ""}>نعم</option><option value="0" ${!Number(v.active) ? "selected" : ""}>لا</option></select>`)}${field("دورة الصرف", `<select name="payout_cycle"><option value="monthly" ${v.payout_cycle !== "semimonthly" ? "selected" : ""}>شهري</option><option value="semimonthly" ${v.payout_cycle === "semimonthly" ? "selected" : ""}>نصف شهري</option></select>`)}${field("يوم الصرف", `<input name="payout_cycle_day" type="number" min="1" max="28" value="${esc(v.payout_cycle_day ?? 1)}">`)}</div>
      <div class="field-row">${field("افتراضي", `<select name="is_default"><option value="0" ${!Number(v.is_default) ? "selected" : ""}>لا</option><option value="1" ${Number(v.is_default) ? "selected" : ""}>نعم</option></select>`)}${field("ملاحظات", `<input name="notes" maxlength="1000" value="${esc(v.notes || "")}">`)}</div>`;
  }
  if (type === "place_dictionary") {
    return `<div class="field-row-3">${field("الاسم", `<input name="name" required maxlength="200" value="${esc(v.name || "")}">`)}${field("النوع", `<select name="kind"><option value="domestic" ${v.kind !== "foreign" ? "selected" : ""}>مدينة محلية</option><option value="foreign" ${v.kind === "foreign" ? "selected" : ""}>دولة خارجية</option></select>`)}${field("الحالة", `<select name="status">${["معتمد", "مقترح", "موقوف"].map((x) => `<option value="${x}" ${v.status === x ? "selected" : ""}>${x}</option>`).join("")}</select>`)}</div>
      <div class="field-row">${field("الدولة", `<input name="country" maxlength="100" value="${esc(v.country || "")}" placeholder="السعودية / الكويت">`)}${field("أسماء بديلة", `<input name="aliases" maxlength="500" value="${esc(v.aliases || "")}" placeholder="جده، جدة، jeddah">`)}</div>`;
  }
  return `<div class="field-row">${field("السائق", `<select name="driver_id" required>${options(state.refs?.drivers, "id", "name", v.driver_id)}</select>`)}${field("الشاحنة", `<select name="truck_id" required>${options(state.refs?.trucks, "id", "plate", v.truck_id)}</select>`)}</div>
    <div class="field-row-3">${field("من تاريخ", `<input name="from_date" type="date" value="${esc(v.from_date || "")}">`)}${field("إلى تاريخ", `<input name="to_date" type="date" value="${esc(v.to_date || "")}">`)}${field("الحالة", `<select name="status">${["نشط", "ملغي"].map((x) => `<option value="${x}" ${v.status === x ? "selected" : ""}>${x}</option>`).join("")}</select>`)}</div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(v.notes || "")}</textarea>`)}`;
}

function rowCells(type, row) {
  if (type === "drivers") return [esc(row.name), esc(row.phone || "—"), esc(row.trucks || "—"), esc(row.notes || "—")];
  if (type === "trucks") return [esc(row.plate), esc([row.make, row.model].filter(Boolean).join(" ") || "—"), esc(row.year || "—"), esc(row.registration || "—")];
  if (type === "customers") return [esc(row.name), esc(row.root_name || "—"), money(row.opening_balance), esc(row.supply_account || "—")];
  if (type === "customer_roots") return [esc(row.name), esc(row.type || "—"), esc(row.status || "—"), esc(row.notes || "—")];
  if (type === "accountants") return [esc(row.name), esc(row.branch || "—"), esc(row.phone || "—"), esc(row.email || "—")];
  if (type === "prices") return [esc(row.from_place), esc(row.to_place), money(row.price), esc(row.notes || "—")];
  if (type === "place_dictionary") return [esc(row.name), row.kind === "foreign" ? "دولة" : "مدينة", esc(row.country || "—"), esc(row.status || "—"), esc(row.aliases || "—")];
  if (type === "inc_types") return [esc(row.name), `${Number(row.rate || 0)}%`, Number(row.active) ? "نشط" : "موقوف", `${row.payout_cycle === "semimonthly" ? "نصف شهري" : "شهري"} · ${Number(row.payout_cycle_day || 1)}`, Number(row.is_default) ? "افتراضي" : "—"];
  return [esc(row.driver_name || "—"), esc(row.truck_plate || "—"), date(row.from_date), date(row.to_date || ""), esc(row.effective_status || row.status || "—")];
}

function tableHeaders(type) {
  if (type === "drivers") return ["الاسم", "الجوال", "الشاحنات المسندة", "ملاحظات"];
  if (type === "trucks") return ["اللوحة", "الماركة/الطراز", "السنة", "التسجيل"];
  if (type === "customers") return ["العميل", "نوع العميل", "الرصيد الافتتاحي", "حساب التوريد"];
  if (type === "customer_roots") return ["الاسم", "النوع", "الحالة", "ملاحظات"];
  if (type === "accountants") return ["الاسم", "الفرع", "الجوال", "البريد"];
  if (type === "prices") return ["من", "إلى", "السعر", "ملاحظات"];
  if (type === "place_dictionary") return ["الاسم", "النوع", "الدولة", "الحالة", "أسماء بديلة"];
  if (type === "inc_types") return ["الاسم", "النسبة", "الحالة", "دورة الصرف", "افتراضي"];
  return ["السائق", "الشاحنة", "من", "إلى", "الحالة"];
}

function keyField(type) {
  return "id";
}

function openRefForm(type, row = null) {
  const isEdit = Boolean(row);
  const { wrap, body, close } = openModal({
    title: isEdit ? `تعديل — ${activeLabel(type)}` : `إضافة — ${activeLabel(type)}`,
    body: `<form id="ref-form">${formFields(type, row || {})}</form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="ref-form">${isEdit ? "حفظ" : "إضافة"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = body.querySelector("#ref-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const data = new FormData(form);
      const payload = {};
      for (const [key, value] of data.entries()) payload[key] = value;
      if (isEdit) await api.patch(`/api/admin/refs/${type}/${row[keyField(type)]}`, payload);
      else await api.post(`/api/admin/refs/${type}`, payload);
      toast(isEdit ? "تم حفظ التعديل." : "تمت الإضافة.", "success");
      close();
      await loadRefs(true);
      await loadRefsTable();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function showRef(type, row) {
  const headers = tableHeaders(type);
  const cells = rowCells(type, row);
  openModal({
    title: `تفاصيل — ${activeLabel(type)}`,
    body: `<div class="detail-grid">${headers.map((header, index) => `<div class="item"><span>${esc(header)}</span><strong>${cells[index] ?? "—"}</strong></div>`).join("")}</div>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
    onMount: ({ wrap, close }) => wrap.querySelector("[data-close]")?.addEventListener("click", close),
  });
}

async function loadRefsTable() {
  const box = document.getElementById("refs-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  try {
    const data = await api.get(`/api/admin/refs/${activeTab}`);
    items = data.items || [];
    const headers = tableHeaders(activeTab);
    box.innerHTML = `<div class="table-wrap"><table>
      <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}<th>إجراءات</th></tr></thead>
      <tbody>${items.length ? items.map((row) => `<tr>
        ${rowCells(activeTab, row).map((cell) => `<td>${cell}</td>`).join("")}
        <td><div class="actions">${rowViewButton(`data-view="${row.id}"`, "عرض تفاصيل السجل")}${actionMenu([
          { label: "تعديل السجل", action: "edit", attrs: `data-edit="${row.id}"`, icon: "✏️" },
          { label: "حذف السجل", action: "delete", attrs: `data-delete="${row.id}"`, icon: "🗑️", danger: true },
        ], { label: "إجراءات السجل" })}</div></td>
      </tr>`).join("") : `<tr><td colspan="${headers.length + 1}">${emptyState("لا توجد بيانات")}</td></tr>`}</tbody>
    </table></div>
    <p class="muted" style="margin:8px 2px 0">الإجمالي: <span class="num">${items.length}</span></p>`;
  } catch (error) {
    box.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
  }
}

export async function renderRefs() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  outlet.innerHTML = `<div class="page-head">
    <div><h3>الجداول المرجعية</h3><p>السائقون، الشاحنات، العملاء، الأسعار، المحاسبون، أنواع الحوافز، والتسكين.</p></div>
    <div class="pill-row">
      ${activeTab === "assignments" ? `<button class="btn btn-ghost btn-sm" type="button" id="print-assignments">طباعة التسكين</button>` : ""}
      <button class="btn btn-primary" type="button" id="add-ref">+ إضافة</button>
    </div>
  </div>
  <div class="tabs">${TABS.map(([key, label]) => `<button type="button" data-tab="${key}" class="${activeTab === key ? "active" : ""}">${label}</button>`).join("")}</div>
  <div id="refs-table"></div>`;
  outlet.querySelector("#add-ref").addEventListener("click", () => openRefForm(activeTab));
  outlet.querySelector("#print-assignments")?.addEventListener("click", () => openPrint("assignments", "all"));
  outlet.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", async () => {
      activeTab = button.dataset.tab;
      outlet.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b === button));
      const printButton = outlet.querySelector("#print-assignments");
      if (printButton) printButton.style.display = activeTab === "assignments" ? "" : "none";
      await loadRefsTable();
    });
  });
  outlet.querySelector("#refs-table").addEventListener("click", async (event) => {
    const view = event.target.closest("[data-view]");
    if (view) {
      const row = items.find((item) => Number(item.id) === Number(view.dataset.view));
      if (row) showRef(activeTab, row);
      return;
    }
    const edit = event.target.closest("[data-edit]");
    if (edit) {
      const row = items.find((item) => Number(item.id) === Number(edit.dataset.edit));
      if (row) openRefForm(activeTab, row);
      return;
    }
    const del = event.target.closest("[data-delete]");
    if (!del) return;
    if (!(await confirmDialog({
      title: "حذف السجل",
      message: "سيتم حذف السجل إذا لم يكن مرتبطًا ببيانات أخرى. هل تريد المتابعة؟",
      confirmText: "حذف",
      danger: true,
    }))) return;
    try {
      await api.delete(`/api/admin/refs/${activeTab}/${del.dataset.delete}`);
      toast("تم حذف السجل.", "success");
      await loadRefs(true);
      await loadRefsTable();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  await loadRefsTable();
}
