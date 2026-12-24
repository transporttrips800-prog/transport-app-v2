import { api } from "../../core/api.js";
import { badge, date, esc, money, number, statusClass, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { ListPage, downloadCsv } from "../../core/list-page.js?v=20261224a";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { confirmDialog, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js?v=20261224a";

const RECEIVING_STATUSES = [
  ["pending", "بانتظار الاستلام"],
  ["partial", "استلام جزئي"],
  ["complete", "مكتمل"],
];
const STATUSES = ["مكتمل", "بانتظار الاستلام", "استلام جزئي", "ملغي"];
let ordersPage = null;

function accountantOptions(selected = "") {
  const current = String(selected ?? "");
  const values = (state.refs?.accountants || []).map((a) => String(a.name ?? "")).filter(Boolean);
  if (current && !values.includes(current)) values.unshift(current);
  return [
    `<option value="">—</option>`,
    ...values.map((value) => `<option value="${esc(value)}" ${current === value ? "selected" : ""}>${esc(value)}</option>`),
  ].join("");
}

function columnsFor(canBulk) {
  return [
    ...(canBulk ? [{ key: "select", label: "", always: true, className: "select-cell" }] : []),
    { key: "order_no", label: "رقم الإذن", always: true, width: "116px" },
    { key: "date", label: "التاريخ", className: "hide-sm", width: "96px" },
    { key: "accountant", label: "المحاسب", className: "hide-lg", width: "130px" },
    { key: "trips_count", label: "الرحلات", className: "hide-md num", width: "76px" },
    { key: "total", label: "الإجمالي", always: true, className: "amount-cell", width: "110px" },
    { key: "status", label: "الحالة", always: true, className: "status-col", width: "128px" },
    { key: "notes", label: "ملاحظات", className: "hide-sm" },
    { key: "actions", label: "", always: true, className: "actions-cell" },
    { key: "expand", label: "", always: true, className: "expand-cell" },
  ];
}

function orderCell(order, column) {
  switch (column.key) {
    case "order_no":
      return `<div class="trip-no">${esc(order.order_no)}
        <small class="mobile-only">${date(order.date)}</small>
        <span class="mobile-only status-dot ${statusClass(order.status)}" title="${esc(order.status)}"></span>
      </div>`;
    case "date":
      return date(order.date);
    case "accountant":
      return esc(order.accountant || "—");
    case "trips_count":
      return number(order.trips_count ?? order.trip_count);
    case "total":
      return money(order.total);
    case "status":
      return badge(order.status);
    case "notes":
      return `<span class="muted">${esc(order.notes || "—")}</span>`;
    default:
      return "";
  }
}

function isOpenForReceipt(order) {
  return ["بانتظار الاستلام", "استلام جزئي"].includes(order?.status);
}

function orderActions(order) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    hasPerm("orderEdit") ? { label: "تعديل الإذن", action: "edit", icon: "✏️" } : null,
    hasPerm("orderDelete") && order.status !== "ملغي"
      ? { label: "إلغاء الإذن", action: "cancel", icon: "⊘", danger: true }
      : null,
  ].filter(Boolean);
}

