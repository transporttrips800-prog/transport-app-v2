import { api } from "../../core/api.js";
import { badge, date, esc, money, number, statusClass, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { actionMenu } from "../../core/actions.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import {
  confirmDialog,
  debounce,
  field,
  formToObject,
  loadingBlock,
  openModal,
  setBusy,
  toast,
} from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js?v=20261224a";

/* --------------------------------------------------------------------------
   Constants and state
   -------------------------------------------------------------------------- */
const PAGE_SIZES = [25, 50, 100];
const DEFAULT_FILTERS = {
  q: "",
  status: "",
  supply_status: "",
  incentive_status: "",
  driver_id: "",
  truck_id: "",
  customer_id: "",
  from: "",
  to: "",
  sort: "desc",
};
const FILTER_LABELS = {
  q: "بحث",
  status: "الاعتماد",
  supply_status: "التوريد",
  incentive_status: "الحافز",
  driver_id: "السائق",
  truck_id: "الشاحنة",
  customer_id: "العميل",
  from: "من تاريخ",
  to: "إلى تاريخ",
};
const STATUS_TABS = [
  { value: "", label: "الكل" },
  { value: "بانتظار الاعتماد", label: "بانتظار الاعتماد" },
  { value: "معتمد", label: "معتمد" },
  { value: "ملغي", label: "ملغي" },
];
const COLUMN_STORAGE = "transport-trips-hidden-columns";
const PAGE_SIZE_STORAGE = "transport-trips-page-size";
const SORT_STORAGE = "transport-trips-sort";
const SETTLEMENT_LABELS = {
  internal_expense: "مصروف داخلي على الشركة",
  customer_expense: "مصروف محمّل على العميل",
  discount: "خصم / مسامحة",
};

