import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { confirmDialog, emptyState, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js";

let filters = { q: "", status: "", from: "", to: "" };

function accountantOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.accountants || []).map((a) => {
      const value = String(a.name ?? "");
      return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(a.name)}</option>`;
    }),
  ].join("");
}

function orderRow(order) {
  return `<tr>
    <td class="num">${esc(order.order_no)}</td>
    <td>${date(order.date)}</td>
    <td>${esc(order.accountant || "—")}</td>
    <td class="num">${number(order.trips_count ?? order.trip_count)}</td>
    <td class="money num">${money(order.total)}</td>
    <td>${badge(order.status)}</td>
    <td>${esc(order.notes || "—")}</td>
    <td><div class="actions">
      <button class="btn btn-ghost btn-sm" type="button" data-action="view" data-no="${esc(order.order_no)}">عرض</button>
      ${hasPerm("orderDelete") && order.status !== "ملغي" ? `<button class="btn btn-ghost btn-sm" type="button" data-action="cancel" data-no="${esc(order.order_no)}">إلغاء</button>` : ""}
    </div></td>
  </tr>`;
}

async function loadOrders() {
  const box = document.getElementById("orders-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set("limit", "200");
  const data = await api.get(`/api/orders?${params.toString()}`);
  const items = data.items || [];
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>رقم الإذن</th><th>التاريخ</th><th>المحاسب</th><th>الرحلات</th><th>الإجمالي</th><th>الحالة</th><th>ملاحظات</th><th>إجراءات</th></tr></thead>
    <tbody>${items.length ? items.map(orderRow).join("") : `<tr><td colspan="8">${emptyState("لا توجد أذون مطابقة", "أنشئ إذنًا جديدًا من الرحلات المعتمدة.")}</td></tr>`}</tbody>
  </table></div>
  <p class="muted" style="margin:8px 2px 0">إجمالي النتائج: <span class="num">${number(data.total ?? items.length)}</span></p>`;
}

