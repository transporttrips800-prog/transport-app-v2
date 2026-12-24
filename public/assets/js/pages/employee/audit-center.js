import { api } from "../../core/api.js";
import { date, esc, money, number } from "../../core/format.js";
import { ListPage } from "../../core/list-page.js?v=20261224a";
import { openPrint } from "../../core/print.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

const SEVERITY_LABEL = { high: "عالية", medium: "متوسطة", low: "منخفضة" };
const SEVERITY_TONE = { high: "danger", medium: "warning", low: "info" };
const LEVEL_LABELS = { trip: "الرحلة", customer: "العميل", period: "الفترة", person: "الشخص / الوسيط" };

let auditPage = null;
let auditFamilies = [];
let auditLevels = [];

function driverFilterOptions(selected = "") {
  return [`<option value="">كل السائقين</option>`, ...(state.refs?.drivers || []).map((driver) => {
    const value = String(driver.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(driver.name)}</option>`;
  })].join("");
}

function customerFilterOptions(selected = "") {
  return [`<option value="">كل العملاء</option>`, ...(state.refs?.customers || []).map((customer) => {
    const value = String(customer.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(customer.name)}</option>`;
  })].join("");
}

function familyFilterOptions(selected = "") {
  return [`<option value="">كل العائلات</option>`, ...auditFamilies.map((family) => {
    const value = String(family.value);
    return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(family.label)}</option>`;
  })].join("");
}

function levelFilterOptions(selected = "") {
  const options = auditLevels.length
    ? auditLevels
    : Object.entries(LEVEL_LABELS).map(([value, label]) => ({ value, label }));
  return [`<option value="">كل المستويات</option>`, ...options.map((level) => {
    const value = String(level.value);
    return `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(level.label)}</option>`;
  })].join("");
}

const columns = [
  { key: "severity", label: "الخطورة", always: true, width: "86px" },
  { key: "family", label: "العائلة", className: "hide-lg", width: "150px" },
  { key: "title", label: "الملاحظة", always: true },
  { key: "ref", label: "المرجع", className: "hide-md num", width: "110px" },
  { key: "date", label: "التاريخ", className: "hide-lg", width: "96px" },
  { key: "party", label: "العميل / السائق", className: "hide-md", width: "140px" },
  { key: "expected", label: "المتوقع", className: "hide-lg num", width: "92px" },
  { key: "actual", label: "الفعلي", className: "hide-lg num", width: "92px" },
  { key: "difference", label: "الفرق", className: "hide-md num", width: "92px" },
  { key: "notes_count", label: "ملاحظات", className: "hide-sm", width: "74px" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function findingCell(item, column) {
  switch (column.key) {
    case "severity":
      return `<span class="badge ${SEVERITY_TONE[item.severity] || "info"}">${esc(SEVERITY_LABEL[item.severity] || item.severity || "—")}</span>`;
    case "family":
      return `${esc(item.family_label || item.family || "—")}<br><small class="muted">${esc(LEVEL_LABELS[item.level] || item.level || "—")}</small>`;
    case "title":
      return `<div class="trip-no"><strong>${esc(item.title || "—")}</strong><small class="mobile-only">${esc(item.family_label || item.family || "")}</small></div>`;
    case "ref":
      return esc(item.ref || "—");
    case "date":
      return item.date ? date(item.date) : "—";
    case "party":
      return `<div class="customer-cell"><strong>${esc(item.customer || "—")}</strong>${item.driver ? `<small>${esc(item.driver)}</small>` : ""}</div>`;
    case "expected":
      return money(item.expected);
    case "actual":
      return money(item.actual);
    case "difference":
      return `<span class="${Number(item.difference) < 0 ? "danger-text" : ""}">${money(item.difference)}</span>`;
    case "notes_count": {
      const count = (item.notes || []).length;
      return count ? `<span class="badge info">${number(count)}</span>` : `<span class="muted">—</span>`;
    }
    default:
      return "";
  }
}

function findingActions(item) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    hasPerm("auditNote") ? { label: "إضافة ملاحظة", action: "note", icon: "📝" } : null,
    hasPerm("auditSettle") ? { label: "تسجيل تسوية", action: "settle", icon: "⚖️" } : null,
  ].filter(Boolean);
}

function findingDetail(item) {
  const notes = item.notes || [];
  const notesHtml = notes.map((note) => `<div class="mini-row">
    <span>${esc(note.note)}<br><small class="muted">${esc(note.created_by || "")} · ${esc(note.status || "")}</small></span>
    <b>${date(note.created_at)}</b>
  </div>`).join("");
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">ملاحظة تدقيق · ${esc(item.family_label || item.family || "")}</span><h4>${esc(item.title || "")}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("auditNote") ? `<button class="btn btn-ghost" type="button" data-action="note" data-id="${esc(item.key)}">إضافة ملاحظة</button>` : ""}
      ${hasPerm("auditSettle") ? `<button class="btn btn-soft" type="button" data-action="settle" data-id="${esc(item.key)}">تسجيل تسوية</button>` : ""}
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>الخطورة</span><strong><span class="badge ${SEVERITY_TONE[item.severity] || "info"}">${esc(SEVERITY_LABEL[item.severity] || item.severity || "—")}</span></strong></div>
    <div class="detail-kv"><span>العائلة</span><strong>${esc(item.family_label || item.family || "—")}</strong></div>
    <div class="detail-kv"><span>المستوى</span><strong>${esc(LEVEL_LABELS[item.level] || item.level || "—")}</strong></div>
    <div class="detail-kv"><span>المرجع</span><strong class="num">${esc(item.ref || "—")}</strong></div>
    <div class="detail-kv"><span>التاريخ</span><strong>${item.date ? date(item.date) : "—"}</strong></div>
    <div class="detail-kv"><span>العميل / السائق</span><strong>${esc([item.customer, item.driver].filter(Boolean).join(" / ") || "—")}</strong></div>
    <div class="detail-kv"><span>المتوقع</span><strong class="num">${money(item.expected)}</strong></div>
    <div class="detail-kv"><span>الفعلي</span><strong class="num">${money(item.actual)}</strong></div>
    <div class="detail-kv"><span>الفرق</span><strong class="num ${Number(item.difference) < 0 ? "danger-text" : ""}">${money(item.difference)}</strong></div>
  </div>
  <div class="detail-block">
    <h5>تفاصيل الملاحظة</h5>
    <p class="muted" style="margin:0;line-height:1.8;font-size:.82rem">${esc(item.detail || "—")}</p>
  </div>
  <div class="detail-block">
    <h5>ملاحظات المراجعة (${number(notes.length)})</h5>
    <div class="mini-list">${notesHtml || `<div class="detail-empty">لا توجد ملاحظات سابقة.</div>`}</div>
  </div>`;
}

function openNoteDialog(item) {
  const notes = (item.notes || []).map((note) => `<div class="mini-row">
    <span>${esc(note.note)}<br><small class="muted">${esc(note.created_by || "")} · ${esc(note.status || "")}</small></span>
    <b>${date(note.created_at)}</b>
  </div>`).join("");
  const body = `<div class="mini-list" style="margin-bottom:12px">${notes || `<div class="detail-empty">لا توجد ملاحظات سابقة.</div>`}</div>
    <form id="audit-note-form">
      ${field("ملاحظة المراجعة", `<textarea name="note" required maxlength="2000" placeholder="اكتب سبب الملاحظة أو الإجراء المطلوب"></textarea>`)}
      ${field("الحالة", `<select name="status"><option value="ملاحظة">ملاحظة</option><option value="قيد المراجعة">قيد المراجعة</option><option value="مغلق">مغلق</option></select>`)}
    </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `ملاحظة — ${item.title}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>
      <button class="btn btn-primary" type="submit" form="audit-note-form">إضافة الملاحظة</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#audit-note-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      await api.post("/api/audit/notes", {
        ...formToObject(formEl),
        finding_key: item.key,
        family: item.family,
        level: item.level,
      });
      toast("تمت إضافة ملاحظة التدقيق.", "success");
      close();
      await auditPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

