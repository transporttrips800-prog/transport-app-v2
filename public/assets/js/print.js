import { api } from "./core/api.js";
import { date, esc, money, number } from "./core/format.js";

const params = new URLSearchParams(window.location.search);
const type = String(params.get("type") || "trip");
const ref = String(params.get("ref") || "");
const from = String(params.get("from") || "");
const to = String(params.get("to") || "");
const autoPrint = params.get("auto") !== "0";

const root = document.getElementById("print-root");
const statusEl = document.getElementById("toolbar-status");
const titleEl = document.getElementById("toolbar-title");

let settings = {};
let currency = "ر.س";
let company = "رحلات الشاحنات";
let companyEn = "";
let printTitle = "طباعة المستند";

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function amount(value) {
  return money(value, currency);
}

function docHeader(title, subtitle = "", meta = []) {
  return `<header class="doc-head">
    <div class="doc-brand">
      <div class="brand-mark">ر</div>
      <div>
        <h1>${esc(company)}</h1>
        <p>${esc(companyEn || "Transport Trips")}</p>
      </div>
    </div>
    <div class="doc-title">
      <h2>${esc(title)}</h2>
      ${subtitle ? `<p>${esc(subtitle)}</p>` : ""}
      ${meta.length ? `<p>${meta.map((item) => `${esc(item.label)}: <strong class="num">${esc(item.value || "—")}</strong>`).join(" · ")}</p>` : ""}
    </div>
  </header>`;
}

function infoGrid(items) {
  return `<div class="info-grid">
    ${items.map(([label, value]) => `<div class="item"><span>${esc(label)}</span><strong>${esc(value || "—")}</strong></div>`).join("")}
  </div>`;
}

function summaryGrid(items) {
  return `<div class="summary-grid">
    ${items.map((item) => `<div class="box ${item.tone || ""}"><span>${esc(item.label)}</span><strong class="num">${item.value}</strong></div>`).join("")}
  </div>`;
}

