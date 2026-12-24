import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { ListPage, downloadCsv } from "../../core/list-page.js?v=20261224a";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { confirmDialog, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

let oilPage = null;
let oilStatusesCache = [];
let oilStatusFilter = "all";

const OIL_STATUS_FILTERS = [
  { key: "all", label: "الكل", tone: "" },
  { key: "overdue", label: "متأخر", tone: "danger" },
  { key: "approaching", label: "قريب من الغيار", tone: "warning" },
  { key: "no_record", label: "بدون سجل", tone: "neutral" },
];

try {
  const stored = sessionStorage.getItem("transport-oil-alert-filter");
  if (OIL_STATUS_FILTERS.some((item) => item.key === stored)) oilStatusFilter = stored;
} catch {}

function persistOilStatusFilter() {
  try { sessionStorage.setItem("transport-oil-alert-filter", oilStatusFilter); } catch {}
}

function oilStatusKind(truck) {
  if (truck?.alert_kind) return truck.alert_kind;
  const status = String(truck?.status || "");
  if (status === "متأخر") return "overdue";
  if (status === "تنبيه") return "approaching";
  if (status === "لا يوجد سجل") return "no_record";
  return "";
}

function filteredOilStatuses() {
  if (oilStatusFilter === "all") return oilStatusesCache;
  return oilStatusesCache.filter((truck) => oilStatusKind(truck) === oilStatusFilter);
}

function oilAlertStripHtml(statuses) {
  const counts = OIL_STATUS_FILTERS.reduce((acc, item) => {
    acc[item.key] = item.key === "all"
      ? statuses.length
      : statuses.filter((truck) => oilStatusKind(truck) === item.key).length;
    return acc;
  }, {});
  return `<div class="oil-alert-strip" role="group" aria-label="تصفية حالة زيوت الشاحنات">
    <span class="oil-alert-strip-label">حالة الزيوت</span>
    ${OIL_STATUS_FILTERS.map((item) => `<button class="oil-filter-chip ${item.tone} ${oilStatusFilter === item.key ? "active" : ""}" type="button" data-oil-status-filter="${item.key}" aria-pressed="${oilStatusFilter === item.key}">
      <span>${esc(item.label)}</span><b>${number(counts[item.key] || 0)}</b>
    </button>`).join("")}
  </div>`;
}

function truckOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.trucks || []).map((truck) => {
      const value = String(truck.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(truck.plate)}${truck.make ? ` — ${esc(truck.make)}` : ""}</option>`;
    }),
  ].join("");
}

function driverOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.drivers || []).map((driver) => {
      const value = String(driver.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(driver.name)}</option>`;
    }),
  ].join("");
}