function openSettlementDialog(item) {
  const body = `<form id="audit-settle-form">
    <div class="alert info">${esc(item.title)} — ${esc(item.detail || "")}</div>
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required value="${new Date().toISOString().slice(0, 10)}">`)}
      ${field("المبلغ", `<input name="amount" type="number" min="0" step="0.01" required value="${esc(Math.abs(Number(item.difference || 0)) || Math.abs(Number(item.actual || 0)))}">`)}
      ${field("المرجع", `<input name="ref" maxlength="200" value="${esc(item.ref || "")}">`)}
    </div>
    ${field("البيان", `<textarea name="description" required maxlength="1000">تسوية تدقيق: ${esc(item.title)} — ${esc(item.detail || "")}</textarea>`)}
    <div class="field-row">
      ${field("الحساب المدين", `<input name="debit_account" maxlength="100" value="حساب التسويات">`)}
      ${field("الحساب الدائن", `<input name="credit_account" maxlength="100" value="حساب التسويات">`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000" placeholder="اختياري"></textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "قيد تسوية تدقيق",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="audit-settle-form">حفظ القيد</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#audit-settle-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      await api.post("/api/audit/settlements", {
        ...formToObject(formEl),
        finding_key: item.key,
        family: item.family,
      });
      toast("تم تسجيل قيد التسوية وإغلاق الملاحظة.", "success");
      close();
      await auditPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

