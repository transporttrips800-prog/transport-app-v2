import { api } from "../../core/api.js";
import { badge, date, esc, money, today } from "../../core/format.js";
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
import { openWhatsApp } from "../../core/wa.js";

let filters = {
  q: "",
  status: "",
  supply_status: "",
  incentive_status: "",
  driver_id: "",
  truck_id: "",
  from: "",
  to: "",
};
let currentItems = [];
let selectedIds = new Set();

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(filename, rows) {
  const content = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

function exportTrips(items, suffix = "all") {
  const rows = [
    ["رقم الرحلة", "التاريخ", "السائق", "الشاحنة", "من", "إلى", "العميل", "نوع العميل", "المبلغ", "المصروفات", "الصافي", "التوريد", "الحافز", "حالة الاعتماد", "حالة التوريد", "حالة الحافز", "إذن التوريد", "سند الاستلام"],
    ...items.map((t) => [
      t.trip_no, t.date, t.driver_name, t.truck_plate, t.from_place, t.to_place, t.customer_name,
      t.client_type, t.amount, t.expenses, t.net_amount, t.supply_amount, t.incentive_value,
      t.approval_status, t.supply_status, t.incentive_status, t.order_no, t.receipt_no,
    ]),
  ];
  downloadCsv(`trips-${suffix}-${today()}.csv`, rows);
}

function options(items, valueKey, labelKey, selected = "") {
  return [
    `<option value="">الكل</option>`,
    ...(items || []).map((item) => {
      const value = String(item[valueKey] ?? "");
      return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(item[labelKey] ?? value)}</option>`;
    }),
  ].join("");
}

function incOptions(selected = "") {
  return [
    `<option value="">الافتراضي</option>`,
    ...(state.refs?.inc_types || []).map((item) => {
      const value = String(item.name ?? "");
      return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(item.name)} — ${esc(item.rate)}%</option>`;
    }),
  ].join("");
}

function tripRow(trip) {
  const canEdit = hasPerm("tripEdit") && trip.trip_status !== "ملغاة";
  const canApprove = hasPerm("tripApprove") && trip.approval_status !== "معتمد" && trip.trip_status !== "ملغاة";
  const canUnapprove = hasPerm("tripApprove") && trip.approval_status === "معتمد" && !trip.order_no && !trip.receipt_no && !trip.voucher_no;
  const canCancel = hasPerm("tripCancel") && trip.trip_status !== "ملغاة";
  const canDelete = hasPerm("tripDelete") && !trip.order_no && !trip.receipt_no && !trip.voucher_no;
  const items = [
    { label: "عرض التفاصيل", action: "view", id: trip.id, icon: "👁️" },
    canEdit ? { label: "تعديل الرحلة", action: "edit", id: trip.id, icon: "✏️" } : null,
    canApprove ? { label: "اعتماد الرحلة", action: "approve", id: trip.id, icon: "✓" } : null,
    canUnapprove ? { label: "إلغاء الاعتماد", action: "unapprove", id: trip.id, icon: "↺" } : null,
    canCancel ? { label: "إلغاء الرحلة", action: "cancel", id: trip.id, icon: "⊘" } : null,
    canDelete ? { label: "حذف الرحلة", action: "delete", id: trip.id, icon: "🗑️", danger: true } : null,
  ];
  return `<tr data-row-id="${trip.id}">
    <td><input class="trip-select" type="checkbox" value="${trip.id}" style="width:auto" ${selectedIds.has(Number(trip.id)) ? "checked" : ""}></td>
    <td class="num">${esc(trip.trip_no)}</td>
    <td>${date(trip.date)}</td>
    <td>
      <div class="route">
        <strong>${esc(trip.from_place)} ← ${esc(trip.to_place)}</strong>
        <small>${esc(trip.driver_name || "—")} · ${esc(trip.truck_plate || "—")}</small>
      </div>
    </td>
    <td class="money num">${money(trip.amount)}</td>
    <td class="num">${money(trip.net_amount)}</td>
    <td class="num">${money(trip.incentive_value)}</td>
    <td>
      <div class="pill-row">
        ${badge(trip.approval_status)}
        ${badge(trip.supply_status)}
      </div>
    </td>
    <td><div class="actions">${rowViewButton(`data-action="view" data-id="${trip.id}"`, `عرض تفاصيل الرحلة ${trip.trip_no}`)}${actionMenu(items, { label: `إجراءات الرحلة ${trip.trip_no}` })}</div></td>
  </tr>`;
}

