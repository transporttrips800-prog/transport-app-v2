import { api } from "../../core/api.js";
import { date, esc, money, number } from "../../core/format.js";
import { filterChipsHtml, openFilterDrawer } from "../../core/list-page.js?v=20261227a";
import { openPrint } from "../../core/print.js";
import { state, loadRefs } from "../../core/state.js";
import { emptyState, field, formToObject, loadingBlock, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js?v=20261227a";

const CUSTOMER_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c1.2-3.5 3.8-5.2 7-5.2s5.8 1.7 7 5.2"/></svg>`;
const FILTER_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`;
const KIND_TABS = [
  ["combined", "الموحّد"],
  ["trips", "الرحلات"],
  ["orders", "أذون التوريد"],
  ["receipts", "سندات الاستلام"],
  ["accounting", "الحساب المحاسبي"],
];

let filters = { customer_id: "", from: "", to: "", kind: "combined" };
let lastStatement = null;

function customerOptions(selected = "") {
  return [
    `<option value="">اختر العميل</option>`,
    ...(state.refs?.customers || []).slice().sort((a, b) => Number(a.id) - Number(b.id)).map((customer) => {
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

function renderAccounting(data, title = "كشف الحساب المحاسبي") {
  const customer = data.customer || {};
  const rows = data.rows || [];
  const totals = data.totals || {};
  const balance = Number(totals.closing_balance || 0);
  const period = data.range?.from || data.range?.to
    ? `${data.range?.from || "البداية"} ← ${data.range?.to || "النهاية"}`
    : "كل الفترة";
  const body = rows.map((row) => `<tr class="${row.type === "opening" ? "opening-row" : ""}">
    <td>${row.date ? date(row.date) : "—"}</td>
    <td>${esc(row.document || "—")}</td>
    <td><strong>${esc(row.description || "—")}</strong>${row.status ? `<br><small class="muted">${esc(row.status)}</small>` : ""}</td>
    <td class="num">${row.debit ? money(row.debit) : "—"}</td>
    <td class="num">${row.credit ? money(row.credit) : "—"}</td>
    <td class="num">${money(row.balance)}</td>
  </tr>`).join("");
  document.getElementById("statement-content").innerHTML = `
    <div class="statement-banner ${balance > 0 ? "due" : "clear"}">
      <div class="statement-identity">
        <span class="eyebrow">${esc(title)}</span>
        <h3>${esc(customer.name || "—")}</h3>
        <p>${customer.phone ? `${esc(customer.phone)} · ` : ""}${esc(period)}</p>
      </div>
      <div class="statement-due">
        <span>الرصيد الختامي</span>
        <strong class="num">${money(balance)}</strong>
        <small>مدين ${money(totals.total_debit)} · دائن ${money(totals.total_credit)}</small>
      </div>
    </div>
    <div class="stats">
      ${stat("الرصيد الافتتاحي", money(totals.opening_balance), customer.opening_date || "بداية الحساب", "info")}
      ${stat("إجمالي المدين", money(totals.total_debit), `${number(totals.trips_count)} رحلة`, "primary")}
      ${stat("إجمالي الدائن", money(totals.total_credit), `${number(totals.receipts_count)} سند استلام`, "success")}
      ${stat("مصروفات غير محصلة", money(totals.uncollected_expenses), `${number(totals.expenses_count)} مصروف محمّل`, "warning")}
    </div>
    <div class="card">
      <div class="card-head">
        <div><h3 class="card-title">حركة الحساب</h3><p class="card-sub">التاريخ · المستند · البيان · مدين · دائن · الرصيد</p></div>
        <span class="badge info">${number(rows.length)} حركة</span>
      </div>
      <div class="table-wrap" style="border:0;border-radius:0">
        <table>
          <thead><tr><th>التاريخ</th><th>المستند</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead>
          <tbody>${rows.length ? body : `<tr><td colspan="6">${emptyState("لا توجد حركة في هذه الفترة")}</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

const KIND_TITLES = {
  trips: "كشف رحلات العميل",
  orders: "كشف أذون التوريد",
  receipts: "كشف سندات الاستلام",
  accounting: "كشف حساب محاسبي",
  combined: "كشف حساب عميل",
};

function renderStatement(data) {
  if (data.kind === "accounting") {
    renderAccounting(data);
    return;
  }
  if (!data.kind || data.kind === "combined") {
    renderAccounting(data, "كشف الحساب الموحّد");
    return;
  }
  const s = data.summary || {};
  const trips = data.trips || [];
  const orders = data.orders || [];
  const receipts = data.receipts || [];
  const customer = data.customer || {};
  const balance = Number(s.closing_balance || 0);
  const statementTitle = KIND_TITLES[data.kind] || "كشف حساب عميل";
  const showOrders = data.kind !== "trips" && data.kind !== "receipts";
  const showReceipts = data.kind !== "trips" && data.kind !== "orders";
  const period = data.range?.from || data.range?.to
    ? `${data.range?.from || "البداية"} ← ${data.range?.to || "النهاية"}`
    : "كل الفترة";
  document.getElementById("statement-content").innerHTML = `
    <div class="statement-banner ${balance > 0 ? "due" : "clear"}">
      <div class="statement-identity">
        <span class="eyebrow">${esc(statementTitle)}</span>
        <h3>${esc(customer.name || "—")}</h3>
        <p>${customer.phone ? `${esc(customer.phone)} · ` : ""}${esc(period)}</p>
      </div>
      <div class="statement-due">
        <span>الرصيد المستحق</span>
        <strong class="num">${money(balance)}</strong>
        <small>${balance > 0 ? "مبلغ مستحق التحصيل" : "الحساب مسدد بالكامل"}</small>
      </div>
    </div>
    <div class="stats">
      ${stat("الرصيد الافتتاحي", money(s.opening_balance), customer.opening_date || "بداية الحساب", "info")}
      ${stat("إجمالي التوريد", money(s.total_supply), `${number(s.trips_count)} رحلة`, "primary")}
      ${stat("المستلم", money(s.total_received), `${number(s.receipts_count)} سند استلام`, "success")}
      ${stat("الرصيد المستحق", money(s.closing_balance), `خصومات: ${money(s.total_discounts)}`, balance > 0 ? "warning" : "success")}
    </div>
    <div class="card">
      <div class="card-head">
        <div><h3 class="card-title">حركة الرحلات</h3><p class="card-sub">${esc(customer.name || "")} · ${esc(period)}</p></div>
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
      ${showOrders ? `<div class="card">
        <div class="card-head"><h3 class="card-title">أذون التوريد</h3><span class="badge">${number(orders.length)}</span></div>
        <div class="table-wrap" style="border:0;border-radius:0">
          <table>
            <thead><tr><th>التاريخ</th><th>رقم الإذن</th><th>المحاسب</th><th>الرحلات</th><th>الإجمالي</th><th>الخصم</th><th>الحالة</th></tr></thead>
            <tbody>${orders.length ? orderRows(orders) : `<tr><td colspan="7" class="muted">لا توجد أذون</td></tr>`}</tbody>
          </table>
        </div>
      </div>` : ""}
      ${showReceipts ? `<div class="card">
        <div class="card-head"><h3 class="card-title">سندات الاستلام</h3><span class="badge">${number(receipts.length)}</span></div>
        <div class="table-wrap" style="border:0;border-radius:0">
          <table>
            <thead><tr><th>التاريخ</th><th>رقم السند</th><th>الإذن</th><th>المبلغ</th><th>اتعاب</th><th>طريقة الدفع</th><th>المستلم</th></tr></thead>
            <tbody>${receipts.length ? receiptRows(receipts) : `<tr><td colspan="7" class="muted">لا توجد سندات</td></tr>`}</tbody>
          </table>
        </div>
      </div>` : ""}
    </div>`;
}

function renderKindTabs() {
  const box = document.getElementById("statement-kind-tabs");
  if (!box) return;
  box.innerHTML = KIND_TABS.map(([value, label]) => `<button type="button" class="status-chip ${filters.kind === value ? "active" : ""}" data-statement-kind="${esc(value)}">${esc(label)}</button>`).join("");
}

function renderStatementFilters() {
  renderKindTabs();
  const entries = [];
  if (filters.from) entries.push({ key: "from", label: "من تاريخ", value: filters.from });
  if (filters.to) entries.push({ key: "to", label: "إلى تاريخ", value: filters.to });
  const box = document.getElementById("statement-active-filters");
  const badge = document.getElementById("statement-filter-count");
  if (badge) {
    badge.hidden = entries.length === 0;
    badge.textContent = String(entries.length);
  }
  if (box) box.innerHTML = filterChipsHtml(entries);
}

async function loadStatement() {
  const box = document.getElementById("statement-content");
  if (!box) return;
  renderKindTabs();
  if (!filters.customer_id) {
    lastStatement = null;
    renderStatementFilters();
    box.innerHTML = `<div class="card"><div class="card-body">${emptyState("اختر العميل أولًا لعرض كشف الحساب.")}</div></div>`;
    return;
  }
  box.innerHTML = loadingBlock("جارٍ تحضير كشف الحساب...");
  const query = new URLSearchParams({ customer_id: filters.customer_id });
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  if (filters.kind && filters.kind !== "combined") query.set("kind", filters.kind);
  try {
    const data = await api.get(`/api/customers/${encodeURIComponent(filters.customer_id)}/statement?${query.toString()}`);
    lastStatement = data;
    renderStatementFilters();
    renderStatement(data);
  } catch (error) {
    lastStatement = null;
    renderStatementFilters();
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
    kind: filters.kind || "combined",
  };
}

function openDateFilters() {
  openFilterDrawer({
    title: "فلاتر كشف الحساب",
    subtitle: "حدد الفترة ثم اضغط تطبيق. اترك الحقلين فارغين لعرض كل الحركة.",
    body: `<details class="filter-group" open>
      <summary>فترة الكشف <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(filters.to)}">`)}</div>
      </div>
    </details>`,
    onSubmit: async (form, close) => {
      const values = formToObject(form);
      if (values.from && values.to && values.from > values.to) {
        toast("تاريخ البداية يجب أن يكون قبل تاريخ النهاية.", "warning");
        return;
      }
      filters = { ...filters, from: values.from || "", to: values.to || "" };
      await loadStatement();
      close();
    },
  });
}

export async function renderStatements() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  if (!filters.customer_id && state.refs?.customers?.length) {
    const external = state.refs.customers.find((customer) => String(customer.name || "").includes("خارجي"));
    filters.customer_id = String((external || state.refs.customers[0]).id);
  }
  outlet.innerHTML = `<div class="list-page" id="statements-page">
    <div class="list-head">
      <div class="list-title"><h2>كشوف العملاء</h2><p>حركة التوريد والاستلام والرصيد المستحق لكل عميل.</p></div>
      <div class="list-actions">
        <button class="btn btn-ghost" type="button" id="statement-refresh">تحديث الكشف</button>
        <button class="btn btn-ghost" type="button" id="print-statement">طباعة الكشف</button>
        <button class="btn btn-success" type="button" id="wa-statement">إرسال واتساب</button>
      </div>
    </div>
    <div class="status-strip report-nav" id="statement-kind-tabs"></div>
    <div class="list-panel">
      <div class="list-toolbar">
        <label class="list-search">${CUSTOMER_ICON}<select id="statement-customer" aria-label="العميل" required>${customerOptions(filters.customer_id)}</select></label>
        <button class="btn btn-ghost filter-btn" type="button" id="statement-filter-btn">${FILTER_ICON}<span>فلاتر التاريخ</span><span class="filter-count" id="statement-filter-count" hidden></span></button>
      </div>
      <div class="active-filters" id="statement-active-filters"></div>
      <p class="hint" style="margin:0">الرصيد = الافتتاحي + التوريد − المستلم − الخصومات. اترك الفترة فارغة لعرض كل الحركة.</p>
    </div>
    <div id="statement-content"></div>
  </div>`;

  const customerSelect = outlet.querySelector("#statement-customer");
  customerSelect.addEventListener("change", async () => {
    filters = { ...filters, customer_id: customerSelect.value };
    await loadStatement();
  });
  outlet.querySelector("#statement-kind-tabs").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-statement-kind]");
    if (!button) return;
    filters = { ...filters, kind: button.dataset.statementKind || "combined" };
    renderKindTabs();
    await loadStatement();
  });
  outlet.querySelector("#statement-filter-btn").addEventListener("click", openDateFilters);
  outlet.querySelector("#statement-refresh").addEventListener("click", loadStatement);
  outlet.querySelector("#statement-active-filters").addEventListener("click", async (event) => {
    if (event.target.closest("[data-clear-all]")) {
      filters = { ...filters, from: "", to: "" };
      await loadStatement();
      return;
    }
    const button = event.target.closest("[data-clear-filter]");
    if (!button) return;
    filters[button.dataset.clearFilter] = "";
    await loadStatement();
  });
  outlet.querySelector("#print-statement").addEventListener("click", () => {
    const selection = currentSelection();
    if (!selection) return;
    openPrint("statement", selection.ref, { from: selection.from, to: selection.to, kind: selection.kind });
  });
  outlet.querySelector("#wa-statement").addEventListener("click", () => {
    const selection = currentSelection();
    if (!selection) return;
    openWhatsApp({
      type: "statement",
      ref: selection.ref,
      extra: { from: selection.from, to: selection.to, kind: selection.kind },
      title: "إرسال كشف حساب العميل",
    });
  });
  await loadStatement();
}