export async function renderAuditCenter() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs().catch(() => null);
  auditPage = new ListPage({
    root: outlet,
    id: "audit-center",
    storageKey: "transport-audit-center",
    title: "مركز التدقيق والمطابقة",
    subtitle: "فحص داخلي للتوريدات والاستلامات والحوافز والأرصدة والتلفيات، مع ملاحظات وقيود تسوية.",
    addButton: `<a class="btn btn-ghost" href="#/reports">مركز التقارير</a>`,
    toolbarExtra: `<button class="btn btn-ghost" type="button" data-print-audit>طباعة النتائج</button>`,
    searchPlaceholder: "المرجع، عنوان الملاحظة، العميل، السائق...",
    filters: { q: "", status: "", family: "", level: "", driver_id: "", customer_id: "", from: "", to: "" },
    filterTitle: "تصفية نتائج التدقيق",
    filterLabels: {
      q: "بحث", from: "من تاريخ", to: "إلى تاريخ", family: "العائلة", level: "المستوى",
      driver_id: "السائق", customer_id: "العميل", status: "الخطورة",
    },
    filterDisplay: (key, value) => {
      if (key === "family") return auditFamilies.find((family) => String(family.value) === String(value))?.label || value;
      if (key === "level") return LEVEL_LABELS[value] || value;
      if (key === "driver_id") return state.refs?.drivers?.find((driver) => String(driver.id) === String(value))?.name || value;
      if (key === "customer_id") return state.refs?.customers?.find((customer) => String(customer.id) === String(value))?.name || value;
      if (key === "status") return SEVERITY_LABEL[value] || value;
      return value;
    },
    filterBody: (page) => `<details class="filter-group" open>
      <summary>نوع الملاحظة <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("عائلة الفحص", `<select name="family">${familyFilterOptions(page.filters.family)}</select>`)}</div>
        <div class="filter-field">${field("المستوى", `<select name="level">${levelFilterOptions(page.filters.level)}</select>`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>الطرف المعني <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("السائق", `<select name="driver_id">${driverFilterOptions(page.filters.driver_id)}</select>`)}</div>
        <div class="filter-field">${field("العميل", `<select name="customer_id">${customerFilterOptions(page.filters.customer_id)}</select>`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(page.filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(page.filters.to)}">`)}</div>
      </div>
    </details>`,
    statusTabs: [
      { value: "", label: "كل الخطورة" },
      { value: "high", label: "عالية" },
      { value: "medium", label: "متوسطة" },
      { value: "low", label: "منخفضة" },
    ],
    summaryHtml: (summary, page) => `<span class="status-chip">الملاحظات <b>${number(summary?.total ?? page.total)}</b></span>
      <span class="status-chip">مجموع الفروقات <b>${money(summary?.difference_total || 0)}</b></span>
      <span class="status-chip">على الرحلات <b>${number(summary?.by_level?.trip || 0)}</b></span>
      <span class="status-chip">على العملاء <b>${number(summary?.by_level?.customer || 0)}</b></span>
      <span class="status-chip">على الفترات <b>${number(summary?.by_level?.period || 0)}</b></span>
      <span class="status-chip">على الأشخاص <b>${number(summary?.by_level?.person || 0)}</b></span>`,
    columns,
    rowId: (item) => item.key,
    cell: findingCell,
    actions: findingActions,
    actionLabel: (item) => `إجراءات الملاحظة ${item.title || ""}`,
    detail: findingDetail,
    totalSuffix: "ملاحظة",
    clientPagination: true,
    fetchLimit: 1000,
    empty: {
      icon: "🛡️",
      title: "لا توجد ملاحظات مطابقة",
      text: "جرّب توسيع الفترة أو تغيير الفلاتر.",
    },
    fetch: async (page, params) => {
      const query = new URLSearchParams(params);
      const severity = query.get("status");
      if (severity) query.set("severity", severity);
      query.delete("status");
      const data = await api.get(`/api/audit/checks?${query.toString()}`);
      if (Array.isArray(data.families) && data.families.length) auditFamilies = data.families;
      if (Array.isArray(data.levels) && data.levels.length) auditLevels = data.levels;
      return {
        items: data.items || [],
        total: Number(data.summary?.total ?? (data.items || []).length),
        counts: data.counts || {},
        summary: data.summary || {},
      };
    },
    onAction: async (action, item, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(item)));
        if (row) await page.toggleDetail(row, item);
        return;
      }
      if (action === "note") {
        openNoteDialog(item);
        return;
      }
      if (action === "settle") openSettlementDialog(item);
    },
    onMount: (page) => {
      page.root.querySelector("[data-print-audit]")?.addEventListener("click", () => {
        openPrint("audit", "", {
          from: page.filters.from,
          to: page.filters.to,
          driver_id: page.filters.driver_id,
          customer_id: page.filters.customer_id,
          family: page.filters.family,
          level: page.filters.level,
          severity: page.filters.status,
          q: page.filters.q,
        });
      });
    },
  });
  await auditPage.mount();
}
