import { api } from "./core/api.js";
import { date, esc, money, number } from "./core/format.js";

const params = new URLSearchParams(window.location.search);
const type = String(params.get("type") || "trip");
const ref = String(params.get("ref") || "");
const from = String(params.get("from") || "");
const to = String(params.get("to") || "");
const kind = String(params.get("kind") || "");
const autoPrint = params.get("auto") === "1";

const root = document.getElementById("print-root");
const statusEl = document.getElementById("toolbar-status");
const titleEl = document.getElementById("toolbar-title");
const pageNavEl = document.getElementById("page-nav");
const pageCurrentEl = document.getElementById("page-current");
const pageTotalEl = document.getElementById("page-total");
const pageFirstBtn = document.getElementById("page-first");
const pagePrevBtn = document.getElementById("page-prev");
const pageNextBtn = document.getElementById("page-next");
const pageLastBtn = document.getElementById("page-last");

let previewPage = 1;
let previewTotal = 0;
let settings = {};
let currency = "ر.س";
let company = "رحلات الشاحنات";
let companyEn = "";
let companyLogo = "";
let companyCopyright = "";
let companyPhone = "";
let companyAddress = "";
let printConfig = {};
let reportConfig = {};
let printTitle = "طباعة المستند";

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function amount(value) {
  return money(value, currency);
}