async function orderDetail(order) {
  const data = await api.get(`/api/orders/${encodeURIComponent(order.order_no)}`);
  const o = data.order;
  const trips = data.trips || [];
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">إذن توريد</span><h4>${esc(o.order_no)}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("orderEdit") ? `<button class="btn btn-ghost" type="button" data-action="edit" data-id="${esc(o.order_no)}">تعديل</button>` : ""}
      <button class="btn btn-ghost" type="button" data-action="print" data-id="${esc(o.order_no)}">طباعة</button>
      <button class="btn btn-success" type="button" data-action="wa" data-id="${esc(o.order_no)}">واتساب</button>
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>التاريخ</span><strong>${date(o.date)}</strong></div>
    <div class="detail-kv"><span>المحاسب</span><strong>${esc(o.accountant || "—")}</strong></div>
    <div class="detail-kv"><span>الحالة</span><strong>${badge(o.status)}</strong></div>
    <div class="detail-kv"><span>الإجمالي</span><strong>${money(o.total)}</strong></div>
    <div class="detail-kv"><span>المستلم من الإذن</span><strong>${money(data.order.received_amount ?? 0)}</strong></div>
    <div class="detail-kv"><span>المتبقي من الإذن</span><strong>${money(data.order.remaining_amount ?? 0)}</strong></div>
    <div class="detail-kv"><span>الخصم</span><strong>${money(o.discount)}</strong></div>
    <div class="detail-kv"><span>عدد الرحلات</span><strong>${number(o.trip_count)}</strong></div>
    <div class="detail-kv"><span>أنشئ بواسطة</span><strong>${esc(o.created_by || "—")}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(o.notes || "—")}</strong></div>
  </div>
  <div class="detail-block">
    <h5>رحلات الإذن</h5>
    <table class="detail-table">
      <thead><tr>
        <th>#</th>
        <th class="hide-sm">التاريخ</th>
        <th>المسار</th>
        <th class="hide-md">السائق</th>
        <th class="hide-lg">نوع التوريد</th>
        <th class="hide-md">مبلغ الإذن</th>
        <th class="hide-sm">المستلم</th>
        <th>المتبقي</th>
      </tr></thead>
      <tbody>${trips.length ? trips.map((t) => `<tr>
        <td class="num">${esc(t.trip_no)}<small class="mobile-only">${date(t.date)}</small></td>
        <td class="hide-sm">${date(t.date)}</td>
        <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td>
        <td class="hide-md">${esc(t.driver_name || "—")}</td>
        <td class="hide-lg">${badge(t.supply_mode)}</td>
        <td class="hide-md num">${money(t.allocated_amount ?? t.supply_amount)}</td>
        <td class="hide-sm num">${money(t.received_for_order)}</td>
        <td class="num">${money(t.remaining_for_order)}</td>
      </tr>`).join("") : `<tr><td colspan="8" class="muted">لا توجد رحلات مرتبطة بهذا الإذن.</td></tr>`}</tbody>
    </table>
  </div>
  <div class="detail-block">
    <h5>سندات الاستلام المرتبطة (${number((data.receipts || []).length)})</h5>
    ${(data.receipts || []).length ? `<div class="table-wrap"><table class="detail-table">
      <thead><tr><th>رقم السند</th><th class="hide-sm">التاريخ</th><th>المبلغ</th><th class="hide-md">الرحلات</th><th class="hide-md">المستلم</th><th>طباعة</th></tr></thead>
      <tbody>${(data.receipts || []).map((r) => `<tr>
        <td class="num">${esc(r.receipt_no)}<small class="mobile-only">${date(r.date)}</small></td>
        <td class="hide-sm">${date(r.date)}</td>
        <td class="num">${money(r.amount)}</td>
        <td class="hide-md num">${number(r.trips_count || 0)}</td>
        <td class="hide-md">${esc(r.recipient || "—")}</td>
        <td><button class="btn btn-soft btn-sm" type="button" data-print-linked-receipt="${esc(r.receipt_no)}">🖨️ طباعة السند</button></td>
      </tr>`).join("")}</tbody>
    </table></div>` : `<p class="hint">لم يُنشأ سند استلام لهذا الإذن بعد. يمكن للمحاسب أو من يملك صلاحية «استلام أذون التوريد» إنشاؤه من صفحة سندات الاستلام.</p>`}
  </div>`;
}

function openOrderEdit(order) {
  const { body, wrap, close } = openModal({
    title: `تعديل الإذن ${order.order_no}`,
    body: `<form id="order-edit-form">
      <div class="field-row">
        ${field("التاريخ", `<input name="date" type="date" required value="${esc(order.date)}">`)}
        ${field("المحاسب", `<select name="accountant" required>${accountantOptions(order.accountant || "")}</select>`)}
      </div>
      ${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(order.notes || "")}</textarea>`)}
    </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="order-edit-form">حفظ التعديل</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = body.querySelector("#order-edit-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      await api.patch(`/api/orders/${encodeURIComponent(order.order_no)}`, formToObject(form));
      toast("تم تحديث الإذن.", "success");
      window.dispatchEvent(new Event("sidebar:refresh"));
      close();
      await ordersPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

async function cancelOrders(page, items) {
  if (!(await confirmDialog({
    title: "إلغاء أذون التوريد",
    message: `سيتم إلغاء ${number(items.length)} إذنًا وفصل الرحلات عنها. هل تريد المتابعة؟`,
    confirmText: "إلغاء الأذون",
    danger: true,
  }))) return;
  let done = 0;
  for (const item of items) {
    try {
      await api.post(`/api/orders/${encodeURIComponent(item.order_no)}/cancel`, {});
      done += 1;
    } catch (error) {
      toast(`تعذر إلغاء الإذن ${item.order_no}: ${error.message}`, "error");
    }
  }
  if (done) toast(`تم إلغاء ${number(done)} إذنًا.`, "success");
  if (done) window.dispatchEvent(new Event("sidebar:refresh"));
  page.selected.clear();
  await page.reload();
}

const SEARCH_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`;