function openOilForm(item = null, truck = null) {
  const isEdit = Boolean(item);
  const current = item || {};
  const body = `<form id="oil-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${esc(current.date || today())}">`)}
      ${field("الشاحنة", `<select name="truck_id" required>${truckOptions(current.plate ?? truck?.truck_id ?? "")}</select>`)}
      ${field("قراءة العداد", `<input name="odometer_reading" type="number" min="0" step="0.01" required value="${esc(current.odometer_reading ?? truck?.current_reading ?? "")}">`)}
    </div>
    <div class="field-row-3">
      ${field("الفاصل (كم)", `<input name="interval" type="number" min="0" step="1" value="${esc(current.interval ?? truck?.interval ?? 10000)}">`)}
      ${field("القراءة القادمة", `<input name="next_reading" type="number" min="0" step="0.01" value="${esc(current.next_reading ?? truck?.next_reading ?? "")}" placeholder="تُحسب تلقائيًا">`)}
      ${field("التكلفة", `<input name="cost" type="number" min="0" step="0.01" value="${esc(current.cost ?? 0)}">`)}
    </div>
    <div class="field-row-3">
      ${field("نوع الزيت", `<input name="oil_type" maxlength="100" value="${esc(current.oil_type || "")}">`)}
      ${field("الفلتر", `<input name="filter" maxlength="100" value="${esc(current.filter || "")}">`)}
      ${field("الورشة", `<input name="workshop" maxlength="200" value="${esc(current.workshop || "")}">`)}
    </div>
    <div class="field-row">
      ${field("السائق", `<select name="driver_id">${driverOptions(current.driver_id || "")}</select>`)}
      ${field("ملاحظات", `<input name="notes" maxlength="1000" value="${esc(current.notes || "")}">`)}
    </div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: isEdit ? `تعديل غيار زيت #${current.id}` : "تسجيل غيار زيت",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="oil-form">${isEdit ? "حفظ التعديل" : "حفظ الغيار"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#oil-form");
  const odometer = form.querySelector("[name=odometer_reading]");
  const interval = form.querySelector("[name=interval]");
  const next = form.querySelector("[name=next_reading]");
  const syncNext = () => {
    if (current.next_reading && isEdit && !next.dataset.touched) return;
    const base = Number(odometer.value || 0);
    const gap = Number(interval.value || 0);
    if (base && gap) next.value = String(base + gap);
  };
  odometer.addEventListener("input", syncNext);
  interval.addEventListener("input", syncNext);
  next.addEventListener("input", () => { next.dataset.touched = "1"; });
  if (!isEdit) syncNext();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(form);
      if (isEdit) await api.patch(`/api/oil/${current.id}`, payload);
      else await api.post("/api/oil", payload);
      toast(isEdit ? "تم تحديث غيار الزيت." : "تم تسجيل غيار الزيت.", "success");
      close();
      await oilPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function openOdometerForm(truck = null) {
  const body = `<form id="odo-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
      ${field("الشاحنة", `<select name="truck_id" required>${truckOptions(truck?.truck_id || "")}</select>`)}
      ${field("قراءة العداد", `<input name="reading" type="number" min="0" step="0.01" required value="${esc(truck?.current_reading ?? "")}">`)}
    </div>
    ${field("ملاحظات", `<input name="notes" maxlength="1000">`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "تسجيل قراءة عداد",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="odo-form">حفظ القراءة</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  modalBody.querySelector("#odo-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      await api.post("/api/oil/odometer", formToObject(event.currentTarget));
      toast("تم حفظ قراءة العداد.", "success");
      close();
      await oilPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function showOilStatus(truck) {
  openModal({
    title: `حالة زيوت الشاحنة ${truck.plate || ""}`,
    body: `<div class="detail-grid">
      <div class="item"><span>الشاحنة</span><strong>${esc(truck.plate || "—")}</strong></div>
      <div class="item"><span>الماركة والموديل</span><strong>${esc([truck.make, truck.model].filter(Boolean).join(" ") || "—")}</strong></div>
      <div class="item"><span>آخر غيار</span><strong>${date(truck.last_date)}</strong></div>
      <div class="item"><span>آخر قراءة</span><strong class="num">${number(truck.last_reading)}</strong></div>
      <div class="item"><span>القراءة الحالية</span><strong class="num">${number(truck.current_reading)}</strong></div>
      <div class="item"><span>الفاصل</span><strong class="num">${number(truck.interval)}</strong></div>
      <div class="item"><span>القراءة القادمة</span><strong class="num">${number(truck.next_reading)}</strong></div>
      <div class="item"><span>المتبقي</span><strong class="num">${number(truck.remain)}</strong></div>
      <div class="item"><span>الحالة</span><strong>${badge(truck.status)}</strong></div>
    </div>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
    onMount: ({ wrap, close }) => wrap.querySelector("[data-close]")?.addEventListener("click", close),
  });
}