function docHeader(title, subtitle = "", meta = []) {
  const dateMeta = (meta || []).find((item) => item.label === "التاريخ");
  const otherMeta = (meta || []).filter((item) => item.label !== "التاريخ");
  return `<div class="doc-head">
    <div class="head">
      <div class="hcol r">${esc(company)}${companyPhone ? `<div style="font-size:9.5px;font-weight:400;color:#556">${esc(companyPhone)}</div>` : ""}</div>
      <div class="hcol c">${companyLogo ? `<img src="${esc(companyLogo)}" alt="${esc(company)}">` : ""}</div>
      <div class="hcol l">${esc(companyEn || "")}${companyAddress ? `<div style="font-size:9.5px;font-weight:400;color:#667">${esc(companyAddress)}</div>` : ""}</div>
    </div>
    <div class="docbar">
      <div class="db-right">${subtitle ? `<span class="db-lbl">${esc(subtitle)}</span>` : ""}</div>
      <div class="db-center"><span class="doc-title">${esc(title)}</span></div>
      <div class="db-left">${dateMeta ? `<div class="db-date">التاريخ: ${esc(dateMeta.value || "—")}</div>` : ""}</div>
    </div>
    ${otherMeta.length ? `<div class="doc-meta">${otherMeta.map((item) => `${esc(item.label)}: <strong>${esc(item.value || "—")}</strong>`).join(" · ")}</div>` : ""}
  </div>`;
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

function table(headers, rows, emptyText = "لا توجد بيانات", options = {}) {
  const head = headers
    .map((header) => `<th class="${header.class || ""}">${esc(header.label)}</th>`)
    .join("");
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((cell) => `<td class="${cell.class || ""}">${cell.html ?? esc(cell.value ?? "")}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}" class="muted" style="text-align:center">${esc(emptyText)}</td></tr>`;
  const colgroup = options.widths?.length
    ? `<colgroup>${options.widths.map((width) => `<col style="width:${width}">`).join("")}</colgroup>`
    : "";
  const className = options.className ? ` class="${esc(options.className)}"` : "";
  return `<table${className}>${colgroup}<thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

const AR_ONES = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const AR_TEENS = ["عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const AR_TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const AR_HUNDREDS = ["", "مئة", "مئتان", "ثلاثمئة", "أربعمئة", "خمسمئة", "ستمئة", "سبعمئة", "ثمانمئة", "تسعمئة"];

function arThree(value) {
  const numberValue = Math.abs(Math.trunc(Number(value) || 0));
  const parts = [];
  const hundreds = Math.floor(numberValue / 100);
  const remainder = numberValue % 100;
  if (hundreds) parts.push(AR_HUNDREDS[hundreds]);
  if (remainder) {
    if (remainder < 10) parts.push(AR_ONES[remainder]);
    else if (remainder < 20) parts.push(AR_TEENS[remainder - 10]);
    else {
      const tens = Math.floor(remainder / 10);
      const ones = remainder % 10;
      parts.push(ones ? `${AR_ONES[ones]} و${AR_TENS[tens]}` : AR_TENS[tens]);
    }
  }
  return parts.join(" و");
}

function arGroup(value, one, two, many) {
  if (!value) return "";
  if (value === 1) return one;
  if (value === 2) return two;
  if (value >= 3 && value <= 10) return `${arThree(value)} ${many}`;
  return `${arThree(value)} ${one}`;
}

function arWords(value) {
  const numberValue = Math.abs(Math.trunc(Number(value) || 0));
  if (!numberValue) return "صفر";
  const parts = [];
  const millions = Math.floor(numberValue / 1000000);
  const thousands = Math.floor((numberValue % 1000000) / 1000);
  const remainder = numberValue % 1000;
  if (millions) parts.push(arGroup(millions, "مليون", "مليونان", "ملايين"));
  if (thousands) parts.push(arGroup(thousands, "ألف", "ألفان", "آلاف"));
  if (remainder) parts.push(arThree(remainder));
  return parts.join(" و");
}

function tafqit(value) {
  return `${arWords(value)} ريال`;
}

function tafqitLine(label, value) {
  return `<div class="tafqit-line">
    <span class="tl-lbl">${esc(label)}</span>
    <b class="tl-amt">${amount(value)}</b>
    <span class="tl-sep">|</span>
    <span>فقط وقدره <b class="tl-words">${esc(tafqit(value))}</b> لا غير.</span>
  </div>`;
}

function totals(rows, wordsValue = null, wordsLabel = "") {
  const grand = rows.find((row) => row.grand) || rows[rows.length - 1];
  const html = `<div class="totals">${rows
    .map((row) => `<div class="row ${row.grand ? "grand" : ""}"><span>${esc(row.label)}</span><strong class="num">${row.html ?? esc(row.value ?? "")}</strong></div>`)
    .join("")}</div>`;
  if (wordsValue == null) return html;
  return `${html}${tafqitLine(wordsLabel || grand?.label || "الإجمالي", wordsValue)}`;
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
    <span>${esc(companyCopyright || `جميع الحقوق محفوظة — ${company}`)}</span>
    <span>${esc(companyAddress || "نظام رحلات الشاحنات — نسخة 2")}</span>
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
      ["تصنيف الرحلة", t.trip_category],
      ["طريقة الدفع", t.payment_method],
      ["عمولة المكتب", amount(t.commission_amount)],
      ["المكتب / الوسيط", t.agent_name],
      ["أماكن بانتظار الاعتماد", t.places_pending ? "نعم" : "لا"],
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
      { label: "عمولة المكتب", value: amount(t.commission_amount) },
      { label: "الصافي", value: amount(t.net_amount) },
      { label: "قيمة الحافز", value: amount(t.incentive_value) },
      { label: "حافز المشرف", value: amount(t.supervisor_incentive) },
      { label: "حافز المدير", value: amount(t.manager_incentive) },
    ], t.net_amount, "صافي الرحلة")}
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
    { value: trip.supply_mode || "—" },
    { value: amount(trip.allocated_amount ?? trip.supply_amount), class: "num" },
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
        { label: "نوع التوريد" },
        { label: "مبلغ التوريد", class: "num" },
      ],
      rows
    )}
    ${totals([
      { label: "إجمالي مبلغ التوريد", value: amount(o.total) },
      { label: "الخصم", value: amount(o.discount) },
      { label: "الصافي", value: amount(Number(o.total || 0) - Number(o.discount || 0)), grand: true },
    ], Math.max(0, Number(o.total || 0) - Number(o.discount || 0)), "إجمالي التوريد")}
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
    { value: amount(trip.order_target ?? trip.supply_amount), class: "num" },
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
        { label: "مبلغ الإذن", class: "num" },
        { label: "المبلغ المستلم", class: "num" },
      ],
      rows
    )}
    ${totals([
      { label: "إجمالي مبالغ الرحلات", value: amount(tripTotal) },
      { label: "المبلغ المستلم", value: amount(r.amount) },
      { label: "اتعاب المكتب", value: amount(r.office_fee) },
      { label: "الصافي المستلم", value: amount(Number(r.amount || 0) - Number(r.office_fee || 0)), grand: true },
    ], Math.max(0, Number(r.amount || 0) - Number(r.office_fee || 0)), "صافي المستلم")}
    ${notesBox(r.notes)}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderVoucher(data) {
  const v = data.voucher;
  const trips = data.trips || [];
  const adjustments = data.adjustments || [];
  printTitle = `سند حافز ${v.voucher_no} / Driver Incentive Slip`;
  titleEl.textContent = printTitle;
  const rows = trips.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.truck_plate || "—" },
    { value: amount(trip.voucher_incentive), class: "num" },
  ]);
  const kindLabel = (item) => item.kind === "damage"
    ? "خصم تلفية / Damage"
    : item.kind === "diff" || item.kind === "incentive_diff"
      ? "فرق حافز / Incentive diff"
      : "تسوية / Adjustment";
  const adjustmentRows = adjustments.map((item) => {
    const damage = item.kind === "damage";
    const remaining = damage
      ? (item.installment_status === "مخصوم" ? "0" : amount(item.installment_remaining))
      : "—";
    const claimRemaining = damage ? amount(item.claim_remaining) : "—";
    return [
      { value: kindLabel(item) },
      { value: item.description || "—" },
      { value: damage && item.installment_seq ? `${item.installment_seq} / ${item.claim_no || "—"}` : "—", class: "num" },
      { value: remaining, class: "num" },
      { value: claimRemaining, class: "num" },
      { value: amount(item.amount), class: "num" },
    ];
  });
  const damageClaims = new Map();
  for (const item of adjustments) {
    if (item.kind === "damage" && item.claim_id && !damageClaims.has(item.claim_id)) {
      damageClaims.set(item.claim_id, item);
    }
  }
  const damageRemainingTotal = [...damageClaims.values()].reduce((sum, item) => sum + Number(item.claim_remaining || 0), 0);
  const gross = Number(v.gross_total ?? v.total ?? 0);
  const deductions = Number(v.deductions_total || 0);
  return `<div class="print-page">
    ${docHeader("سند حافز — Driver Incentive Slip", `رقم السند / Voucher ${v.voucher_no}`, [
      { label: "التاريخ / Date", value: v.date },
      { label: "الحالة / Status", value: v.status },
    ])}
    ${infoGrid([
      ["السائق / Driver", v.driver_name],
      ["المحاسب / Accountant", v.accountant],
      ["الفترة / Cycle", v.cycle_label || "—"],
      ["عدد الرحلات / Trips", number(trips.length || v.trip_count)],
      ["تاريخ الصرف / Paid at", v.paid_at],
      ["صرف بواسطة / Paid by", v.paid_by],
      ["رقم سند الصرف / Payment no", v.payment_no],
      ["الصافي / Net", amount(v.total)],
      ...(damageClaims.size ? [["إجمالي متبقي التلفيات / Damage remaining", amount(damageRemainingTotal)]] : []),
    ])}
    <div class="section-title"><h3>رحلات السند / Trips</h3><small>${number(trips.length)} رحلة</small></div>
    ${table(
      [
        { label: "#", class: "num" },
        { label: "التاريخ / Date" },
        { label: "المسار / Route" },
        { label: "الشاحنة / Truck" },
        { label: "قيمة الحافز / Incentive", class: "num" },
      ],
      rows
    )}
    ${adjustmentRows.length ? `<div class="section-title"><h3>التسويات والأقساط / Adjustments &amp; Installments</h3><small>${number(adjustments.length)} بند</small></div>
      ${table(
        [
          { label: "النوع / Type" },
          { label: "البيان / Description" },
          { label: "القسط / المطالبة / Inst. / Claim", class: "num" },
          { label: "متبقي القسط / Inst. remaining", class: "num" },
          { label: "متبقي المطالبة / Claim remaining", class: "num" },
          { label: "المبلغ / Amount", class: "num" },
        ],
        adjustmentRows
      )}` : ""}
    ${totals([
      { label: "إجمالي الحافز / Gross", value: amount(gross) },
      { label: "الخصومات والتسويات / Deductions", value: amount(deductions) },
      { label: "الصافي المستحق / Net payable", value: amount(v.total), grand: true },
    ], v.total, "الصافي المستحق / Net payable")}
    ${notesBox(v.notes)}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderUnifiedStatement(data, { title, docTitle = "كشف حساب عميل", extraHtml = "" } = {}) {
  const customer = data.customer || {};
  const rows = data.rows || [];
  const totalsData = data.totals || {};
  const summary = data.summary || {};
  printTitle = title || `${docTitle} — ${customer.name || ""}`;
  titleEl.textContent = printTitle;
  const tableRows = rows.map((row) => [
    { value: row.date || "—" },
    { value: row.document || "—", class: "num" },
    { value: `${row.description || "—"}${row.status ? ` — ${row.status}` : ""}` },
    { value: Number(row.debit || 0) ? amount(row.debit) : "—", class: "num" },
    { value: Number(row.credit || 0) ? amount(row.credit) : "—", class: "num" },
    { value: amount(row.balance), class: "num" },
  ]);
  return `<div class="print-page">
    ${docHeader(docTitle, customer.name || "", [
      { label: "من", value: data.range?.from || "البداية" },
      { label: "إلى", value: data.range?.to || "النهاية" },
    ])}
    ${summaryGrid([
      { label: "الرصيد الافتتاحي", value: amount(summary.opening_balance) },
      { label: "إجمالي التوريد الصافي", value: amount(summary.total_supply) },
      { label: "إجمالي المستلم", value: amount(summary.total_received) },
      { label: "الرصيد الختامي", value: amount(totalsData.closing_balance), tone: "balance" },
    ])}
    ${infoGrid([
      ["العميل", customer.name],
      ["حساب التوريد", customer.supply_account],
      ["مدة السماح", customer.grace_days ? `${customer.grace_days} يوم` : "—"],
      ["عدد الرحلات", number(summary.trips_count)],
      ["سندات الاستلام", number(summary.receipts_count)],
      ["عدد التسويات", number(summary.settlements_count)],
      ["مصروفات محمّلة على العميل", amount(summary.total_customer_expenses)],
      ["مصروفات محصّلة من العميل", amount(rows.filter((row) => row.type === "expense").reduce((sum, row) => sum + Number(row.credit || 0), 0))],
      ["تسويات محمّلة على العميل", amount(summary.total_settlement_customer)],
      ["تسويات مصروف داخلي", amount(summary.total_settlement_internal)],
      ["تسويات خصم / مسامحة", amount(summary.total_settlement_discount)],
      ["خصومات أذون التوريد", amount(summary.total_order_discounts)],
      ["إجمالي المدين", amount(totalsData.total_debit)],
      ["إجمالي الدائن", amount(totalsData.total_credit)],
      ["مصروفات محمّلة غير محصلة", amount(totalsData.uncollected_expenses)],
      ["أساس الكشف", "صافي supply_amount + المصروفات المحمّلة على العميل + التسويات − سندات الاستلام − خصومات الأذون"],
    ])}
    <div class="section-title"><h3>حركة الحساب الموحّد</h3><small>${number(rows.length)} حركة</small></div>
    ${table(
      [
        { label: "التاريخ" },
        { label: "المستند", class: "num" },
        { label: "البيان" },
        { label: "مدين", class: "num" },
        { label: "دائن", class: "num" },
        { label: "الرصيد", class: "num" },
      ],
      tableRows,
      "لا توجد حركة في هذه الفترة",
      { className: "accounting-statement-table", widths: ["11%", "11%", "42%", "12%", "12%", "12%"] }
    )}
    ${totals([
      { label: "إجمالي المدين", value: amount(totalsData.total_debit) },
      { label: "إجمالي الدائن", value: amount(totalsData.total_credit) },
      { label: "الرصيد الختامي", value: amount(totalsData.closing_balance), grand: true },
    ], totalsData.closing_balance, "الرصيد الختامي")}
    ${extraHtml}
    ${notesBox(customer.notes, "ملاحظات العميل")}
    ${signatures()}
    ${docFooter()}
  </div>`;
}

function renderCombinedStatement(data) {
  const customer = data.customer || {};
  const receipts = data.receipts || [];
  const orders = data.orders || [];
  let extraHtml = "";
  if (receipts.length) {
    const receiptRows = receipts.map((receipt) => [
      { value: receipt.date },
      { value: receipt.receipt_no, class: "num" },
      { value: receipt.order_no || "—", class: "num" },
      { value: amount(receipt.amount), class: "num" },
      { value: receipt.payment_method || "—" },
      { value: receipt.recipient || "—" },
    ]);
    extraHtml += `<div class="section-title"><h3>سندات الاستلام</h3><small>${number(receipts.length)} سند</small></div>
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
      )}`;
  }
  if (orders.length) {
    const orderRows = orders.map((order) => [
      { value: order.date },
      { value: order.order_no, class: "num" },
      { value: order.accountant || "—" },
      { value: amount(order.total), class: "num" },
      { value: amount(order.discount), class: "num" },
      { value: order.status || "—" },
    ]);
    extraHtml += `<div class="section-title"><h3>أذون التوريد</h3><small>${number(orders.length)} إذن</small></div>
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
      )}`;
  }
  return renderUnifiedStatement(data, {
    title: `كشف حساب عميل — ${customer.name || ""}`,
    docTitle: "كشف حساب عميل",
    extraHtml,
  });
}

function renderStatement(data) {
  if (data.kind === "accounting") return renderAccountingStatement(data);
  if (!data.kind || data.kind === "combined") return renderCombinedStatement(data);
  const customer = data.customer || {};
  const summary = data.summary || {};
  const trips = data.trips || [];
  const receipts = data.receipts || [];
  const orders = data.orders || [];
  const statementTitle = data.kind === "trips"
    ? "كشف رحلات العميل"
    : data.kind === "orders"
      ? "كشف أذون التوريد"
      : data.kind === "receipts"
        ? "كشف سندات الاستلام"
        : "كشف حساب عميل";
  printTitle = `${statementTitle} — ${customer.name || ""}`;
  titleEl.textContent = printTitle;
  const showTrips = !data.kind || data.kind === "combined" || data.kind === "trips";
  const showOrders = !data.kind || data.kind === "combined" || data.kind === "orders";
  const showReceipts = !data.kind || data.kind === "combined" || data.kind === "receipts";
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
    ${docHeader(statementTitle, customer.name || "", [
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
    ${showTrips ? `<div class="section-title"><h3>حركة الرحلات</h3><small>${number(trips.length)} رحلة</small></div>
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
    ], summary.closing_balance, "الرصيد المستحق")}` : ""}
    ${showReceipts && receipts.length ? `<div class="section-title"><h3>سندات الاستلام</h3><small>${number(receipts.length)} سند</small></div>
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
    ${showOrders && orders.length ? `<div class="section-title"><h3>أذون التوريد</h3><small>${number(orders.length)} إذن</small></div>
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

function renderAccountingStatement(data) {
  return renderUnifiedStatement(data, {
    title: `كشف حساب محاسبي — ${data.customer?.name || ""}`,
    docTitle: "كشف حساب محاسبي",
  });
}

function visibleHeaders(configKey, headers, group = "main") {
  const columns = printConfig[configKey]?.columns?.[group];
  if (!columns) return headers;
  const filtered = headers.filter((header) => !header.key || columns[header.key] !== false);
  return filtered.length ? filtered : headers;
}

function configSection(title, headers, rows, configKey, group, emptyText = "لا توجد بيانات") {
  const shownHeaders = visibleHeaders(configKey, headers, group);
  if (!shownHeaders.length) return "";
  const indexes = shownHeaders.map((header) => headers.indexOf(header));
  const shownRows = rows.map((row) => indexes.map((index) => row[index]));
  return `<div class="section-title"><h3>${esc(title)}</h3><small>${number(rows.length)} سجل</small></div>
    ${table(shownHeaders, shownRows, emptyText)}`;
}

function listPage({ title, subtitle = "", meta = [], headers, rows, totals: totalRows = [], tafqit: wordsValue = null, tafqitLabel = "", notes = "", configKey, emptyText = "لا توجد بيانات" }) {
  printTitle = title;
  titleEl.textContent = title;
  const shownHeaders = visibleHeaders(configKey, headers);
  const indexes = shownHeaders.map((header) => headers.indexOf(header));
  const shownRows = rows.map((row) => indexes.map((index) => row[index]));
  return `<div class="print-page">
    ${docHeader(title, subtitle, meta)}
    <div class="section-title"><h3>${esc(title)}</h3><small>${number(rows.length)} سجل</small></div>
    ${table(shownHeaders, shownRows, emptyText)}
    ${totalRows.length ? totals(totalRows, wordsValue, tafqitLabel) : ""}
    ${notesBox(notes)}
    ${docFooter()}
  </div>`;
}

function rangeMeta() {
  return [
    { label: "من", value: from || "البداية" },
    { label: "إلى", value: to || "النهاية" },
  ];
}

function queryFromFilters(extra = {}) {
  const query = new URLSearchParams();
  for (const key of ["q", "from", "to", "statuses", "status", "supply_status", "incentive_status", "driver_id", "truck_id", "client_type", "approval_status", "scope", "category", "sort"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null && String(value) !== "") query.set(key, String(value));
  }
  return query;
}

async function renderTripsList() {
  const query = queryFromFilters({ ids: ref, limit: 500 });
  const data = await api.get(`/api/trips?${query.toString()}`);
  const items = data.items || [];
  const headers = [
    { key: "no", label: "#", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "driver", label: "السائق" },
    { key: "plate", label: "الشاحنة" },
    { key: "route", label: "المسار" },
    { key: "client", label: "العميل" },
    { key: "category", label: "التصنيف" },
    { key: "amount", label: "المبلغ", class: "num" },
    { key: "expense", label: "المصروفات", class: "num" },
    { key: "commission", label: "عمولة المكتب", class: "num" },
    { key: "agent", label: "الوسيط" },
    { key: "supply", label: "التوريد", class: "num" },
    { key: "incType", label: "نوع الحافز" },
    { key: "incValue", label: "قيمة الحافز", class: "num" },
    { key: "net", label: "الصافي", class: "num" },
    { key: "supplyStatus", label: "حالة التوريد" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: trip.driver_name || "—" },
    { value: trip.truck_plate || "—" },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.customer_name || trip.client_type || "—" },
    { value: trip.trip_category || "—" },
    { value: amount(trip.amount), class: "num" },
    { value: amount(trip.expenses), class: "num" },
    { value: amount(trip.commission_amount), class: "num" },
    { value: trip.agent_name || "—" },
    { value: amount(trip.supply_amount), class: "num" },
    { value: trip.incentive_type || "—" },
    { value: amount(trip.incentive_value), class: "num" },
    { value: amount(trip.net_amount), class: "num" },
    { value: trip.supply_status || "—" },
    { value: trip.notes || "—" },
  ]);
  const sum = (key) => items.reduce((total, trip) => total + Number(trip[key] || 0), 0);
  return listPage({
    title: "قائمة الرحلات",
    subtitle: `عدد الرحلات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "إجمالي المبالغ", value: amount(sum("amount")) },
      { label: "المصروفات", value: amount(sum("expenses")) },
      { label: "عمولات المكاتب", value: amount(sum("commission_amount")) },
      { label: "التوريد", value: amount(sum("supply_amount")) },
      { label: "الصافي", value: amount(sum("net_amount")), grand: true },
    ],
    tafqit: sum("net_amount"),
    tafqitLabel: "صافي الرحلات",
    configKey: "trips",
  });
}

async function renderOrdersList() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/orders?${query.toString()}`);
  const items = data.items || [];
  const headers = [
    { key: "no", label: "رقم الإذن", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "accountant", label: "المحاسب" },
    { key: "trips", label: "الرحلات", class: "num" },
    { key: "total", label: "الإجمالي", class: "num" },
    { key: "status", label: "الحالة" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((order) => [
    { value: order.order_no, class: "num" },
    { value: order.date },
    { value: order.accountant || "—" },
    { value: order.trips_count ?? order.trip_count, class: "num" },
    { value: amount(order.total), class: "num" },
    { value: order.status || "—" },
    { value: order.notes || "—" },
  ]);
  return listPage({
    title: "قائمة أذون التوريد",
    subtitle: `عدد الأذون: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "إجمالي الأذون", value: amount(items.reduce((total, order) => total + Number(order.total || 0), 0)), grand: true },
    ],
    tafqit: items.reduce((total, order) => total + Number(order.total || 0), 0),
    tafqitLabel: "إجمالي الأذون",
    configKey: "orders",
  });
}

async function renderReceiptsList() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/receipts?${query.toString()}`);
  const items = data.items || [];
  const headers = [
    { key: "no", label: "رقم السند", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "orderNo", label: "رقم الإذن", class: "num" },
    { key: "amount", label: "المبلغ", class: "num" },
    { key: "fee", label: "اتعاب المكتب", class: "num" },
    { key: "method", label: "طريقة الدفع" },
    { key: "receiver", label: "المستلم" },
    { key: "trips", label: "الرحلات", class: "num" },
  ];
  const rows = items.map((receipt) => [
    { value: receipt.receipt_no, class: "num" },
    { value: receipt.date },
    { value: receipt.order_no || "—", class: "num" },
    { value: amount(receipt.amount), class: "num" },
    { value: amount(receipt.office_fee), class: "num" },
    { value: receipt.payment_method || "—" },
    { value: receipt.recipient || "—" },
    { value: receipt.trips_count, class: "num" },
  ]);
  const sum = (key) => items.reduce((total, receipt) => total + Number(receipt[key] || 0), 0);
  return listPage({
    title: "قائمة سندات الاستلام",
    subtitle: `عدد السندات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "إجمالي المستلم", value: amount(sum("amount")) },
      { label: "اتعاب المكتب", value: amount(sum("office_fee")) },
      { label: "صافي المستلم", value: amount(sum("amount") - sum("office_fee")), grand: true },
    ],
    tafqit: Math.max(0, sum("amount") - sum("office_fee")),
    tafqitLabel: "صافي المستلم",
    configKey: "receipts",
  });
}

async function renderVouchersList() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/vouchers?${query.toString()}`);
  const items = data.items || [];
  const headers = [
    { key: "no", label: "رقم السند", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "driver", label: "السائق" },
    { key: "accountant", label: "المحاسب" },
    { key: "trips", label: "الرحلات", class: "num" },
    { key: "total", label: "الإجمالي", class: "num" },
    { key: "status", label: "الحالة" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((voucher) => [
    { value: voucher.voucher_no, class: "num" },
    { value: voucher.date },
    { value: voucher.driver_name || "—" },
    { value: voucher.accountant || "—" },
    { value: voucher.trips_count, class: "num" },
    { value: amount(voucher.total), class: "num" },
    { value: voucher.status || "—" },
    { value: voucher.notes || "—" },
  ]);
  return listPage({
    title: "قائمة سندات الحوافز",
    subtitle: `عدد السندات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [{ label: "إجمالي الحوافز", value: amount(items.reduce((total, voucher) => total + Number(voucher.total || 0), 0)), grand: true }],
    tafqit: items.reduce((total, voucher) => total + Number(voucher.total || 0), 0),
    tafqitLabel: "إجمالي الحوافز",
    configKey: "vouchers",
  });
}

async function renderExpensesList() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/expenses?${query.toString()}`);
  const items = data.items || [];
  const headers = [
    { key: "date", label: "التاريخ" },
    { key: "category", label: "الفئة" },
    { key: "amount", label: "المبلغ", class: "num" },
    { key: "scope", label: "النطاق" },
    { key: "trip", label: "الرحلة", class: "num" },
    { key: "driver", label: "السائق" },
    { key: "plate", label: "الشاحنة" },
    { key: "method", label: "طريقة الدفع" },
    { key: "deduct", label: "يخصم من العميل" },
    { key: "collected", label: "تحصيل العميل" },
    { key: "reimbursement", label: "حالة الاسترداد" },
    { key: "reimbursed", label: "المسترد", class: "num" },
    { key: "affects", label: "مصروف تشغيلي" },
    { key: "ref", label: "المرجع" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((expense) => [
    { value: expense.date },
    { value: expense.category || "—" },
    { value: amount(expense.amount), class: "num" },
    { value: expense.scope || "—" },
    { value: expense.trip_no ? `#${expense.trip_no}` : "—", class: "num" },
    { value: expense.driver_name || "—" },
    { value: expense.truck_plate || "—" },
    { value: expense.payment_method || "—" },
    { value: expense.deduct_from_customer ? "نعم" : "لا" },
    { value: expense.deduct_from_customer ? (expense.customer_collected ? "محصل" : "غير محصل") : "—" },
    { value: expense.reimbursement_status || "—" },
    { value: amount(expense.reimbursed_amount), class: "num" },
    { value: expense.affects_incentive ? "نعم" : "لا" },
    { value: expense.reference || "—" },
    { value: expense.notes || "—" },
  ]);
  const summary = data.summary || {};
  return listPage({
    title: "قائمة المصروفات",
    subtitle: `عدد المصروفات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "إجمالي المصروفات", value: amount(summary.total) },
      { label: "يخصم من العميل", value: amount(summary.deducted) },
      { label: "محصل من العميل", value: amount(summary.collected) },
      { label: "غير محصل", value: amount(summary.uncollected) },
      { label: "المسترد", value: amount(summary.reimbursed) },
      { label: "مصروفات تشغيلية (لا تخصم من الحافز)", value: amount(summary.incentive_effect), grand: true },
    ],
    tafqit: summary.total,
    tafqitLabel: "إجمالي المصروفات",
    configKey: "expenses",
  });
}

async function renderIncentiveDiffs() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/incentive-diffs?${query.toString()}`);
  const items = data.items || [];
  const summary = data.summary || {};
  const headers = [
    { key: "date", label: "التاريخ" },
    { key: "trip", label: "الرحلة", class: "num" },
    { key: "customer", label: "العميل" },
    { key: "driver", label: "السائق" },
    { key: "type", label: "نوع الفرق" },
    { key: "amount", label: "المبلغ", class: "num" },
    { key: "status", label: "الحالة" },
    { key: "voucher", label: "سند الصرف", class: "num" },
    { key: "settled", label: "سند التسوية", class: "num" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((item) => [
    { value: item.date || "—" },
    { value: item.trip_no || "—", class: "num" },
    { value: item.customer_name || "—" },
    { value: item.driver_name || "—" },
    { value: item.diff_type || "فرق حافز" },
    { value: amount(item.amount), class: "num" },
    { value: item.status || "—" },
    { value: item.voucher_no || "—", class: "num" },
    { value: item.settled_voucher_no || "—", class: "num" },
    { value: item.notes || "—" },
  ]);
  return listPage({
    title: "فروق الحوافز والعمولات",
    subtitle: `عدد الفروق: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "إجمالي الفروق", value: amount(summary.total) },
      { label: "فروق غير مسددة", value: amount(summary.pending), grand: true },
    ],
    tafqit: summary.pending,
    tafqitLabel: "فروق غير مسددة",
    configKey: "incentiveDiffs",
  });
}

async function renderDamagesList() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/damages?${query.toString()}`);
  const items = data.items || [];
  const headers = [
    { key: "claim", label: "المطالبة", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "trip", label: "الرحلة", class: "num" },
    { key: "driver", label: "السائق" },
    { key: "description", label: "الوصف" },
    { key: "total", label: "الإجمالي", class: "num" },
    { key: "company", label: "حصة الشركة", class: "num" },
    { key: "driverShare", label: "حصة السائق", class: "num" },
    { key: "paid", label: "المسدد", class: "num" },
    { key: "remaining", label: "المتبقي", class: "num" },
    { key: "installments", label: "الأقساط", class: "num" },
    { key: "status", label: "الحالة" },
  ];
  const rows = items.map((item) => [
    { value: item.claim_no, class: "num" },
    { value: item.date || "—" },
    { value: item.trip_no ? `#${item.trip_no}` : "—", class: "num" },
    { value: item.driver_name || "—" },
    { value: item.description || "—" },
    { value: amount(item.total_amount), class: "num" },
    { value: amount(item.company_share), class: "num" },
    { value: amount(item.driver_share), class: "num" },
    { value: amount(item.paid_amount), class: "num" },
    { value: amount(item.remaining_amount), class: "num" },
    { value: item.installments, class: "num" },
    { value: item.status || "—" },
  ]);
  const sum = (key) => items.reduce((total, item) => total + Number(item[key] || 0), 0);
  return listPage({
    title: "التلفيات وحصص السائق",
    subtitle: `عدد المطالبات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "إجمالي التلفيات", value: amount(sum("total_amount")) },
      { label: "حصة الشركة", value: amount(sum("company_share")) },
      { label: "حصة السائق", value: amount(sum("driver_share")) },
      { label: "المتبقي على السائق", value: amount(sum("remaining_amount")), grand: true },
    ],
    tafqit: sum("remaining_amount"),
    tafqitLabel: "المتبقي على السائق",
    configKey: "damages",
  });
}

async function renderAuditPrint() {
  const query = new URLSearchParams();
  for (const key of ["from", "to", "driver_id", "customer_id", "family", "level", "severity", "q"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const data = await api.get(`/api/audit/checks?${query.toString()}`);
  const items = data.items || [];
  const summary = data.summary || {};
  const headers = [
    { key: "severity", label: "الخطورة" },
    { key: "family", label: "عائلة الفحص" },
    { key: "level", label: "المستوى" },
    { key: "ref", label: "المرجع" },
    { key: "date", label: "التاريخ" },
    { key: "title", label: "الملاحظة" },
    { key: "customer", label: "العميل / السائق" },
    { key: "expected", label: "المتوقع", class: "num" },
    { key: "actual", label: "الفعلي", class: "num" },
    { key: "difference", label: "الفرق", class: "num" },
  ];
  const severityLabel = { high: "عالية", medium: "متوسطة", low: "منخفضة" };
  const levelLabel = { trip: "رحلة", customer: "عميل", period: "فترة", person: "شخص / وسيط" };
  const rows = items.map((item) => [
    { value: severityLabel[item.severity] || item.severity || "—" },
    { value: item.family_label || item.family || "—" },
    { value: levelLabel[item.level] || item.level || "—" },
    { value: item.ref || "—", class: "num" },
    { value: item.date || "—" },
    { value: `${item.title || ""}${item.detail ? ` — ${item.detail}` : ""}` },
    { value: `${item.customer || ""}${item.driver ? ` / ${item.driver}` : ""}` || "—" },
    { value: amount(item.expected), class: "num" },
    { value: amount(item.actual), class: "num" },
    { value: amount(item.difference), class: "num" },
  ]);
  return listPage({
    title: "نتائج المطابقة والتدقيق",
    subtitle: `عدد الملاحظات: ${number(summary.total)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [
      { label: "ملاحظات عالية الخطورة", value: number(summary.by_severity?.high) },
      { label: "ملاحظات متوسطة", value: number(summary.by_severity?.medium) },
      { label: "مجموع الفروقات", value: amount(summary.difference_total), grand: true },
    ],
    tafqit: summary.difference_total,
    tafqitLabel: "مجموع الفروقات",
    configKey: "audit",
  });
}

async function renderAssignmentsList() {
  const data = await api.get("/api/admin/refs/assignments");
  const items = data.items || [];
  const headers = [
    { key: "plate", label: "الشاحنة" },
    { key: "driver", label: "السائق" },
    { key: "from", label: "من" },
    { key: "to", label: "إلى" },
    { key: "status", label: "الحالة" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((item) => [
    { value: item.truck_plate || "—" },
    { value: item.driver_name || "—" },
    { value: item.from_date || "—" },
    { value: item.to_date || "—" },
    { value: item.effective_status || item.status || "—" },
    { value: item.notes || "—" },
  ]);
  return listPage({
    title: "قائمة التسكين",
    subtitle: `عدد التسكينات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    configKey: "assignments",
    emptyText: "لا توجد تسكينات",
  });
}

async function renderIncentiveList() {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/trips?${query.toString()}`);
  const items = (data.items || []).filter((trip) => Number(trip.incentive_value || 0) > 0);
  const headers = [
    { key: "no", label: "الرقم", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "driver", label: "السائق" },
    { key: "plate", label: "الشاحنة" },
    { key: "route", label: "المسار" },
    { key: "supply", label: "التوريد", class: "num" },
    { key: "incType", label: "نوع الحافز" },
    { key: "incValue", label: "قيمة الحافز", class: "num" },
    { key: "status", label: "الحالة" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: trip.driver_name || "—" },
    { value: trip.truck_plate || "—" },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: amount(trip.supply_amount), class: "num" },
    { value: trip.incentive_type || "—" },
    { value: amount(trip.incentive_value), class: "num" },
    { value: trip.incentive_status || "—" },
    { value: trip.notes || "—" },
  ]);
  const totalIncentive = items.reduce((sum, trip) => sum + Number(trip.incentive_value || 0), 0);
  return listPage({
    title: "كشف الحوافز",
    subtitle: `عدد الرحلات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [{ label: "إجمالي الحوافز", value: amount(totalIncentive), grand: true }],
    tafqit: totalIncentive,
    tafqitLabel: "إجمالي الحوافز",
    configKey: "incentive",
    emptyText: "لا توجد حوافز",
  });
}

async function renderReceivedList() {
  const tripQuery = queryFromFilters({ limit: 500 });
  const voucherQuery = queryFromFilters({ limit: 500 });
  const [tripsData, vouchersData] = await Promise.all([
    api.get(`/api/trips?${tripQuery.toString()}`),
    api.get(`/api/vouchers?${voucherQuery.toString()}`),
  ]);
  const trips = tripsData.items || [];
  const vouchers = vouchersData.items || [];
  printTitle = "كشف المستلم";
  titleEl.textContent = printTitle;
  const tripHeaders = [
    { key: "no", label: "الرقم", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "driver", label: "السائق" },
    { key: "plate", label: "الشاحنة" },
    { key: "route", label: "المسار" },
    { key: "client", label: "العميل" },
    { key: "amount", label: "المبلغ", class: "num" },
    { key: "expense", label: "المصروفات", class: "num" },
    { key: "supply", label: "التوريد", class: "num" },
    { key: "incType", label: "نوع الحافز" },
    { key: "incValue", label: "قيمة الحافز", class: "num" },
    { key: "net", label: "الصافي", class: "num" },
    { key: "supplyStatus", label: "حالة التوريد" },
  ];
  const tripRows = trips.map((trip) => [
    { value: trip.trip_no, class: "num" },
    { value: trip.date },
    { value: trip.driver_name || "—" },
    { value: trip.truck_plate || "—" },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.customer_name || trip.client_type || "—" },
    { value: amount(trip.amount), class: "num" },
    { value: amount(trip.expenses), class: "num" },
    { value: amount(trip.supply_amount), class: "num" },
    { value: trip.incentive_type || "—" },
    { value: amount(trip.incentive_value), class: "num" },
    { value: amount(trip.net_amount), class: "num" },
    { value: trip.supply_status || "—" },
  ]);
  const voucherHeaders = [
    { key: "no", label: "رقم السند", class: "num" },
    { key: "date", label: "التاريخ" },
    { key: "driver", label: "السائق" },
    { key: "trips", label: "الرحلات", class: "num" },
    { key: "total", label: "الإجمالي", class: "num" },
    { key: "status", label: "الحالة" },
    { key: "accountant", label: "المحاسب" },
  ];
  const voucherRows = vouchers.map((voucher) => [
    { value: voucher.voucher_no, class: "num" },
    { value: voucher.date },
    { value: voucher.driver_name || "—" },
    { value: voucher.trips_count, class: "num" },
    { value: amount(voucher.total), class: "num" },
    { value: voucher.status || "—" },
    { value: voucher.accountant || "—" },
  ]);
  return `<div class="print-page">
    ${docHeader("كشف المستلم", `عدد الرحلات: ${number(trips.length)} · عدد السندات: ${number(vouchers.length)}`, rangeMeta())}
    ${configSection("الرحلات المستلمة", tripHeaders, tripRows, "received", "trips", "لا توجد رحلات مطابقة")}
    ${configSection("سندات الحوافز", voucherHeaders, voucherRows, "received", "vouchers", "لا توجد سندات مطابقة")}
    ${docFooter()}
  </div>`;
}

async function renderOilList(all = false) {
  const query = queryFromFilters({ limit: 500 });
  const data = await api.get(`/api/oil?${query.toString()}`);
  if (all) {
    const statuses = data.statuses || [];
    const headers = [
      { key: "plate", label: "الشاحنة" },
      { key: "make", label: "الماركة" },
      { key: "lastDate", label: "آخر غيار" },
      { key: "lastOdo", label: "آخر قراءة", class: "num" },
      { key: "current", label: "الحالي", class: "num" },
      { key: "interval", label: "الفاصل", class: "num" },
      { key: "next", label: "القراءة القادمة", class: "num" },
      { key: "remain", label: "المتبقي", class: "num" },
      { key: "status", label: "الحالة" },
    ];
    const rows = statuses.map((truck) => [
      { value: truck.plate },
      { value: [truck.make, truck.model].filter(Boolean).join(" ") || "—" },
      { value: truck.last_date || "—" },
      { value: number(truck.last_reading), class: "num" },
      { value: number(truck.current_reading), class: "num" },
      { value: number(truck.interval), class: "num" },
      { value: number(truck.next_reading), class: "num" },
      { value: number(truck.remain), class: "num" },
      { value: truck.status || "—" },
    ]);
    return listPage({
      title: "كشف حالة زيوت الشاحنات",
      subtitle: `عدد الشاحنات: ${number(statuses.length)}`,
      meta: rangeMeta(),
      headers,
      rows,
      configKey: "oilAll",
    });
  }
  const items = data.items || [];
  const headers = [
    { key: "date", label: "التاريخ" },
    { key: "plate", label: "الشاحنة" },
    { key: "oilType", label: "نوع الزيت" },
    { key: "workshop", label: "الورشة" },
    { key: "odo", label: "العداد", class: "num" },
    { key: "interval", label: "الفاصل", class: "num" },
    { key: "next", label: "القادم", class: "num" },
    { key: "cost", label: "التكلفة", class: "num" },
    { key: "driver", label: "السائق" },
    { key: "notes", label: "ملاحظات" },
  ];
  const rows = items.map((item) => [
    { value: item.date },
    { value: item.truck_plate || item.plate || "—" },
    { value: item.oil_type || "—" },
    { value: item.workshop || "—" },
    { value: number(item.odometer_reading), class: "num" },
    { value: number(item.interval), class: "num" },
    { value: number(item.next_reading), class: "num" },
    { value: amount(item.cost), class: "num" },
    { value: item.driver || "—" },
    { value: item.notes || "—" },
  ]);
  return listPage({
    title: "سجل غيارات الزيت",
    subtitle: `عدد الغيارات: ${number(items.length)}`,
    meta: rangeMeta(),
    headers,
    rows,
    totals: [{ label: "إجمالي التكلفة", value: amount(data.summary?.cost), grand: true }],
    tafqit: data.summary?.cost,
    tafqitLabel: "إجمالي التكلفة",
    configKey: "oil",
  });
}

async function renderReportPrint() {
  const query = queryFromFilters();
  const data = await api.get(`/api/reports/detail?${query.toString()}`);
  const s = data.summary || {};
  const rows = data.rows || [];
  const headers = [
    { key: "date", label: "التاريخ" },
    { key: "no", label: "#", class: "num" },
    { key: "driver", label: "السائق" },
    { key: "plate", label: "الشاحنة" },
    { key: "route", label: "المسار" },
    { key: "client", label: "العميل" },
    { key: "amount", label: "المبلغ", class: "num" },
    { key: "expense", label: "المصروفات", class: "num" },
    { key: "net", label: "الصافي", class: "num" },
    { key: "supply", label: "التوريد", class: "num" },
    { key: "received", label: "المستلم", class: "num" },
    { key: "remaining", label: "المتبقي", class: "num" },
    { key: "mode", label: "نوع التوريد" },
    { key: "status", label: "الاعتماد" },
  ];
  const tableRows = rows.map((trip) => [
    { value: trip.date },
    { value: trip.trip_no, class: "num" },
    { value: trip.driver_name || "—" },
    { value: trip.truck_plate || "—" },
    { value: `${trip.from_place || "—"} ← ${trip.to_place || "—"}` },
    { value: trip.customer_name || trip.client_type || "—" },
    { value: amount(trip.amount), class: "num" },
    { value: amount(trip.expenses), class: "num" },
    { value: amount(trip.net_amount), class: "num" },
    { value: amount(trip.supply_amount), class: "num" },
    { value: amount(trip.received_amount), class: "num" },
    { value: amount(trip.remaining_supply), class: "num" },
    { value: trip.supply_mode || "—" },
    { value: trip.approval_status || "—" },
  ]);
  printTitle = "التقرير التفصيلي للرحلات";
  titleEl.textContent = printTitle;
  return `<div class="print-page">
    ${docHeader("التقرير التفصيلي للرحلات", `من ${from || "البداية"} إلى ${to || "النهاية"}`, [
      { label: "عدد الرحلات", value: number(s.count) },
      { label: "إجمالي المبالغ", value: amount(s.amount) },
    ])}
    ${reportConfig.showSummary === false ? "" : summaryGrid([
      { label: "الرحلات", value: number(s.count) },
      { label: "إجمالي المبالغ", value: amount(s.amount) },
      { label: "المصروفات", value: amount(s.expenses) },
      { label: "الصافي", value: amount(s.net) },
      { label: "التوريد", value: amount(s.supply) },
      { label: "المستلم", value: amount(s.received) },
      { label: "المتبقي", value: amount(s.remaining), tone: "balance" },
      { label: "بانتظار الاعتماد", value: number(s.pending_approval) },
    ])}
    ${s.remaining != null ? tafqitLine("المتبقي", s.remaining) : ""}
    ${reportConfig.showAging === false ? "" : `<div class="section-title"><h3>أعمار المتبقي</h3></div>
      ${table(
        [
          { label: "الفئة" }, { label: "المتبقي", class: "num" },
        ],
        ["0-30", "31-60", "61-90", "91+"].map((key) => [{ value: `${key} يوم` }, { value: amount(data.aging?.[key]), class: "num" }])
      )}`}
    ${reportConfig.showCompare !== false && data.previous ? `<div class="section-title"><h3>مقارنة بالفترة السابقة</h3><small>${esc(data.previous_range?.from || "")} → ${esc(data.previous_range?.to || "")}</small></div>
      ${table(
        [{ label: "البند" }, { label: "الفترة الحالية", class: "num" }, { label: "الفترة السابقة", class: "num" }],
        [
          [{ value: "الرحلات" }, { value: number(s.count), class: "num" }, { value: number(data.previous.count), class: "num" }],
          [{ value: "المبالغ" }, { value: amount(s.amount), class: "num" }, { value: amount(data.previous.amount), class: "num" }],
          [{ value: "الصافي" }, { value: amount(s.net), class: "num" }, { value: amount(data.previous.net), class: "num" }],
          [{ value: "المستلم" }, { value: amount(s.received), class: "num" }, { value: amount(data.previous.received), class: "num" }],
        ]
      )}` : ""}
    <div class="section-title"><h3>تفصيل الرحلات</h3><small>${number(rows.length)} رحلة</small></div>
    ${table(visibleHeaders("report", headers), tableRows.map((row) => visibleHeaders("report", headers).map((header) => row[headers.indexOf(header)])), "لا توجد رحلات مطابقة")}
    ${docFooter()}
  </div>`;
}

function pageDimensions(pageSize, orientation) {
  const sheets = {
    A3: [297, 420],
    A4: [210, 297],
    A5: [148, 210],
    Letter: [216, 279],
    Legal: [216, 356],
  };
  const base = sheets[pageSize] || sheets.A4;
  return orientation === "landscape" ? [base[1], base[0]] : base;
}

function applyPrintConfig(type, docType = type) {
  const cfg = printConfig[docType] || printConfig[type] || {};
  const pageSize = cfg.pageSize || "A4";
  const configuredOrientation = String(cfg.orientation || "portrait").toLowerCase();
  const orientation = configuredOrientation === "landscape" ? "landscape" : "portrait";
  const margin = Number(cfg.margin ?? 5);
  const fontSize = Number(cfg.fontSize ?? 8);
  const [width, height] = pageDimensions(pageSize, orientation);
  let style = document.getElementById("dynamic-print-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "dynamic-print-style";
    document.head.appendChild(style);
  }
  style.textContent = `@media print {
    @page { size: ${pageSize} ${orientation}; margin: 0; }
    body { font-size: ${fontSize}px; }
  }`;
  root.style.setProperty("--page-w", `${width}mm`);
  root.style.setProperty("--page-h", `${height}mm`);
  root.style.setProperty("--page-pad", `${margin}mm`);
  const scale = Number(cfg.pageScale || 100) / 100;
  root.style.setProperty("--doc-font", `${Math.max(8, fontSize * scale)}px`);
  // Orientation comes only from the saved print settings. The markup itself
  // never forces a page direction; paginatePrint reads this resolved class.
  root.querySelector(".print-page")?.classList.toggle("landscape", orientation === "landscape");
  return orientation;
}

function showError(message) {
  titleEl.textContent = "تعذر فتح المستند";
  setStatus(message);
  if (pageNavEl) pageNavEl.hidden = true;
  root.innerHTML = `<div class="print-page">
    <div class="error-print">
      <h2>تعذر فتح المستند</h2>
      <p>${esc(message)}</p>
      <p><a href="./index.html">العودة إلى بوابة الموظفين</a></p>
    </div>
  </div>`;
}

function showPreviewPage(page, scroll = true) {
  const pages = [...root.querySelectorAll("#pages > .page")];
  if (!pages.length) {
    if (pageNavEl) pageNavEl.hidden = true;
    return;
  }
  previewTotal = pages.length;
  previewPage = Math.min(Math.max(1, Number(page) || 1), previewTotal);
  pages.forEach((pageEl, index) => {
    pageEl.classList.toggle("preview-page-hidden", index !== previewPage - 1);
  });
  if (pageNavEl) pageNavEl.hidden = false;
  if (pageCurrentEl) pageCurrentEl.textContent = String(previewPage);
  if (pageTotalEl) pageTotalEl.textContent = String(previewTotal);
  if (pageFirstBtn) pageFirstBtn.disabled = previewPage <= 1;
  if (pagePrevBtn) pagePrevBtn.disabled = previewPage <= 1;
  if (pageNextBtn) pageNextBtn.disabled = previewPage >= previewTotal;
  if (pageLastBtn) pageLastBtn.disabled = previewPage >= previewTotal;
  if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
}

function printStamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function paginatePrint() {
  const printPage = root.querySelector(".print-page");
  if (!printPage) return;
  const isLandscape = printPage.classList.contains("landscape");
  const headerEl = printPage.querySelector(".doc-head");
  const footerEl = printPage.querySelector(".doc-footer");
  const headerHtml = headerEl ? headerEl.outerHTML : "";
  const footerLeft = esc(footerEl?.querySelector("span")?.textContent || company);

  const blocks = [];
  for (const node of [...printPage.childNodes]) {
    if (node === headerEl || node === footerEl) continue;
    if (node.nodeType === 3 && !String(node.textContent || "").trim()) continue;
    blocks.push(node);
  }

  const pagesRoot = document.createElement("div");
  pagesRoot.id = "pages";
  pagesRoot.className = "pages-measuring";
  // Attach the page container before measuring so scrollHeight/clientHeight are real.
  root.replaceChildren(pagesRoot);
  const pages = [];
  let bodyEl = null;

  const newPage = () => {
    const page = document.createElement("div");
    page.className = isLandscape ? "page landscape" : "page";
    const head = document.createElement("div");
    head.className = "phead";
    head.innerHTML = headerHtml;
    const body = document.createElement("div");
    body.className = "pbody";
    const foot = document.createElement("div");
    foot.className = "pfoot";
    foot.innerHTML = "<span>&nbsp;</span><span>&nbsp;</span>";
    page.append(head, body, foot);
    pagesRoot.appendChild(page);
    pages.push(page);
    bodyEl = body;
    return body;
  };

  const fits = () => bodyEl.scrollHeight <= bodyEl.clientHeight + 1;

  const splitTable = (table) => {
    const tbody = table.tBodies?.[0];
    if (!tbody || tbody.rows.length < 2) return false;
    const rows = [...tbody.rows];
    const thead = table.tHead ? table.tHead.cloneNode(true) : null;
    const tfoot = table.tFoot ? table.tFoot.cloneNode(true) : null;
    const colgroup = table.querySelector("colgroup");
    const className = table.className;
    const style = table.getAttribute("style") || "";
    table.remove();
    let index = 0;
    let lastTable = null;
    while (index < rows.length) {
      const part = document.createElement("table");
      if (className) part.className = className;
      if (style) part.setAttribute("style", style);
      if (colgroup) part.appendChild(colgroup.cloneNode(true));
      if (thead) part.appendChild(thead.cloneNode(true));
      const partBody = document.createElement("tbody");
      part.appendChild(partBody);
      bodyEl.appendChild(part);
      lastTable = part;
      let added = 0;
      while (index < rows.length) {
        partBody.appendChild(rows[index]);
        if (!fits() && added > 0) {
          partBody.removeChild(rows[index]);
          break;
        }
        added++;
        index++;
        if (!fits()) break;
      }
      if (index < rows.length) newPage();
    }
    if (tfoot && lastTable) lastTable.appendChild(tfoot);
    return true;
  };

  const appendBlock = (node) => {
    bodyEl.appendChild(node);
    if (fits()) return;
    if (node.tagName === "TABLE" && splitTable(node)) return;
    if (node.parentNode === bodyEl) bodyEl.removeChild(node);
    if (!bodyEl.childNodes.length) {
      bodyEl.appendChild(node);
      return;
    }
    newPage();
    bodyEl.appendChild(node);
  };

  newPage();
  blocks.forEach(appendBlock);

  const total = pages.length;
  const stamp = printStamp();
  pages.forEach((page, index) => {
    const foot = page.querySelector(".pfoot");
    foot.innerHTML = `<span>${footerLeft} · ${stamp}</span><span>صفحة ${index + 1} من ${total}</span>`;
  });
  pagesRoot.classList.remove("pages-measuring");
  showPreviewPage(1, false);
}

async function load() {
  const refs = await api.get("/api/refs").catch(() => ({ settings: {} }));
  settings = refs.settings || {};
  currency = settings["العملة"] || "ر.س";
  company = settings["اسم_الشركة"] || "رحلات الشاحنات";
  companyEn = settings["اسم_الشركة_EN"] || "";
  companyLogo = settings["شعار_الشركة"] || "";
  companyCopyright = settings["حقوق_النشر"] || "";
  companyPhone = settings["هاتف_الشركة"] || "";
  companyAddress = settings["عنوان_الشركة"] || "";
  try { printConfig = JSON.parse(settings["إعدادات_الطباعة"] || "{}"); } catch { printConfig = {}; }
  try { reportConfig = JSON.parse(settings["إعدادات_التقارير"] || "{}"); } catch { reportConfig = {}; }

  let content = "";
  let docType = type;
  if (type === "trips") {
    content = await renderTripsList();
  } else if (type === "orders") {
    content = await renderOrdersList();
  } else if (type === "receipts") {
    content = await renderReceiptsList();
  } else if (type === "vouchers") {
    content = await renderVouchersList();
  } else if (type === "expenses") {
    content = await renderExpensesList();
  } else if (type === "incentiveDiffs") {
    content = await renderIncentiveDiffs();
  } else if (type === "damages") {
    content = await renderDamagesList();
  } else if (type === "audit") {
    content = await renderAuditPrint();
  } else if (type === "assignments") {
    content = await renderAssignmentsList();
  } else if (type === "incentive") {
    content = await renderIncentiveList();
  } else if (type === "received") {
    content = await renderReceivedList();
  } else if (type === "oil" || type === "oilAll") {
    content = await renderOilList(type === "oilAll");
  } else if (type === "report") {
    content = await renderReportPrint();
  } else if (type === "trip") {
    if (!ref) throw new Error("لم يتم تحديد الرحلة المطلوبة.");
    const data = await api.get(`/api/trips/${encodeURIComponent(ref)}`);
    content = renderTrip(data);
  } else if (type === "order") {
    if (!ref) throw new Error("لم يتم تحديد الإذن المطلوب.");
    const data = await api.get(`/api/orders/${encodeURIComponent(ref)}`);
    content = renderOrder(data);
  } else if (type === "receipt") {
    if (!ref) throw new Error("لم يتم تحديد السند المطلوب.");
    const data = await api.get(`/api/receipts/${encodeURIComponent(ref)}`);
    content = renderReceipt(data);
  } else if (type === "voucher") {
    if (!ref) throw new Error("لم يتم تحديد سند الحافز المطلوب.");
    const data = await api.get(`/api/vouchers/${encodeURIComponent(ref)}`);
    content = renderVoucher(data);
  } else if (type === "statement") {
    if (!ref) throw new Error("لم يتم تحديد العميل المطلوب.");
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    if (kind) query.set("kind", kind);
    const data = await api.get(`/api/customers/${encodeURIComponent(ref)}/statement?${query.toString()}`);
    docType = data.kind === "accounting" ? "statementAccounting" : "statement";
    content = renderStatement(data);
  } else {
    throw new Error("نوع المستند غير معروف.");
  }
  root.innerHTML = content;
  applyPrintConfig(type, docType);
  paginatePrint();
  document.title = printTitle;
  setStatus("المستند جاهز للطباعة.");
  if (autoPrint) {
    const openDialog = () => {
      try { window.focus(); } catch {}
      setTimeout(() => window.print(), 120);
    };
    if (document.readyState === "complete") openDialog();
    else window.addEventListener("load", openDialog, { once: true });
  }
}

document.getElementById("do-print")?.addEventListener("click", () => window.print());
document.getElementById("do-close")?.addEventListener("click", () => window.close());
pageFirstBtn?.addEventListener("click", () => showPreviewPage(1));
pagePrevBtn?.addEventListener("click", () => showPreviewPage(previewPage - 1));
pageNextBtn?.addEventListener("click", () => showPreviewPage(previewPage + 1));
pageLastBtn?.addEventListener("click", () => showPreviewPage(previewTotal));

load().catch((error) => {
  showError(error?.message || "تعذر تحميل بيانات المستند.");
});