async function openOrderForm() {
  const { body, wrap, close } = openModal({
    title: "إذن توريد جديد",
    body: loadingBlock("جارٍ تحميل الرحلات المؤهلة..."),
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="order-form" disabled>إنشاء الإذن</button>`,
  });

  // Selected trips are kept in a Map keyed by trip id so that searching or
  // re-sorting the candidates never drops choices or entered amounts.
  const picked = new Map();
  let candidates = [];
  let candidatesById = new Map();
  let searchQuery = "";
  let sortOrder = "desc";
  let searchTimer = null;
  let loadSeq = 0;
  const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
  const remainingOf = (trip) => Math.max(0, Number(trip.remaining_supply ?? trip.supply_amount ?? 0));

  body.innerHTML = `<form id="order-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
      ${field("المحاسب", `<select name="accountant" required>${accountantOptions(state.user?.name || "")}</select>`)}
      ${field("الخصم", `<input name="discount" type="number" min="0" step="0.01" value="0">`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000" placeholder="ملاحظات اختيارية"></textarea>`)}
    <div class="section-title"><h3>اختر الرحلات ونوع التوريد</h3><span class="muted">المحدد: <strong class="num" id="selected-count">0</strong> رحلة — الإجمالي: <strong class="num" id="selected-total">0</strong></span></div>
    <div class="order-candidate-tools">
      <label class="list-search">${SEARCH_ICON}<input id="candidate-search" type="search" placeholder="ابحث برقم الرحلة، المسار، السائق، الشاحنة، العميل..." autocomplete="off"></label>
      <label class="sort-control">الترتيب
        <select id="candidate-sort" aria-label="ترتيب الرحلات المرشحة">
          <option value="desc" selected>الأحدث أولاً</option>
          <option value="asc">الأقدم أولاً</option>
        </select>
      </label>
    </div>
    <div class="table-wrap" style="max-height:420px"><table>
      <thead><tr><th><input id="select-all" type="checkbox" style="width:auto"></th><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>المتبقي للتوريد</th><th>نوع التوريد</th><th>مبلغ الإذن</th></tr></thead>
      <tbody id="order-candidates-body"><tr><td colspan="8" class="muted">جارٍ تحميل الرحلات...</td></tr></tbody>
    </table></div>
    <p class="hint" id="candidate-summary"></p>
  </form>`;

  const form = body.querySelector("#order-form");
  const submit = wrap.querySelector("button[type=submit]");
  const totalEl = body.querySelector("#selected-total");
  const countEl = body.querySelector("#selected-count");
  const selectAll = body.querySelector("#select-all");
  const tbody = body.querySelector("#order-candidates-body");
  const summaryEl = body.querySelector("#candidate-summary");
  const searchInput = body.querySelector("#candidate-search");
  const sortSelect = body.querySelector("#candidate-sort");

  const updateTotal = () => {
    let total = 0;
    let invalid = false;
    for (const item of picked.values()) {
      const amount = round2(item.amount);
      if (amount <= 0 || amount > item.remaining + 0.009) invalid = true;
      else total += amount;
    }
    totalEl.textContent = money(total);
    countEl.textContent = String(picked.size);
    submit.disabled = picked.size === 0 || invalid;
    const visible = new Set(candidates.map((trip) => Number(trip.id)));
    let hidden = 0;
    for (const id of picked.keys()) if (!visible.has(id)) hidden += 1;
    if (summaryEl) {
      summaryEl.textContent = picked.size
        ? `تم تحديد ${picked.size} رحلة${hidden ? ` (منها ${hidden} خارج نتائج البحث الحالي)` : ""}.${invalid ? " يوجد مبلغ غير صحيح." : ""}`
        : "اختر رحلة واحدة على الأقل من القائمة.";
    }
  };

  const syncSelectAll = () => {
    if (!selectAll) return;
    const visible = candidates.map((trip) => Number(trip.id));
    const pickedVisible = visible.filter((id) => picked.has(id)).length;
    selectAll.checked = visible.length > 0 && pickedVisible === visible.length;
    selectAll.indeterminate = pickedVisible > 0 && pickedVisible < visible.length;
    selectAll.disabled = visible.length === 0;
  };

  const renderBody = () => {
    if (!candidates.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="muted">${searchQuery ? "لا توجد رحلات مطابقة لمصطلح البحث." : "لا توجد رحلات معتمدة لديها مبالغ متبقية للتوريد."}</td></tr>`;
    } else {
      tbody.innerHTML = candidates.map((t) => {
        const remaining = remainingOf(t);
        const pick = picked.get(Number(t.id));
        const checked = Boolean(pick);
        const mode = pick?.mode || "كلي";
        const amount = pick?.amount ?? "";
        const disabled = checked ? "" : "disabled";
        const readonly = mode === "كلي" ? "readonly" : "";
        const extra = [t.customer_name || t.client_name ? `<small class="muted">${esc(t.customer_name || t.client_name)}</small>` : "", t.truck_plate ? `<small class="muted">${esc(t.truck_plate)}</small>` : ""].filter(Boolean).join("");
        return `<tr class="order-trip-row" data-trip-id="${t.id}" data-remaining="${remaining}">
          <td><input class="trip-check" type="checkbox" value="${t.id}" style="width:auto" ${checked ? "checked" : ""}></td>
          <td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td>
          <td>${esc(t.from_place || "—")} ← ${esc(t.to_place || "—")}</td>
          <td>${esc(t.driver_name || "—")}${extra ? `<br>${extra}` : ""}</td>
          <td class="num">${money(remaining)}</td>
          <td><select class="trip-mode" ${disabled} style="min-width:92px">
            <option value="كلي" ${mode === "كلي" ? "selected" : ""}>كلي</option>
            <option value="جزئي" ${mode === "جزئي" ? "selected" : ""}>جزئي</option>
          </select></td>
          <td><input class="trip-amount" type="number" min="0.01" max="${remaining}" step="0.01" value="${checked ? esc(amount) : ""}" placeholder="المبلغ" ${disabled} ${readonly} style="min-width:110px"></td>
        </tr>`;
      }).join("");
    }
    syncSelectAll();
    updateTotal();
  };

  const loadCandidates = async () => {
    if (!form.isConnected) return;
    const current = ++loadSeq;
    tbody.innerHTML = `<tr><td colspan="8" class="muted">جارٍ تحميل الرحلات...</td></tr>`;
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.set("q", searchQuery);
      params.set("sort", sortOrder);
      const data = await api.get(`/api/orders/candidates?${params.toString()}`);
      if (current !== loadSeq || !form.isConnected) return;
      candidates = data.items || [];
      candidatesById = new Map(candidates.map((trip) => [Number(trip.id), trip]));
      renderBody();
    } catch (error) {
      if (current !== loadSeq) return;
      candidates = [];
      candidatesById = new Map();
      tbody.innerHTML = `<tr><td colspan="8"><span class="danger-text">${esc(error.message)}</span></td></tr>`;
      syncSelectAll();
      updateTotal();
    }
  };

  const rowContext = (target) => {
    const row = target?.closest?.(".order-trip-row");
    if (!row) return null;
    const id = Number(row.dataset.tripId);
    const trip = candidatesById.get(id);
    return trip ? { row, id, trip, remaining: remainingOf(trip) } : null;
  };

  tbody.addEventListener("change", (event) => {
    const target = event.target;
    const ctx = rowContext(target);
    if (!ctx) return;
    const { row, id, trip, remaining } = ctx;
    if (target.classList.contains("trip-check")) {
      const mode = row.querySelector(".trip-mode");
      const input = row.querySelector(".trip-amount");
      if (target.checked) {
        const amount = String(round2(remaining));
        picked.set(id, { trip, remaining, mode: "كلي", amount });
        if (mode) { mode.disabled = false; mode.value = "كلي"; }
        if (input) { input.disabled = false; input.readOnly = true; input.value = amount; }
      } else {
        picked.delete(id);
        if (mode) mode.disabled = true;
        if (input) { input.disabled = true; input.readOnly = false; input.value = ""; }
      }
      syncSelectAll();
      updateTotal();
      return;
    }
    if (target.classList.contains("trip-mode")) {
      const pick = picked.get(id);
      if (!pick) return;
      pick.mode = target.value === "جزئي" ? "جزئي" : "كلي";
      const input = row.querySelector(".trip-amount");
      if (!input) return;
      if (pick.mode === "كلي") {
        input.readOnly = true;
        pick.amount = String(round2(remaining));
        input.value = pick.amount;
      } else {
        input.readOnly = false;
        if (!input.value || Number(input.value) >= remaining - 0.009) {
          pick.amount = String(round2(remaining / 2));
          input.value = pick.amount;
        }
        input.focus();
        input.select?.();
      }
      updateTotal();
    }
  });

  tbody.addEventListener("input", (event) => {
    const input = event.target.closest?.(".trip-amount");
    if (!input) return;
    const ctx = rowContext(input);
    const pick = ctx ? picked.get(ctx.id) : null;
    if (!pick) return;
    pick.amount = input.value;
    updateTotal();
  });

  selectAll?.addEventListener("change", () => {
    if (selectAll.checked) {
      for (const trip of candidates) {
        const id = Number(trip.id);
        if (picked.has(id)) continue;
        const remaining = remainingOf(trip);
        picked.set(id, { trip, remaining, mode: "كلي", amount: String(round2(remaining)) });
      }
    } else {
      for (const trip of candidates) picked.delete(Number(trip.id));
    }
    renderBody();
  });

  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadCandidates, 240);
  });

  sortSelect.addEventListener("change", () => {
    sortOrder = sortSelect.value === "asc" ? "asc" : "desc";
    loadCandidates();
  });

  wrap.querySelector("[data-close]").addEventListener("click", () => {
    clearTimeout(searchTimer);
    close();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const rows = [...picked.values()];
    if (!rows.length) {
      toast("اختر رحلة واحدة على الأقل.", "warning");
      return;
    }
    const allocations = [];
    for (const item of rows) {
      const amount = round2(item.amount);
      if (amount <= 0 || amount > item.remaining + 0.009) {
        toast(`مبلغ التوريد للرحلة #${item.trip?.trip_no || ""} غير صحيح.`, "warning");
        return;
      }
      allocations.push({ trip_id: Number(item.trip.id), amount });
    }
    const payload = formToObject(form);
    payload.trip_ids = allocations.map((item) => item.trip_id);
    payload.allocations = allocations;
    setBusy(submit, true, "جارٍ الإنشاء...");
    try {
      const result = await api.post("/api/orders", payload);
      toast(`تم إنشاء الإذن ${result.order.order_no} وإضافته إلى التنبيهات.`, "success");
      window.dispatchEvent(new Event("sidebar:refresh"));
      clearTimeout(searchTimer);
      close();
      await ordersPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });

  updateTotal();
  await loadCandidates();
}

