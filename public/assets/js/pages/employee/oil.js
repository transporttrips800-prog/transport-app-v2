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

let filters = { q: "", truck_id: "", from: "", to: "" };

function truckOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.trucks || []).map((truck) => {
      const value = String(truck.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(truck.plate)}${truck.make ? ` — ${esc(truck.make)}` : ""}</option>`;
    }),
  ].join("");
}

function driverOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.drivers || []).map((driver) => {
      const value = String(driver.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(driver.name)}</option>`;
    }),
  ].join("");
}

function statusTone(status) {
  if (status === "متأخر") return "danger";
  if (status === "تنبيه") return "warning";
  if (status === "سليم") return "success";
  return "info";
}

function openOilForm(item = null, truck = null) {
  const isEdit = Boolean(item);
  const current = item || {};
  const body = `<form id="oil-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${esc(current.date || today())}">`)}
      ${field("الشاحنة", `<select name="truck_id" required>${truckOptions(current.plate ?? truck?.truck_id ?? "")}</select>`)}
      ${field("قراءة العداد", `<input name="odometer_reading" type="number" min="0" step="0.01" required value="${esc(current.odometer_reading ?? truck?.current_reading ?? "")}">`)}
    </div>
    <div class="field-row-3">
      ${field("الفاصل (كم)", `<input name="interval" type="number" min="0" step="1" value="${esc(current.interval ?? truck?.interval ?? 10000)}">`)}
      ${field("القراءة القادمة", `<input name="next_reading" type="number" min="0" step="0.01" value="${esc(current.next_reading ?? truck?.next_reading ?? "")}" placeholder="تُحسب تلقائيًا">`)}
      ${field("التكلفة", `<input name="cost" type="number" min="0" step="0.01" value="${esc(current.cost ?? 0)}">`)}
    </div>
    <div class="field-row-3">
      ${field("نوع الزيت", `<input name="oil_type" maxlength="100" value="${esc(current.oil_type || "")}">`)}
      ${field("الفلتر", `<input name="filter" maxlength="100" value="${esc(current.filter || "")}">`)}
      ${field("الورشة", `<input name="workshop" maxlength="200" value="${esc(current.workshop || "")}">`)}
    </div>
    <div class="field-row">
      ${field("السائق", `<select name="driver_id">${driverOptions(current.driver_id || "")}</select>`)}
      ${field("ملاحظات", `<input name="notes" maxlength="1000" value="${esc(current.notes || "")}">`)}
    </div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: isEdit ? `تعديل غيار زيت #${current.id}` : "تسجيل غيار زيت",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="oil-form">${isEdit ? "حفظ التعديل" : "حفظ الغيار"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#oil-form");
  const odometer = form.querySelector("[name=odometer_reading]");
  const interval = form.querySelector("[name=interval]");
  const next = form.querySelector("[name=next_reading]");
  const syncNext = () => {
    if (current.next_reading && isEdit && !next.dataset.touched) return;
    const base = Number(odometer.value || 0);
    const gap = Number(interval.value || 0);
    if (base && gap) next.value = String(base + gap);
  };
  odometer.addEventListener("input", syncNext);
  interval.addEventListener("input", syncNext);
  next.addEventListener("input", () => { next.dataset.touched = "1"; });
  if (!isEdit) syncNext();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(form);
      if (isEdit) await api.patch(`/api/oil/${current.id}`, payload);
      else await api.post("/api/oil", payload);
      toast(isEdit ? "تم تحديث غيار الزيت." : "تم تسجيل غيار الزيت.", "success");
      close();
      await renderOil();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function openOdometerForm(truck = null) {
  const body = `<form id="odo-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
      ${field("الشاحنة", `<select name="truck_id" required>${truckOptions(truck?.truck_id || "")}</select>`)}
      ${field("قراءة العداد", `<input name="reading" type="number" min="0" step="0.01" required value="${esc(truck?.current_reading ?? "")}">`)}
    </div>
    ${field("ملاحظات", `<input name="notes" maxlength="1000">`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "تسجيل قراءة عداد",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="odo-form">حفظ القراءة</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  modalBody.querySelector("#odo-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      await api.post("/api/oil/odometer", formToObject(event.currentTarget));
      toast("تم حفظ قراءة العداد.", "success");
      close();
      await renderOil();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function showOilStatus(truck) {
  openModal({
    title: `حالة زيوت الشاحنة ${truck.plate || ""}`,
    body: `<div class="detail-grid">
      <div class="item"><span>الشاحنة</span><strong>${esc(truck.plate || "—")}</strong></div>
      <div class="item"><span>الماركة والموديل</span><strong>${esc([truck.make, truck.model].filter(Boolean).join(" ") || "—")}</strong></div>
      <div class="item"><span>آخر غيار</span><strong>${date(truck.last_date)}</strong></div>
      <div class="item"><span>آخر قراءة</span><strong class="num">${number(truck.last_reading)}</strong></div>
      <div class="item"><span>القراءة الحالية</span><strong class="num">${number(truck.current_reading)}</strong></div>
      <div class="item"><span>الفاصل</span><strong class="num">${number(truck.interval)}</strong></div>
      <div class="item"><span>القراءة القادمة</span><strong class="num">${number(truck.next_reading)}</strong></div>
      <div class="item"><span>المتبقي</span><strong class="num">${number(truck.remain)}</strong></div>
      <div class="item"><span>الحالة</span><strong>${badge(truck.status)}</strong></div>
    </div>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
    onMount: ({ wrap, close }) => wrap.querySelector("[data-close]")?.addEventListener("click", close),
  });
}

