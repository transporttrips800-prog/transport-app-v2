import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { actionMenu, rowViewButton } from "../../core/actions.js";
import { loadRefs } from "../../core/state.js";
import { emptyState, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js";

let filters = { q: "", from: "", to: "" };

function receiptRow(receipt) {
  return `<tr>
    <td class="num">${esc(receipt.receipt_no)}</td>
    <td>${date(receipt.date)}</td>
    <td class="num">${esc(receipt.order_no || "—")}</td>
    <td class="money num">${money(receipt.amount)}</td>
    <td class="num">${money(receipt.office_fee)}</td>
    <td class="num">${number(receipt.trips_count)}</td>
    <td>${esc(receipt.recipient || "—")}</td>
    <td><div class="actions">${rowViewButton(`data-action="view" data-no="${esc(receipt.receipt_no)}"`, `عرض تفاصيل السند ${receipt.receipt_no}`)}${actionMenu([
      { label: "عرض السند", action: "view", data: { no: receipt.receipt_no }, icon: "👁️" },
      { label: "طباعة السند", action: "print", data: { no: receipt.receipt_no }, icon: "🖨️" },
      { label: "إرسال واتساب", action: "wa", data: { no: receipt.receipt_no }, icon: "💬" },
    ], { label: `إجراءات السند ${receipt.receipt_no}` })}</div></td>
  </tr>`;
}

async function loadReceipts() {
  const box = document.getElementById("receipts-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set("limit", "200");
  const data = await api.get(`/api/receipts?${params.toString()}`);
  const items = data.items || [];
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>رقم السند</th><th>التاريخ</th><th>رقم الإذن</th><th>المبلغ</th><th>اتعاب المكتب</th><th>الرحلات</th><th>المستلم</th><th>عرض</th></tr></thead>
    <tbody>${items.length ? items.map(receiptRow).join("") : `<tr><td colspan="8">${emptyState("لا توجد سندات استلام")}</td></tr>`}</tbody>
  </table></div>
  <p class="muted" style="margin:8px 2px 0">إجمالي النتائج: <span class="num">${number(data.total ?? items.length)}</span></p>`;
}

async function showReceipt(receiptNo) {
  try {
    const data = await api.get(`/api/receipts/${encodeURIComponent(receiptNo)}`);
    const r = data.receipt;
    openModal({
      title: `سند الاستلام ${r.receipt_no}`,
      body: `<div class="detail-grid">
        <div class="item"><span>التاريخ</span><strong>${date(r.date)}</strong></div>
        <div class="item"><span>رقم الإذن</span><strong class="num">${esc(r.order_no || "—")}</strong></div>
        <div class="item"><span>المبلغ</span><strong class="num">${money(r.amount)}</strong></div>
        <div class="item"><span>اتعاب المكتب</span><strong class="num">${money(r.office_fee)}</strong></div>
        <div class="item"><span>طريقة الدفع</span><strong>${esc(r.payment_method || "—")}</strong></div>
        <div class="item"><span>المستلم</span><strong>${esc(r.recipient || "—")}</strong></div>
        <div class="item"><span>أنشئ بواسطة</span><strong>${esc(r.created_by || "—")}</strong></div>
        <div class="item"><span>ملاحظات</span><strong>${esc(r.notes || "—")}</strong></div>
      </div>
      <div class="section-title" style="margin-top:18px"><h3>رحلات السند</h3></div>
      ${data.order ? `<div class="alert info">إجمالي الإذن: <strong class="num">${money(data.order.supply_total)}</strong> — المستلم من الإذن: <strong class="num">${money(data.order.received_total)}</strong></div>` : ""}
      <div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>مبلغ الإذن</th><th>المستلم في السند</th><th>إجمالي المستلم للرحلة</th></tr></thead><tbody>
        ${(data.trips || []).map((t) => `<tr><td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td><td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td>${esc(t.driver_name || "—")}</td><td class="num">${money(t.order_target ?? t.supply_amount)}</td><td class="num">${money(t.received_amount)}</td><td class="num">${money(t.total_received)}</td></tr>`).join("") || `<tr><td colspan="7">${emptyState("لا توجد رحلات")}</td></tr>`}
      </tbody></table></div>`,
      footer: `<button class="btn btn-ghost" type="button" data-print>طباعة</button>
        <button class="btn btn-success" type="button" data-wa>واتساب</button>
        <button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
      onMount: ({ wrap, close }) => {
        wrap.querySelector("[data-close]")?.addEventListener("click", close);
        wrap.querySelector("[data-print]")?.addEventListener("click", () => openPrint("receipt", r.receipt_no));
        wrap.querySelector("[data-wa]")?.addEventListener("click", () => openWhatsApp({ type: "receipt", ref: r.receipt_no, title: `إرسال واتساب — السند ${r.receipt_no}` }));
      },
    });
  } catch (error) {
    toast(error.message, "error");
  }
}