function oilStatusTableHtml(statuses, totalCount = statuses.length) {
  if (!totalCount) {
    return `<div class="empty-list compact-empty" style="padding:16px"><strong>لا توجد شاحنات مسجلة</strong><p>أضف الشاحنات من الجداول المرجعية.</p></div>`;
  }
  if (!statuses.length) {
    const label = OIL_STATUS_FILTERS.find((item) => item.key === oilStatusFilter)?.label || "";
    return `<div class="empty-list compact-empty" style="padding:16px"><strong>لا توجد شاحنات ضمن «${esc(label)}»</strong><p>غيّر الفلتر أو اختر «الكل» لعرض جميع الشاحنات.</p></div>`;
  }
  return `<div class="oil-status-table-wrap">
  <table class="oil-status-table">
    <thead><tr>
      <th>الشاحنة</th>
      <th class="hide-lg">الماركة</th>
      <th class="hide-md">آخر غيار</th>
      <th class="hide-lg">آخر قراءة</th>
      <th class="hide-sm">القراءة الحالية</th>
      <th class="hide-md">الفاصل</th>
      <th class="hide-lg">القادمة</th>
      <th>المتبقي</th>
      <th>الحالة</th>
      <th>إجراء</th>
    </tr></thead>
    <tbody>${statuses.map((truck) => `<tr>
      <td>
        <button class="plate-link" type="button" data-oil-status-view="${truck.truck_id}">${esc(truck.plate)}</button>
        <small class="mobile-only">عداد: ${number(truck.current_reading)}</small>
      </td>
      <td class="hide-lg">${esc([truck.make, truck.model].filter(Boolean).join(" ") || "—")}</td>
      <td class="hide-md">${date(truck.last_date)}</td>
      <td class="hide-lg num">${number(truck.last_reading)}</td>
      <td class="hide-sm num">${number(truck.current_reading)}</td>
      <td class="hide-md num">${number(truck.interval)}</td>
      <td class="hide-lg num">${number(truck.next_reading)}</td>
      <td class="num">${number(truck.remain)}</td>
      <td>${badge(truck.status)}</td>
      <td><div class="pill-row">
        <button class="btn btn-soft btn-sm hide-sm" type="button" data-oil-status-view="${truck.truck_id}">تفاصيل</button>
        <button class="btn btn-soft btn-sm" type="button" data-oil-truck="${truck.truck_id}">غيار</button>
      </div></td>
    </tr>`).join("")}</tbody>
  </table>
  </div>`;
}

function bindOilStatusActions(statuses) {
  const box = document.getElementById("oil-status-card");
  if (!box) return;
  box.querySelectorAll("[data-oil-status-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const truck = statuses.find((row) => Number(row.truck_id) === Number(button.dataset.oilStatusView));
      if (truck) showOilStatus(truck);
    });
  });
  box.querySelectorAll("[data-oil-truck]").forEach((button) => {
    button.addEventListener("click", () => {
      const truck = statuses.find((row) => Number(row.truck_id) === Number(button.dataset.oilTruck));
      if (truck) openOilForm(null, truck);
    });
  });
}

function renderOilStatuses(statuses, summary = null) {
  oilStatusesCache = statuses || [];
  const filtered = filteredOilStatuses();
  const strip = document.getElementById("oil-alert-strip-wrap");
  if (strip) strip.innerHTML = oilStatusesCache.length ? oilAlertStripHtml(oilStatusesCache) : "";
  const details = document.getElementById("oil-status-details");
  if (details && oilStatusFilter !== "all" && oilStatusesCache.length) details.open = true;
  if (details) details.hidden = !oilStatusesCache.length;
  const caption = document.getElementById("oil-status-caption");
  if (caption) {
    const activeLabel = OIL_STATUS_FILTERS.find((item) => item.key === oilStatusFilter)?.label || "";
    caption.textContent = oilStatusFilter === "all"
      ? `${number(oilStatusesCache.length)} شاحنة`
      : `${number(filtered.length)} من ${number(oilStatusesCache.length)} — ${activeLabel}`;
  }
  const box = document.getElementById("oil-status-card");
  if (box) {
    box.innerHTML = oilStatusTableHtml(filtered, oilStatusesCache.length);
    bindOilStatusActions(filtered);
  }
  const summaryEl = document.getElementById("oil-history-summary");
  if (summaryEl && summary) summaryEl.textContent = `${number(summary.count || 0)} غيار — التكلفة: ${money(summary.cost || 0)}`;
}

