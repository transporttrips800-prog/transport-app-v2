import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { actionMenu, rowViewButton } from "../../core/actions.js";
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
    <td><div class="actions">${rowViewButton(`data-action="view" data-no="${esc(order.order_no)}"`, `عرض تفاصيل الإذن ${order.order_no}`)}${actionMenu([
      { label: "عرض الإذن", action: "view", data: { no: order.order_no }, icon: "👁️" },
      hasPerm("orderDelete") && order.status !== "ملغي" ? { label: "إلغاء الإذن", action: "cancel", data: { no: order.order_no }, icon: "⊘", danger: true } : null,
    ], { label: `إجراءات الإذن ${order.order_no}` })}</div></td>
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
      <div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>نوع التوريد</th><th>مبلغ الإذن</th><th>المستلم من الإذن</th><th>المتبقي</th></tr></thead><tbody>
        ${(data.trips || []).map((t) => `<tr><td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td><td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td>${esc(t.driver_name || "—")}</td><td>${badge(t.supply_mode)}</td><td class="num">${money(t.allocated_amount ?? t.supply_amount)}</td><td class="num">${money(t.received_for_order)}</td><td class="num">${money(t.remaining_for_order)}</td></tr>`).join("") || `<tr><td colspan="8">${emptyState("لا توجد رحلات")}</td></tr>`}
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
    <div class="section-title"><h3>اختر الرحلات ونوع التوريد</h3><span class="muted">المحدد: <strong class="num" id="selected-count">0</strong> رحلة — الإجمالي: <strong class="num" id="selected-total">0</strong></span></div>
    ${candidates.length ? `<div class="table-wrap" style="max-height:420px"><table>
      <thead><tr><th><input id="select-all" type="checkbox" style="width:auto"></th><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>المتبقي للتوريد</th><th>نوع التوريد</th><th>مبلغ الإذن</th></tr></thead>
      <tbody>${candidates.map((t) => {
        const remaining = Math.max(0, Number(t.remaining_supply ?? t.supply_amount ?? 0));
        return `<tr class="order-trip-row" data-remaining="${remaining}">
        <td><input class="trip-check" type="checkbox" value="${t.id}" style="width:auto"></td>
        <td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td>
        <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td>${esc(t.driver_name || "—")}</td>
        <td class="num">${money(remaining)}</td>
        <td><select class="trip-mode" disabled style="min-width:92px">
          <option value="كلي">كلي</option>
          <option value="جزئي">جزئي</option>
        </select></td>
        <td><input class="trip-amount" type="number" min="0.01" max="${remaining}" step="0.01" value="" placeholder="المبلغ" disabled style="min-width:110px"></td>
      </tr>`;
      }).join("")}</tbody>
    </table></div>` : `<div class="alert warning">لا توجد رحلات معتمدة لديها مبالغ متبقية للتوريد.</div>`}
  </form>`;
  const form = body.querySelector("#order-form");
  const submit = wrap.querySelector("button[type=submit]");
  const totalEl = body.querySelector("#selected-total");
  const countEl = body.querySelector("#selected-count");
  const checks = [...body.querySelectorAll(".trip-check")];
  const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
  const rowOf = (check) => check.closest(".order-trip-row");
  const selectedRows = () => checks
    .filter((check) => check.checked)
    .map((check) => {
      const row = rowOf(check);
      return {
        check,
        row,
        tripId: Number(check.value),
        remaining: Number(row?.dataset.remaining || 0),
        mode: row?.querySelector(".trip-mode")?.value || "كلي",
        amountInput: row?.querySelector(".trip-amount"),
      };
    });
  const updateTotal = () => {
    let total = 0;
    let count = 0;
    let invalid = false;
    for (const item of selectedRows()) {
      const amount = round2(item.amountInput?.value);
      count += 1;
      if (amount <= 0 || amount > item.remaining + 0.009) invalid = true;
      else total += amount;
    }
    totalEl.textContent = money(total);
    countEl.textContent = String(count);
    submit.disabled = count === 0 || invalid;
  };
  const syncRow = (check) => {
    const row = rowOf(check);
    if (!row) return;
    const mode = row.querySelector(".trip-mode");
    const input = row.querySelector(".trip-amount");
    const remaining = Number(row.dataset.remaining || 0);
    if (mode) mode.disabled = !check.checked;
    if (input) input.disabled = !check.checked;
    if (!check.checked) return;
    if (mode) mode.value = "كلي";
    if (input) {
      input.readOnly = true;
      input.value = String(round2(remaining));
      input.max = String(remaining);
    }
  };
  checks.forEach((check) => {
    check.addEventListener("change", () => {
      syncRow(check);
      updateTotal();
    });
  });
  body.querySelectorAll(".trip-mode").forEach((select) => {
    select.addEventListener("change", () => {
      const row = select.closest(".order-trip-row");
      const input = row?.querySelector(".trip-amount");
      const remaining = Number(row?.dataset.remaining || 0);
      if (!input) return;
      if (select.value === "كلي") {
        input.readOnly = true;
        input.value = String(round2(remaining));
      } else {
        input.readOnly = false;
        if (!input.value || Number(input.value) >= remaining - 0.009) {
          input.value = String(round2(remaining / 2));
        }
        input.focus();
        input.select?.();
      }
      updateTotal();
    });
  });
  body.querySelectorAll(".trip-amount").forEach((input) => input.addEventListener("input", updateTotal));
  body.querySelector("#select-all")?.addEventListener("change", (event) => {
    checks.forEach((check) => {
      check.checked = event.target.checked;
      syncRow(check);
    });
    updateTotal();
  });
  updateTotal();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const rows = selectedRows();
    if (!rows.length) {
      toast("اختر رحلة واحدة على الأقل.", "warning");
      return;
    }
    const allocations = [];
    for (const item of rows) {
      const amount = round2(item.amountInput?.value);
      if (amount <= 0 || amount > item.remaining + 0.009) {
        toast(`مبلغ التوريد للرحلة #${item.row?.querySelector("td:nth-child(2)")?.textContent || ""} غير صحيح.`, "warning");
        return;
      }
      allocations.push({ trip_id: item.tripId, amount });
    }
    const payload = formToObject(form);
    payload.trip_ids = allocations.map((item) => item.trip_id);
    payload.allocations = allocations;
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
        ${["", "مكتمل", "بانتظار الاستلام", "استلام جزئي", "ملغي"].map((v) => `<option value="${esc(v)}" ${filters.status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}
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