async function openReceiptForm() {
  const { body, wrap, close } = openModal({
    title: "سند استلام جديد",
    body: loadingBlock("جارٍ تحميل أذون التوريد..."),
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="receipt-form">إنشاء السند</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  let orders = [];
  try {
    const data = await api.get("/api/orders?limit=300");
    orders = (data.items || []).filter((o) => ["بانتظار الاستلام", "استلام جزئي"].includes(o.status));
  } catch (error) {
    body.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    return;
  }
  if (!orders.length) {
    body.innerHTML = `<div class="alert warning">لا توجد أذون توريد مفتوحة لإنشاء سند استلام.</div>`;
    return;
  }
  body.innerHTML = `<form id="receipt-form">
    <div class="field-row">
      ${field("إذن التوريد", `<select name="order_no" required>
        ${orders.map((o) => `<option value="${esc(o.order_no)}">${esc(o.order_no)} — ${esc(o.accountant || "")} — ${money(o.total)} — ${esc(o.status)}</option>`).join("")}
      </select>`)}
      ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
    </div>
    <div class="section-title" style="margin-top:6px">
      <h3>توزيع مبلغ الاستلام على الرحلات</h3>
      <button class="btn btn-ghost btn-sm" type="button" id="fill-alloc">تعبئة المتبقي</button>
    </div>
    <div id="receipt-allocations">${loadingBlock("جارٍ تحميل رحلات الإذن...")}</div>
    <div class="field-row-3">
      ${field("إجمالي المبلغ المستلم", `<input name="amount" type="number" min="0" step="0.01" readonly required>`)}
      ${field("اتعاب المكتب", `<input name="office_fee" type="number" min="0" step="0.01" value="0">`)}
      ${field("طريقة الدفع", `<select name="payment_method">${["نقدي", "تحويل", "شيك", "آجل"].map((v) => `<option value="${v}">${v}</option>`).join("")}</select>`)}
    </div>
    ${field("المستلم", `<input name="recipient" maxlength="100" placeholder="اسم المستلم">`)}
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000"></textarea>`)}
  </form>`;
  const form = body.querySelector("#receipt-form");
  const orderSelect = form.querySelector("[name=order_no]");
  const amount = form.querySelector("[name=amount]");
  const allocationsBox = body.querySelector("#receipt-allocations");
  const submit = wrap.querySelector("button[type=submit]");
  const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
  let currentOrder = null;
  const allocationInputs = () => [...allocationsBox.querySelectorAll(".receipt-alloc")];
  const updateTotal = () => {
    const total = allocationInputs().reduce((sum, input) => sum + Math.max(0, Number(input.value || 0)), 0);
    amount.value = String(round2(total));
    submit.disabled = total <= 0.009;
  };
  const renderAllocations = (data) => {
    const trips = data.trips || [];
    if (!trips.length) {
      allocationsBox.innerHTML = `<div class="alert warning">لا توجد رحلات مرتبطة بهذا الإذن.</div>`;
      amount.value = "0";
      submit.disabled = true;
      return;
    }
    allocationsBox.innerHTML = `<div class="table-wrap" style="max-height:360px"><table>
      <thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>نوع التوريد</th><th>مبلغ الإذن</th><th>المستلم سابقًا</th><th>المتبقي للإذن</th><th>المبلغ المستلم الآن</th></tr></thead>
      <tbody>${trips.map((t) => {
        const remaining = Math.max(0, Number(t.remaining_for_order || 0));
        return `<tr>
          <td class="num">${esc(t.trip_no)}</td>
          <td>${date(t.date)}</td>
          <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td>
          <td>${esc(t.driver_name || "—")}</td>
          <td>${badge(t.supply_mode)}</td>
          <td class="num">${money(t.allocated_amount ?? t.supply_amount)}</td>
          <td class="num">${money(t.received_for_order)}</td>
          <td class="num">${money(remaining)}</td>
          <td><input class="receipt-alloc" type="number" min="0" max="${remaining}" step="0.01" value="${remaining > 0 ? round2(remaining) : 0}" data-trip-id="${t.id}" data-max="${remaining}" ${remaining <= 0.009 ? "disabled" : ""} style="min-width:120px"></td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>`;
    allocationInputs().forEach((input) => {
      input.addEventListener("input", () => {
        const max = Number(input.dataset.max || 0);
        let value = Number(input.value || 0);
        if (!Number.isFinite(value) || value < 0) value = 0;
        if (value > max) input.value = String(round2(max));
        updateTotal();
      });
    });
    updateTotal();
  };
  const loadOrder = async (orderNo) => {
    if (!orderNo) return;
    allocationsBox.innerHTML = loadingBlock("جارٍ تحميل رحلات الإذن...");
    amount.value = "0";
    submit.disabled = true;
    try {
      currentOrder = await api.get(`/api/orders/${encodeURIComponent(orderNo)}`);
      renderAllocations(currentOrder);
    } catch (error) {
      allocationsBox.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    }
  };
  orderSelect.addEventListener("change", () => loadOrder(orderSelect.value));
  body.querySelector("#fill-alloc")?.addEventListener("click", () => {
    allocationInputs().forEach((input) => {
      if (!input.disabled) input.value = String(round2(input.dataset.max || 0));
    });
    updateTotal();
  });
  await loadOrder(orderSelect.value);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const allocations = allocationInputs()
      .map((input) => ({ trip_id: Number(input.dataset.tripId), amount: round2(input.value) }))
      .filter((row) => row.trip_id && row.amount > 0);
    if (!allocations.length) {
      toast("حدد مبلغًا مستلمًا لرحلة واحدة على الأقل.", "warning");
      return;
    }
    const payload = formToObject(form);
    payload.allocations = allocations;
    delete payload.amount;
    setBusy(submit, true, "جارٍ الإنشاء...");
    try {
      const result = await api.post("/api/receipts", payload);
      toast(`تم إنشاء سند الاستلام ${result.receipt.receipt_no}.`, "success");
      close();
      await loadReceipts();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

export async function renderReceipts() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  outlet.innerHTML = `<div class="page-head">
    <div><h3>سندات الاستلام</h3><p>تسجيل مبالغ التوريد المستلمة من العملاء.</p></div>
    <button class="btn btn-primary" type="button" id="add-receipt">+ سند استلام</button>
  </div>
  <div class="card"><div class="card-body">
    <form id="receipt-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="رقم السند، الإذن، المستلم..."></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <button class="btn btn-soft" type="submit">تصفية</button>
      <button class="btn btn-ghost" type="button" id="clear-receipt-filters">مسح</button>
    </div></form>
  </div></div>
  <div id="receipts-table"></div>`;
  outlet.querySelector("#add-receipt").addEventListener("click", openReceiptForm);
  const filterForm = outlet.querySelector("#receipt-filters");
  filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(filterForm) };
    await loadReceipts();
  });
  outlet.querySelector("#clear-receipt-filters").addEventListener("click", async () => {
    filters = { q: "", from: "", to: "" };
    filterForm.reset();
    await loadReceipts();
  });
  outlet.querySelector("#receipts-table").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const no = button.dataset.no;
    if (!no) return;
    if (button.dataset.action === "view") showReceipt(no);
    if (button.dataset.action === "print") openPrint("receipt", no);
    if (button.dataset.action === "wa") openWhatsApp({ type: "receipt", ref: no });
  });
  await loadReceipts();
}
