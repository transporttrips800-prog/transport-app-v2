import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { downloadCsv, filterChipsHtml, openFilterDrawer } from "../../core/list-page.js?v=20261224a";
import { hasPerm, loadRefs } from "../../core/state.js";
import { confirmDialog, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js?v=20261224a";

let receiptsPage = null;

const columns = [
  { key: "receipt_no", label: "رقم السند", always: true, width: "116px" },
  { key: "date", label: "التاريخ", className: "hide-sm", width: "96px" },
  { key: "order_no", label: "رقم الإذن", className: "hide-md num", width: "108px" },
  { key: "amount", label: "المبلغ", always: true, className: "amount-cell", width: "108px" },
  { key: "office_fee", label: "اتعاب المكتب", className: "hide-lg num", width: "96px" },
  { key: "trips_count", label: "الرحلات", className: "hide-md num", width: "76px" },
  { key: "recipient", label: "المستلم", className: "hide-sm" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function receiptCell(receipt, column) {
  switch (column.key) {
    case "receipt_no":
      return `<div class="trip-no">${esc(receipt.receipt_no)}
        <small class="mobile-only">${date(receipt.date)}</small>
        <small class="mobile-only">${esc(receipt.order_no || "بدون إذن")}</small>
      </div>`;
    case "date":
      return date(receipt.date);
    case "order_no":
      return esc(receipt.order_no || "—");
    case "amount":
      return money(receipt.amount);
    case "office_fee":
      return money(receipt.office_fee);
    case "trips_count":
      return number(receipt.trips_count);
    case "recipient":
      return esc(receipt.recipient || "—");
    default:
      return "";
  }
}

function receiptActions(receipt) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    { label: "طباعة السند", action: "print", icon: "🖨️" },
    { label: "إرسال واتساب", action: "wa", icon: "💬" },
    hasPerm("receiptDelete") ? { label: "حذف السند", action: "delete", icon: "🗑️", danger: true } : null,
  ].filter(Boolean);
}

async function receiptDetail(receipt) {
  const data = await api.get(`/api/receipts/${encodeURIComponent(receipt.receipt_no)}`);
  const r = data.receipt;
  const trips = data.trips || [];
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">سند استلام</span><h4>${esc(r.receipt_no)}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("receiptDelete") ? `<button class="btn btn-ghost" type="button" data-action="delete" data-id="${esc(r.receipt_no)}">حذف</button>` : ""}
      <button class="btn btn-ghost" type="button" data-action="print" data-id="${esc(r.receipt_no)}">طباعة</button>
      <button class="btn btn-success" type="button" data-action="wa" data-id="${esc(r.receipt_no)}">واتساب</button>
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>التاريخ</span><strong>${date(r.date)}</strong></div>
    <div class="detail-kv"><span>رقم الإذن</span><strong>${esc(r.order_no || "—")}</strong></div>
    <div class="detail-kv"><span>المبلغ</span><strong>${money(r.amount)}</strong></div>
    <div class="detail-kv"><span>اتعاب المكتب</span><strong>${money(r.office_fee)}</strong></div>
    <div class="detail-kv"><span>طريقة الدفع</span><strong>${esc(r.payment_method || "—")}</strong></div>
    <div class="detail-kv"><span>المستلم</span><strong>${esc(r.recipient || "—")}</strong></div>
    <div class="detail-kv"><span>أنشئ بواسطة</span><strong>${esc(r.created_by || "—")}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(r.notes || "—")}</strong></div>
  </div>
  ${data.order ? `<div class="alert info">إجمالي الإذن: <strong class="num">${money(data.order.supply_total)}</strong> — المستلم من الإذن: <strong class="num">${money(data.order.received_total)}</strong></div>` : ""}
  <div class="detail-block">
    <h5>رحلات السند</h5>
    <table class="detail-table">
      <thead><tr>
        <th>#</th>
        <th class="hide-sm">التاريخ</th>
        <th>المسار</th>
        <th class="hide-md">السائق</th>
        <th class="hide-md">مبلغ الإذن</th>
        <th>المستلم في السند</th>
        <th class="hide-lg">إجمالي المستلم</th>
      </tr></thead>
      <tbody>${trips.length ? trips.map((t) => `<tr>
        <td class="num">${esc(t.trip_no)}<small class="mobile-only">${date(t.date)}</small></td>
        <td class="hide-sm">${date(t.date)}</td>
        <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td>
        <td class="hide-md">${esc(t.driver_name || "—")}</td>
        <td class="hide-md num">${money(t.order_target ?? t.supply_amount)}</td>
        <td class="num">${money(t.received_amount)}</td>
        <td class="hide-lg num">${money(t.total_received)}</td>
      </tr>`).join("") : `<tr><td colspan="7" class="muted">لا توجد رحلات مرتبطة بهذا السند.</td></tr>`}</tbody>
    </table>
  </div>`;
}

const SEARCH_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`;

export async function openReceiptForm(options = {}) {
  if (!hasPerm("receiptReceive")) {
    toast("لا تملك صلاحية «استلام أذون التوريد».", "warning");
    return null;
  }
  const requestedOrderNo = options && options.orderNo != null ? String(options.orderNo).trim() : "";
  const onCreated = options && typeof options.onCreated === "function" ? options.onCreated : null;
  const { body, wrap, close } = openModal({
    title: requestedOrderNo ? `سند استلام جديد — الإذن ${requestedOrderNo}` : "سند استلام جديد",
    body: loadingBlock("جارٍ تحميل أذون التوريد..."),
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="receipt-form">إنشاء السند</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  let orders = [];
  try {
    const data = await api.get("/api/orders?limit=500&sort=desc");
    orders = (data.items || []).filter((o) => ["بانتظار الاستلام", "استلام جزئي"].includes(o.status));
  } catch (error) {
    body.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    wrap.querySelector("button[type=submit]")?.setAttribute("disabled", "disabled");
    return null;
  }
  if (!orders.length) {
    body.innerHTML = `<div class="alert warning">لا توجد أذون توريد مفتوحة لإنشاء سند استلام.</div>`;
    wrap.querySelector("button[type=submit]")?.setAttribute("disabled", "disabled");
    return null;
  }
  if (requestedOrderNo && !orders.some((o) => o.order_no === requestedOrderNo)) {
    body.innerHTML = `<div class="alert warning">الإذن ${esc(requestedOrderNo)} غير متاح للاستلام حاليًا (قد يكون مستلمًا بالكامل أو ملغيًا).</div>`;
    wrap.querySelector("button[type=submit]")?.setAttribute("disabled", "disabled");
    return null;
  }
  body.innerHTML = `<form id="receipt-form">
    <div class="field-row">
      ${field("إذن التوريد", `<select name="order_no" required></select>`)}
      ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
    </div>
    <div class="order-candidate-tools" style="margin-top:8px">
      <label class="list-search">${SEARCH_ICON}<input id="receipt-order-search" type="search" placeholder="ابحث برقم الإذن أو المحاسب أو الملاحظات..." autocomplete="off"></label>
    </div>
    <p class="hint" id="receipt-order-summary"></p>
    <p class="hint">عدّل «المبلغ الفعلي المستلم الآن» لكل رحلة؛ يمكن استلام جزء من الإذن ويبقى الباقي ضمن الأذون المفتوحة والتنبيهات.</p>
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
  const orderSearch = body.querySelector("#receipt-order-search");
  const orderSummary = body.querySelector("#receipt-order-summary");
  const amount = form.querySelector("[name=amount]");
  const allocationsBox = body.querySelector("#receipt-allocations");
  const submit = wrap.querySelector("button[type=submit]");
  const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
  let currentOrder = null;
  let activeOrderNo = requestedOrderNo || orders[0].order_no;
  let allocationQuery = "";
  let allocationSort = "desc";
  let amounts = new Map();

  const orderMatches = (order, term) => [order.order_no, order.accountant, order.notes, order.status]
    .some((value) => String(value || "").toLowerCase().includes(term));

  const renderOrderOptions = () => {
    const term = orderSearch.value.trim().toLowerCase();
    const filtered = term ? orders.filter((order) => orderMatches(order, term)) : orders;
    const active = orders.find((order) => order.order_no === activeOrderNo);
    const activeHidden = Boolean(active) && !filtered.some((order) => order.order_no === activeOrderNo);
    const list = activeHidden ? [active, ...filtered] : filtered;
    orderSelect.innerHTML = list.map((order) => `<option value="${esc(order.order_no)}" ${order.order_no === activeOrderNo ? "selected" : ""}>${esc(order.order_no)} — ${esc(order.accountant || "")} — ${money(order.total)} — ${esc(order.status)}${activeHidden && order.order_no === activeOrderNo ? " (المحدد حاليًا)" : ""}</option>`).join("");
    orderSelect.value = activeOrderNo;
    if (orderSummary) {
      orderSummary.textContent = term
        ? `${filtered.length} من ${orders.length} إذن مفتوح مطابق${activeHidden ? " — الإذن المحدد حاليًا محفوظ" : ""}.`
        : `${orders.length} إذن توريد مفتوح.`;
    }
  };

  const tripRemaining = (trip) => Math.max(0, Number(trip.remaining_for_order || 0));

  const visibleTrips = () => {
    const trips = currentOrder?.trips || [];
    const term = allocationQuery.trim().toLowerCase();
    const filtered = term
      ? trips.filter((trip) => [trip.trip_no, trip.from_place, trip.to_place, trip.driver_name, trip.truck_plate, trip.date]
        .some((value) => String(value || "").toLowerCase().includes(term)))
      : trips;
    const dir = allocationSort === "asc" ? 1 : -1;
    return filtered.slice().sort((a, b) => {
      const dateDiff = String(a.date || "").localeCompare(String(b.date || ""));
      if (dateDiff !== 0) return dateDiff * dir;
      return (Number(a.id) - Number(b.id)) * dir;
    });
  };

  const updateTotal = () => {
    const trips = currentOrder?.trips || [];
    let total = 0;
    for (const trip of trips) {
      const value = Number(amounts.get(Number(trip.id)) || 0);
      if (Number.isFinite(value) && value > 0) total += value;
    }
    total = round2(total);
    amount.value = String(total);
    submit.disabled = total <= 0.009;
    const note = allocationsBox.querySelector("#receipt-trip-summary");
    if (note && currentOrder) {
      const visible = visibleTrips().length;
      const hidden = trips.length - visible;
      note.textContent = `${trips.length} رحلة في الإذن${allocationQuery ? ` — الظاهر ${visible}${hidden ? ` — المخفي ${hidden}` : ""}` : ""}. المبالغ المدخلة محفوظة عند البحث أو الفرز.`;
    }
  };

  const renderAllocationRows = () => {
    if (!currentOrder) return;
    const rowsBox = allocationsBox.querySelector("#receipt-trip-rows");
    if (!rowsBox) return;
    const trips = visibleTrips();
    if (!trips.length) {
      rowsBox.innerHTML = `<div class="alert warning">${allocationQuery ? "لا توجد رحلات مطابقة لمصطلح البحث." : "لا توجد رحلات مرتبطة بهذا الإذن."}</div>`;
      updateTotal();
      return;
    }
    rowsBox.innerHTML = `<div class="table-wrap" style="max-height:360px"><table>
      <thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>نوع التوريد</th><th>مبلغ الإذن</th><th>المستلم سابقًا</th><th>المتبقي للإذن</th><th>المبلغ الفعلي المستلم الآن</th></tr></thead>
      <tbody>${trips.map((t) => {
        const remaining = tripRemaining(t);
        const value = amounts.get(Number(t.id)) ?? "";
        return `<tr>
          <td class="num">${esc(t.trip_no)}</td>
          <td>${date(t.date)}</td>
          <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td>
          <td>${esc(t.driver_name || "—")}</td>
          <td>${badge(t.supply_mode)}</td>
          <td class="num">${money(t.allocated_amount ?? t.supply_amount)}</td>
          <td class="num">${money(t.received_for_order)}</td>
          <td class="num">${money(remaining)}</td>
          <td><input class="receipt-alloc" type="number" min="0" max="${remaining}" step="0.01" value="${esc(value)}" data-trip-id="${t.id}" data-max="${remaining}" ${remaining <= 0.009 ? "disabled" : ""} style="min-width:120px"></td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>`;
    updateTotal();
  };

  const renderAllocations = (data) => {
    currentOrder = data;
    allocationQuery = "";
    allocationSort = "desc";
    const trips = data.trips || [];
    amounts = new Map(trips.map((trip) => {
      const remaining = tripRemaining(trip);
      return [Number(trip.id), remaining > 0 ? String(round2(remaining)) : "0"];
    }));
    if (!trips.length) {
      allocationsBox.innerHTML = `<div class="alert warning">لا توجد رحلات مرتبطة بهذا الإذن.</div>`;
      amount.value = "0";
      submit.disabled = true;
      return;
    }
    allocationsBox.innerHTML = `<div class="order-candidate-tools">
        <label class="list-search">${SEARCH_ICON}<input id="receipt-trip-search" type="search" placeholder="ابحث برقم الرحلة، المسار، السائق، التاريخ..." autocomplete="off"></label>
        <label class="sort-control">الترتيب
          <select id="receipt-trip-sort" aria-label="ترتيب رحلات الإذن">
            <option value="desc" selected>الأحدث أولاً</option>
            <option value="asc">الأقدم أولاً</option>
          </select>
        </label>
      </div>
      <p class="hint" id="receipt-trip-summary"></p>
      <div id="receipt-trip-rows"></div>`;
    const searchInput = allocationsBox.querySelector("#receipt-trip-search");
    const sortSelect = allocationsBox.querySelector("#receipt-trip-sort");
    const rowsBox = allocationsBox.querySelector("#receipt-trip-rows");
    searchInput.addEventListener("input", () => {
      allocationQuery = searchInput.value;
      renderAllocationRows();
    });
    sortSelect.addEventListener("change", () => {
      allocationSort = sortSelect.value === "asc" ? "asc" : "desc";
      renderAllocationRows();
    });
    rowsBox.addEventListener("input", (event) => {
      const input = event.target.closest?.(".receipt-alloc");
      if (!input) return;
      const id = Number(input.dataset.tripId);
      const max = Number(input.dataset.max || 0);
      let value = Number(input.value || 0);
      if (!Number.isFinite(value) || value < 0) value = 0;
      if (value > max) {
        value = round2(max);
        input.value = String(value);
      }
      amounts.set(id, input.value === "" ? "" : String(value));
      updateTotal();
    });
    renderAllocationRows();
  };

  const loadOrder = async (orderNo) => {
    if (!orderNo) return;
    currentOrder = null;
    amounts = new Map();
    allocationsBox.innerHTML = loadingBlock("جارٍ تحميل رحلات الإذن...");
    amount.value = "0";
    submit.disabled = true;
    try {
      const data = await api.get(`/api/orders/${encodeURIComponent(orderNo)}`);
      renderAllocations(data);
    } catch (error) {
      allocationsBox.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    }
  };

  orderSearch.addEventListener("input", renderOrderOptions);
  orderSelect.addEventListener("change", () => {
    activeOrderNo = orderSelect.value;
    loadOrder(activeOrderNo);
  });
  body.querySelector("#fill-alloc")?.addEventListener("click", () => {
    for (const trip of currentOrder?.trips || []) {
      const remaining = tripRemaining(trip);
      if (remaining > 0.009) amounts.set(Number(trip.id), String(round2(remaining)));
    }
    renderAllocationRows();
  });
  renderOrderOptions();
  await loadOrder(activeOrderNo);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const allocations = (currentOrder?.trips || [])
      .map((trip) => ({ trip_id: Number(trip.id), amount: round2(amounts.get(Number(trip.id))) }))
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
      window.dispatchEvent(new Event("sidebar:refresh"));
      close();
      if (typeof onCreated === "function") await onCreated(result.receipt);
      if (receiptsPage?.root?.querySelector("#receipts-table")) await receiptsPage.reload();
      return result.receipt;
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
      return null;
    }
  });
}

async function deleteReceipt(page, receipt) {
  if (!(await confirmDialog({
    title: "حذف سند الاستلام",
    message: `سيتم حذف السند ${receipt.receipt_no} وعكس مبالغه من الرحلات والإذن. هل تريد المتابعة؟`,
    confirmText: "حذف السند",
    danger: true,
  }))) return;
  try {
    await api.delete(`/api/receipts/${encodeURIComponent(receipt.receipt_no)}`);
    toast("تم حذف سند الاستلام.", "success");
    window.dispatchEvent(new Event("sidebar:refresh"));
    await page.reload();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function exportReceipts(page) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(page.filters)) if (value) params.set(key, value);
  params.set("limit", "500");
  try {
    const data = await api.get(`/api/receipts?${params.toString()}`);
    const rows = [
      ["رقم السند", "التاريخ", "رقم الإذن", "المبلغ", "اتعاب المكتب", "الرحلات", "المستلم", "طريقة الدفع", "ملاحظات"],
      ...(data.items || []).map((item) => [
        item.receipt_no, item.date, item.order_no || "", item.amount, item.office_fee,
        item.trips_count ?? 0, item.recipient || "", item.payment_method || "", item.notes || "",
      ]),
    ];
    downloadCsv("receipts.csv", rows);
    toast("تم تنزيل ملف CSV.", "success");
  } catch (error) {
    toast(error.message, "error");
  }
}

const RECEIVING_OPTIONS = {
  pending: { key: "pending", label: "بانتظار الاستلام" },
  partial: { key: "partial", label: "استلام جزئي" },
  complete: { key: "complete", label: "مكتمل" },
};
const TAB_STATUS_OPTIONS = {
  pending: ["pending", "partial"],
  saved: ["partial", "complete"],
};
const searchSvg = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`;
const filterSvg = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`;

let receiptsUI = null;

function emptyTabState() {
  return { q: "", from: "", to: "", statuses: [] };
}

function statusesForQuery(tab, state) {
  const selected = (state.statuses || []).filter((key) => RECEIVING_OPTIONS[key]);
  if (tab === "pending") return selected.length ? selected : ["pending", "partial"];
  return selected;
}

function receiptFilterParams(tab = receiptsUI.tab) {
  const s = receiptsUI.states[tab];
  const params = new URLSearchParams();
  if (s.q) params.set("q", s.q);
  if (s.from) params.set("from", s.from);
  if (s.to) params.set("to", s.to);
  const statuses = statusesForQuery(tab, s);
  if (statuses.length) params.set("statuses", statuses.join(","));
  return params;
}

function receiptTabCounts() {
  const ui = receiptsUI;
  ui.tabsEl.querySelector("[data-tab-count='pending']").textContent = `(${number(ui.counts.pending)})`;
  ui.tabsEl.querySelector("[data-tab-count='saved']").textContent = `(${number(ui.counts.saved)})`;
  ui.tabsEl.querySelectorAll("[data-receipt-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.receiptTab === ui.tab);
  });
}

async function refreshReceiptTabCounts() {
  const ui = receiptsUI;
  try {
    const [pending, saved] = await Promise.all([
      api.get("/api/orders?statuses=pending,partial&limit=1"),
      api.get("/api/receipts?limit=1"),
    ]);
    ui.counts.pending = Number(pending.total || 0);
    ui.counts.saved = Number(saved.total || 0);
    receiptTabCounts();
  } catch {
    // Counts are secondary; keep the table usable even if the badge request fails.
  }
}

function renderReceiptFilterChips() {
  const ui = receiptsUI;
  const s = ui.states[ui.tab];
  const entries = [];
  if (s.q) entries.push({ key: "q", label: "بحث", value: s.q });
  if (s.from) entries.push({ key: "from", label: "من تاريخ", value: s.from });
  if (s.to) entries.push({ key: "to", label: "إلى تاريخ", value: s.to });
  if (s.statuses?.length) {
    entries.push({
      key: "statuses",
      label: "حالات الاستلام",
      value: s.statuses.map((key) => RECEIVING_OPTIONS[key]?.label || key).join(" + "),
    });
  }
  ui.filtersEl.innerHTML = filterChipsHtml(entries);
  const badge = ui.root.querySelector("#receipts-filter-count");
  if (badge) {
    badge.hidden = entries.length === 0;
    badge.textContent = String(entries.length);
  }
}

function renderReceiptSummary() {
  const ui = receiptsUI;
  const summary = ui.summary || {};
  if (ui.tab === "pending") {
    ui.summaryEl.innerHTML = `
      <span class="status-chip">الأذون <b>${number(ui.total)}</b></span>
      <span class="status-chip">الإجمالي <b>${money(summary.total || 0)}</b></span>
      <span class="status-chip">المستلم <b>${money(summary.received || 0)}</b></span>
      <span class="status-chip">المتبقي <b>${money(summary.remaining || 0)}</b></span>`;
  } else {
    ui.summaryEl.innerHTML = `
      <span class="status-chip">السندات <b>${number(ui.total)}</b></span>
      <span class="status-chip">إجمالي المبالغ <b>${money(summary.amount || 0)}</b></span>
      <span class="status-chip">اتعاب المكتب <b>${money(summary.office_fee || 0)}</b></span>`;
  }
  ui.summaryEl.hidden = false;
}

function pendingOrdersTableHtml(items) {
  if (!items.length) {
    return `<div class="empty-list">
      <div class="empty-icon" aria-hidden="true">📥</div>
      <strong>لا توجد أذون مطابقة</strong>
      <p>لا توجد أذون توريد بانتظار الاستلام أو استلام جزئي ضمن الفلاتر الحالية.</p>
      <button class="btn btn-soft" type="button" data-clear-all>مسح كل الفلاتر</button>
    </div>`;
  }
  const canReceive = hasPerm("receiptReceive");
  const rows = items.map((o) => {
    const remaining = Number(o.remaining_amount || 0);
    const canAct = canReceive && remaining > 0.009;
    const highlight = receiptsUI?.highlight === String(o.order_no) ? " row-highlight" : "";
    return `<tr class="trip-main-row${highlight}" data-order-row="${esc(o.order_no)}">
      <td class="col-order_no"><div class="trip-no">${esc(o.order_no)}<small class="mobile-only">${date(o.date)}</small></div></td>
      <td class="col-date hide-sm">${date(o.date)}</td>
      <td class="col-accountant">${esc(o.accountant || "—")}</td>
      <td class="col-trips_count num">${number(o.trips_count || 0)}</td>
      <td class="col-total num">${money(o.total)}</td>
      <td class="col-received_amount num">${money(o.received_amount || 0)}</td>
      <td class="col-remaining_amount num"><strong>${money(remaining)}</strong></td>
      <td class="col-status">${badge(o.status)}</td>
      <td class="col-actions">${canAct
        ? `<button class="btn btn-primary btn-sm" type="button" data-receive-order="${esc(o.order_no)}">استلام</button>`
        : `<span class="muted">—</span>`}</td>
    </tr>`;
  }).join("");
  return `<table class="trips-table receipts-table">
    <thead><tr>
      <th class="col-order_no">رقم الإذن</th>
      <th class="col-date hide-sm">التاريخ</th>
      <th class="col-accountant">المحاسب</th>
      <th class="col-trips_count num">الرحلات</th>
      <th class="col-total num">الإجمالي</th>
      <th class="col-received_amount num">المستلم</th>
      <th class="col-remaining_amount num">المتبقي</th>
      <th class="col-status">الحالة</th>
      <th class="col-actions">الإجراء</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function savedReceiptsTableHtml(items) {
  if (!items.length) {
    return `<div class="empty-list">
      <div class="empty-icon" aria-hidden="true">🧾</div>
      <strong>لا توجد سندات مطابقة</strong>
      <p>لم تُسجَّل سندات استلام ضمن الفلاتر الحالية، أو أن الفلاتر المختارة لا تطابق أي سند.</p>
      <button class="btn btn-soft" type="button" data-clear-all>مسح كل الفلاتر</button>
    </div>`;
  }
  const canDelete = hasPerm("receiptDelete");
  const rows = items.map((r) => {
    const highlight = receiptsUI?.highlight === String(r.receipt_no) ? " row-highlight" : "";
    return `<tr class="trip-main-row${highlight}" data-receipt-row="${esc(r.receipt_no)}">
      <td class="col-receipt_no"><div class="trip-no">${esc(r.receipt_no)}<small class="mobile-only">${date(r.date)}</small></div></td>
      <td class="col-date hide-sm">${date(r.date)}</td>
      <td class="col-order_no hide-md num">${esc(r.order_no || "—")}</td>
      <td class="col-amount num">${money(r.amount)}</td>
      <td class="col-office_fee hide-lg num">${money(r.office_fee)}</td>
      <td class="col-trips_count hide-md num">${number(r.trips_count || 0)}</td>
      <td class="col-recipient hide-sm">${esc(r.recipient || "—")}</td>
      <td class="col-actions">
        <button class="btn btn-icon btn-ghost" type="button" data-receipt-view="${esc(r.receipt_no)}" title="عرض التفاصيل" aria-label="عرض التفاصيل">👁️</button>
        <button class="btn btn-icon btn-ghost" type="button" data-receipt-print="${esc(r.receipt_no)}" title="طباعة السند" aria-label="طباعة السند">🖨️</button>
        <button class="btn btn-icon btn-ghost" type="button" data-receipt-wa="${esc(r.receipt_no)}" title="إرسال واتساب" aria-label="إرسال واتساب">💬</button>
        ${canDelete ? `<button class="btn btn-icon btn-ghost danger" type="button" data-receipt-delete="${esc(r.receipt_no)}" title="حذف السند" aria-label="حذف السند">🗑️</button>` : ""}
      </td>
    </tr>`;
  }).join("");
  return `<table class="trips-table receipts-table">
    <thead><tr>
      <th class="col-receipt_no">رقم السند</th>
      <th class="col-date hide-sm">التاريخ</th>
      <th class="col-order_no hide-md num">رقم الإذن</th>
      <th class="col-amount num">المبلغ</th>
      <th class="col-office_fee hide-lg num">اتعاب المكتب</th>
      <th class="col-trips_count hide-md num">الرحلات</th>
      <th class="col-recipient hide-sm">المستلم</th>
      <th class="col-actions"></th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderReceiptFooter() {
  const ui = receiptsUI;
  const foot = ui.footEl;
  const total = Number(ui.total || 0);
  const pages = Math.max(1, Math.ceil(total / ui.pageSize));
  const page = Math.min(Math.max(1, ui.page[ui.tab]), pages);
  const start = total ? (page - 1) * ui.pageSize + 1 : 0;
  const end = Math.min(page * ui.pageSize, total);
  const suffix = ui.tab === "pending" ? "إذن" : "سند";
  foot.innerHTML = `<p class="list-count">عرض <b>${number(start)}–${number(end)}</b> من <b>${number(total)}</b> ${suffix}</p>
    <div class="pager">
      <button class="btn btn-ghost btn-sm" type="button" data-receipt-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>السابق</button>
      <span class="muted">صفحة ${number(page)} / ${number(pages)}</span>
      <button class="btn btn-ghost btn-sm" type="button" data-receipt-page="${page + 1}" ${page >= pages ? "disabled" : ""}>التالي</button>
    </div>`;
}

function renderReceiptCurrent() {
  const ui = receiptsUI;
  const s = ui.states[ui.tab];
  const search = ui.root.querySelector("#receipts-search");
  if (search && search.value !== (s.q || "")) search.value = s.q || "";
  receiptTabCounts();
  renderReceiptFilterChips();
  renderReceiptSummary();
  ui.tableEl.innerHTML = ui.tab === "pending" ? pendingOrdersTableHtml(ui.items) : savedReceiptsTableHtml(ui.items);
  renderReceiptFooter();
  if (ui.highlight) {
    const row = ui.tableEl.querySelector(".row-highlight");
    if (row) {
      ui.highlight = "";
      requestAnimationFrame(() => row.scrollIntoView({ block: "center", behavior: "smooth" }));
    }
  }
}

async function loadReceipts() {
  const ui = receiptsUI;
  if (!ui) return;
  const seq = ++ui.seq;
  const tab = ui.tab;
  ui.tableEl.innerHTML = loadingBlock("جارٍ تحميل البيانات...");
  ui.footEl.innerHTML = "";
  const params = receiptFilterParams(tab);
  params.set("limit", String(ui.pageSize));
  params.set("offset", String((ui.page[tab] - 1) * ui.pageSize));
  params.set("sort", "desc");
  const endpoint = tab === "pending" ? "/api/orders" : "/api/receipts";
  try {
    const [data] = await Promise.all([
      api.get(`${endpoint}?${params.toString()}`),
      refreshReceiptTabCounts(),
    ]);
    if (!receiptsUI || seq !== ui.seq) return;
    ui.items = data.items || [];
    ui.total = Number(data.total || 0);
    ui.summary = data.summary || {};
    renderReceiptCurrent();
  } catch (error) {
    if (!receiptsUI || seq !== ui.seq) return;
    ui.items = [];
    ui.total = 0;
    ui.summary = {};
    renderReceiptFilterChips();
    ui.tableEl.innerHTML = `<div class="empty-list"><div class="empty-icon" aria-hidden="true">⚠️</div><strong>تعذر تحميل البيانات</strong><p>${esc(error.message)}</p><button class="btn btn-soft" type="button" data-receipt-retry>إعادة المحاولة</button></div>`;
    renderReceiptFooter();
  }
}

function clearReceiptFilters() {
  const ui = receiptsUI;
  if (!ui) return;
  ui.states[ui.tab] = emptyTabState();
  ui.page[ui.tab] = 1;
  ui.highlight = "";
  const search = ui.root.querySelector("#receipts-search");
  if (search) search.value = "";
  loadReceipts();
}

function openReceiptFilters() {
  const ui = receiptsUI;
  const tab = ui.tab;
  const s = ui.states[tab];
  const options = TAB_STATUS_OPTIONS[tab];
  const hint = tab === "pending"
    ? "عند عدم اختيار أي حالة يُعرض التبويب الأذون المفتوحة: بانتظار الاستلام + استلام جزئي."
    : "تُطابق حالة السند حالةَ إذن التوريد المرتبط به: استلام جزئي أو مكتمل.";
  openFilterDrawer({
    title: tab === "pending" ? "تصفية أذون بانتظار الاستلام" : "تصفية السندات المحفوظة",
    body: `<details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(s.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(s.to)}">`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>حالة الاستلام (اختيار متعدد) <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-options">
          ${options.map((key) => `<label class="filter-radio"><input type="checkbox" name="statuses" value="${key}" ${s.statuses.includes(key) ? "checked" : ""}><span>${esc(RECEIVING_OPTIONS[key].label)}</span></label>`).join("")}
        </div>
        <p class="hint">${esc(hint)}</p>
      </div>
    </details>`,
    onSubmit: (form, close) => {
      if (!receiptsUI) return;
      s.from = String(form.querySelector('[name="from"]')?.value || "").trim();
      s.to = String(form.querySelector('[name="to"]')?.value || "").trim();
      s.statuses = [...form.querySelectorAll('input[name="statuses"]:checked')].map((input) => input.value);
      ui.page[tab] = 1;
      ui.highlight = "";
      close();
      loadReceipts();
    },
    onReset: () => {
      if (!receiptsUI) return;
      ui.states[tab] = emptyTabState();
      ui.page[tab] = 1;
      ui.highlight = "";
      loadReceipts();
    },
  });
}

function printReceiptsTab() {
  const ui = receiptsUI;
  const params = receiptFilterParams(ui.tab);
  const extra = Object.fromEntries(params.entries());
  openPrint(ui.tab === "pending" ? "orders" : "receipts", "", extra);
}

async function exportReceiptsTab() {
  const ui = receiptsUI;
  const tab = ui.tab;
  const params = receiptFilterParams(tab);
  params.set("limit", "500");
  try {
    const data = await api.get(`${tab === "pending" ? "/api/orders" : "/api/receipts"}?${params.toString()}`);
    const rows = tab === "pending"
      ? [
        ["رقم الإذن", "التاريخ", "المحاسب", "عدد الرحلات", "الإجمالي", "المستلم", "المتبقي", "الحالة"],
        ...(data.items || []).map((item) => [
          item.order_no, item.date, item.accountant || "", item.trips_count ?? 0,
          item.total, item.received_amount ?? 0, item.remaining_amount ?? 0, item.status || "",
        ]),
      ]
      : [
        ["رقم السند", "التاريخ", "رقم الإذن", "المبلغ", "اتعاب المكتب", "الرحلات", "المستلم", "طريقة الدفع", "ملاحظات"],
        ...(data.items || []).map((item) => [
          item.receipt_no, item.date, item.order_no || "", item.amount, item.office_fee,
          item.trips_count ?? 0, item.recipient || "", item.payment_method || "", item.notes || "",
        ]),
      ];
    downloadCsv(tab === "pending" ? "pending-orders.csv" : "receipts.csv", rows);
    toast("تم تنزيل ملف CSV.", "success");
  } catch (error) {
    toast(error.message, "error");
  }
}

async function showReceiptDetails(receipt) {
  let bodyHtml = "";
  try {
    bodyHtml = await receiptDetail(receipt);
  } catch (error) {
    toast(error.message, "error");
    return;
  }
  const { body, wrap, close } = openModal({
    title: `سند الاستلام ${receipt.receipt_no}`,
    body: bodyHtml,
    footer: `<button class="btn btn-ghost" type="button" data-receipt-modal-close>إغلاق</button>`,
  });
  wrap.querySelector("[data-receipt-modal-close]")?.addEventListener("click", close);
  wrap.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    if (action === "print") {
      openPrint("receipt", receipt.receipt_no);
    } else if (action === "wa") {
      openWhatsApp({ type: "receipt", ref: receipt.receipt_no, title: `إرسال واتساب — السند ${receipt.receipt_no}` });
    } else if (action === "delete") {
      close();
      await deleteReceipt({ reload: loadReceipts }, receipt);
    }
  });
}

export async function renderReceipts(context = {}) {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  const query = context?.query instanceof URLSearchParams
    ? context.query
    : new URLSearchParams(String((window.location.hash || "").split("?")[1] || ""));
  const requestedOrderNo = String(query.get("order_no") || "").trim();
  const requestedTab = query.get("tab") === "saved" ? "saved" : "pending";
  const tab = requestedOrderNo ? "pending" : requestedTab;
  const initialStates = { pending: emptyTabState(), saved: emptyTabState() };
  if (requestedOrderNo) initialStates.pending.q = requestedOrderNo;

  outlet.innerHTML = `<div class="list-page" id="receipts-page">
    <div class="list-head">
      <div class="list-title"><h2>سندات الاستلام</h2><p>استلام أذون التوريد وتسجيل مبالغ التوريد المستلمة من العملاء ومتابعة اتعاب المكتب.</p></div>
      <div class="list-actions">
        ${hasPerm("receiptReceive") ? `<button class="btn btn-primary" type="button" id="receipts-new">+ سند استلام</button>` : ""}
      </div>
    </div>
    <div class="status-strip receipt-tabs" id="receipts-tabs">
      <button class="status-chip" type="button" data-receipt-tab="pending">أذون بانتظار الاستلام <b data-tab-count="pending">(…)</b></button>
      <button class="status-chip" type="button" data-receipt-tab="saved">السندات المحفوظة <b data-tab-count="saved">(…)</b></button>
    </div>
    <div class="list-panel">
      <div class="list-toolbar">
        <label class="list-search">${searchSvg}<input id="receipts-search" type="search" value="${esc(initialStates[tab].q)}" placeholder="رقم الإذن/السند، المحاسب، المستلم..." autocomplete="off"></label>
        <button class="btn btn-ghost filter-btn" id="receipts-filter-btn" type="button">${filterSvg}<span>فلاتر</span><span class="filter-count" id="receipts-filter-count" hidden></span></button>
        <button class="btn btn-ghost" type="button" id="receipts-print">🖨️ طباعة</button>
        <button class="btn btn-ghost" type="button" id="receipts-export">CSV</button>
      </div>
      <div class="active-filters" id="receipts-active-filters"></div>
      <div class="status-strip summary-strip" id="receipts-summary"></div>
      <div class="trips-table-wrap" id="receipts-table"></div>
      <div class="list-foot" id="receipts-foot"></div>
    </div>
  </div>`;

  const rootEl = outlet.querySelector("#receipts-page");
  receiptsUI = {
    root: rootEl,
    tab,
    states: initialStates,
    page: { pending: 1, saved: 1 },
    pageSize: 25,
    counts: { pending: 0, saved: 0 },
    items: [],
    total: 0,
    summary: {},
    seq: 0,
    highlight: requestedOrderNo || "",
    tabsEl: rootEl.querySelector("#receipts-tabs"),
    filtersEl: rootEl.querySelector("#receipts-active-filters"),
    summaryEl: rootEl.querySelector("#receipts-summary"),
    tableEl: rootEl.querySelector("#receipts-table"),
    footEl: rootEl.querySelector("#receipts-foot"),
  };

  rootEl.querySelector("#receipts-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-receipt-tab]");
    if (!button || !receiptsUI) return;
    const next = button.dataset.receiptTab;
    if (next === receiptsUI.tab) return;
    receiptsUI.tab = next;
    receiptsUI.highlight = "";
    loadReceipts();
  });

  let searchTimer = null;
  rootEl.querySelector("#receipts-search")?.addEventListener("input", (event) => {
    if (!receiptsUI) return;
    const value = String(event.target.value || "").trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (!receiptsUI) return;
      receiptsUI.states[receiptsUI.tab].q = value;
      receiptsUI.page[receiptsUI.tab] = 1;
      receiptsUI.highlight = "";
      loadReceipts();
    }, 280);
  });

  rootEl.querySelector("#receipts-filter-btn")?.addEventListener("click", openReceiptFilters);
  rootEl.querySelector("#receipts-print")?.addEventListener("click", printReceiptsTab);
  rootEl.querySelector("#receipts-export")?.addEventListener("click", exportReceiptsTab);
  rootEl.querySelector("#receipts-new")?.addEventListener("click", () => openReceiptForm({
    onCreated: async (receipt) => {
      if (!receiptsUI) return;
      receiptsUI.tab = "saved";
      receiptsUI.page.saved = 1;
      receiptsUI.states.saved = emptyTabState();
      receiptsUI.highlight = String(receipt?.receipt_no || "");
      await loadReceipts();
    },
  }));

  rootEl.addEventListener("click", async (event) => {
    if (!receiptsUI) return;
    const clearAll = event.target.closest("[data-clear-all]");
    if (clearAll) {
      clearReceiptFilters();
      return;
    }
    const clearOne = event.target.closest("[data-clear-filter]");
    if (clearOne) {
      const key = clearOne.dataset.clearFilter;
      const s = receiptsUI.states[receiptsUI.tab];
      if (key === "statuses") s.statuses = [];
      else if (key === "q") {
        s.q = "";
        const search = rootEl.querySelector("#receipts-search");
        if (search) search.value = "";
      } else if (key in s) s[key] = "";
      receiptsUI.page[receiptsUI.tab] = 1;
      receiptsUI.highlight = "";
      loadReceipts();
      return;
    }
    const pageButton = event.target.closest("[data-receipt-page]");
    if (pageButton) {
      if (pageButton.disabled) return;
      receiptsUI.page[receiptsUI.tab] = Math.max(1, Number(pageButton.dataset.receiptPage || 1));
      receiptsUI.highlight = "";
      loadReceipts();
      return;
    }
    if (event.target.closest("[data-receipt-retry]")) {
      loadReceipts();
      return;
    }
    const receive = event.target.closest("[data-receive-order]");
    if (receive) {
      const orderNo = receive.dataset.receiveOrder;
      openReceiptForm({
        orderNo,
        onCreated: async (receipt) => {
          if (!receiptsUI) return;
          receiptsUI.tab = "saved";
          receiptsUI.page.saved = 1;
          receiptsUI.states.saved = emptyTabState();
          receiptsUI.highlight = String(receipt?.receipt_no || "");
          await loadReceipts();
        },
      });
      return;
    }
    const itemForSaved = (button, attr) => receiptsUI.items.find((entry) => String(entry.receipt_no) === String(button.dataset[attr]));
    const viewBtn = event.target.closest("[data-receipt-view]");
    if (viewBtn) {
      const receipt = itemForSaved(viewBtn, "receiptView");
      if (receipt) await showReceiptDetails(receipt);
      return;
    }
    const printBtn = event.target.closest("[data-receipt-print]");
    if (printBtn) {
      openPrint("receipt", printBtn.dataset.receiptPrint);
      return;
    }
    const waBtn = event.target.closest("[data-receipt-wa]");
    if (waBtn) {
      const receiptNo = waBtn.dataset.receiptWa;
      openWhatsApp({ type: "receipt", ref: receiptNo, title: `إرسال واتساب — السند ${receiptNo}` });
      return;
    }
    const deleteBtn = event.target.closest("[data-receipt-delete]");
    if (deleteBtn) {
      const receipt = itemForSaved(deleteBtn, "receiptDelete");
      if (receipt) await deleteReceipt({ reload: loadReceipts }, receipt);
    }
  });

  await loadReceipts();
  if (requestedOrderNo) {
    // The notification link only opens/highlights the pending tab; it never opens the receive modal.
    try {
      history.replaceState(null, "", "#/receipts?tab=pending");
    } catch {}
  }
}