const columns = [
  { key: "date", label: "التاريخ", always: true, className: "hide-sm", width: "96px" },
  { key: "truck_plate", label: "الشاحنة", always: true, className: "hide-sm", width: "105px" },
  { key: "oil_type", label: "نوع الزيت", always: true },
  { key: "workshop", label: "الورشة", className: "hide-lg", width: "140px" },
  { key: "odometer_reading", label: "العداد", className: "hide-md num", width: "92px" },
  { key: "interval", label: "الفاصل", className: "hide-lg num", width: "76px" },
  { key: "next_reading", label: "القادم", className: "hide-md num", width: "92px" },
  { key: "cost", label: "التكلفة", always: true, className: "amount-cell", width: "100px" },
  { key: "driver", label: "السائق", className: "hide-lg", width: "120px" },
  { key: "notes", label: "ملاحظات", className: "hide-lg", width: "170px" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function oilCell(item, column) {
  switch (column.key) {
    case "date":
      return date(item.date);
    case "truck_plate":
      return esc(item.truck_plate || item.plate || "—");
    case "oil_type":
      return `<div class="trip-no">${esc(item.oil_type || "—")}
        <small class="mobile-only">${esc(item.truck_plate || item.plate || "")} · ${date(item.date)}</small>
      </div>`;
    case "workshop":
      return esc(item.workshop || "—");
    case "odometer_reading":
      return number(item.odometer_reading);
    case "interval":
      return number(item.interval);
    case "next_reading":
      return number(item.next_reading);
    case "cost":
      return money(item.cost);
    case "driver":
      return esc(item.driver || "—");
    case "notes":
      return `<span class="muted">${esc(item.notes || "—")}</span>`;
    default:
      return "";
  }
}

function oilActions(item) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    hasPerm("oilEdit") ? { label: "تعديل الغيار", action: "edit", icon: "✏️" } : null,
    hasPerm("oilDelete") ? { label: "حذف الغيار", action: "delete", icon: "🗑️", danger: true } : null,
  ].filter(Boolean);
}