const ICONS = {
  search: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>`,
  filter: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`,
  columns: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M9.5 5v14M14.5 5v14"/></svg>`,
  plus: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  print: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8V4h10v4"/><path d="M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/></svg>`,
  download: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10"/><path d="m8 10 4 4 4-4"/><path d="M5 19h14"/></svg>`,
  close: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>`,
  chevron: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
};

const ALL_COLUMNS = [
  { key: "select", label: "", always: true, className: "select-cell" },
  { key: "trip_no", label: "رقم الرحلة", always: true, width: "92px" },
  { key: "date", label: "التاريخ", className: "hide-md num", width: "96px" },
  { key: "route", label: "المسار والسائق", always: true },
  { key: "customer", label: "العميل", className: "hide-lg", width: "140px" },
  { key: "category", label: "التصنيف", className: "hide-lg", width: "92px" },
  { key: "amount", label: "المبلغ", always: true, className: "amount-cell", width: "108px" },
  { key: "net", label: "الصافي", className: "hide-md net-cell", width: "100px" },
  { key: "commission", label: "عمولة المكتب", className: "hide-lg", width: "110px" },
  { key: "incentive", label: "الحافز", className: "hide-lg incentive-cell", width: "92px" },
  { key: "status", label: "الحالة", always: true, className: "status-col", width: "136px" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

let filters = { ...DEFAULT_FILTERS };
let page = 1;
let pageSize = readPageSize();
let currentItems = [];
let total = 0;
let counts = {};
let selectedIds = new Set();
let expanded = new Set();
let hiddenColumns = readHiddenColumns();
const detailCache = new Map();
let loadSeq = 0;

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */
function readHiddenColumns() {
  try {
    const raw = JSON.parse(localStorage.getItem(COLUMN_STORAGE) || "[]");
    const allowed = new Set(ALL_COLUMNS.filter((column) => !column.always).map((column) => column.key));
    return new Set((Array.isArray(raw) ? raw : []).filter((key) => allowed.has(key)));
  } catch {
    return new Set();
  }
}

function persistHiddenColumns() {
  try {
    localStorage.setItem(COLUMN_STORAGE, JSON.stringify([...hiddenColumns]));
  } catch {}
}

function readPageSize() {
  try {
    const value = Number(localStorage.getItem(PAGE_SIZE_STORAGE) || 25);
    return PAGE_SIZES.includes(value) ? value : 25;
  } catch {
    return 25;
  }
}

function readSort() {
  try {
    return localStorage.getItem(SORT_STORAGE) === "asc" ? "asc" : "desc";
  } catch {
    return "desc";
  }
}

function persistSort() {
  try {
    localStorage.setItem(SORT_STORAGE, filters.sort === "asc" ? "asc" : "desc");
  } catch {}
}

function visibleColumns() {
  return ALL_COLUMNS.filter((column) => column.always || !hiddenColumns.has(column.key));
}

function selectOptions(items, valueKey, labelKey, selected = "", placeholder = "الكل") {
  return [
    `<option value="">${esc(placeholder)}</option>`,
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
    ...items.map((trip) => [
      trip.trip_no, trip.date, trip.driver_name, trip.truck_plate, trip.from_place, trip.to_place,
      trip.customer_name, trip.client_type, trip.amount, trip.expenses, trip.net_amount,
      trip.supply_amount, trip.incentive_value, trip.approval_status, trip.supply_status,
      trip.incentive_status, trip.order_no, trip.receipt_no,
    ]),
  ];
  downloadCsv(`trips-${suffix}-${today()}.csv`, rows);
}

async function exportCurrent() {
  let items = currentItems;
  if (total > currentItems.length) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    params.set("limit", "500");
    const data = await api.get(`/api/trips?${params.toString()}`);
    items = data.items || currentItems;
    if (Number(data.total || 0) > items.length) {
      toast(`تم تصدير أول ${number(items.length)} رحلة من أصل ${number(data.total)}.`, "warning", 5000);
    }
  }
  exportTrips(items, "filtered");
}

function refName(list, id) {
  const item = (list || []).find((row) => String(row.id) === String(id));
  return item?.name || item?.plate || String(id || "");
}

function activeFilterEntries() {
  const output = [];
  if (filters.q) output.push({ key: "q", label: "بحث", value: filters.q });
  if (filters.status) output.push({ key: "status", label: FILTER_LABELS.status, value: filters.status });
  if (filters.supply_status) output.push({ key: "supply_status", label: FILTER_LABELS.supply_status, value: filters.supply_status });
  if (filters.incentive_status) output.push({ key: "incentive_status", label: FILTER_LABELS.incentive_status, value: filters.incentive_status });
  if (filters.driver_id) output.push({ key: "driver_id", label: FILTER_LABELS.driver_id, value: refName(state.refs?.drivers, filters.driver_id) });
  if (filters.truck_id) output.push({ key: "truck_id", label: FILTER_LABELS.truck_id, value: refName(state.refs?.trucks, filters.truck_id) });
  if (filters.customer_id) output.push({ key: "customer_id", label: FILTER_LABELS.customer_id, value: refName(state.refs?.customers, filters.customer_id) });
  if (filters.from) output.push({ key: "from", label: FILTER_LABELS.from, value: filters.from });
  if (filters.to) output.push({ key: "to", label: FILTER_LABELS.to, value: filters.to });
  return output;
}

function updateActiveFilters() {
  const box = document.getElementById("active-filters");
  const badgeEl = document.getElementById("filter-count");
  if (!box) return;
  const entries = activeFilterEntries();
  if (badgeEl) {
    badgeEl.hidden = entries.length === 0;
    badgeEl.textContent = String(entries.length);
  }
  box.innerHTML = entries.map((entry) => `<span class="filter-chip">
      <span>${esc(entry.label)}</span><b>${esc(entry.value)}</b>
      <button type="button" data-clear-filter="${esc(entry.key)}" aria-label="إزالة ${esc(entry.label)}">×</button>
    </span>`).join("") + (entries.length > 1 ? `<button type="button" class="clear-all-filters" data-clear-all>مسح الكل</button>` : "");
}

function statusTabsHtml() {
  const hasCounts = counts[""] !== undefined;
  return STATUS_TABS.map((tab) => {
    const active = String(filters.status || "") === tab.value;
    const count = hasCounts
      ? (counts[tab.value] ?? 0)
      : (tab.value === "" && total ? total : undefined);
    return `<button type="button" class="status-chip ${active ? "active" : ""}" data-status="${esc(tab.value)}">
      ${esc(tab.label)}${count !== undefined ? `<b>${number(count)}</b>` : ""}
    </button>`;
  }).join("");
}

function renderStatusTabs() {
  const box = document.getElementById("trip-status-tabs");
  if (box) box.innerHTML = statusTabsHtml();
}

function updateSelectionBar() {
  const bar = document.getElementById("trip-selection");
  const count = document.getElementById("trips-selected-count");
  if (count) count.textContent = String(selectedIds.size);
  if (bar) bar.hidden = selectedIds.size === 0;
}

function tableSkeleton() {
  return `<div class="table-skeleton" aria-hidden="true">
    ${Array.from({ length: 6 }).map(() => `<div class="skeleton-row">${Array.from({ length: 8 }).map(() => "<span></span>").join("")}</div>`).join("")}
  </div>`;
}

/* --------------------------------------------------------------------------
   Loading the list and building the table
   -------------------------------------------------------------------------- */
async function loadTrips() {
  const box = document.getElementById("trips-table");
  if (!box) return;
  const seq = ++loadSeq;
  expanded = new Set();
  box.innerHTML = tableSkeleton();

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  params.set("limit", String(pageSize));
  params.set("offset", String((page - 1) * pageSize));

  try {
    const data = await api.get(`/api/trips?${params.toString()}`);
    if (seq !== loadSeq) return;
    currentItems = data.items || [];
    total = Number(data.total || 0);
    counts = data.counts || {};
    const maxPage = Math.max(1, Math.ceil(total / pageSize));
    if (page > maxPage) {
      page = maxPage;
      return loadTrips();
    }
    selectedIds = new Set([...selectedIds].filter((id) => currentItems.some((trip) => Number(trip.id) === Number(id))));
    renderStatusTabs();
    renderTable();
    renderFooter();
    updateSelectionBar();
    updateActiveFilters();
  } catch (error) {
    if (seq !== loadSeq) return;
    box.innerHTML = `<div class="alert error" style="margin:14px">تعذر تحميل الرحلات: ${esc(error.message)}</div>`;
  }
}

function renderTable() {
  const box = document.getElementById("trips-table");
  if (!box) return;
  const columns = visibleColumns();

  if (!currentItems.length) {
    box.innerHTML = `<div class="empty-list">
      <div class="empty-icon" aria-hidden="true">🚚</div>
      <strong>لا توجد رحلات مطابقة</strong>
      <p>جرّب تغيير الفلاتر أو ابحث برقم رحلة آخر، أو أضف رحلة جديدة.</p>
      <button class="btn btn-soft" type="button" data-clear-all>مسح كل الفلاتر</button>
    </div>`;
    return;
  }

  const head = columns.map((column) => {
    const attrs = [
      column.className ? `class="${esc(column.className)}"` : "",
      column.width ? `style="width:${column.width}"` : "",
    ].filter(Boolean).join(" ");
    const content = column.key === "select"
      ? `<input id="select-all-trips" type="checkbox" aria-label="تحديد كل الرحلات في الصفحة" ${selectedIds.size && selectedIds.size === currentItems.length ? "checked" : ""}>`
      : esc(column.label);
    return `<th ${attrs}>${content}</th>`;
  }).join("");

  const rows = currentItems.map((trip) => {
    const canEdit = hasPerm("tripEdit") && trip.trip_status !== "ملغاة";
    const canApprove = hasPerm("tripApprove") && trip.approval_status !== "معتمد" && trip.trip_status !== "ملغاة";
    const canUnapprove = hasPerm("tripApprove") && trip.approval_status === "معتمد" && !trip.order_no && !trip.receipt_no && !trip.voucher_no;
    const canCancel = hasPerm("tripCancel") && trip.trip_status !== "ملغاة";
    const canDelete = hasPerm("tripDelete") && !trip.order_no && !trip.receipt_no && !trip.voucher_no;
    const isClosed = String(trip.close_status || "") === "مقفلة";
    const hasSettlement = Boolean(trip.settlement_type);
    const canClose = hasPerm("tripClose") && trip.trip_status !== "ملغاة"
      && trip.approval_status === "معتمد" && !isClosed
      && Number(trip.remaining_supply || 0) > 0.009;
    const canReopen = hasPerm("tripReopen") && isClosed && hasSettlement;
    const menuItems = [
      { label: "عرض التفاصيل", action: "view", id: trip.id, icon: "👁️" },
      canEdit ? { label: "تعديل الرحلة", action: "edit", id: trip.id, icon: "✏️" } : null,
      hasPerm("commissionEdit") && trip.approval_status === "معتمد" ? { label: "عمولة المكتب", action: "commission", id: trip.id, icon: "💼" } : null,
      canClose ? { label: "تسوية / إقفال الرحلة", action: "settle", id: trip.id, icon: "🔒" } : null,
      canReopen ? { label: "إعادة فتح الرحلة", action: "reopen", id: trip.id, icon: "🔓" } : null,
      canApprove ? { label: "اعتماد الرحلة", action: "approve", id: trip.id, icon: "✓" } : null,
      canUnapprove ? { label: "إلغاء الاعتماد", action: "unapprove", id: trip.id, icon: "↺" } : null,
      canCancel ? { label: "إلغاء الرحلة", action: "cancel", id: trip.id, icon: "⊘" } : null,
      canDelete ? { label: "حذف الرحلة", action: "delete", id: trip.id, icon: "🗑️", danger: true } : null,
    ];
    const cells = columns.map((column) => {
      const className = column.className || "";
      switch (column.key) {
        case "expand":
          return `<td class="${esc(className)}"><button class="expand-btn" type="button" data-action="toggle" data-id="${trip.id}" aria-expanded="${expanded.has(Number(trip.id))}" aria-label="توسيع تفاصيل الرحلة ${esc(trip.trip_no)}">${ICONS.chevron}</button></td>`;
        case "select":
          return `<td class="${esc(className)}"><input class="trip-select" type="checkbox" value="${trip.id}" aria-label="تحديد الرحلة ${esc(trip.trip_no)}" ${selectedIds.has(Number(trip.id)) ? "checked" : ""}></td>`;
        case "trip_no":
          return `<td class="trip-no">${esc(trip.trip_no)}
            <span class="mobile-only status-dot ${statusClass(trip.approval_status)}" title="${esc(trip.approval_status)}"></span>
            <small class="mobile-only mobile-date">${date(trip.date)}</small></td>`;
        case "date":
          return `<td class="${esc(className)}">${date(trip.date)}</td>`;
        case "route":
          return `<td><div class="route">
            <strong>${esc(trip.from_place)} ← ${esc(trip.to_place)}</strong>
            <small>${esc(trip.driver_name || "—")} · ${esc(trip.truck_plate || "—")}</small>
          </div></td>`;
        case "customer":
          return `<td class="${esc(className)}"><div class="customer-cell">
            <strong>${esc(trip.customer_name || "—")}</strong>
            <small>${esc(trip.client_type || "بدون تصنيف")}</small>
          </div></td>`;
        case "amount":
          return `<td class="${esc(className)}">${money(trip.amount)}</td>`;
        case "category":
          return `<td class="${esc(className)}">${esc(trip.trip_category || "—")}</td>`;
        case "commission":
          return `<td class="${esc(className)}">${money(trip.commission_amount)}${trip.agent_name ? `<small class="muted">${esc(trip.agent_name)}</small>` : ""}</td>`;
        case "net":
          return `<td class="${esc(className)}">${money(trip.net_amount)}</td>`;
        case "incentive":
          return `<td class="${esc(className)}">${money(trip.incentive_value)}</td>`;
        case "status":
          return `<td class="${esc(className)}"><div class="pill-row">${badge(trip.approval_status)}${badge(trip.supply_status)}${trip.close_status ? badge(trip.close_status) : ""}</div></td>`;
        case "actions":
          return `<td class="${esc(className)}">${actionMenu(menuItems, { label: `إجراءات الرحلة ${trip.trip_no}` })}</td>`;
        default:
          return `<td></td>`;
      }
    }).join("");

    return `<tr class="trip-main-row" data-row-id="${trip.id}">${cells}</tr>`;
  }).join("");

  box.innerHTML = `<table class="trips-table">
    <thead><tr>${head}</tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function pageButtons(current, pages) {
  if (pages <= 1) return "";
  const items = [];
  const add = (value) => items.push(`<button type="button" data-page="${value}" class="${value === current ? "active" : ""}" aria-label="صفحة ${value}">${number(value)}</button>`);
  if (pages <= 7) {
    for (let i = 1; i <= pages; i += 1) add(i);
  } else {
    add(1);
    if (current > 4) items.push(`<span class="pager-ellipsis">…</span>`);
    const start = Math.max(2, current - 1);
    const end = Math.min(pages - 1, current + 1);
    for (let i = start; i <= end; i += 1) add(i);
    if (current < pages - 3) items.push(`<span class="pager-ellipsis">…</span>`);
    add(pages);
  }
  return `<button type="button" data-page="${current - 1}" ${current <= 1 ? "disabled" : ""} aria-label="السابق">‹</button>
    ${items.join("")}
    <button type="button" data-page="${current + 1}" ${current >= pages ? "disabled" : ""} aria-label="التالي">›</button>`;
}

function renderFooter() {
  const foot = document.getElementById("trips-foot");
  if (!foot) return;
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(page * pageSize, total);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  foot.innerHTML = `<p class="list-count">عرض <b>${number(start)}–${number(end)}</b> من <b>${number(total)}</b> رحلة</p>
    <div class="pager">${pageButtons(page, pages)}</div>`;
}

/* --------------------------------------------------------------------------
   Row details: expanded inline, never inside a modal box
   -------------------------------------------------------------------------- */
function detailKv(label, value) {
  return `<div class="detail-kv"><span>${esc(label)}</span><strong>${value}</strong></div>`;
}

function detailHtml(data) {
  const trip = data.trip || {};
  const supply = data.supply || {};
  const orders = supply.orders || (supply.order ? [supply.order] : []);
  const receipts = supply.receipts || [];
  const expenses = data.expenses || [];
  const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const snapshot = trip.approval_snapshot_data || {};
  const diffs = data.incentive_diffs || [];
  const damages = data.damages || [];
  const settlements = data.settlements || [];
  const activeSettlement = trip.settlement || settlements.find((row) => Number(row.active) === 1) || null;
  const settlementType = activeSettlement?.settlement_type || trip.settlement_type || "";
  const isClosed = String(trip.close_status || "") === "مقفلة";
  const canCloseDetail = hasPerm("tripClose") && trip.trip_status !== "ملغاة"
    && trip.approval_status === "معتمد" && !isClosed
    && Number(supply.remaining ?? trip.remaining_supply ?? 0) > 0.009;
  const canReopenDetail = hasPerm("tripReopen") && isClosed && Boolean(settlementType);

  const orderRows = orders.length
    ? orders.map((order) => `<div class="mini-row">
        <span>#${esc(order.order_no)} · ${date(order.order_date)} · ${esc(order.accountant || "—")}</span>
        <b>${money(order.allocated_amount)}</b>
      </div>`).join("")
    : `<div class="detail-empty">لم يُنشأ إذن توريد لهذه الرحلة بعد.</div>`;

  const receiptRows = receipts.length
    ? receipts.map((receipt) => `<div class="mini-row">
        <span>#${esc(receipt.receipt_no)} · ${date(receipt.date)} · ${esc(receipt.payment_method || "—")}</span>
        <b>${money(receipt.received_amount)}</b>
      </div>`).join("")
    : `<div class="detail-empty">لا توجد سندات استلام مرتبطة.</div>`;

  const expenseRows = expenses.length
    ? expenses.map((expense) => `<div class="mini-row">
        <span>${esc(expense.category || "مصروف")}${expense.notes ? ` · ${esc(expense.notes)}` : ""}</span>
        <b>${money(expense.amount)}</b>
      </div>`).join("")
    : `<div class="detail-empty">لا توجد مصروفات مسجلة.</div>`;

  const diffRows = diffs.length
    ? diffs.map((diff) => `<div class="mini-row">
        <span>${esc(diff.diff_type || "فرق حافز")} · ${esc(diff.status || "")}</span>
        <b>${money(diff.amount)}</b>
      </div>`).join("")
    : `<div class="detail-empty">لا توجد فروق حوافز أو عمولات.</div>`;

  const damageRows = damages.length
    ? damages.map((damage) => `<div class="mini-row">
        <span>${esc(damage.claim_no)} · ${esc(damage.status)}</span>
        <b>${money(damage.driver_share)}</b>
      </div>`).join("")
    : `<div class="detail-empty">لا توجد تلفيات مرتبطة.</div>`;

  return `<div class="trip-detail-head">
      <div>
        <span class="detail-kicker">تفاصيل الرحلة</span>
        <h4>#${esc(trip.trip_no)} · ${esc(trip.from_place || "")} ← ${esc(trip.to_place || "")}</h4>
      </div>
      <div class="trip-detail-actions">
        <button class="btn btn-ghost" type="button" data-detail-print>${ICONS.print} طباعة</button>
        <button class="btn btn-ghost" type="button" data-detail-wa>واتساب</button>
        ${hasPerm("tripEdit") && trip.trip_status !== "ملغاة" ? `<button class="btn btn-soft" type="button" data-detail-edit>تعديل</button>` : ""}
        ${hasPerm("commissionEdit") && trip.approval_status === "معتمد" ? `<button class="btn btn-ghost" type="button" data-detail-commission>عمولة المكتب</button>` : ""}
        ${canCloseDetail ? `<button class="btn btn-soft" type="button" data-detail-settle>تسوية / إقفال</button>` : ""}
        ${canReopenDetail ? `<button class="btn btn-ghost" type="button" data-detail-reopen>إعادة فتح</button>` : ""}
        ${hasPerm("tripApprove") && trip.approval_status !== "معتمد" && trip.trip_status !== "ملغاة" ? `<button class="btn btn-success" type="button" data-detail-approve>اعتماد</button>` : ""}
        ${hasPerm("tripApprove") && trip.approval_status === "معتمد" && !trip.order_no && !trip.receipt_no && !trip.voucher_no ? `<button class="btn btn-ghost" type="button" data-detail-unapprove>إلغاء الاعتماد</button>` : ""}
        ${hasPerm("tripCancel") && trip.trip_status !== "ملغاة" ? `<button class="btn btn-ghost" type="button" data-detail-cancel>إلغاء الرحلة</button>` : ""}
        ${hasPerm("tripDelete") && !trip.order_no && !trip.receipt_no && !trip.voucher_no ? `<button class="btn btn-ghost" type="button" data-detail-delete>حذف</button>` : ""}
        <button class="btn btn-ghost" type="button" data-detail-close>إغلاق</button>
      </div>
    </div>
    <div class="detail-kv-grid">
      ${detailKv("التاريخ", date(trip.date))}
      ${detailKv("السائق", esc(trip.driver_name || "—"))}
      ${detailKv("الشاحنة", esc(trip.truck_plate || "—"))}
      ${detailKv("العميل", esc(trip.customer_name || "—"))}
      ${detailKv("نوع العميل", esc(trip.client_type || "—"))}
      ${detailKv("تصنيف الرحلة", esc(trip.trip_category || "—"))}
      ${detailKv("عمولة المكتب", `<span class="num">${money(trip.commission_amount)}</span>`)}
      ${detailKv("المكتب / الوسيط", esc(trip.agent_name || "—"))}
      ${detailKv("مبلغ الرحلة", `<span class="num">${money(trip.amount)}</span>`)}
      ${detailKv("المصروفات", `<span class="num">${money(trip.expenses)}</span>`)}
      ${detailKv("الصافي", `<span class="num">${money(trip.net_amount)}</span>`)}
      ${detailKv("الحافز", `<span class="num">${money(trip.incentive_value)}</span>`)}
      ${detailKv("نسبة الحافز", `${number(trip.incentive_rate)}%`)}
      ${detailKv("أساس الحافز", `<span class="num">${money(snapshot.driver?.base)}</span>`)}
      ${detailKv("أماكن بانتظار الاعتماد", trip.places_pending ? "نعم" : "لا")}
      ${detailKv("حافز المشرف", `<span class="num">${money(trip.supervisor_incentive)}</span>`)}
      ${detailKv("حافز المدير", `<span class="num">${money(trip.manager_incentive)}</span>`)}
      ${detailKv("حالة الاعتماد", badge(trip.approval_status))}
      ${detailKv("حالة التوريد", badge(trip.supply_status))}
      ${detailKv("حالة الحافز", badge(trip.incentive_status))}
      ${detailKv("حالة الإقفال", trip.close_status ? badge(trip.close_status) : "—")}
      ${activeSettlement ? detailKv("تسوية الرحلة", `${esc(SETTLEMENT_LABELS[settlementType] || settlementType)} · ${money(activeSettlement.amount)}`) : ""}
      ${detailKv("إذن التوريد", `<span class="num">${esc(trip.order_no || "—")}</span>`)}
      ${detailKv("سند الاستلام", `<span class="num">${esc(trip.receipt_no || "—")}</span>`)}
      ${detailKv("سند الحافز", `<span class="num">${esc(trip.voucher_no || "—")}</span>`)}
      ${detailKv("اعتمد بواسطة", esc(trip.approved_by || "—"))}
    </div>
    <div class="detail-cols">
      <section class="detail-block">
        <h5>التوريد</h5>
        <div class="detail-metrics">
          <div class="metric"><span>المطلوب</span><strong>${money(supply.target ?? trip.supply_amount)}</strong></div>
          <div class="metric"><span>المستلم</span><strong>${money(supply.received)}</strong></div>
          <div class="metric"><span>المتبقي</span><strong>${money(supply.remaining)}</strong></div>
        </div>
        <div class="mini-list">${orderRows}</div>
        ${receipts.length ? `<h5 style="margin-top:12px">سندات الاستلام</h5><div class="mini-list">${receiptRows}</div>` : ""}
        ${activeSettlement ? `<div class="settlement-summary">
          <strong>تسوية معتمدة: ${esc(SETTLEMENT_LABELS[settlementType] || settlementType)}</strong>
          <span>المبلغ: ${money(activeSettlement.amount)} · بواسطة: ${esc(activeSettlement.closed_by || "—")}</span>
          ${activeSettlement.reason ? `<span>السبب: ${esc(activeSettlement.reason)}</span>` : ""}
          ${activeSettlement.category ? `<span>التصنيف: ${esc(activeSettlement.category)}</span>` : ""}
        </div>` : ""}
      </section>
      <section class="detail-block">
        <h5>الحوافز</h5>
        <div class="detail-metrics">
          <div class="metric"><span>حافز الرحلة</span><strong>${money(trip.incentive_value)}</strong></div>
          <div class="metric"><span>حافز المشرف</span><strong>${money(trip.supervisor_incentive)}</strong></div>
          <div class="metric"><span>حافز المدير</span><strong>${money(trip.manager_incentive)}</strong></div>
        </div>
        <div class="mini-list">
          <div class="mini-row"><span>سند الحافز</span><b>${esc(trip.voucher_no || "—")}</b></div>
          <div class="mini-row"><span>الحالة</span><b>${esc(trip.incentive_status || "—")}</b></div>
        </div>
        ${diffs.length ? `<h5 style="margin-top:12px">فروق الحوافز / العمولات</h5><div class="mini-list">${diffRows}</div>` : ""}
        ${damages.length ? `<h5 style="margin-top:12px">التلفيات المرتبطة</h5><div class="mini-list">${damageRows}</div>` : ""}
        ${trip.notes ? `<h5 style="margin-top:12px">ملاحظات</h5><div class="detail-empty">${esc(trip.notes)}</div>` : ""}
      </section>
      <section class="detail-block">
        <h5>المصروفات</h5>
        <div class="detail-metrics">
          <div class="metric"><span>العدد</span><strong>${number(expenses.length)}</strong></div>
          <div class="metric"><span>الإجمالي</span><strong>${money(expenseTotal)}</strong></div>
          <div class="metric"><span>الصافي</span><strong>${money(trip.net_amount)}</strong></div>
        </div>
        <div class="mini-list">${expenseRows}</div>
      </section>
    </div>`;
}

function bindDetailActions(row, trip) {
  row.querySelector("[data-detail-print]")?.addEventListener("click", () => openPrint("trip", trip.id));
  row.querySelector("[data-detail-wa]")?.addEventListener("click", () => {
    const driverPhone = state.refs?.drivers?.find((driver) => Number(driver.id) === Number(trip.driver_id))?.phone || "";
    openWhatsApp({ type: "trip", ref: trip.id, phone: driverPhone, title: `إرسال واتساب — الرحلة #${trip.trip_no}` });
  });
  row.querySelector("[data-detail-edit]")?.addEventListener("click", async () => {
    try {
      const data = await api.get(`/api/trips/${trip.id}`);
      openTripForm(data.trip);
    } catch (error) {
      toast(error.message, "error");
    }
  });
  row.querySelector("[data-detail-approve]")?.addEventListener("click", () => openApproval(trip.id));
  row.querySelector("[data-detail-commission]")?.addEventListener("click", () => openCommission(trip.id));
  row.querySelector("[data-detail-settle]")?.addEventListener("click", () => openSettleModal(trip.id));
  row.querySelector("[data-detail-reopen]")?.addEventListener("click", () => reopenTrip(trip.id));
  row.querySelector("[data-detail-unapprove]")?.addEventListener("click", () => unapproveTrip(trip.id));
  row.querySelector("[data-detail-cancel]")?.addEventListener("click", () => cancelTrip(trip.id));
  row.querySelector("[data-detail-delete]")?.addEventListener("click", () => deleteTrip(trip.id));
  row.querySelector("[data-detail-close]")?.addEventListener("click", () => {
    const main = document.querySelector(`.trip-main-row[data-row-id="${trip.id}"]`);
    row.hidden = true;
    expanded.delete(Number(trip.id));
    main?.classList.remove("expanded");
  });
}

async function toggleDetail(id, shouldScroll = false) {
  const numericId = Number(id);
  const row = document.querySelector(`.trip-main-row[data-row-id="${id}"]`);
  if (!row) return;
  const existing = document.querySelector(`.trip-detail-row[data-detail-for="${id}"]`);
  if (existing) {
    const willOpen = existing.hidden;
    existing.hidden = !willOpen;
    row.classList.toggle("expanded", willOpen);
    if (willOpen) {
      expanded.add(numericId);
      if (shouldScroll) existing.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      expanded.delete(numericId);
    }
    return;
  }

  const detailRow = document.createElement("tr");
  detailRow.className = "trip-detail-row";
  detailRow.dataset.detailFor = id;
  detailRow.innerHTML = `<td colspan="${visibleColumns().length}"><div class="trip-detail-panel"><div class="detail-loading"><span class="spinner"></span> جارٍ تحميل تفاصيل الرحلة...</div></div></td>`;
  row.after(detailRow);
  row.classList.add("expanded");
  expanded.add(numericId);
  if (shouldScroll) detailRow.scrollIntoView({ behavior: "smooth", block: "nearest" });

  try {
    const data = detailCache.get(numericId) || await api.get(`/api/trips/${id}`);
    detailCache.set(numericId, data);
    const panel = detailRow.querySelector(".trip-detail-panel");
    panel.innerHTML = detailHtml(data);
    bindDetailActions(detailRow, data.trip);
  } catch (error) {
    detailRow.querySelector(".trip-detail-panel").innerHTML = `<div class="alert error">تعذر تحميل التفاصيل: ${esc(error.message)}</div>`;
  }
}

/* --------------------------------------------------------------------------
   Filter drawer
   -------------------------------------------------------------------------- */
function filterDrawerHtml() {
  const statusRadios = ["", "بانتظار الاعتماد", "معتمد", "ملغي"].map((value) => `<label class="filter-radio">
      <input type="radio" name="status" value="${esc(value)}" ${String(filters.status || "") === value ? "checked" : ""}>
      <span>${esc(value || "الكل")}</span>
    </label>`).join("");

  return `<aside class="filter-drawer" role="dialog" aria-modal="true" aria-label="تصفية الرحلات">
    <div class="filter-head">
      <div><h3>تصفية الرحلات</h3><p>اختر الشروط ثم اضغط تطبيق.</p></div>
      <button class="icon-btn" type="button" data-filter-close aria-label="إغلاق">${ICONS.close}</button>
    </div>
    <form class="filter-body" id="trip-filter-form">
      <details class="filter-group" open>
        <summary>حالة الاعتماد ${ICONS.chevron}</summary>
        <div class="filter-group-body"><div class="filter-options">${statusRadios}</div></div>
      </details>
      <details class="filter-group" open>
        <summary>التوريد والحوافز ${ICONS.chevron}</summary>
        <div class="filter-group-body">
          <div class="filter-field">${field("حالة التوريد", `<select name="supply_status">${selectOptions(
            ["لم يتم التوريد", "بانتظار الاستلام", "توريد جزئي", "تم التوريد", "غير مطلوب", "ملغاة"].map((value) => ({ value, label: value })),
            "value", "label", filters.supply_status
          )}</select>`)}</div>
          <div class="filter-field">${field("حالة الحافز", `<select name="incentive_status">${selectOptions(
            ["بانتظار الاعتماد", "لم تصرف", "تم الصرف", "ملغاة"].map((value) => ({ value, label: value })),
            "value", "label", filters.incentive_status
          )}</select>`)}</div>
        </div>
      </details>
      <details class="filter-group" open>
        <summary>السائق والشاحنة ${ICONS.chevron}</summary>
        <div class="filter-group-body">
          <div class="filter-field">${field("السائق", `<select name="driver_id">${selectOptions(state.refs?.drivers, "id", "name", filters.driver_id)}</select>`)}</div>
          <div class="filter-field">${field("الشاحنة", `<select name="truck_id">${selectOptions(state.refs?.trucks, "id", "plate", filters.truck_id)}</select>`)}</div>
        </div>
      </details>
      <details class="filter-group">
        <summary>العميل ${ICONS.chevron}</summary>
        <div class="filter-group-body">
          <div class="filter-field">${field("العميل", `<select name="customer_id">${selectOptions(state.refs?.customers, "id", "name", filters.customer_id)}</select>`)}</div>
        </div>
      </details>
      <details class="filter-group" open>
        <summary>التاريخ ${ICONS.chevron}</summary>
        <div class="filter-group-body">
          <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(filters.from)}">`)}</div>
          <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(filters.to)}">`)}</div>
        </div>
      </details>
    </form>
    <div class="filter-foot">
      <button class="btn btn-ghost" type="button" data-filter-reset>إعادة تعيين</button>
      <button class="btn btn-primary" type="submit" form="trip-filter-form">تطبيق الفلاتر</button>
    </div>
  </aside>`;
}

function openFilters() {
  document.querySelector(".filter-backdrop")?.remove();
  const wrap = document.createElement("div");
  wrap.className = "filter-backdrop";
  wrap.innerHTML = filterDrawerHtml();
  document.body.appendChild(wrap);
  document.body.classList.add("drawer-open");
  // Force one layout pass, then open. This avoids a blank/hidden drawer in
  // background tabs where requestAnimationFrame can be throttled.
  void wrap.offsetHeight;
  wrap.classList.add("open");

  const close = () => {
    wrap.classList.remove("open");
    document.body.classList.remove("drawer-open");
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("hashchange", onHash);
    setTimeout(() => wrap.remove(), 220);
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  // Never leave the drawer covering another page if the route changes while it is open.
  const onHash = () => close();
  document.addEventListener("keydown", onKey);
  window.addEventListener("hashchange", onHash, { once: true });
  wrap.addEventListener("click", (event) => {
    if (event.target === wrap) close();
  });
  wrap.querySelector("[data-filter-close]")?.addEventListener("click", close);
  const form = wrap.querySelector("#trip-filter-form");
  wrap.querySelector("[data-filter-reset]")?.addEventListener("click", () => {
    form.querySelectorAll("input, select").forEach((input) => {
      if (input.type === "radio") input.checked = input.value === "";
      else input.value = "";
    });
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(form) };
    page = 1;
    selectedIds.clear();
    expanded.clear();
    close();
    updateActiveFilters();
    loadTrips();
  });
}

/* --------------------------------------------------------------------------
   Trip form and actions (kept intentionally as dialogs: they are forms, not details)
   -------------------------------------------------------------------------- */
function customerOptions(selected = "") {
  return [
    `<option value="">— اختر العميل —</option>`,
    ...(state.refs?.customers || []).map((customer) => {
      const value = String(customer.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(customer.name)}</option>`;
    }),
  ].join("");
}

