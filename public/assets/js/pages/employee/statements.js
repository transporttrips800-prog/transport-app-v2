import { api } from "../../core/api.js";
import { date, esc, money, number } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { state, loadRefs } from "../../core/state.js";
import { emptyState, formToObject, loadingBlock, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js";

let filters = { customer_id: "", from: "", to: "" };
let lastStatement = null;

function customerOptions(selected = "") {
  return [
    `<option value="">اختر العميل</option>`,
    ...(state.refs?.customers || []).map((customer) => {
      const value = String(customer.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(customer.name)}</option>`;
    }),
  ].join("");
}

function stat(label, value, hint = "", tone = "primary") {
  return `<div class="stat ${tone}"><div class="label">${esc(label)}</div><div class="value num">${value}</div><div class="hint">${esc(hint)}</div></div>`;
}

function tripRows(trips) {
  return trips.map((trip) => `<tr>
    <td>${date(trip.date)}</td>
    <td class="num">${esc(trip.trip_no)}</td>
    <td><div class="route"><strong>${esc(trip.from_place || "—")} ← ${esc(trip.to_place || "—")}</strong><small>${esc(trip.driver_name || "—")} · ${esc(trip.truck_plate || "—")}</small></div></td>
    <td class="num">${money(trip.supply_amount)}</td>
    <td class="num">${money(trip.received_amount)}</td>
    <td class="num">${money(trip.running_balance)}</td>
    <td class="num">${esc(trip.order_no || "—")}</td>
    <td class="num">${esc(trip.receipt_no || "—")}</td>
  </tr>`).join("");
}

function orderRows(orders) {
  return orders.map((order) => `<tr>
    <td>${date(order.date)}</td>
    <td class="num">${esc(order.order_no)}</td>
    <td>${esc(order.accountant || "—")}</td>
    <td class="num">${number(order.customer_trip_count ?? order.trip_count)}</td>
    <td class="num">${money(order.total)}</td>
    <td class="num">${money(order.discount)}</td>
    <td>${esc(order.status || "—")}</td>
  </tr>`).join("");
}

function receiptRows(receipts) {
  return receipts.map((receipt) => `<tr>
    <td>${date(receipt.date)}</td>
    <td class="num">${esc(receipt.receipt_no)}</td>
    <td class="num">${esc(receipt.order_no || "—")}</td>
    <td class="num">${money(receipt.amount)}</td>
    <td class="num">${money(receipt.office_fee)}</td>
    <td>${esc(receipt.payment_method || "—")}</td>
    <td>${esc(receipt.recipient || "—")}</td>
  </tr>`).join("");
}

function renderStatement(data) {
  const s = data.summary || {};
  const trips = data.trips || [];
  const orders = data.orders || [];
  const receipts = data.receipts || [];
  document.getElementById("statement-content").innerHTML = `
    <div class="stats">
      ${stat("الرصيد الافتتاحي", money(s.opening_balance), data.customer?.opening_date || "بداية الحساب", "info")}
      ${stat("إجمالي التوريد", money(s.total_supply), `${number(s.trips_count)} رحلة`, "primary")}
      ${stat("المستلم", money(s.total_received), `${number(s.receipts_count)} سند استلام`, "success")}
      ${stat("الرصيد المستحق", money(s.closing_balance), `خصومات: ${money(s.total_discounts)}`, "warning")}
    </div>
    <div class="card">
      <div class="card-head">
        <div><h3 class="card-title">حركة الرحلات</h3><p class="card-sub">${esc(data.customer?.name || "")} · ${esc(data.range?.from || "البداية")} ← ${esc(data.range?.to || "النهاية")}</p></div>
        <span class="badge info">${number(trips.length)} رحلة</span>
      </div>
      <div class="table-wrap" style="border:0;border-radius:0">
        <table>
          <thead><tr><th>التاريخ</th><th>#</th><th>المسار والسائق</th><th>التوريد</th><th>المستلم</th><th>الرصيد</th><th>الإذن</th><th>السند</th></tr></thead>
          <tbody>${trips.length ? tripRows(trips) : `<tr><td colspan="8">${emptyState("لا توجد رحلات في هذه الفترة")}</td></tr>`}</tbody>
        </table>
      </div>
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h3 class="card-title">أذون التوريد</h3><span class="badge">${number(orders.length)}</span></div>
        <div class="table-wrap" style="border:0;border-radius:0">
          <table>
            <thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>المحاسب</th><th>الرحلات</th><th>الإجمالي</th><th>الخصم</th><th>الحالة</th></tr></thead>
            <tbody>${orders.length ? orderRows(orders) : `<tr><td colspan="7" class="muted">لا توجد أذون</td></tr>`}</tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3 class="card-title">سندات الاستلام</h3><span class="badge">${number(receipts.length)}</span></div>
        <div class="table-wrap" style="border:0;border-radius:0">
          <table>
            <thead><tr><th>التاريخ</th><th>رقم السند</th><th>الإذن</th><th>المبلغ</th><th>اتعاب</th><th>طريقة الدفع</th><th>المستلم</th></tr></thead>
            <tbody>${receipts.length ? receiptRows(receipts) : `<tr><td colspan="7" class="muted">لا توجد سندات</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    </div>`;
}

async function loadStatement() {
  const box = document.getElementById("statement-content");
  if (!box) return;
  if (!filters.customer_id) {
    lastStatement = null;
    box.innerHTML = `<div class="alert warning">اختر العميل أولًا لعرض كشف الحساب.</div>`;
    return;
  }
  box.innerHTML = loadingBlock("جارٍ تحضير كشف الحساب...");
  const query = new URLSearchParams({ customer_id: filters.customer_id });
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  try {
    const data = await api.get(`/api/customers/${encodeURIComponent(filters.customer_id)}/statement?${query.toString()}`);
    lastStatement = data;
    renderStatement(data);
  } catch (error) {
    lastStatement = null;
    box.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
  }
}

function currentSelection() {
  const data = lastStatement;
  if (!data) {
    toast("اعرض كشف الحساب أولًا.", "warning");
    return null;
  }
  return {
    ref: data.customer.id,
    from: data.range?.from || "",
    to: data.range?.to || "",
  };
}

export async function renderStatements() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  if (!filters.customer_id && state.refs?.customers?.length) {
    filters.customer_id = String(state.refs.customers[0].id);
  }
  outlet.innerHTML = `<div class="page-head">
    <div><h3>كشوف العملاء</h3><p>حركة التوريد والاستلام والرصيد المستحق لكل عميل.</p></div>
    <div class="actions">
      <button class="btn btn-ghost" type="button" id="print-statement">طباعة الكشف</button>
      <button class="btn btn-success" type="button" id="wa-statement">إرسال واتساب</button>
    </div>
  </div>
  <div class="card"><div class="card-body">
    <form id="statement-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>العميل</label><select name="customer_id" required>${customerOptions(filters.customer_id)}</select></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <button class="btn btn-primary" type="submit">عرض الكشف</button>
      <button class="btn btn-ghost" type="button" id="clear-statement-filters">مسح الفترة</button>
    </div></form>
    <p class="muted" style="margin:10px 2px 0">اترك الفترة فارغة لعرض كل حركة العميل. الرصيد = الافتتاحي + التوريد − المستلم − الخصومات.</p>
  </div></div>
  <div id="statement-content"></div>`;

  const form = outlet.querySelector("#statement-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(form) };
    await loadStatement();
  });
  form.querySelector("[name=customer_id]").addEventListener("change", async (event) => {
    filters = { ...filters, ...formToObject(form) };
    await loadStatement();
  });
  outlet.querySelector("#clear-statement-filters").addEventListener("click", async () => {
    filters = { ...filters, from: "", to: "" };
    form.querySelector("[name=from]").value = "";
    form.querySelector("[name=to]").value = "";
    await loadStatement();
  });
  outlet.querySelector("#print-statement").addEventListener("click", () => {
    const selection = currentSelection();
    if (!selection) return;
    openPrint("statement", selection.ref, { from: selection.from, to: selection.to });
  });
  outlet.querySelector("#wa-statement").addEventListener("click", () => {
    const selection = currentSelection();
    if (!selection) return;
    openWhatsApp({
      type: "statement",
      ref: selection.ref,
      extra: { from: selection.from, to: selection.to },
      title: "إرسال كشف حساب العميل",
    });
  });
  await loadStatement();
}
