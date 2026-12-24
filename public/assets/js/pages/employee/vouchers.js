import { api } from "../../core/api.js";
import { badge, date, esc, money, number, statusClass, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { ListPage, downloadCsv } from "../../core/list-page.js?v=20261224a";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js?v=20261224a";

const STATUSES = ["بانتظار الصرف", "تم الصرف"];
let vouchersPage = null;

function driverOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.drivers || []).map((d) => {
      const value = String(d.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(d.name)}</option>`;
    }),
  ].join("");
}

const columns = [
  { key: "voucher_no", label: "رقم السند", always: true, width: "116px" },
  { key: "date", label: "التاريخ", className: "hide-sm", width: "96px" },
  { key: "driver", label: "السائق", className: "hide-sm" },
  { key: "cycle_label", label: "الفترة", className: "hide-lg", width: "120px" },
  { key: "trips_count", label: "الرحلات", className: "hide-lg num", width: "76px" },
  { key: "gross", label: "إجمالي الحافز", className: "hide-lg num", width: "100px" },
  { key: "deductions", label: "الخصومات", className: "hide-lg num", width: "92px" },
  { key: "total", label: "الصافي", always: true, className: "amount-cell", width: "108px" },
  { key: "status", label: "الحالة", always: true, className: "status-col", width: "132px" },
  { key: "accountant", label: "المحاسب", className: "hide-lg", width: "120px" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function voucherCell(voucher, column) {
  switch (column.key) {
    case "voucher_no":
      return `<div class="trip-no">${esc(voucher.voucher_no)}
        <small class="mobile-only">${date(voucher.date)}</small>
        <small class="mobile-only">${esc(voucher.driver_name || "—")}</small>
        <span class="mobile-only status-dot ${statusClass(voucher.status)}" title="${esc(voucher.status)}"></span>
      </div>`;
    case "date":
      return date(voucher.date);
    case "driver":
      return esc(voucher.driver_name || "—");
    case "cycle_label":
      return `<span class="muted">${esc(voucher.cycle_label || "—")}</span>`;
    case "trips_count":
      return number(voucher.trips_count ?? voucher.trip_count);
    case "gross":
      return money(voucher.gross_total ?? voucher.total);
    case "deductions":
      return Number(voucher.deductions_total || 0) ? `<span class="danger-text">${money(voucher.deductions_total)}</span>` : money(0);
    case "total":
      return money(voucher.total);
    case "status":
      return badge(voucher.status);
    case "accountant":
      return esc(voucher.accountant || "—");
    default:
      return "";
  }
}

function driverPhone(voucher) {
  return state.refs?.drivers?.find((driver) => Number(driver.id) === Number(voucher.driver_id))?.phone || "";
}

function voucherActions(voucher) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    hasPerm("voucherPay") && voucher.status !== "تم الصرف"
      ? { label: "صرف السند", action: "pay", icon: "💵" }
      : null,
    { label: "طباعة السند", action: "print", icon: "🖨️" },
    { label: "إرسال واتساب", action: "wa", icon: "💬" },
  ].filter(Boolean);
}

async function voucherDetail(voucher) {
  const data = await api.get(`/api/vouchers/${encodeURIComponent(voucher.voucher_no)}`);
  const v = data.voucher;
  const trips = data.trips || [];
  const adjustments = data.adjustments || [];
  const adjustmentsBlock = adjustments.length ? `<div class="detail-block">
    <h5>التسويات والخصومات المطبقة على السند</h5>
    <table class="detail-table">
      <thead><tr>
        <th>النوع</th>
        <th>الوصف</th>
        <th>المبلغ</th>
        <th class="hide-sm">ملاحظات</th>
      </tr></thead>
      <tbody>${adjustments.map((item) => `<tr>
        <td>${item.kind === "damage" ? "خصم تلفية" : "فرق حافز"}</td>
        <td>${esc(item.description || "—")}</td>
        <td class="num ${Number(item.amount) < 0 ? "danger-text" : ""}">${Number(item.amount) > 0 ? "+" : ""}${money(item.amount)}</td>
        <td class="hide-sm">${esc(item.notes || "—")}</td>
      </tr>`).join("")}</tbody>
    </table>
  </div>` : "";
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">سند حافز</span><h4>${esc(v.voucher_no)}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("voucherPay") && v.status !== "تم الصرف" ? `<button class="btn btn-success" type="button" data-action="pay" data-id="${esc(v.voucher_no)}">صرف السند</button>` : ""}
      <button class="btn btn-ghost" type="button" data-action="print" data-id="${esc(v.voucher_no)}">طباعة</button>
      <button class="btn btn-success" type="button" data-action="wa" data-id="${esc(v.voucher_no)}">واتساب</button>
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>التاريخ</span><strong>${date(v.date)}</strong></div>
    <div class="detail-kv"><span>السائق</span><strong>${esc(v.driver_name || "—")}</strong></div>
    <div class="detail-kv"><span>الحالة</span><strong>${badge(v.status)}</strong></div>
    <div class="detail-kv"><span>الفترة</span><strong>${esc(v.cycle_label || "—")}</strong></div>
    <div class="detail-kv"><span>إجمالي الحافز</span><strong>${money(v.gross_total ?? v.total)}</strong></div>
    <div class="detail-kv"><span>الخصومات والتسويات</span><strong class="${Number(v.deductions_total || 0) ? "danger-text" : ""}">${money(v.deductions_total || 0)}</strong></div>
    <div class="detail-kv"><span>الصافي</span><strong>${money(v.total)}</strong></div>
    ${Number(v.carried_diff || 0) < 0 ? `<div class="detail-kv"><span>رصيد مرحّل للفترة القادمة</span><strong class="danger-text">${money(v.carried_diff)}</strong></div>` : ""}
    <div class="detail-kv"><span>عدد الرحلات</span><strong>${number(v.trip_count)}</strong></div>
    <div class="detail-kv"><span>عدد التسويات</span><strong>${number(v.settlement_count || 0)}</strong></div>
    <div class="detail-kv"><span>المحاسب</span><strong>${esc(v.accountant || "—")}</strong></div>
    <div class="detail-kv"><span>طالب الصرف</span><strong>${esc(v.requested_by || "—")}</strong></div>
    <div class="detail-kv"><span>تاريخ الصرف</span><strong>${date(v.paid_at)}</strong></div>
    <div class="detail-kv"><span>صرف بواسطة</span><strong>${esc(v.paid_by || "—")}</strong></div>
    <div class="detail-kv"><span>رقم سند الصرف</span><strong>${esc(v.payment_no || "—")}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(v.notes || "—")}</strong></div>
  </div>
  ${adjustmentsBlock}
  <div class="detail-block">
    <h5>رحلات السند</h5>
    <table class="detail-table">
      <thead><tr>
        <th>#</th>
        <th class="hide-sm">التاريخ</th>
        <th>المسار</th>
        <th class="hide-md">الشاحنة</th>
        <th>الحافز</th>
      </tr></thead>
      <tbody>${trips.length ? trips.map((t) => `<tr>
        <td class="num">${esc(t.trip_no)}<small class="mobile-only">${date(t.date)}</small></td>
        <td class="hide-sm">${date(t.date)}</td>
        <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td>
        <td class="hide-md">${esc(t.truck_plate || "—")}</td>
        <td class="num">${money(t.voucher_incentive)}</td>
      </tr>`).join("") : `<tr><td colspan="5" class="muted">لا توجد رحلات مرتبطة بهذا السند.</td></tr>`}</tbody>
    </table>
  </div>`;
}

const SEARCH_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`;

async function openVoucherForm() {
  const { body, wrap, close } = openModal({
    title: "سند حافز جديد",
    body: `<form id="voucher-form">
      <div class="field-row-3">
        ${field("السائق", `<select name="driver_id" required>${driverOptions()}</select>`)}
        ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
        ${field("المحاسب", `<select name="accountant">
          <option value="">—</option>
          ${(state.refs?.accountants || []).map((a) => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join("")}
        </select>`)}
      </div>
      ${field("ملاحظات", `<textarea name="notes" maxlength="1000"></textarea>`)}
      <div class="section-title"><h3>الرحلات المؤهلة</h3><span class="muted">الإجمالي المحدد: <strong class="num" id="voucher-total">0</strong></span></div>
      <div id="voucher-candidates"><div class="alert info">اختر السائق لعرض الرحلات المؤهلة.</div></div>
    </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="voucher-form" disabled>إنشاء السند</button>`,
  });

  const form = body.querySelector("#voucher-form");
  const driverSelect = form.querySelector("[name=driver_id]");
  const candidates = body.querySelector("#voucher-candidates");
  const totalEl = body.querySelector("#voucher-total");
  const submit = wrap.querySelector("button[type=submit]");
  const selected = new Map();
  let candidatesItems = [];
  let candidatesById = new Map();
  let searchQuery = "";
  let sortOrder = "desc";
  let openCount = 0;
  let loadSeq = 0;
  let searchTimer = null;
  let listEl = null;
  let noteEl = null;
  let selectionNoteEl = null;

  wrap.querySelector("[data-close]").addEventListener("click", () => {
    clearTimeout(searchTimer);
    close();
  });

  const updateTotal = () => {
    const total = [...selected.values()].reduce((sum, trip) => sum + Number(trip.incentive_value || 0), 0);
    totalEl.textContent = money(total);
    submit.disabled = !selected.size;
    if (!selectionNoteEl) return;
    if (!selected.size) {
      selectionNoteEl.textContent = "";
      return;
    }
    const visibleIds = new Set(candidatesItems.map((trip) => Number(trip.id)));
    let hidden = 0;
    for (const id of selected.keys()) if (!visibleIds.has(id)) hidden += 1;
    selectionNoteEl.textContent = `تم تحديد ${selected.size} رحلة${hidden ? ` (منها ${hidden} خارج نتائج البحث الحالي)` : ""}.`;
  };

  const syncSelectAll = () => {
    const selectAll = candidates.querySelector("#voucher-select-all");
    if (!selectAll) return;
    const visible = candidatesItems.map((trip) => Number(trip.id));
    const pickedVisible = visible.filter((id) => selected.has(id)).length;
    selectAll.checked = visible.length > 0 && pickedVisible === visible.length;
    selectAll.indeterminate = pickedVisible > 0 && pickedVisible < visible.length;
    selectAll.disabled = visible.length === 0;
  };

  const renderList = () => {
    if (!listEl) return;
    if (noteEl) {
      noteEl.innerHTML = openCount
        ? `<div class="alert info">توجد ${number(openCount)} رحلة مؤهلة لكن لم تُغلق فترة صرف حافزها بعد (الفترة الشهرية أو النصف شهرية). لا يمكن إدراجها إلا بعد إغلاق الفترة.</div>`
        : "";
    }
    if (!candidatesItems.length) {
      listEl.innerHTML = `<div class="alert warning">${searchQuery ? "لا توجد رحلات مطابقة لمصطلح البحث." : "لا توجد رحلات مؤهلة لهذا السائق ضمن فترات صرف مغلقة."}</div>`;
      updateTotal();
      return;
    }
    listEl.innerHTML = `<div class="table-wrap" style="max-height:360px"><table>
      <thead><tr><th><input id="voucher-select-all" type="checkbox" style="width:auto"></th><th>#</th><th>التاريخ</th><th>المسار</th><th class="hide-sm">الفترة</th><th>الحافز</th></tr></thead>
      <tbody>${candidatesItems.map((t) => {
        const checked = selected.has(Number(t.id));
        return `<tr>
          <td><input class="voucher-check" type="checkbox" name="trip_id" value="${t.id}" ${checked ? "checked" : ""} style="width:auto"></td>
          <td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td>
          <td>${esc(t.from_place || "—")} ← ${esc(t.to_place || "—")}</td><td class="hide-sm">${esc(t.cycle_label || "—")}</td><td class="num">${money(t.incentive_value)}</td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>`;
    listEl.querySelectorAll(".voucher-check").forEach((check) => {
      check.addEventListener("change", () => {
        const id = Number(check.value);
        if (check.checked) {
          const trip = candidatesById.get(id);
          if (trip) selected.set(id, trip);
        } else {
          selected.delete(id);
        }
        syncSelectAll();
        updateTotal();
      });
    });
    candidates.querySelector("#voucher-select-all")?.addEventListener("change", (event) => {
      if (event.target.checked) {
        for (const trip of candidatesItems) selected.set(Number(trip.id), trip);
      } else {
        for (const trip of candidatesItems) selected.delete(Number(trip.id));
      }
      renderList();
    });
    syncSelectAll();
    updateTotal();
  };

  const loadCandidates = async () => {
    const driverId = driverSelect.value;
    if (!driverId || !listEl) return;
    const current = ++loadSeq;
    listEl.innerHTML = loadingBlock("جارٍ تحميل الرحلات...");
    if (noteEl) noteEl.innerHTML = "";
    try {
      const params = new URLSearchParams({ driver_id: driverId, sort: sortOrder });
      if (searchQuery) params.set("q", searchQuery);
      const data = await api.get(`/api/vouchers/candidates?${params.toString()}`);
      if (current !== loadSeq || !form.isConnected) return;
      candidatesItems = data.items || [];
      candidatesById = new Map(candidatesItems.map((trip) => [Number(trip.id), trip]));
      openCount = Number(data.open_count || 0);
      renderList();
    } catch (error) {
      if (current !== loadSeq) return;
      candidatesItems = [];
      candidatesById = new Map();
      openCount = 0;
      listEl.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
      updateTotal();
    }
  };

  const setupPicker = () => {
    const driverId = driverSelect.value;
    clearTimeout(searchTimer);
    selected.clear();
    candidatesItems = [];
    candidatesById = new Map();
    searchQuery = "";
    sortOrder = "desc";
    openCount = 0;
    listEl = null;
    noteEl = null;
    selectionNoteEl = null;
    submit.disabled = true;
    totalEl.textContent = money(0);
    if (!driverId) {
      candidates.innerHTML = `<div class="alert info">اختر السائق لعرض الرحلات المؤهلة.</div>`;
      return;
    }
    candidates.innerHTML = `<div class="order-candidate-tools">
        <label class="list-search">${SEARCH_ICON}<input id="voucher-search" type="search" placeholder="ابحث برقم الرحلة، المسار، التاريخ..." autocomplete="off"></label>
        <label class="sort-control">الترتيب
          <select id="voucher-sort" aria-label="ترتيب الرحلات المؤهلة">
            <option value="desc" selected>الأحدث أولاً</option>
            <option value="asc">الأقدم أولاً</option>
          </select>
        </label>
      </div>
      <p class="hint" id="voucher-selection-note"></p>
      <div id="voucher-candidate-list"></div>
      <div id="voucher-open-note"></div>`;
    listEl = candidates.querySelector("#voucher-candidate-list");
    noteEl = candidates.querySelector("#voucher-open-note");
    selectionNoteEl = candidates.querySelector("#voucher-selection-note");
    const searchInput = candidates.querySelector("#voucher-search");
    const sortSelect = candidates.querySelector("#voucher-sort");
    searchInput.addEventListener("input", () => {
      searchQuery = searchInput.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadCandidates, 240);
    });
    sortSelect.addEventListener("change", () => {
      sortOrder = sortSelect.value === "asc" ? "asc" : "desc";
      loadCandidates();
    });
    loadCandidates();
  };
  driverSelect.addEventListener("change", setupPicker);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formToObject(form);
    payload.trip_ids = [...selected.keys()];
    if (!payload.driver_id || !payload.trip_ids.length) {
      toast("اختر السائق ورحلة واحدة على الأقل.", "warning");
      return;
    }
    setBusy(submit, true, "جارٍ الإنشاء...");
    try {
      const result = await api.post("/api/vouchers", payload);
      const created = result.voucher;
      const adjustCount = (result.adjustments || []).length;
      toast(`تم إنشاء سند الحافز ${created.voucher_no}${adjustCount ? ` مع تطبيق ${number(adjustCount)} تسوية/خصم` : ""}.`, "success");
      clearTimeout(searchTimer);
      close();
      await vouchersPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function openPayVoucher(voucherNo) {
  const body = `<form id="pay-voucher-form">
    <div class="field-row">
      ${field("تاريخ الصرف", `<input name="date" type="date" required value="${today()}">`)}
      ${field("رقم سند الصرف", `<input name="payment_no" maxlength="50" placeholder="اختياري">`)}
    </div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `صرف سند الحافز ${voucherNo}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>رجوع</button>
      <button class="btn btn-success" type="submit" form="pay-voucher-form">تأكيد الصرف</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#pay-voucher-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الصرف...");
    try {
      const result = await api.post(`/api/vouchers/${encodeURIComponent(voucherNo)}/pay`, formToObject(form));
      const hasDiff = (result.adjustments || []).some((item) => item.kind === "incentive_diff");
      toast(hasDiff ? "تم صرف سند الحافز وإنشاء سند تسوية فروق الحوافز." : "تم صرف سند الحافز.", "success");
      close();
      await vouchersPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

async function exportVouchers(page) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(page.filters)) if (value) params.set(key, value);
  params.set("limit", "500");
  try {
    const data = await api.get(`/api/vouchers?${params.toString()}`);
    const rows = [
      ["رقم السند", "التاريخ", "السائق", "الفترة", "الرحلات", "إجمالي الحافز", "الخصومات", "الصافي", "الحالة", "المحاسب", "ملاحظات"],
      ...(data.items || []).map((item) => [
        item.voucher_no, item.date, item.driver_name || "", item.cycle_label || "", item.trips_count ?? item.trip_count ?? 0,
        item.gross_total ?? item.total, item.deductions_total || 0, item.total, item.status, item.accountant || "", item.notes || "",
      ]),
    ];
    downloadCsv("vouchers.csv", rows);
    toast("تم تنزيل ملف CSV.", "success");
  } catch (error) {
    toast(error.message, "error");
  }
}

export async function renderVouchers() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  vouchersPage = new ListPage({
    root: outlet,
    id: "vouchers",
    storageKey: "transport-vouchers",
    sortable: true,
    title: "سندات الحوافز",
    subtitle: "تجميع حوافز السائقين وصرفها ومتابعة حالة كل سند.",
    addButton: hasPerm("voucherAdd") ? `<button class="btn btn-primary" type="button" data-list-add>+ سند حافز</button>` : "",
    toolbarExtra: `<button class="btn btn-ghost" type="button" data-export>CSV</button>`,
    searchPlaceholder: "رقم السند، السائق، المحاسب...",
    filters: { q: "", status: "", from: "", to: "" },
    filterTitle: "تصفية سندات الحوافز",
    filterLabels: { from: "من تاريخ", to: "إلى تاريخ", status: "الحالة" },
    filterBody: (page) => `<details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(page.filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(page.filters.to)}">`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>الحالة <span class="muted">⌄</span></summary>
      <div class="filter-group-body"><div class="filter-options">
        <label class="filter-radio"><input type="radio" name="status" value="" ${!page.filters.status ? "checked" : ""}><span>الكل</span></label>
        ${STATUSES.map((status) => `<label class="filter-radio"><input type="radio" name="status" value="${esc(status)}" ${page.filters.status === status ? "checked" : ""}><span>${esc(status)}</span></label>`).join("")}
      </div></div>
    </details>`,
    statusTabs: [{ value: "", label: "الكل" }, ...STATUSES.map((status) => ({ value: status, label: status }))],
    columns,
    rowId: (item) => item.voucher_no,
    cell: voucherCell,
    actions: voucherActions,
    actionLabel: (item) => `إجراءات السند ${item.voucher_no}`,
    detail: voucherDetail,
    totalSuffix: "سند",
    clientPagination: false,
    empty: {
      icon: "🎫",
      title: "لا توجد سندات حوافز مطابقة",
      text: "أنشئ سند حافز جديدًا من الرحلات المؤهلة أو غيّر الفلاتر.",
    },
    fetch: async (page, params) => {
      const data = await api.get(`/api/vouchers?${params.toString()}`);
      return { items: data.items || [], total: Number(data.total ?? 0), counts: data.counts || {} };
    },
    onAction: async (action, item, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(item)));
        if (row) await page.toggleDetail(row, item);
        return;
      }
      if (action === "pay") {
        openPayVoucher(item.voucher_no);
        return;
      }
      if (action === "print") {
        openPrint("voucher", item.voucher_no);
        return;
      }
      if (action === "wa") {
        openWhatsApp({ type: "voucher", ref: item.voucher_no, phone: driverPhone(item), title: `إرسال واتساب — السند ${item.voucher_no}` });
      }
    },
    onMount: (page) => {
      page.root.querySelector("[data-list-add]")?.addEventListener("click", openVoucherForm);
      page.root.querySelector("[data-export]")?.addEventListener("click", () => exportVouchers(page));
    },
  });
  await vouchersPage.mount();
}