function updateSelectionBar() {
  const bar = document.getElementById("trip-selection");
  const count = document.getElementById("trips-selected-count");
  if (count) count.textContent = String(selectedIds.size);
  if (bar) bar.hidden = selectedIds.size === 0;
}

async function loadTrips() {
  const box = document.getElementById("trips-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  params.set("limit", "200");
  const data = await api.get(`/api/trips?${params.toString()}`);
  const items = data.items || [];
  currentItems = items;
  selectedIds = new Set([...selectedIds].filter((id) => items.some((trip) => Number(trip.id) === Number(id))));
  box.innerHTML = `<div class="table-wrap">
    <table class="trip-table">
      <thead><tr>
        <th><input id="select-all-trips" type="checkbox" style="width:auto" ${items.length && selectedIds.size === items.length ? "checked" : ""}></th>
        <th>#</th><th>التاريخ</th><th>المسار والسائق</th><th>المبلغ</th><th>الصافي</th><th>الحافز</th><th>الحالة</th><th>إجراءات</th>
      </tr></thead>
      <tbody>
        ${items.length ? items.map(tripRow).join("") : `<tr><td colspan="9">${emptyState("لا توجد رحلات مطابقة", "غيّر الفلاتر أو أضف رحلة جديدة.")}</td></tr>`}
      </tbody>
    </table>
  </div>
  <p class="muted" style="margin:8px 2px 0">إجمالي النتائج: <span class="num">${esc(data.total ?? items.length)}</span> — المحدد: <span class="num" id="trips-selected-count">${selectedIds.size}</span></p>`;
  updateSelectionBar();
}

function openTripForm(trip = null) {
  const isEdit = Boolean(trip);
  const form = `<form id="trip-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${esc(trip?.date || today())}">`)}
      ${field("السائق", `<select name="driver_id" required>${options(state.refs?.drivers, "id", "name", trip?.driver_id)}</select>`)}
      ${field("الشاحنة", `<select name="truck_id" required>${options(state.refs?.trucks, "id", "plate", trip?.truck_id)}</select>`)}
    </div>
    <div class="field-row">
      ${field("من", `<input name="from_place" required maxlength="200" value="${esc(trip?.from_place || "")}" placeholder="موقع التحميل">`)}
      ${field("إلى", `<input name="to_place" required maxlength="200" value="${esc(trip?.to_place || "")}" placeholder="موقع التسليم">`)}
    </div>
    <div class="field-row-3">
      ${field("مبلغ الرحلة", `<input name="amount" type="number" min="0" step="0.01" required value="${esc(trip?.amount ?? "")}">`)}
      ${field("المصروفات", `<input name="expenses" type="number" min="0" step="0.01" value="${esc(trip?.expenses ?? 0)}">`)}
      ${field("العميل", `<select name="customer_id">${options(state.refs?.customers, "id", "name", trip?.customer_id)}</select>`)}
    </div>
    <div class="field-row">
      ${field("نوع الحافز", `<select name="incentive_type">${incOptions(trip?.incentive_type)}</select>`)}
      ${field("طريقة الدفع", `<select name="payment_method">
        ${["آجل", "نقدي", "تحويل", "شيك"].map((v) => `<option value="${v}" ${trip?.payment_method === v ? "selected" : ""}>${v}</option>`).join("")}
      </select>`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000" placeholder="ملاحظات اختيارية">${esc(trip?.notes || "")}</textarea>`)}
  </form>`;
  const footer = `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
    <button class="btn btn-primary" type="submit" form="trip-form">${isEdit ? "حفظ التعديل" : "إضافة الرحلة"}</button>`;
  const { wrap, body, close } = openModal({
    title: isEdit ? `تعديل الرحلة #${trip.trip_no}` : "رحلة جديدة",
    body: form,
    footer,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = body.querySelector("#trip-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(formEl);
      if (isEdit) await api.patch(`/api/trips/${trip.id}`, payload);
      else await api.post("/api/trips", payload);
      toast(isEdit ? "تم حفظ تعديل الرحلة." : "تم تسجيل الرحلة بنجاح.", "success");
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

async function showTrip(id) {
  try {
    const data = await api.get(`/api/trips/${id}`);
    const t = data.trip;
    const expenses = data.expenses || [];
    const supply = data.supply || {};
    const supplyOrders = supply.orders || (supply.order ? [supply.order] : []);
    const supplyReceipts = supply.receipts || [];
    openModal({
      title: `الرحلة #${t.trip_no}`,
      body: `<div class="detail-grid">
        <div class="item"><span>التاريخ</span><strong>${date(t.date)}</strong></div>
        <div class="item"><span>السائق</span><strong>${esc(t.driver_name || "—")}</strong></div>
        <div class="item"><span>الشاحنة</span><strong>${esc(t.truck_plate || "—")}</strong></div>
        <div class="item"><span>المسار</span><strong>${esc(t.from_place)} ← ${esc(t.to_place)}</strong></div>
        <div class="item"><span>العميل</span><strong>${esc(t.customer_name || "—")}</strong></div>
        <div class="item"><span>نوع العميل</span><strong>${esc(t.client_type || "—")}</strong></div>
        <div class="item"><span>مبلغ الرحلة</span><strong class="num">${money(t.amount)}</strong></div>
        <div class="item"><span>المصروفات</span><strong class="num">${money(t.expenses)}</strong></div>
        <div class="item"><span>الصافي</span><strong class="num">${money(t.net_amount)}</strong></div>
        <div class="item"><span>الحافز</span><strong class="num">${money(t.incentive_value)}</strong></div>
        <div class="item"><span>حافز المشرف</span><strong class="num">${money(t.supervisor_incentive)}</strong></div>
        <div class="item"><span>حافز المدير</span><strong class="num">${money(t.manager_incentive)}</strong></div>
        <div class="item"><span>حالة الاعتماد</span><strong>${badge(t.approval_status)}</strong></div>
        <div class="item"><span>حالة التوريد</span><strong>${badge(t.supply_status)}</strong></div>
        <div class="item"><span>حالة الحافز</span><strong>${badge(t.incentive_status)}</strong></div>
        <div class="item"><span>إذن التوريد</span><strong class="num">${esc(t.order_no || "—")}</strong></div>
        <div class="item"><span>سند الاستلام</span><strong class="num">${esc(t.receipt_no || "—")}</strong></div>
        <div class="item"><span>سند الحافز</span><strong class="num">${esc(t.voucher_no || "—")}</strong></div>
        <div class="item"><span>اعتمد بواسطة</span><strong>${esc(t.approved_by || "—")}</strong></div>
        <div class="item"><span>ملاحظات</span><strong>${esc(t.notes || "—")}</strong></div>
      </div>
      <div class="section-title" style="margin-top:18px"><h3>تفصيل التوريد</h3><span>${badge(supply.mode || "لم يتم")}</span></div>
      <div class="detail-grid">
        <div class="item"><span>المبلغ المطلوب توريده</span><strong class="num">${money(supply.target ?? t.supply_amount)}</strong></div>
        <div class="item"><span>إجمالي المستلم</span><strong class="num">${money(supply.received)}</strong></div>
        <div class="item"><span>المتبقي</span><strong class="num">${money(supply.remaining)}</strong></div>
      </div>
      ${supplyOrders.length ? `<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>رقم الإذن</th><th>تاريخ الإذن</th><th>المحاسب</th><th>نوع التوريد</th><th>مبلغ الإذن</th><th>المستلم من الإذن</th><th>المتبقي</th><th>حالة الإذن</th></tr></thead><tbody>
        ${supplyOrders.map((o) => `<tr><td class="num">${esc(o.order_no)}</td><td>${date(o.order_date)}</td><td>${esc(o.accountant || "—")}</td><td>${badge(o.supply_mode)}</td><td class="num">${money(o.allocated_amount)}</td><td class="num">${money(o.received_for_order)}</td><td class="num">${money(o.remaining_for_order)}</td><td>${badge(o.order_status)}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="alert warning" style="margin-top:10px">لم يُنشأ إذن توريد لهذه الرحلة بعد.</div>`}
      ${supplyReceipts.length ? `<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>سند الاستلام</th><th>رقم الإذن</th><th>التاريخ</th><th>المبلغ المستلم</th><th>طريقة الدفع</th><th>المستلم</th></tr></thead><tbody>
        ${supplyReceipts.map((r) => `<tr><td class="num">${esc(r.receipt_no)}</td><td class="num">${esc(r.order_no || "—")}</td><td>${date(r.date)}</td><td class="num">${money(r.received_amount)}</td><td>${esc(r.payment_method || "—")}</td><td>${esc(r.recipient || "—")}</td></tr>`).join("")}
      </tbody></table></div>` : ""}
      ${expenses.length ? `<div class="section-title" style="margin-top:18px"><h3>المصروفات</h3></div>
        <div class="table-wrap"><table><thead><tr><th>الفئة</th><th>المبلغ</th><th>طريقة الدفع</th><th>ملاحظات</th></tr></thead><tbody>
        ${expenses.map((e) => `<tr><td>${esc(e.category || "—")}</td><td class="num">${money(e.amount)}</td><td>${esc(e.payment_method || "—")}</td><td>${esc(e.notes || "—")}</td></tr>`).join("")}
        </tbody></table></div>` : ""}`,
      footer: `<button class="btn btn-ghost" type="button" data-print>طباعة</button>
        <button class="btn btn-success" type="button" data-wa>واتساب</button>
        <button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
      onMount: ({ wrap, close }) => {
        wrap.querySelector("[data-close]")?.addEventListener("click", close);
        wrap.querySelector("[data-print]")?.addEventListener("click", () => openPrint("trip", t.id));
        wrap.querySelector("[data-wa]")?.addEventListener("click", () => {
          const driverPhone = state.refs?.drivers?.find((driver) => Number(driver.id) === Number(t.driver_id))?.phone || "";
          openWhatsApp({ type: "trip", ref: t.id, phone: driverPhone, title: `إرسال واتساب — الرحلة #${t.trip_no}` });
        });
      },
    });
  } catch (error) {
    toast(error.message, "error");
  }
}

async function approveTrip(id) {
  if (!(await confirmDialog({ title: "اعتماد الرحلة", message: "سيتم احتساب الحوافز وتثبيت الحالة. هل تريد المتابعة؟", confirmText: "اعتماد" }))) return;
  try {
    await api.post(`/api/trips/${id}/approve`, {});
    toast("تم اعتماد الرحلة.", "success");
    await loadTrips();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function unapproveTrip(id) {
  if (!(await confirmDialog({ title: "إلغاء اعتماد الرحلة", message: "سيُعاد احتساب الحوافز وتعود الرحلة إلى بانتظار الاعتماد. هل تريد المتابعة؟", confirmText: "إلغاء الاعتماد", danger: true }))) return;
  try {
    await api.post(`/api/trips/${id}/unapprove`, {});
    toast("تم إلغاء اعتماد الرحلة.", "success");
    await loadTrips();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function deleteTrip(id) {
  if (!(await confirmDialog({ title: "حذف الرحلة", message: "لا يمكن حذف رحلة مرتبطة بمستندات أو مصروفات. هل تريد المتابعة؟", confirmText: "حذف", danger: true }))) return;
  try {
    await api.delete(`/api/trips/${id}`);
    selectedIds.delete(Number(id));
    toast("تم حذف الرحلة.", "success");
    await loadTrips();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function bulkApprove() {
  if (!selectedIds.size) return;
  if (!(await confirmDialog({ title: "اعتماد الرحلات المحددة", message: `سيتم اعتماد ${selectedIds.size} رحلة. هل تريد المتابعة؟`, confirmText: "اعتماد المحدد" }))) return;
  try {
    const result = await api.post("/api/trips/bulk/approve", { ids: [...selectedIds] });
    const skipped = result.skipped?.length || 0;
    toast(`تم اعتماد ${result.count} رحلة${skipped ? ` وتخطي ${skipped}` : ""}.`, "success");
    selectedIds.clear();
    await loadTrips();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function bulkDelete() {
  if (!selectedIds.size) return;
  if (!(await confirmDialog({ title: "حذف الرحلات المحددة", message: `سيتم محاولة حذف ${selectedIds.size} رحلة. الرحلات المرتبطة بمستندات أو مصروفات لن تُحذف.`, confirmText: "حذف المحدد", danger: true }))) return;
  try {
    const result = await api.post("/api/trips/bulk/delete", { ids: [...selectedIds] });
    const skipped = result.skipped?.length || 0;
    toast(`تم حذف ${result.count} رحلة${skipped ? ` وتخطي ${skipped}` : ""}.`, skipped ? "warning" : "success");
    selectedIds.clear();
    await loadTrips();
  } catch (error) {
    toast(error.message, "error");
  }
}

function cancelTrip(id) {
  const body = `<form id="cancel-trip-form">
    ${field("سبب الإلغاء", `<textarea name="reason" required maxlength="500" placeholder="اكتب سبب الإلغاء"></textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "إلغاء الرحلة",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>رجوع</button>
             <button class="btn btn-danger" type="submit" form="cancel-trip-form">تأكيد الإلغاء</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#cancel-trip-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الإلغاء...");
    try {
      await api.post(`/api/trips/${id}/cancel`, formToObject(form));
      toast("تم إلغاء الرحلة.", "success");
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

export async function renderTrips({ query } = {}) {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  if (query) {
    ["q", "status", "supply_status", "incentive_status", "driver_id", "truck_id", "from", "to"].forEach((key) => {
      if (query.get(key) !== null) filters[key] = query.get(key);
    });
  }
  selectedIds.clear();
  const canPrint = hasPerm("print") || hasPerm("tripView") || hasPerm("admin");
  outlet.innerHTML = `<div class="page-head">
    <div><h3>الرحلات</h3><p>تسجيل ومتابعة الرحلات اليومية واعتمادها وتوريدها.</p></div>
    <div class="pill-row">
      ${hasPerm("tripAdd") ? `<button class="btn btn-primary" type="button" id="add-trip">+ رحلة جديدة</button>` : ""}
      ${canPrint ? `<button class="btn btn-ghost" type="button" id="print-trips">طباعة القائمة</button>` : ""}
      <button class="btn btn-ghost" type="button" id="csv-trips">تصدير CSV</button>
    </div>
  </div>
  <div class="card"><div class="card-body">
    <form id="trip-filters" class="toolbar">
      <div class="filters">
        <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="رقم الرحلة، المسار، السائق..."></div>
        <div class="field"><label>الاعتماد</label><select name="status">
          ${["", "بانتظار الاعتماد", "معتمد", "ملغي"].map((v) => `<option value="${esc(v)}" ${filters.status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}
        </select></div>
        <div class="field"><label>التوريد</label><select name="supply_status">
          ${["", "لم يتم التوريد", "بانتظار الاستلام", "توريد جزئي", "تم التوريد", "غير مطلوب", "ملغاة"].map((v) => `<option value="${esc(v)}" ${filters.supply_status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}
        </select></div>
        <div class="field"><label>الحافز</label><select name="incentive_status">
          ${["", "بانتظار الاعتماد", "لم تصرف", "تم الصرف", "ملغاة"].map((v) => `<option value="${esc(v)}" ${filters.incentive_status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}
        </select></div>
        <div class="field"><label>السائق</label><select name="driver_id">${options(state.refs?.drivers, "id", "name", filters.driver_id)}</select></div>
        <div class="field"><label>الشاحنة</label><select name="truck_id">${options(state.refs?.trucks, "id", "plate", filters.truck_id)}</select></div>
        <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
        <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
        <button class="btn btn-soft" type="submit">تصفية</button>
        <button class="btn btn-ghost" type="button" id="clear-filters">مسح</button>
      </div>
    </form>
  </div></div>
  <div id="trip-selection" class="alert info" hidden style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
    <strong>المحدد: <span class="num" id="trips-selected-count">0</span></strong>
    <span class="muted">اختر الإجراء المطلوب على الرحلات المحددة.</span>
    <div class="actions" style="margin-inline-start:auto">
      ${actionMenu([
        hasPerm("tripApprove") ? { label: "اعتماد الرحلات المحددة", action: "bulk-approve", icon: "✓" } : null,
        hasPerm("tripDelete") ? { label: "حذف الرحلات المحددة", action: "bulk-delete", icon: "🗑️", danger: true } : null,
        canPrint ? { label: "طباعة الرحلات المحددة", action: "bulk-print", icon: "🖨️" } : null,
        { label: "تصدير CSV للمحدد", action: "bulk-csv", icon: "⬇️" },
      ], { label: "إجراءات التحديد" })}
    </div>
  </div>
  <div id="trips-table"></div>`;

  outlet.querySelector("#add-trip")?.addEventListener("click", () => openTripForm());
  const filterForm = outlet.querySelector("#trip-filters");
  filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(filterForm) };
    selectedIds.clear();
    await loadTrips();
  });
  outlet.querySelector("#clear-filters").addEventListener("click", async () => {
    filters = { q: "", status: "", supply_status: "", incentive_status: "", driver_id: "", truck_id: "", from: "", to: "" };
    filterForm.reset();
    selectedIds.clear();
    await loadTrips();
  });
  outlet.querySelector("#print-trips")?.addEventListener("click", () => openPrint("trips", "", filters));
  outlet.querySelector("#csv-trips").addEventListener("click", () => exportTrips(currentItems, "list"));
  outlet.querySelector("#trip-selection")?.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    if (action === "bulk-approve") await bulkApprove();
    if (action === "bulk-delete") await bulkDelete();
    if (action === "bulk-print") {
      if (selectedIds.size) openPrint("trips", [...selectedIds].join(","));
      else openPrint("trips", "", filters);
    }
    if (action === "bulk-csv") {
      const items = selectedIds.size ? currentItems.filter((trip) => selectedIds.has(Number(trip.id))) : currentItems;
      exportTrips(items, selectedIds.size ? "selected" : "list");
    }
  });

  const tableBox = outlet.querySelector("#trips-table");
  tableBox.addEventListener("change", (event) => {
    const selectAll = event.target.closest("#select-all-trips");
    if (selectAll) {
      selectedIds.clear();
      if (selectAll.checked) currentItems.forEach((trip) => selectedIds.add(Number(trip.id)));
      tableBox.querySelectorAll(".trip-select").forEach((input) => { input.checked = selectAll.checked; });
      updateSelectionBar();
      return;
    }
    const check = event.target.closest(".trip-select");
    if (!check) return;
    if (check.checked) selectedIds.add(Number(check.value));
    else selectedIds.delete(Number(check.value));
    const all = tableBox.querySelector("#select-all-trips");
    if (all) all.checked = currentItems.length > 0 && selectedIds.size === currentItems.length;
    updateSelectionBar();
  });
  tableBox.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === "view") await showTrip(id);
    if (action === "edit") {
      const data = await api.get(`/api/trips/${id}`);
      openTripForm(data.trip);
    }
    if (action === "approve") await approveTrip(id);
    if (action === "unapprove") await unapproveTrip(id);
    if (action === "cancel") cancelTrip(id);
    if (action === "delete") await deleteTrip(id);
  });
  await loadTrips();
}