function table(headers, rows, emptyText = "لا توجد بيانات") {
  const head = headers
    .map((header) => `<th class="${header.class || ""}">${esc(header.label)}</th>`)
    .join("");
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((cell) => `<td class="${cell.class || ""}">${cell.html ?? esc(cell.value ?? "")}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}" class="muted" style="text-align:center">${esc(emptyText)}</td></tr>`;
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function totals(rows) {
  return `<div class="totals">${rows
    .map((row) => `<div class="row ${row.grand ? "grand" : ""}"><span>${esc(row.label)}</span><strong class="num">${row.html ?? esc(row.value ?? "")}</strong></div>`)
    .join("")}</div>`;
}

function notesBox(text, label = "ملاحظات") {
  if (!text) return "";
  return `<div class="notes-box"><span>${esc(label)}</span>${esc(text)}</div>`;
}

function signatures() {
  return `<div class="signatures">
    <div><div class="line"></div><div class="role">المحاسب</div></div>
    <div><div class="line"></div><div class="role">المستلم</div></div>
    <div><div class="line"></div><div class="role">المدير</div></div>
    <div><div class="line"></div><div class="role">الختم</div></div>
  </div>`;
}

function docFooter() {
  return `<div class="doc-footer">
    <span>تم إنشاء المستند: ${esc(new Date().toISOString().slice(0, 16).replace("T", " "))}</span>
    <span>نظام رحلات الشاحنات — نسخة 2</span>
  </div>`;
}

function renderTrip(data) {
  const t = data.trip;
  const expenses = data.expenses || [];
  printTitle = `بيان رحلة #${t.trip_no || t.id}`;
  titleEl.textContent = printTitle;
  const expenseRows = expenses.map((item) => [
    { value: item.category || "—" },
    { value: item.payment_method || "—" },
    { value: amount(item.amount), class: "num" },
    { value: item.notes || "—" },
  ]);
  return `<div class="print-page">
    ${docHeader("بيان رحلة", `الرحلة رقم ${t.trip_no || t.id}`, [
      { label: "التاريخ", value: t.date },
      { label: "الحالة", value: t.approval_status || t.trip_status },
    ])}
    ${infoGrid([
      ["السائق", t.driver_name],
      ["الشاحنة", t.truck_plate],
      ["العميل", t.customer_name],
      ["المسار", `${t.from_place || "—"} ← ${t.to_place || "—"}`],
      ["نوع العميل", t.client_type],
      ["طريقة الدفع", t.payment_method],
      ["إذن التوريد", t.order_no],
      ["سند الاستلام", t.receipt_no],
      ["سند الحافز", t.voucher_no],
    ])}
    <div class="section-title"><h3>المصروفات</h3><small>${number(expenses.length)} مصروف</small></div>
    ${table(
      [{ label: "الفئة" }, { label: "طريقة الدفع" }, { label: "المبلغ", class: "num" }, { label: "ملاحظات" }],
      expenseRows
    )}
    ${totals([
      { label: "مبلغ الرحلة", value: amount(t.amount) },
      { label: "المصروفات", value: amount(t.expenses) },
      { label: "الصافي", value: amount(t.net_amount) },
      { label: "قيمة الحافز", value: amount(t.incentive_value) },
      { label: "حافز المشرف", value: amount(t.supervisor_incentive) },
      { label: "حافز المدير", value: amount(t.manager_incentive) },
    ])}
    ${notesBox(t.notes)}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderOrder(data) {
  const o = data.order;
  const trips = data.trips || [];
  printTitle = `إذن توريد ${o.order_no}`;
  titleEl.textContent = printTitle;
  const rows = trips.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.driver_name || "—" },
    { value: trip.truck_plate || "—" },
    { value: amount(trip.supply_amount), class: "num" },
  ]);
  return `<div class="print-page">
    ${docHeader("إذن توريد", `رقم الإذن ${o.order_no}`, [
      { label: "التاريخ", value: o.date },
      { label: "الحالة", value: o.status },
    ])}
    ${infoGrid([
      ["المحاسب", o.accountant],
      ["عدد الرحلات", number(trips.length || o.trip_count)],
      ["أنشئ بواسطة", o.created_by],
      ["الإجمالي", amount(o.total)],
      ["الخصم", amount(o.discount)],
      ["صافي الإذن", amount(Number(o.total || 0) - Number(o.discount || 0))],
    ])}
    <div class="section-title"><h3>رحلات الإذن</h3><small>${number(trips.length)} رحلة</small></div>
    ${table(
      [
        { label: "#", class: "num" },
        { label: "التاريخ" },
        { label: "المسار" },
        { label: "السائق" },
        { label: "الشاحنة" },
        { label: "مبلغ التوريد", class: "num" },
      ],
      rows
    )}
    ${totals([
      { label: "إجمالي مبلغ التوريد", value: amount(o.total) },
      { label: "الخصم", value: amount(o.discount) },
      { label: "الصافي", value: amount(Number(o.total || 0) - Number(o.discount || 0)), grand: true },
    ])}
    ${notesBox(o.notes)}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderReceipt(data) {
  const r = data.receipt;
  const trips = data.trips || [];
  printTitle = `سند استلام ${r.receipt_no}`;
  titleEl.textContent = printTitle;
  const rows = trips.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.driver_name || "—" },
    { value: amount(trip.received_amount), class: "num" },
  ]);
  const tripTotal = trips.reduce((sum, trip) => sum + Number(trip.received_amount || 0), 0);
  return `<div class="print-page">
    ${docHeader("سند استلام", `رقم السند ${r.receipt_no}`, [
      { label: "التاريخ", value: r.date },
      { label: "رقم الإذن", value: r.order_no },
    ])}
    ${infoGrid([
      ["المبلغ المستلم", amount(r.amount)],
      ["اتعاب المكتب", amount(r.office_fee)],
      ["طريقة الدفع", r.payment_method],
      ["المستلم", r.recipient],
      ["أنشئ بواسطة", r.created_by],
      ["عدد الرحلات", number(trips.length)],
    ])}
    <div class="section-title"><h3>رحلات السند</h3><small>${number(trips.length)} رحلة</small></div>
    ${table(
      [
        { label: "#", class: "num" },
        { label: "التاريخ" },
        { label: "المسار" },
        { label: "السائق" },
        { label: "المبلغ المستلم", class: "num" },
      ],
      rows
    )}
    ${totals([
      { label: "إجمالي مبالغ الرحلات", value: amount(tripTotal) },
      { label: "المبلغ المستلم", value: amount(r.amount) },
      { label: "اتعاب المكتب", value: amount(r.office_fee) },
      { label: "الصافي المستلم", value: amount(Number(r.amount || 0) - Number(r.office_fee || 0)), grand: true },
    ])}
    ${notesBox(r.notes)}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderVoucher(data) {
  const v = data.voucher;
  const trips = data.trips || [];
  printTitle = `سند حافز ${v.voucher_no}`;
  titleEl.textContent = printTitle;
  const rows = trips.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.truck_plate || "—" },
    { value: amount(trip.voucher_incentive), class: "num" },
  ]);
  return `<div class="print-page">
    ${docHeader("سند حافز", `رقم السند ${v.voucher_no}`, [
      { label: "التاريخ", value: v.date },
      { label: "الحالة", value: v.status },
    ])}
    ${infoGrid([
      ["السائق", v.driver_name],
      ["المحاسب", v.accountant],
      ["عدد الرحلات", number(trips.length || v.trip_count)],
      ["طالب الصرف", v.requested_by],
      ["تاريخ الصرف", v.paid_at],
      ["صرف بواسطة", v.paid_by],
      ["رقم سند الصرف", v.payment_no],
      ["الإجمالي", amount(v.total)],
    ])}
    <div class="section-title"><h3>رحلات السند</h3><small>${number(trips.length)} رحلة</small></div>
    ${table(
      [
        { label: "#", class: "num" },
        { label: "التاريخ" },
        { label: "المسار" },
        { label: "الشاحنة" },
        { label: "قيمة الحافز", class: "num" },
      ],
      rows
    )}
    ${totals([{ label: "إجمالي الحافز", value: amount(v.total), grand: true }])}
    ${notesBox(v.notes)}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderStatement(data) {
  const customer = data.customer || {};
  const summary = data.summary || {};
  const trips = data.trips || [];
  const receipts = data.receipts || [];
  const orders = data.orders || [];
  printTitle = `كشف حساب — ${customer.name || ""}`;
  titleEl.textContent = printTitle;
  const tripRows = trips.map((trip) => [
    { value: trip.date },
    { value: trip.trip_no, class: "num" },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.driver_name || "—" },
    { value: amount(trip.supply_amount), class: "num" },
    { value: amount(trip.received_amount), class: "num" },
    { value: amount(trip.running_balance), class: "num" },
  ]);
  const receiptRows = receipts.map((receipt) => [
    { value: receipt.date },
    { value: receipt.receipt_no, class: "num" },
    { value: receipt.order_no || "—", class: "num" },
    { value: amount(receipt.amount), class: "num" },
    { value: receipt.payment_method || "—" },
    { value: receipt.recipient || "—" },
  ]);
  const orderRows = orders.map((order) => [
    { value: order.date },
    { value: order.order_no, class: "num" },
    { value: order.accountant || "—" },
    { value: amount(order.total), class: "num" },
    { value: amount(order.discount), class: "num" },
    { value: order.status || "—" },
  ]);
  return `<div class="print-page">
    ${docHeader("كشف حساب عميل", customer.name || "", [
      { label: "من", value: data.range?.from || "البداية" },
      { label: "إلى", value: data.range?.to || "النهاية" },
    ])}
    ${summaryGrid([
      { label: "الرصيد الافتتاحي", value: amount(summary.opening_balance) },
      { label: "إجمالي التوريد", value: amount(summary.total_supply) },
      { label: "المستلم", value: amount(summary.total_received) },
      { label: "الرصيد المستحق", value: amount(summary.closing_balance), tone: "balance" },
    ])}
    ${infoGrid([
      ["العميل", customer.name],
      ["حساب التوريد", customer.supply_account],
      ["مدة السماح", customer.grace_days ? `${customer.grace_days} يوم` : "—"],
      ["عدد الرحلات", number(summary.trips_count)],
      ["إجمالي مبالغ الرحلات", amount(summary.total_amount)],
      ["الخصومات", amount(summary.total_discounts)],
    ])}
    <div class="section-title"><h3>حركة الرحلات</h3><small>${number(trips.length)} رحلة</small></div>
    ${table(
      [
        { label: "التاريخ" },
        { label: "#", class: "num" },
        { label: "المسار" },
        { label: "السائق" },
        { label: "التوريد", class: "num" },
        { label: "المستلم", class: "num" },
        { label: "الرصيد", class: "num" },
      ],
      tripRows
    )}
    ${totals([
      { label: "إجمالي التوريد", value: amount(summary.total_supply) },
      { label: "إجمالي المستلم", value: amount(summary.total_received) },
      { label: "الخصومات", value: amount(summary.total_discounts) },
      { label: "الرصيد المستحق", value: amount(summary.closing_balance), grand: true },
    ])}
    ${receipts.length ? `<div class="section-title"><h3>سندات الاستلام</h3><small>${number(receipts.length)} سند</small></div>
      ${table(
        [
          { label: "التاريخ" },
          { label: "رقم السند", class: "num" },
          { label: "رقم الإذن", class: "num" },
          { label: "المبلغ", class: "num" },
          { label: "طريقة الدفع" },
          { label: "المستلم" },
        ],
        receiptRows
      )}` : ""}
    ${orders.length ? `<div class="section-title"><h3>أذون التوريد</h3><small>${number(orders.length)} إذن</small></div>
      ${table(
        [
          { label: "التاريخ" },
          { label: "رقم الإذن", class: "num" },
          { label: "المحاسب" },
          { label: "الإجمالي", class: "num" },
          { label: "الخصم", class: "num" },
          { label: "الحالة" },
        ],
        orderRows
      )}` : ""}
    ${notesBox(customer.notes, "ملاحظات العميل")}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function showError(message) {
  titleEl.textContent = "تعذر فتح المستند";
  setStatus(message);
  root.innerHTML = `<div class="print-page">
    <div class="error-print">
      <h2>تعذر فتح المستند</h2>
      <p>${esc(message)}</p>
      <p><a href="./index.html">العودة إلى بوابة الموظفين</a></p>
    </div>
  </div>`;
}

async function load() {
  if (!ref) {
    showError("لم يتم تحديد المستند المطلوب طباعته.");
    return;
  }
  const refs = await api.get("/api/refs").catch(() => ({ settings: {} }));
  settings = refs.settings || {};
  currency = settings["العملة"] || "ر.س";
  company = settings["اسم_الشركة"] || "رحلات الشاحنات";
  companyEn = settings["اسم_الشركة_EN"] || "";

  let content = "";
  if (type === "trip") {
    const data = await api.get(`/api/trips/${encodeURIComponent(ref)}`);
    content = renderTrip(data);
  } else if (type === "order") {
    const data = await api.get(`/api/orders/${encodeURIComponent(ref)}`);
    content = renderOrder(data);
  } else if (type === "receipt") {
    const data = await api.get(`/api/receipts/${encodeURIComponent(ref)}`);
    content = renderReceipt(data);
  } else if (type === "voucher") {
    const data = await api.get(`/api/vouchers/${encodeURIComponent(ref)}`);
    content = renderVoucher(data);
  } else if (type === "statement") {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    const data = await api.get(`/api/customers/${encodeURIComponent(ref)}/statement?${query.toString()}`);
    content = renderStatement(data);
  } else {
    throw new Error("نوع المستند غير معروف.");
  }
  root.innerHTML = content;
  document.title = printTitle;
  setStatus("المستند جاهز للطباعة.");
  if (autoPrint) {
    setTimeout(() => window.print(), 500);
  }
}

document.getElementById("do-print")?.addEventListener("click", () => window.print());
document.getElementById("do-close")?.addEventListener("click", () => window.close());

load().catch((error) => {
  showError(error?.message || "تعذر تحميل بيانات المستند.");
});