function placeInputField(label, name, value, placeholder, side) {
  const listId = `place-list-${name}`;
  return `<div class="field place-field">
    <label>${esc(label)}</label>
    <div class="place-input-wrap">
      <input name="${name}" list="${listId}" required maxlength="200" value="${esc(value || "")}" placeholder="${esc(placeholder)}" autocomplete="off" data-place-input="${side}">
      <button class="btn btn-ghost btn-sm place-add" type="button" data-add-place="${side}" title="إضافة مدينة أو دولة جديدة">＋</button>
    </div>
    <datalist id="${listId}"></datalist>
  </div>`;
}

function bindPlaceFields(formEl) {
  const bindOne = (input) => {
    const list = formEl.querySelector(`#place-list-${input.name}`);
    if (!list) return;
    const lookup = debounce(async () => {
      const q = input.value.trim();
      if (!q) {
        list.innerHTML = "";
        return;
      }
      try {
        const data = await api.get(`/api/places/suggest?q=${encodeURIComponent(q)}&limit=12`);
        const rows = [...(data.domestic || []), ...(data.foreign || [])].slice(0, 16);
        list.innerHTML = rows.map((row) => {
          const kind = row.kind === "foreign" ? "دولة" : "مدينة";
          return `<option value="${esc(row.name)}" label="${kind}${row.near ? " — قريب" : ""}">${kind}</option>`;
        }).join("");
      } catch {
        // Suggestions are a convenience; typing stays possible without them.
      }
    }, 220);
    input.addEventListener("input", lookup);
  };
  formEl.querySelectorAll("[data-place-input]").forEach(bindOne);
  formEl.querySelectorAll("[data-add-place]").forEach((button) => {
    button.addEventListener("click", () => {
      const side = button.dataset.addPlace;
      const input = formEl.querySelector(`[data-place-input="${side}"]`);
      openPlaceDialog({
        name: input?.value.trim() || "",
        onSaved: (row) => {
          if (input) input.value = row.name;
          toast(`تمت إضافة ${row.name} إلى قاموس الأماكن.`, "success");
        },
      });
    });
  });
}