function showOilRecord(item) {
  openModal({
    title: `تفاصيل غيار الزيت #${item.id}`,
    body: `<div class="detail-grid">
      <div class="item"><span>التاريخ</span><strong>${date(item.date)}</strong></div>
      <div class="item"><span>الشاحنة</span><strong>${esc(item.truck_plate || item.plate || "—")}</strong></div>
      <div class="item"><span>نوع الزيت</span><strong>${esc(item.oil_type || "—")}</strong></div>
      <div class="item"><span>الفلتر</span><strong>${esc(item.filter || "—")}</strong></div>
      <div class="item"><span>الورشة</span><strong>${esc(item.workshop || "—")}</strong></div>
      <div class="item"><span>قراءة العداد</span><strong class="num">${number(item.odometer_reading)}</strong></div>
      <div class="item"><span>الفاصل</span><strong class="num">${number(item.interval)}</strong></div>
      <div class="item"><span>القراءة القادمة</span><strong class="num">${number(item.next_reading)}</strong></div>
      <div class="item"><span>التكلفة</span><strong class="num">${money(item.cost)}</strong></div>
      <div class="item"><span>السائق</span><strong>${esc(item.driver || "—")}</strong></div>
      <div class="item"><span>ملاحظات</span><strong>${esc(item.notes || "—")}</strong></div>
    </div>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
    onMount: ({ wrap, close }) => wrap.querySelector("[data-close]")?.addEventListener("click", close),
  });
}

async function loadOil() {
  const statusBox = document.getElementById("oil-status");
  const historyBox = document.getElementById("oil-history");
  if (!statusBox || !historyBox) return;
  statusBox.innerHTML = loadingBlock("جارٍ تحميل حالة الزيوت...");
  historyBox.innerHTML = loadingBlock("جارٍ تحميل سجل الغيارات...");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set("limit", "300");
  const data = await api.get(`/api/oil?${params.toString()}`);
  const statuses = data.statuses || [];
  statusBox.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>الشاحنة</th><th>الماركة</th><th>آخر غيار</th><th>آخر قراءة</th><th>القراءة الحالية</th><th>الفاصل</th><th>القراءة القادمة</th><th>المتبقي</th><th>الحالة</th><th>إجراء</th></tr></thead>
    <tbody>${statuses.length ? statuses.map((truck) => `<tr>
      <td><strong>${esc(truck.plate)}</strong></td>
      <td>${esc([truck.make, truck.model].filter(Boolean).join(" ") || "—")}</td>
      <td>${date(truck.last_date)}</td>
      <td class="num">${number(truck.last_reading)}</td>
      <td class="num">${number(truck.current_reading)}</td>
      <td class="num">${number(truck.interval)}</td>
      <td class="num">${number(truck.next_reading)}</td>
      <td class="num">${number(truck.remain)}</td>
      <td>${badge(truck.status)}</td>
      <td><div class="actions">${rowViewButton(`data-oil-status-view="${truck.truck_id}"`, `عرض حالة زيوت الشاحنة ${truck.plate || ""}`)}<button class="btn btn-soft btn-sm" type="button" data-oil-truck="${truck.truck_id}">تسجيل غيار</button></div></td>
    </tr>`).join("") : `<tr><td colspan="10">${emptyState("لا توجد شاحنات")}</td></tr>`}</tbody>
  </table></div>`;
  const items = data.items || [];
  historyBox.innerHTML = `<div class="section-title"><h3>سجل الغيارات</h3><span class="muted">${number(data.summary?.count || 0)} غيار — التكلفة: ${money(data.summary?.cost)}</span></div>
    <div class="table-wrap"><table>
    <thead><tr><th>التاريخ</th><th>الشاحنة</th><th>نوع الزيت</th><th>الورشة</th><th>العداد</th><th>الفاصل</th><th>القادم</th><th>التكلفة</th><th>السائق</th><th>ملاحظات</th><th>إجراءات</th></tr></thead>
    <tbody>${items.length ? items.map((item) => `<tr>
      <td>${date(item.date)}</td>
      <td>${esc(item.truck_plate || item.plate || "—")}</td>
      <td>${esc(item.oil_type || "—")}</td>
      <td>${esc(item.workshop || "—")}</td>
      <td class="num">${number(item.odometer_reading)}</td>
      <td class="num">${number(item.interval)}</td>
      <td class="num">${number(item.next_reading)}</td>
      <td class="num">${money(item.cost)}</td>
      <td>${esc(item.driver || "—")}</td>
      <td>${esc(item.notes || "—")}</td>
      <td><div class="actions">${rowViewButton(`data-oil-view="${item.id}"`, `عرض تفاصيل غيار الزيت ${item.id}`)}${actionMenu([
        hasPerm("oilEdit") ? { label: "تعديل الغيار", action: "oil-edit", attrs: `data-oil-edit="${item.id}"`, icon: "✏️" } : null,
        hasPerm("oilDelete") ? { label: "حذف الغيار", action: "oil-delete", attrs: `data-oil-delete="${item.id}"`, icon: "🗑️", danger: true } : null,
      ], { label: `إجراءات غيار الزيت ${item.id}` })}</div></td>
    </tr>`).join("") : `<tr><td colspan="11">${emptyState("لا توجد غيارات مطابقة")}</td></tr>`}</tbody>
  </table></div>`;
  statusBox.querySelectorAll("[data-oil-status-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const truck = statuses.find((row) => Number(row.truck_id) === Number(button.dataset.oilStatusView));
      if (truck) showOilStatus(truck);
    });
  });
  statusBox.querySelectorAll("[data-oil-truck]").forEach((button) => {
    button.addEventListener("click", () => {
      const truck = statuses.find((row) => Number(row.truck_id) === Number(button.dataset.oilTruck));
      openOilForm(null, truck);
    });
  });
  historyBox.querySelectorAll("[data-oil-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = items.find((row) => Number(row.id) === Number(button.dataset.oilView));
      if (item) showOilRecord(item);
    });
  });
  historyBox.querySelectorAll("[data-oil-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const item = items.find((row) => Number(row.id) === Number(button.dataset.oilEdit));
      openOilForm(item);
    });
  });
  historyBox.querySelectorAll("[data-oil-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!(await confirmDialog({ title: "حذف غيار الزيت", message: "هل تريد حذف هذا السجل؟", confirmText: "حذف", danger: true }))) return;
      try {
        await api.delete(`/api/oil/${button.dataset.oilDelete}`);
        toast("تم حذف سجل الغيار.", "success");
        await loadOil();
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
}

export async function renderOil() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  outlet.innerHTML = `<div class="page-head">
    <div><h3>الصيانة وغيارات الزيت</h3><p>متابعة حالة زيوت الشاحنات والعدادات وتكلفة الصيانة.</p></div>
    <div class="pill-row">
      ${hasPerm("oilAdd") ? `<button class="btn btn-ghost" type="button" id="add-odometer">قراءة عداد</button>
      <button class="btn btn-primary" type="button" id="add-oil">+ غيار زيت</button>` : ""}
      <button class="btn btn-ghost" type="button" id="print-oil">طباعة السجل</button>
    </div>
  </div>
  <div class="card"><div class="card-body">
    <form id="oil-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="الشاحنة، نوع الزيت، الورشة..."></div>
      <div class="field"><label>الشاحنة</label><select name="truck_id">${truckOptions(filters.truck_id)}</select></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <button class="btn btn-soft" type="submit">تصفية</button>
      <button class="btn btn-ghost" type="button" id="clear-oil-filters">مسح</button>
    </div></form>
  </div></div>
  <div class="card"><div class="card-head"><h3 class="card-title">حالة زيوت الشاحنات</h3></div><div class="card-body" id="oil-status"></div></div>
  <div class="card"><div class="card-body" id="oil-history"></div></div>`;
  outlet.querySelector("#add-oil")?.addEventListener("click", () => openOilForm());
  outlet.querySelector("#add-odometer")?.addEventListener("click", () => openOdometerForm());
  outlet.querySelector("#print-oil")?.addEventListener("click", () => openPrint("oil", "", filters));
  const form = outlet.querySelector("#oil-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(form) };
    await loadOil();
  });
  outlet.querySelector("#clear-oil-filters").addEventListener("click", async () => {
    filters = { q: "", truck_id: "", from: "", to: "" };
    form.reset();
    await loadOil();
  });
  await loadOil();
}