async function showOrder(orderNo) {
  try {
    const data = await api.get(`/api/orders/${encodeURIComponent(orderNo)}`);
    const o = data.order;
    openModal({
      title: `إذن التوريد ${o.order_no}`,
      body: `<div class="detail-grid">
        <div class="item"><span>التاريخ</span><strong>${date(o.date)}</strong></div>
        <div class="item"><span>المحاسب</span><strong>${esc(o.accountant || "—")}</strong></div>
        <div class="item"><span>الحالة</span><strong>${badge(o.status)}</strong></div>
        <div class="item"><span>الإجمالي</span><strong class="num">${money(o.total)}</strong></div>
        <div class="item"><span>الخصم</span><strong class="num">${money(o.discount)}</strong></div>
        <div class="item"><span>عدد الرحلات</span><strong class="num">${number(o.trip_count)}</strong></div>
        <div class="item"><span>أنشئ بواسطة</span><strong>${esc(o.created_by || "—")}</strong></div>
        <div class="item"><span>ملاحظات</span><strong>${esc(o.notes || "—")}</strong></div>
      </div>
      <div class="section-title" style="margin-top:18px"><h3>رحلات الإذن</h3></div>
      <div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>مبلغ التوريد</th></tr></thead><tbody>
        ${(data.trips || []).map((t) => `<tr><td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td><td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td>${esc(t.driver_name || "—")}</td><td class="num">${money(t.supply_amount)}</td></tr>`).join("") || `<tr><td colspan="5">${emptyState("لا توجد رحلات")}</td></tr>`}
      </tbody></table></div>`,
      footer: `<button class="btn btn-ghost" type="button" data-print>طباعة</button>
        <button class="btn btn-success" type="button" data-wa>واتساب</button>
        <button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
      onMount: ({ wrap, close }) => {
        wrap.querySelector("[data-close]")?.addEventListener("click", close);
        wrap.querySelector("[data-print]")?.addEventListener("click", () => openPrint("order", o.order_no));
        wrap.querySelector("[data-wa]")?.addEventListener("click", () => openWhatsApp({ type: "order", ref: o.order_no, title: `إرسال واتساب — الإذن ${o.order_no}` }));
      },
    });
  } catch (error) {
    toast(error.message, "error");
  }
}

async function openOrderForm() {
  const { body, wrap, close } = openModal({
    title: "إذن توريد جديد",
    body: loadingBlock("جارٍ تحميل الرحلات المؤهلة..."),
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="order-form" disabled>إنشاء الإذن</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  let candidates = [];
  try {
    const data = await api.get("/api/orders/candidates");
    candidates = data.items || [];
  } catch (error) {
    body.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    return;
  }
  body.innerHTML = `<form id="order-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
      ${field("المحاسب", `<select name="accountant">${accountantOptions(state.user?.name || "")}</select>`)}
      ${field("الخصم", `<input name="discount" type="number" min="0" step="0.01" value="0">`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000" placeholder="ملاحظات اختيارية"></textarea>`)}
    <div class="section-title"><h3>اختر الرحلات</h3><span class="muted">الإجمالي المحدد: <strong class="num" id="selected-total">0</strong></span></div>
    ${candidates.length ? `<div class="table-wrap" style="max-height:420px"><table>
      <thead><tr><th><input id="select-all" type="checkbox" style="width:auto"></th><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>مبلغ التوريد</th></tr></thead>
      <tbody>${candidates.map((t) => `<tr>
        <td><input class="trip-check" type="checkbox" name="trip_id" value="${t.id}" data-amount="${Number(t.supply_amount || 0)}" style="width:auto"></td>
        <td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td>
        <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td>${esc(t.driver_name || "—")}</td>
        <td class="num">${money(t.supply_amount)}</td>
      </tr>`).join("")}</tbody>
    </table></div>` : `<div class="alert warning">لا توجد رحلات معتمدة وغير مرتبطة بإذن توريد.</div>`}
  </form>`;
  const form = body.querySelector("#order-form");
  const submit = wrap.querySelector("button[type=submit]");
  const totalEl = body.querySelector("#selected-total");
  const checks = [...body.querySelectorAll(".trip-check")];
  const updateTotal = () => {
    const total = checks.filter((c) => c.checked).reduce((sum, c) => sum + Number(c.dataset.amount || 0), 0);
    totalEl.textContent = money(total);
    submit.disabled = checks.every((c) => !c.checked);
  };
  checks.forEach((c) => c.addEventListener("change", updateTotal));
  body.querySelector("#select-all")?.addEventListener("change", (event) => {
    checks.forEach((c) => { c.checked = event.target.checked; });
    updateTotal();
  });
  updateTotal();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formToObject(form);
    payload.trip_ids = checks.filter((c) => c.checked).map((c) => Number(c.value));
    if (!payload.trip_ids.length) {
      toast("اختر رحلة واحدة على الأقل.", "warning");
      return;
    }
    setBusy(submit, true, "جارٍ الإنشاء...");
    try {
      const result = await api.post("/api/orders", payload);
      toast(`تم إنشاء الإذن ${result.order.order_no}.`, "success");
      close();
      await loadOrders();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

export async function renderOrders() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  outlet.innerHTML = `<div class="page-head">
    <div><h3>أذون التوريد</h3><p>تجميع الرحلات المعتمدة في أذون توريد للعملاء.</p></div>
    <button class="btn btn-primary" type="button" id="add-order">+ إذن توريد</button>
  </div>
  <div class="card"><div class="card-body">
    <form id="order-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="رقم الإذن، المحاسب..."></div>
      <div class="field"><label>الحالة</label><select name="status">
        ${["", "مكتمل", "بانتظار الاستلام", "ملغي"].map((v) => `<option value="${esc(v)}" ${filters.status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}
      </select></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <button class="btn btn-soft" type="submit">تصفية</button>
      <button class="btn btn-ghost" type="button" id="clear-order-filters">مسح</button>
    </div></form>
  </div></div>
  <div id="orders-table"></div>`;
  outlet.querySelector("#add-order").addEventListener("click", openOrderForm);
  const filterForm = outlet.querySelector("#order-filters");
  filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(filterForm) };
    await loadOrders();
  });
  outlet.querySelector("#clear-order-filters").addEventListener("click", async () => {
    filters = { q: "", status: "", from: "", to: "" };
    filterForm.reset();
    await loadOrders();
  });
  outlet.querySelector("#orders-table").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "view") await showOrder(button.dataset.no);
    if (button.dataset.action === "cancel") {
      if (!(await confirmDialog({ title: "إلغاء إذن التوريد", message: "سيتم فصل الرحلات عن الإذن وإعادة حالتها. هل تريد المتابعة؟", confirmText: "إلغاء الإذن", danger: true }))) return;
      try {
        await api.post(`/api/orders/${encodeURIComponent(button.dataset.no)}/cancel`, {});
        toast("تم إلغاء الإذن.", "success");
        await loadOrders();
      } catch (error) {
        toast(error.message, "error");
      }
    }
  });
  await loadOrders();
}