function openPlaceDialog({ name = "", onSaved } = {}) {
  const body = `<form id="place-form">
    <div class="field-row">
      ${field("الاسم", `<input name="name" required maxlength="200" value="${esc(name)}" placeholder="اسم المدينة أو الدولة">`)}
      ${field("النوع", `<select name="kind">
        <option value="domestic">مدينة محلية</option>
        <option value="foreign">دولة خارجية</option>
      </select>`)}
    </div>
    ${field("الدولة (للدول الخارجية)", `<input name="country" maxlength="100" placeholder="مثال: السعودية / الكويت">`)}
    <p class="hint">تُضاف المدن المحلية والدول الخارجية إلى قاموسين منفصلين، وتُعتمد تلقائيًا عند اعتماد الرحلة.</p>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "إضافة مكان جديد",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="place-form">إضافة</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#place-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الإضافة...");
    try {
      const payload = formToObject(formEl);
      const result = await api.post("/api/places", payload);
      onSaved?.(result.item);
      close();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

function openTripForm(trip = null) {
  const isEdit = Boolean(trip);
  const canApprove = hasPerm("tripApprove");
  const commissionLocked = isEdit && trip.approval_status === "معتمد" && !hasPerm("commissionEdit");
  const form = `<form id="trip-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required max="${today()}" value="${esc(trip?.date || today())}">`)}
      ${field("السائق", `<select name="driver_id" required>${selectOptions(state.refs?.drivers, "id", "name", trip?.driver_id, "اختر السائق")}</select>`)}
      ${field("الشاحنة", `<select name="truck_id" required>${selectOptions(state.refs?.trucks, "id", "plate", trip?.truck_id, "اختر الشاحنة")}</select>`)}
    </div>
    ${field("العميل", `<select name="customer_id" required>${customerOptions(trip?.customer_id)}</select>`)}
    <div class="field-row">
      ${placeInputField("من", "from_place", trip?.from_place, "موقع التحميل", "from")}
      ${placeInputField("إلى", "to_place", trip?.to_place, "موقع التسليم", "to")}
    </div>
    <div class="field-row-3">
      ${field("مبلغ الرحلة", `<input name="amount" type="number" min="0" step="0.01" required value="${esc(trip?.amount ?? "")}">`)}
      ${field("المصروفات", `<input name="expenses" type="number" min="0" step="0.01" value="${esc(trip?.expenses ?? 0)}">`)}
      ${field("عمولة المكتب", `<input name="commission_amount" type="number" min="0" step="0.01" value="${esc(trip?.commission_amount ?? 0)}" ${commissionLocked ? "disabled" : ""}>`)}
    </div>
    <div class="field-row">
      ${field("اسم المكتب / الوسيط", `<input name="agent_name" maxlength="200" value="${esc(trip?.agent_name || "")}" placeholder="اختياري">`)}
      ${isEdit ? field("نوع الحافز", `<select name="incentive_type">${incOptions(trip?.incentive_type)}</select>`) : `<div class="field"><label>ملاحظة</label><div class="hint" style="padding-top:8px">تُحتسب الحوافز والتصنيف تلقائيًا وتُراجع في خطوة الاعتماد.</div></div>`}
    </div>
    ${isEdit ? field("طريقة الدفع", `<select name="payment_method">
      ${["آجل", "نقدي", "تحويل", "شيك"].map((value) => `<option value="${value}" ${trip?.payment_method === value ? "selected" : ""}>${value}</option>`).join("")}
    </select>`) : ""}
    ${!isEdit ? `<div class="field">
      <label>الاعتماد</label>
      <div class="hint" style="padding-top:8px">${canApprove ? "تُحفظ الرحلة كمسودة بانتظار الاعتماد، ويمكنك اعتمادها مباشرة عند الحاجة." : "تُحفظ الرحلة بانتظار اعتماد المسؤول مع القيم الافتراضية المحسوبة."}</div>
      ${canApprove ? `<label class="check-line"><input type="checkbox" name="auto_approve" value="1"> اعتماد فوري دون مراجعة منفصلة</label>` : ""}
    </div>` : ""}
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000" placeholder="ملاحظات اختيارية">${esc(trip?.notes || "")}</textarea>`)}
  </form>`;
  const footer = `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
    <button class="btn btn-primary" type="submit" form="trip-form">${isEdit ? "حفظ التعديل" : "تسجيل الرحلة"}</button>`;
  const { wrap, body, close } = openModal({
    title: isEdit ? `تعديل الرحلة #${trip.trip_no}` : "رحلة جديدة",
    body: form,
    footer,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = body.querySelector("#trip-form");
  bindPlaceFields(formEl);
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(formEl);
      if (commissionLocked) delete payload.commission_amount;
      if (isEdit) {
        await api.patch(`/api/trips/${trip.id}`, payload);
        detailCache.delete(Number(trip.id));
        toast("تم حفظ تعديل الرحلة.", "success");
      } else {
        await api.post("/api/trips", payload);
        toast(payload.auto_approve ? "تم تسجيل الرحلة واعتمادها." : "تم تسجيل الرحلة بانتظار الاعتماد.", "success");
      }
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

async function openApproval(id) {
  let preview;
  try {
    preview = await api.get(`/api/trips/${id}/approval-preview`);
  } catch (error) {
    toast(error.message, "error");
    return;
  }
  const suggested = preview.suggested || {};
  const current = preview.trip || {};
  const summary = (data) => {
    const p = data.preview || {};
    const s = data.suggested || {};
    return `<div class="approval-summary-grid">
      <div class="metric"><span>التصنيف</span><strong>${esc(s.trip_category || p.trip_category || "—")}</strong></div>
      <div class="metric"><span>نوع العميل</span><strong>${esc(s.client_type || p.client_type || "—")}</strong></div>
      <div class="metric"><span>حافز السائق</span><strong>${money(s.incentive_value)}</strong></div>
      <div class="metric"><span>حافز المشرف</span><strong>${money(s.supervisor_incentive)}</strong></div>
      <div class="metric"><span>حافز المدير</span><strong>${money(s.manager_incentive)}</strong></div>
      <div class="metric"><span>الصافي</span><strong>${money(s.net_amount)}</strong></div>
    </div>
    ${s.places_pending ? `<div class="alert warning">المسار يحتوي مكانًا جديدًا غير معتمد مسبقًا، وسيُعتمد تلقائيًا عند الحفظ.</div>` : ""}`;
  };
  const body = `<form id="approval-form">
    <div class="approval-preview" id="approval-summary">${summary(preview)}</div>
    <div class="field-row-3">
      ${field("مبلغ الرحلة", `<input name="amount" type="number" min="0" step="0.01" required value="${esc(suggested.amount ?? current.amount ?? "")}">`)}
      ${field("المصروفات", `<input name="expenses" type="number" min="0" step="0.01" value="${esc(suggested.expenses ?? 0)}">`)}
      ${field("عمولة المكتب", `<input name="commission_amount" type="number" min="0" step="0.01" value="${esc(suggested.commission_amount ?? 0)}">`)}
    </div>
    <div class="field-row">
      ${field("اسم المكتب / الوسيط", `<input name="agent_name" maxlength="200" value="${esc(suggested.agent_name || "")}" placeholder="اختياري">`)}
      ${field("نوع الحافز", `<select name="incentive_type">${incOptions(suggested.incentive_type || current.incentive_type)}</select>`)}
    </div>
    ${field("ملاحظات الاعتماد", `<textarea name="approval_notes" maxlength="1000" placeholder="ملاحظة اختيارية تُسجل في سجل الاعتماد"></textarea>`)}
    <p class="hint">القيم أعلاه افتراضية محسوبة من المسار والعميل ونوع الحافز. عدّل ما يلزم ثم اعتمد.</p>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `مراجعة واعتماد الرحلة #${current.trip_no || id}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-success" type="submit" form="approval-form">اعتماد الرحلة</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#approval-form");
  const refresh = debounce(async () => {
    const payload = formToObject(formEl);
    const params = new URLSearchParams();
    for (const key of ["amount", "expenses", "commission_amount", "agent_name", "incentive_type"]) {
      if (payload[key] !== undefined) params.set(key, payload[key]);
    }
    try {
      const data = await api.get(`/api/trips/${id}/approval-preview?${params.toString()}`);
      const box = modalBody.querySelector("#approval-summary");
      if (box) box.innerHTML = summary(data);
    } catch {
      // Keep the previous summary if the preview request fails.
    }
  }, 300);
  formEl.querySelectorAll("input,select").forEach((input) => {
    input.addEventListener("input", refresh);
    input.addEventListener("change", refresh);
  });
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الاعتماد...");
    try {
      const payload = formToObject(formEl);
      await api.post(`/api/trips/${id}/approve`, payload);
      detailCache.delete(Number(id));
      toast("تم اعتماد الرحلة واحتساب الحوافز.", "success");
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

function openCommission(id) {
  const trip = (currentItems || []).find((item) => Number(item.id) === Number(id)) || {};
  const body = `<form id="commission-form">
    <div class="field-row">
      ${field("عمولة المكتب", `<input name="commission_amount" type="number" min="0" step="0.01" required value="${esc(trip.commission_amount ?? 0)}">`)}
      ${field("اسم المكتب / الوسيط", `<input name="agent_name" maxlength="200" value="${esc(trip.agent_name || "")}" placeholder="اختياري">`)}
    </div>
    <p class="hint">إذا كان الحافز قد صُرف بالفعل، فسيُسجل الفرق تلقائيًا كفرق حافز/تسوية دون تعديل السند المصروف.</p>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `عمولة المكتب — الرحلة #${trip.trip_no || id}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="commission-form">حفظ العمولة</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#commission-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      await api.post(`/api/trips/${id}/commission`, formToObject(formEl));
      detailCache.delete(Number(id));
      toast("تم حفظ عمولة المكتب.", "success");
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

async function unapproveTrip(id) {
  if (!(await confirmDialog({ title: "إلغاء اعتماد الرحلة", message: "سيُعاد احتساب الحوافز وتعود الرحلة إلى بانتظار الاعتماد. هل تريد المتابعة؟", confirmText: "إلغاء الاعتماد", danger: true }))) return;
  try {
    await api.post(`/api/trips/${id}/unapprove`, {});
    detailCache.delete(Number(id));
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
    detailCache.delete(Number(id));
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
      detailCache.delete(Number(id));
      toast("تم إلغاء الرحلة.", "success");
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

/* --------------------------------------------------------------------------
   Trip difference settlement / closure
   -------------------------------------------------------------------------- */
async function openSettleModal(id) {
  let trip = currentItems.find((item) => Number(item.id) === Number(id)) || null;
  if (!trip || trip.remaining_supply === undefined) {
    try {
      const data = await api.get(`/api/trips/${id}`);
      trip = { ...data.trip, remaining_supply: data.supply?.remaining ?? data.trip?.remaining_supply ?? 0 };
    } catch (error) {
      toast(error.message, "error");
      return;
    }
  }
  const remaining = Number(trip.remaining_supply || 0);
  if (remaining <= 0.009) {
    toast("لا يوجد متبقٍ على الرحلة يستوجب التسوية.", "warning");
    return;
  }
  const typeOptions = Object.entries(SETTLEMENT_LABELS)
    .map(([value, label]) => `<option value="${value}">${esc(label)}</option>`)
    .join("");
  const body = `<form id="settle-trip-form">
    <div class="settlement-preview">
      <div><span>إجمالي التوريد</span><strong>${money(trip.supply_amount)}</strong></div>
      <div><span>المستلم</span><strong>${money(trip.received_amount || Math.max(0, Number(trip.supply_amount || 0) - remaining))}</strong></div>
      <div><span>المتبقي للتسوية</span><strong class="text-danger">${money(remaining)}</strong></div>
    </div>
    <div class="field-row">
      ${field("نوع التسوية", `<select name="settlement_type" required>${typeOptions}</select>`)}
      ${field("مبلغ التسوية", `<input name="amount" type="number" min="0" step="0.01" required value="${remaining.toFixed(2)}">`)}
    </div>
    <p class="hint">يجب أن يغطي مبلغ التسوية كامل المتبقي (${money(remaining)})، ولن يُنشأ سند استلام وهمي ولن تتغير حوافز الرحلة.</p>
    <div class="field-row">
      ${field("تصنيف التسوية / المصروف (اختياري)", `<input name="category" maxlength="100" placeholder="مثال: فرق وزن، عجز توريد، خصم متفق عليه">`)}
      ${field("السبب / مرجع الاتفاق", `<input name="reason" maxlength="500" placeholder="سبب تسوية الفرق مع العميل أو الإدارة">`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000" placeholder="ملاحظات إضافية اختيارية"></textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `تسوية / إقفال الرحلة #${trip.trip_no || id}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="settle-trip-form">اعتماد التسوية وإقفال الرحلة</button>`,
  });
  wrap.querySelector("[data-close]")?.addEventListener("click", close);
  const formEl = modalBody.querySelector("#settle-trip-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formToObject(formEl);
    const amount = Number(payload.amount);
    if (!Number.isFinite(amount) || Math.abs(amount - remaining) > 0.009) {
      toast(`يجب أن يساوي مبلغ التسوية كامل المتبقي (${money(remaining)}).`, "warning");
      return;
    }
    const save = wrap.querySelector('button[type="submit"]');
    setBusy(save, true, "جارٍ اعتماد التسوية...");
    try {
      await api.post(`/api/trips/${id}/close`, payload);
      detailCache.delete(Number(id));
      toast("تمت تسوية فرق الرحلة وإقفالها دون إنشاء سند استلام.", "success");
      close();
      await loadTrips();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

async function reopenTrip(id) {
  const trip = currentItems.find((item) => Number(item.id) === Number(id)) || {};
  const label = SETTLEMENT_LABELS[trip.settlement_type] || "تسوية";
  const ok = await confirmDialog({
    title: "إعادة فتح الرحلة",
    message: `سيتم إلغاء تسوية الرحلة #${trip.trip_no || id} (${label}) وإرجاع المتبقي ${money(trip.settled_amount || 0)} إلى رصيد العميل، دون المساس بسندات الاستلام أو الحوافز. هل تريد المتابعة؟`,
    confirmText: "إعادة الفتح",
    danger: true,
  });
  if (!ok) return;
  try {
    await api.post(`/api/trips/${id}/reopen`, {});
    detailCache.delete(Number(id));
    toast("تمت إعادة فتح الرحلة وإلغاء التسوية.", "success");
    await loadTrips();
  } catch (error) {
    toast(error.message, "error");
  }
}

/* --------------------------------------------------------------------------
   Page render and event wiring
   -------------------------------------------------------------------------- */
function columnsPanelHtml() {
  return `<p class="columns-pop-title">الأعمدة الظاهرة</p>
    ${ALL_COLUMNS.filter((column) => !column.always).map((column) => `<label class="col-check">
      <input type="checkbox" data-col="${column.key}" ${hiddenColumns.has(column.key) ? "" : "checked"}>
      ${esc(column.label)}
    </label>`).join("")}
    <div class="columns-foot">
      <button class="btn btn-ghost btn-sm" type="button" data-columns-reset>استعادة</button>
      <button class="btn btn-primary btn-sm" type="button" data-columns-apply>تم</button>
    </div>`;
}

export async function renderTrips({ query } = {}) {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs().catch(() => null);

  filters.sort = readSort();
  if (query) {
    Object.keys(DEFAULT_FILTERS).forEach((key) => {
      if (query.get(key) !== null) filters[key] = query.get(key);
    });
    filters.sort = filters.sort === "asc" ? "asc" : "desc";
  }

  selectedIds.clear();
  expanded = new Set();
  detailCache.clear();
  page = 1;
  const canPrint = hasPerm("print") || hasPerm("tripView") || hasPerm("admin");

  outlet.innerHTML = `<section class="list-page trips-page">
    <div class="list-head">
      <div class="list-title">
        <h2>قائمة الرحلات</h2>
        <p>كل الرحلات المسجلة، مع بحث وفلاتر وتفاصيل قابلة للتوسيع داخل الصفحة.</p>
      </div>
      <div class="list-actions">
        ${hasPerm("tripAdd") ? `<button class="btn btn-primary" type="button" id="add-trip">${ICONS.plus} رحلة جديدة</button>` : ""}
        ${canPrint ? `<button class="btn btn-ghost" type="button" id="print-trips">${ICONS.print} طباعة</button>` : ""}
        <button class="btn btn-ghost" type="button" id="csv-trips">${ICONS.download} تصدير</button>
      </div>
    </div>
    <div class="status-strip" id="trip-status-tabs">${statusTabsHtml()}</div>
    <div class="list-panel">
      <div class="list-toolbar">
        <label class="list-search">
          ${ICONS.search}
          <input id="trip-search" type="search" value="${esc(filters.q)}" placeholder="ابحث برقم/أرقام الرحلات (مثل: 73 74 75 80)، المسار، السائق، الشاحنة أو العميل..." title="للبحث عن عدة رحلات اكتب أرقامها مفصولة بمسافة أو فاصلة، مثال: 73 74 75 80" aria-label="بحث في الرحلات">
        </label>
        <button class="btn btn-ghost filter-btn" type="button" id="filter-btn">
          ${ICONS.filter} فلاتر <span class="filter-count" id="filter-count" hidden>0</span>
        </button>
        <div class="columns-wrap">
          <button class="btn btn-ghost" type="button" id="columns-btn" aria-expanded="false">${ICONS.columns} الأعمدة</button>
          <div class="columns-pop" id="columns-pop" hidden>${columnsPanelHtml()}</div>
        </div>
        <label class="page-size">عرض
          <select id="page-size" aria-label="عدد الرحلات في الصفحة">
            ${PAGE_SIZES.map((size) => `<option value="${size}" ${size === pageSize ? "selected" : ""}>${size}</option>`).join("")}
          </select>
          في الصفحة
        </label>
        <label class="sort-control">الترتيب
          <select id="sort-trips" aria-label="ترتيب الرحلات">
            <option value="desc" ${filters.sort !== "asc" ? "selected" : ""}>الأحدث أولاً</option>
            <option value="asc" ${filters.sort === "asc" ? "selected" : ""}>الأقدم أولاً</option>
          </select>
        </label>
      </div>
      <div class="active-filters" id="active-filters"></div>
      <div id="trip-selection" class="bulk-bar" hidden>
        <strong>المحدد: <span class="num" id="trips-selected-count">0</span></strong>
        <span class="muted">اختر الإجراء المطلوب على الرحلات المحددة.</span>
        <div class="bulk-actions">
          ${hasPerm("tripApprove") ? `<button class="btn btn-soft btn-sm" type="button" data-action="bulk-approve">اعتماد المحدد</button>` : ""}
          ${hasPerm("tripDelete") ? `<button class="btn btn-danger btn-sm" type="button" data-action="bulk-delete">حذف المحدد</button>` : ""}
          ${canPrint ? `<button class="btn btn-ghost btn-sm" type="button" data-action="bulk-print">طباعة</button>` : ""}
          <button class="btn btn-ghost btn-sm" type="button" data-action="bulk-csv">تصدير CSV</button>
        </div>
      </div>
      <div id="trips-table" class="trips-table-wrap"></div>
      <div class="list-foot" id="trips-foot"></div>
    </div>
  </section>`;

  const tableBox = outlet.querySelector("#trips-table");
  const search = outlet.querySelector("#trip-search");
  const columnsBtn = outlet.querySelector("#columns-btn");
  const columnsPop = outlet.querySelector("#columns-pop");

  outlet.querySelector("#add-trip")?.addEventListener("click", () => openTripForm());
  outlet.querySelector("#print-trips")?.addEventListener("click", () => openPrint("trips", "", filters));
  outlet.querySelector("#csv-trips")?.addEventListener("click", () => exportCurrent().catch((error) => toast(error.message, "error")));
  outlet.querySelector("#filter-btn")?.addEventListener("click", openFilters);

  search.addEventListener("input", debounce(() => {
    filters.q = search.value.trim();
    page = 1;
    selectedIds.clear();
    expanded = new Set();
    loadTrips();
  }, 350));

  outlet.querySelector("#page-size")?.addEventListener("change", (event) => {
    pageSize = Number(event.target.value) || 25;
    try { localStorage.setItem(PAGE_SIZE_STORAGE, String(pageSize)); } catch {}
    page = 1;
    selectedIds.clear();
    loadTrips();
  });

  outlet.querySelector("#sort-trips")?.addEventListener("change", (event) => {
    filters.sort = event.target.value === "asc" ? "asc" : "desc";
    persistSort();
    page = 1;
    selectedIds.clear();
    expanded = new Set();
    loadTrips();
  });

  outlet.querySelector("#trip-status-tabs")?.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-status]");
    if (!chip) return;
    filters.status = chip.dataset.status || "";
    page = 1;
    selectedIds.clear();
    expanded = new Set();
    renderStatusTabs();
    updateActiveFilters();
    loadTrips();
  });

  outlet.querySelector("#active-filters")?.addEventListener("click", (event) => {
    const clear = event.target.closest("[data-clear-filter]");
    if (clear) {
      filters[clear.dataset.clearFilter] = "";
      if (clear.dataset.clearFilter === "q") search.value = "";
      page = 1;
      selectedIds.clear();
      expanded = new Set();
      updateActiveFilters();
      loadTrips();
      return;
    }
    if (event.target.closest("[data-clear-all]")) {
      clearAllFilters();
    }
  });

  tableBox.addEventListener("click", async (event) => {
    if (event.target.closest("[data-clear-all]")) {
      clearAllFilters();
      return;
    }
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === "toggle" || action === "view") {
      event.preventDefault();
      await toggleDetail(id, action === "view");
      return;
    }
    if (action === "edit") {
      try {
        const data = await api.get(`/api/trips/${id}`);
        openTripForm(data.trip);
      } catch (error) {
        toast(error.message, "error");
      }
      return;
    }
    if (action === "approve") await openApproval(id);
    if (action === "commission") openCommission(id);
    if (action === "settle") await openSettleModal(id);
    if (action === "reopen") await reopenTrip(id);
    if (action === "unapprove") await unapproveTrip(id);
    if (action === "cancel") cancelTrip(id);
    if (action === "delete") await deleteTrip(id);
  });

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

  outlet.querySelector("#trips-foot")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-page]");
    if (!button || button.disabled) return;
    const next = Number(button.dataset.page);
    if (!Number.isFinite(next) || next < 1) return;
    page = next;
    selectedIds.clear();
    expanded = new Set();
    loadTrips().then(() => {
      tableBox.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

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

  columnsBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    const willOpen = columnsPop.hidden;
    columnsPop.hidden = !willOpen;
    columnsBtn.setAttribute("aria-expanded", String(willOpen));
  });

  columnsPop?.addEventListener("click", (event) => {
    event.stopPropagation();
    if (event.target.closest("[data-columns-apply]")) {
      hiddenColumns = new Set([...columnsPop.querySelectorAll("input[data-col]")].filter((input) => !input.checked).map((input) => input.dataset.col));
      persistHiddenColumns();
      expanded = new Set();
      renderTable();
      updateSelectionBar();
      columnsPop.hidden = true;
      columnsBtn.setAttribute("aria-expanded", "false");
    }
    if (event.target.closest("[data-columns-reset]")) {
      hiddenColumns = new Set();
      persistHiddenColumns();
      expanded = new Set();
      columnsPop.querySelectorAll("input[data-col]").forEach((input) => { input.checked = true; });
      renderTable();
      updateSelectionBar();
    }
  });

  const closeColumns = (event) => {
    if (!document.body.contains(outlet)) {
      document.removeEventListener("click", closeColumns);
      return;
    }
    if (!columnsPop?.hidden && !outlet.querySelector(".columns-wrap")?.contains(event.target)) {
      columnsPop.hidden = true;
      columnsBtn?.setAttribute("aria-expanded", "false");
    }
  };
  document.addEventListener("click", closeColumns);

  function clearAllFilters() {
    filters = { ...DEFAULT_FILTERS };
    persistSort();
    const sortSelect = outlet.querySelector("#sort-trips");
    if (sortSelect) sortSelect.value = filters.sort;
    if (search) search.value = "";
    page = 1;
    selectedIds.clear();
    expanded = new Set();
    updateActiveFilters();
    loadTrips();
  }

  updateActiveFilters();
  await loadTrips();
}