async function exportOrders(page) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(page.filters)) if (value) params.set(key, value);
  params.set("limit", "500");
  try {
    const data = await api.get(`/api/orders?${params.toString()}`);
    const rows = [
      ["رقم الإذن", "التاريخ", "المحاسب", "الرحلات", "الإجمالي", "الحالة", "ملاحظات"],
      ...(data.items || []).map((item) => [
        item.order_no, item.date, item.accountant || "", item.trips_count ?? item.trip_count ?? 0,
        item.total, item.status, item.notes || "",
      ]),
    ];
    downloadCsv("advance-orders.csv", rows);
    toast("تم تنزيل ملف CSV.", "success");
  } catch (error) {
    toast(error.message, "error");
  }
}

export async function renderOrders() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  const canBulk = hasPerm("orderDelete");
  ordersPage = new ListPage({
    root: outlet,
    id: "orders",
    storageKey: "transport-orders",
    sortable: true,
    title: "أذون التوريد",
    subtitle: "تجميع الرحلات المعتمدة في أذون توريد للعملاء، مع متابعة التوريد والاستلام.",
    addButton: hasPerm("orderAdd") ? `<button class="btn btn-primary" type="button" data-list-add>+ إذن توريد</button>` : "",
    toolbarExtra: `<button class="btn btn-ghost" type="button" data-export>CSV</button>`,
    searchPlaceholder: "رقم الإذن، المحاسب، ملاحظات...",
    filters: { q: "", status: "", statuses: "", from: "", to: "" },
    filterTitle: "تصفية أذون التوريد",
    filterLabels: { from: "من تاريخ", to: "إلى تاريخ", status: "الحالة", statuses: "حالات الاستلام" },
    filterDisplay: (key, value) => key === "statuses"
      ? String(value || "").split(",").map((part) => RECEIVING_STATUSES.find(([k]) => k === part)?.[1] || part).filter(Boolean).join(" + ")
      : value,
    filterBody: (page) => {
      const selected = String(page.filters.statuses || "").split(",").filter(Boolean);
      return `<details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(page.filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(page.filters.to)}">`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>حالة الاستلام (اختيار متعدد) <span class="muted">⌄</span></summary>
      <div class="filter-group-body"><div class="filter-options">
        ${RECEIVING_STATUSES.map(([key, label]) => `<label class="filter-radio"><input type="checkbox" name="statuses" value="${esc(key)}" ${selected.includes(key) ? "checked" : ""}><span>${esc(label)}</span></label>`).join("")}
      </div>
      <p class="hint">يمكن اختيار أكثر من حالة معًا، مثل: بانتظار الاستلام + استلام جزئي.</p></div>
    </details>`;
    },
    collectFilters: (form, page) => ({
      from: String(form.querySelector('[name="from"]')?.value || "").trim(),
      to: String(form.querySelector('[name="to"]')?.value || "").trim(),
      status: "",
      statuses: [...form.querySelectorAll('input[name="statuses"]:checked')].map((input) => input.value).join(","),
    }),
    statusTabs: [{ value: "", label: "الكل" }, ...STATUSES.map((status) => ({ value: status, label: status }))],
    counts: {},
    columns: columnsFor(canBulk),
    rowId: (item) => item.order_no,
    cell: orderCell,
    actions: orderActions,
    actionLabel: (item) => `إجراءات الإذن ${item.order_no}`,
    detail: orderDetail,
    selection: canBulk,
    selectionActions: `<button class="btn btn-ghost btn-sm" type="button" data-bulk-action="cancel">إلغاء المحدد</button>`,
    canSelect: (item) => item.status !== "ملغي",
    totalSuffix: "إذن",
    clientPagination: false,
    empty: {
      icon: "🧾",
      title: "لا توجد أذون مطابقة",
      text: "أنشئ إذنًا جديدًا من الرحلات المعتمدة أو غيّر الفلاتر.",
    },
    fetch: async (page, params) => {
      const data = await api.get(`/api/orders?${params.toString()}`);
      return { items: data.items || [], total: Number(data.total ?? 0), counts: data.counts || {} };
    },
    onAction: async (action, item, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(item)));
        if (row) await page.toggleDetail(row, item);
        return;
      }
      if (action === "edit") {
        openOrderEdit(item);
        return;
      }
      if (action === "cancel") {
        await cancelOrders(page, [item]);
        return;
      }
      if (action === "print") {
        openPrint("order", item.order_no);
        return;
      }
      if (action === "wa") {
        openWhatsApp({ type: "order", ref: item.order_no, title: `إرسال واتساب — الإذن ${item.order_no}` });
      }
    },
    onSelectionAction: async (action, items, page) => {
      if (action === "cancel") await cancelOrders(page, items);
    },
    onMount: (page) => {
      page.root.querySelector("[data-list-add]")?.addEventListener("click", openOrderForm);
      page.root.querySelector("[data-export]")?.addEventListener("click", () => exportOrders(page));
      page.root.addEventListener("click", (event) => {
        const button = event.target.closest("[data-print-linked-receipt]");
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        openPrint("receipt", button.dataset.printLinkedReceipt);
      });
    },
  });
  await ordersPage.mount();
}