function oilDetail(item) {
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">غيار زيت</span><h4>#${esc(item.id)} — ${esc(item.truck_plate || item.plate || "")}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("oilEdit") ? `<button class="btn btn-ghost" type="button" data-action="edit" data-id="${esc(item.id)}">تعديل</button>` : ""}
      ${hasPerm("oilDelete") ? `<button class="btn btn-ghost" type="button" data-action="delete" data-id="${esc(item.id)}">حذف</button>` : ""}
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>التاريخ</span><strong>${date(item.date)}</strong></div>
    <div class="detail-kv"><span>الشاحنة</span><strong>${esc(item.truck_plate || item.plate || "—")}</strong></div>
    <div class="detail-kv"><span>نوع الزيت</span><strong>${esc(item.oil_type || "—")}</strong></div>
    <div class="detail-kv"><span>الفلتر</span><strong>${esc(item.filter || "—")}</strong></div>
    <div class="detail-kv"><span>الورشة</span><strong>${esc(item.workshop || "—")}</strong></div>
    <div class="detail-kv"><span>قراءة العداد</span><strong>${number(item.odometer_reading)}</strong></div>
    <div class="detail-kv"><span>الفاصل</span><strong>${number(item.interval)}</strong></div>
    <div class="detail-kv"><span>القراءة القادمة</span><strong>${number(item.next_reading)}</strong></div>
    <div class="detail-kv"><span>التكلفة</span><strong>${money(item.cost)}</strong></div>
    <div class="detail-kv"><span>السائق</span><strong>${esc(item.driver || "—")}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(item.notes || "—")}</strong></div>
  </div>`;
}

async function deleteOil(page, item) {
  if (!(await confirmDialog({ title: "حذف غيار الزيت", message: "هل تريد حذف هذا السجل؟", confirmText: "حذف", danger: true }))) return;
  try {
    await api.delete(`/api/oil/${item.id}`);
    toast("تم حذف سجل الغيار.", "success");
    await page.reload();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function exportOil(page) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(page.filters)) if (value) params.set(key, value);
  params.set("limit", "500");
  try {
    const data = await api.get(`/api/oil?${params.toString()}`);
    downloadCsv("oil-history.csv", [
      ["التاريخ", "الشاحنة", "نوع الزيت", "الفلتر", "الورشة", "العداد", "الفاصل", "القادم", "التكلفة", "السائق", "ملاحظات"],
      ...(data.items || []).map((item) => [
        item.date, item.truck_plate || item.plate, item.oil_type, item.filter, item.workshop,
        item.odometer_reading, item.interval, item.next_reading, item.cost, item.driver, item.notes,
      ]),
    ]);
    toast("تم تنزيل ملف CSV.", "success");
  } catch (error) {
    toast(error.message, "error");
  }
}

export async function renderOil() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  oilPage = new ListPage({
    root: outlet,
    id: "oil",
    storageKey: "transport-oil",
    title: "الصيانة وغيارات الزيت",
    subtitle: "متابعة حالة زيوت الشاحنات والعدادات وتكلفة الصيانة.",
    addButton: `${hasPerm("oilAdd") ? `<button class="btn btn-ghost" type="button" data-add-odometer>قراءة عداد</button>
      <button class="btn btn-primary" type="button" data-list-add>+ غيار زيت</button>` : ""}
      <button class="btn btn-ghost" type="button" data-print-list>طباعة السجل</button>`,
    toolbarExtra: `<button class="btn btn-ghost" type="button" data-export>CSV</button>`,
    searchPlaceholder: "الشاحنة، نوع الزيت، الورشة...",
    filters: { q: "", truck_id: "", from: "", to: "", sort: "desc" },
    sortable: true,
    filterTitle: "تصفية سجل الغيارات",
    filterLabels: { truck_id: "الشاحنة", from: "من تاريخ", to: "إلى تاريخ" },
    filterDisplay: (key, value) => key === "truck_id"
      ? (state.refs?.trucks?.find((truck) => String(truck.id) === String(value))?.plate || value)
      : value,
    filterBody: (page) => `<details class="filter-group" open>
      <summary>الشاحنة والفترة <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("الشاحنة", `<select name="truck_id">${truckOptions(page.filters.truck_id)}</select>`)}</div>
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(page.filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(page.filters.to)}">`)}</div>
      </div>
    </details>`,
    beforeTable: `<div class="oil-overview" id="oil-overview">
      <div id="oil-alert-strip-wrap"></div>
      <details class="oil-status-details" id="oil-status-details">
        <summary>
          <span>تفاصيل حالة زيوت الشاحنات</span>
          <span class="muted" id="oil-status-caption"></span>
        </summary>
        <div id="oil-status-card" class="oil-status-card"><div class="muted" style="padding:12px">جارٍ تحميل حالة الزيوت...</div></div>
      </details>
    </div>
    <div class="section-title"><h3>سجل الغيارات</h3><span class="muted" id="oil-history-summary"></span></div>`,
    columns,
    rowId: (item) => item.id,
    cell: oilCell,
    actions: oilActions,
    actionLabel: (item) => `إجراءات غيار الزيت ${item.id}`,
    detail: oilDetail,
    totalSuffix: "غيار",
    clientPagination: true,
    fetchLimit: 300,
    empty: {
      icon: "🛢️",
      title: "لا توجد غيارات مطابقة",
      text: "سجّل غيار زيت جديدًا أو غيّر الفلاتر.",
    },
    fetch: async (page, params) => {
      const data = await api.get(`/api/oil?${params.toString()}`);
      return {
        items: data.items || [],
        total: Number(data.total ?? 0),
        summary: data.summary || { cost: 0, count: 0 },
        statuses: data.statuses || [],
      };
    },
    onLoaded: (data) => renderOilStatuses(data.statuses || [], data.summary || {}),
    onAction: async (action, item, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(item)));
        if (row) await page.toggleDetail(row, item);
        return;
      }
      if (action === "edit") {
        openOilForm(item);
        return;
      }
      if (action === "delete") await deleteOil(page, item);
    },
    onMount: (page) => {
      page.root.querySelector("[data-list-add]")?.addEventListener("click", () => openOilForm());
      page.root.querySelector("[data-add-odometer]")?.addEventListener("click", () => openOdometerForm());
      page.root.querySelector("[data-print-list]")?.addEventListener("click", () => openPrint("oil", "", page.filters));
      page.root.querySelector("[data-export]")?.addEventListener("click", () => exportOil(page));
      page.root.querySelector("#oil-overview")?.addEventListener("click", (event) => {
        const button = event.target.closest("[data-oil-status-filter]");
        if (!button) return;
        const next = button.dataset.oilStatusFilter;
        if (!OIL_STATUS_FILTERS.some((item) => item.key === next)) return;
        oilStatusFilter = next;
        persistOilStatusFilter();
        renderOilStatuses(oilStatusesCache);
      });
    },
  });
  await oilPage.mount();
}
