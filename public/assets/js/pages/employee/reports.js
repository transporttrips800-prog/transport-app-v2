import { esc, number } from "../../core/format.js";
import { filterChipsHtml, openFilterDrawer } from "../../core/list-page.js?v=20261224a";
import { openPrint } from "../../core/print.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { debounce, field, formToObject, loadingBlock, toast } from "../../core/ui.js";

const SEARCH_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`;
const FILTER_ICON = `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`;

const CATEGORY_TABS = [
  ["all", "الكل"],
  ["operations", "التشغيل"],
  ["customers", "العملاء"],
  ["finance", "المالية"],
  ["control", "الرقابة"],
];

const KIND_LABELS = {
  combined: "الكشف الموحّد (الحالي)",
  trips: "كشف الرحلات",
  orders: "كشف أذون التوريد",
  receipts: "كشف سندات الاستلام",
  accounting: "كشف الحساب المحاسبي",
};

const REPORTS = [
  { key: "trips", title: "كشف الرحلات", description: "كل الرحلات مع المسار والسائق والعميل والمبالغ والحوافز.", icon: "🚚", permission: "tripView", category: "operations" },
  { key: "orders", title: "أذون التوريد", description: "الأذون وقيمتها وحالتها وعدد رحلاتها.", icon: "📋", permission: "orderView", category: "operations" },
  { key: "receipts", title: "سندات الاستلام", description: "المبالغ المستلمة وطريقة الدفع والمستلم.", icon: "🧾", permission: "receiptView", category: "finance" },
  { key: "vouchers", title: "سندات الحوافز", description: "الحوافز المجمعة وحالتها وإجمالياتها.", icon: "💸", permission: "voucherView", category: "finance" },
  { key: "expenses", title: "المصروفات", description: "المصروفات وهل تم استردادها أو تحصيلها من العميل.", icon: "🧮", permission: "expenseView", category: "finance" },
  { key: "oil", title: "الصيانة والزيوت", description: "غيارات الزيت والعدادات والتكاليف.", icon: "🛠️", permission: "oilView", category: "operations" },
  { key: "statement", title: "كشوف العملاء", description: "الكشف الموحّد أو كشف الرحلات/الأذون/الاستلام/الحساب المحاسبي.", icon: "📑", needsCustomer: true, permission: "statementView", category: "customers" },
  { key: "incentiveDiffs", title: "فروق الحوافز", description: "الفروق الناتجة عن تعديل الحوافز أو العمولات بعد الصرف.", icon: "⚖️", permission: "voucherView", category: "finance" },
  { key: "damages", title: "التلفيات والأقساط", description: "التلفيات وحصص الشركة والسائق والأقساط المتبقية.", icon: "🧯", permission: "damageView", category: "finance" },
  { key: "audit", title: "المطابقة والتدقيق", description: "طباعة نتائج فحوص المطابقة الداخلية حسب الفترة.", icon: "🛡️", permission: "auditCenter", category: "control", hideWhenDenied: true },
  { key: "audit-center", title: "مركز التدقيق", description: "فحص التوريدات والاستلامات والحوافز والأرصدة وإضافة الملاحظات والتسويات.", icon: "🔎", action: "link", permission: "auditCenter", category: "control", hideWhenDenied: true },
];

const RECEIVING_FILTER_OPTIONS = [
  ["pending", "بانتظار الاستلام"],
  ["partial", "استلام جزئي"],
  ["complete", "مكتمل"],
];

let filters = { from: "", to: "", driver_id: "", customer_id: "", kind: "combined", sort: "desc", statuses: [] };
let searchQuery = "";
let activeCategory = "all";

function categoryLabel(value) {
  return CATEGORY_TABS.find(([key]) => key === value)?.[1] || "الكل";
}

function kindLabel(value) {
  return KIND_LABELS[value] || KIND_LABELS.combined;
}

function driverOptions(selected = "") {
  return [`<option value="">كل السائقين</option>`, ...(state.refs?.drivers || []).map((driver) => {
    const value = String(driver.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(driver.name)}</option>`;
  })].join("");
}

function customerOptions(selected = "") {
  return [`<option value="">كل العملاء</option>`, ...(state.refs?.customers || []).map((customer) => {
    const value = String(customer.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(customer.name)}</option>`;
  })].join("");
}

function reportCard({ key, title, description, icon, action = "print", needsCustomer = false, permission = "", category = "" }) {
  const allowed = !permission || hasPerm(permission);
  return `<article class="report-card ${allowed ? "" : "disabled"}" data-report="${esc(key)}" data-category="${esc(category)}" ${needsCustomer ? 'data-needs-customer="1"' : ""} ${action === "link" ? 'data-link="1"' : ""}>
    <div class="report-icon" aria-hidden="true">${icon}</div>
    <div class="report-copy">
      <h4>${esc(title)}</h4>
      <p>${esc(description)}</p>
    </div>
    <button class="btn btn-primary btn-sm" type="button" ${allowed ? "" : "disabled"} data-report-run="${esc(key)}">
      ${action === "link" ? "فتح" : "طباعة"}
    </button>
  </article>`;
}

function visibleReports() {
  return REPORTS.filter((report) => !(report.hideWhenDenied && !hasPerm(report.permission)));
}

function matchedReports() {
  const q = searchQuery.trim().toLowerCase();
  return visibleReports().filter((report) => {
    if (!q) return true;
    return [report.title, report.description, report.key, categoryLabel(report.category)]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

function activeFilterEntries() {
  const entries = [];
  if (activeCategory !== "all") {
    entries.push({ key: "category", label: "القسم", value: categoryLabel(activeCategory) });
  }
  if (searchQuery) entries.push({ key: "q", label: "بحث", value: searchQuery });
  if (filters.from) entries.push({ key: "from", label: "من", value: filters.from });
  if (filters.to) entries.push({ key: "to", label: "إلى", value: filters.to });
  if (filters.driver_id) {
    const driver = state.refs?.drivers?.find((entry) => String(entry.id) === String(filters.driver_id));
    entries.push({ key: "driver_id", label: "السائق", value: driver?.name || filters.driver_id });
  }
  if (filters.customer_id) {
    const customer = state.refs?.customers?.find((entry) => String(entry.id) === String(filters.customer_id));
    entries.push({ key: "customer_id", label: "العميل", value: customer?.name || filters.customer_id });
  }
  if (filters.kind && filters.kind !== "combined") {
    entries.push({ key: "kind", label: "نوع الكشف", value: kindLabel(filters.kind) });
  }
  if (filters.statuses?.length) {
    entries.push({
      key: "statuses",
      label: "حالة الاستلام",
      value: filters.statuses.map((key) => RECEIVING_FILTER_OPTIONS.find(([value]) => value === key)?.[1] || key).join(" + "),
    });
  }
  if (filters.sort === "asc") {
    entries.push({ key: "sort", label: "الترتيب", value: "الأقدم أولاً" });
  }
  return entries;
}

function renderReportsTabs() {
  const box = document.getElementById("reports-category-tabs");
  if (!box) return;
  const matched = matchedReports();
  const counts = { all: matched.length };
  for (const report of matched) counts[report.category] = (counts[report.category] || 0) + 1;
  box.innerHTML = CATEGORY_TABS.map(([value, label]) => `<button type="button" class="status-chip ${activeCategory === value ? "active" : ""}" data-report-category="${esc(value)}">
    ${esc(label)}<b>${number(counts[value] || 0)}</b>
  </button>`).join("");
}

function renderReportsGrid() {
  const grid = document.getElementById("reports-grid");
  if (!grid) return;
  const reports = matchedReports().filter((report) => activeCategory === "all" || report.category === activeCategory);
  if (!reports.length) {
    grid.innerHTML = `<div class="empty-list" style="grid-column:1/-1">
      <div class="empty-icon" aria-hidden="true">🔎</div>
      <strong>لا توجد تقارير مطابقة</strong>
      <p>جرّب كلمة بحث أخرى أو غيّر القسم والفلاتر.</p>
      <button class="btn btn-soft" type="button" data-reports-clear-all>مسح البحث والفلاتر</button>
    </div>`;
    return;
  }
  grid.innerHTML = reports.map((report) => reportCard(report)).join("");
}

function renderReportsActiveFilters() {
  const box = document.getElementById("reports-active-filters");
  const badge = document.getElementById("reports-filter-count");
  const entries = activeFilterEntries();
  if (badge) {
    badge.hidden = entries.length === 0;
    badge.textContent = String(entries.length);
  }
  if (box) box.innerHTML = filterChipsHtml(entries);
}

function renderReportsContent() {
  renderReportsTabs();
  renderReportsGrid();
  renderReportsActiveFilters();
}

function clearReportFilter(key) {
  if (key === "q") {
    searchQuery = "";
    const input = document.getElementById("reports-search");
    if (input) input.value = "";
    return;
  }
  if (key === "category") {
    activeCategory = "all";
    return;
  }
  if (key === "kind") {
    filters.kind = "combined";
    return;
  }
  if (key === "sort") {
    filters.sort = "desc";
    return;
  }
  if (key === "statuses") {
    filters.statuses = [];
    return;
  }
  filters[key] = "";
}

function clearAllReportFilters() {
  searchQuery = "";
  activeCategory = "all";
  filters = { from: "", to: "", driver_id: "", customer_id: "", kind: "combined", sort: "desc", statuses: [] };
  const input = document.getElementById("reports-search");
  if (input) input.value = "";
  renderReportsContent();
}

function openReportsFilters() {
  openFilterDrawer({
    title: "تصفية التقارير",
    subtitle: "حدد الفترة والسائق والعميل ونوع الكشف ثم اضغط تطبيق.",
    body: `<details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(filters.to)}">`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>السائق <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("السائق", `<select name="driver_id">${driverOptions(filters.driver_id)}</select>`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>العميل ونوع الكشف <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("العميل (للكشوف)", `<select name="customer_id">${customerOptions(filters.customer_id)}</select>`)}</div>
        <div class="filter-field">${field("نوع كشف العميل", `<select name="kind">
          ${Object.entries(KIND_LABELS).map(([value, label]) => `<option value="${esc(value)}" ${filters.kind === value ? "selected" : ""}>${esc(label)}</option>`).join("")}
        </select>`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>حالة الاستلام (اختيار متعدد) <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-options">
          ${RECEIVING_FILTER_OPTIONS.map(([value, label]) => `<label class="filter-radio"><input type="checkbox" name="statuses" value="${value}" ${(filters.statuses || []).includes(value) ? "checked" : ""}><span>${esc(label)}</span></label>`).join("")}
        </div>
        <p class="hint">يمكن اختيار أكثر من حالة معًا، مثل: بانتظار الاستلام + استلام جزئي. تُطبق على التقارير وكشوف الطباعة والتصدير.</p>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>ترتيب النتائج <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("الترتيب", `<select name="sort">
          <option value="desc" ${filters.sort !== "asc" ? "selected" : ""}>الأحدث أولاً</option>
          <option value="asc" ${filters.sort === "asc" ? "selected" : ""}>الأقدم أولاً</option>
        </select>`)}</div>
      </div>
    </details>`,
    onSubmit: (form, close) => {
      const values = formToObject(form);
      if (values.from && values.to && values.from > values.to) {
        toast("تاريخ البداية يجب أن يكون قبل تاريخ النهاية.", "warning");
        return;
      }
      filters = {
        ...filters,
        from: values.from || "",
        to: values.to || "",
        driver_id: values.driver_id || "",
        customer_id: values.customer_id || "",
        kind: values.kind || "combined",
        sort: values.sort === "asc" ? "asc" : "desc",
        statuses: [...form.querySelectorAll('input[name="statuses"]:checked')].map((input) => input.value),
      };
      close();
      renderReportsContent();
    },
  });
}

function exportReport(key) {
  const common = {
    from: filters.from,
    to: filters.to,
    driver_id: filters.driver_id,
    sort: filters.sort || "desc",
    statuses: (filters.statuses || []).join(","),
  };
  switch (key) {
    case "trips":
      return openPrint("trips", "", common);
    case "orders":
      return openPrint("orders", "", common);
    case "receipts":
      return openPrint("receipts", "", common);
    case "vouchers":
      return openPrint("vouchers", "", common);
    case "expenses":
      return openPrint("expenses", "", common);
    case "oil":
      return openPrint("oil", "", common);
    case "oilAll":
      return openPrint("oilAll", "", common);
    case "statement": {
      if (!filters.customer_id) {
        toast("اختر العميل أولًا لطباعة كشف الحساب.", "warning");
        return null;
      }
      return openPrint("statement", filters.customer_id, {
        from: filters.from,
        to: filters.to,
        kind: filters.kind,
      });
    }
    case "incentiveDiffs":
      return openPrint("incentiveDiffs", "", { from: filters.from, to: filters.to, driver_id: filters.driver_id });
    case "damages":
      return openPrint("damages", "", { from: filters.from, to: filters.to, driver_id: filters.driver_id });
    case "audit":
      return openPrint("audit", "", { from: filters.from, to: filters.to });
    case "audit-center":
      window.location.hash = "#/audit-center";
      return null;
    default:
      return null;
  }
}

export async function renderReports() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs().catch(() => null);
  outlet.innerHTML = `<div class="list-page" id="reports-page">
    <div class="list-head">
      <div class="list-title">
        <h2>مركز التقارير والطباعة</h2>
        <p>اختر التقرير المطلوب وحدد الفترة والسائق والعميل، ثم اطبعه أو صدّره من نافذة الطباعة.</p>
      </div>
      <div class="list-actions">
        ${hasPerm("auditCenter") ? `<a class="btn btn-ghost" href="#/audit-center">مركز التدقيق والمطابقة</a>` : ""}
      </div>
    </div>
    <div class="status-strip report-nav" id="reports-category-tabs"></div>
    <div class="list-panel">
      <div class="list-toolbar">
        <label class="list-search">${SEARCH_ICON}<input id="reports-search" type="search" value="${esc(searchQuery)}" placeholder="ابحث باسم التقرير أو القسم..." autocomplete="off"></label>
        <button class="btn btn-ghost filter-btn" id="reports-filter-btn" type="button">${FILTER_ICON}<span>فلاتر</span><span class="filter-count" id="reports-filter-count" hidden></span></button>
      </div>
      <div class="active-filters" id="reports-active-filters"></div>
      <div class="report-grid" id="reports-grid"></div>
      <p class="hint">التقارير تُفتح في صفحة طباعة مستقلة؛ استخدم زر الطباعة داخلها. لا تُغيّر هذه الصفحة أي بيانات.</p>
    </div>
  </div>`;

  const searchInput = outlet.querySelector("#reports-search");
  searchInput.addEventListener("input", debounce(() => {
    searchQuery = searchInput.value.trim();
    renderReportsContent();
  }, 220));
  outlet.querySelector("#reports-filter-btn").addEventListener("click", openReportsFilters);
  outlet.querySelector("#reports-category-tabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-report-category]");
    if (!button) return;
    activeCategory = button.dataset.reportCategory || "all";
    renderReportsContent();
  });
  outlet.querySelector("#reports-active-filters").addEventListener("click", (event) => {
    if (event.target.closest("[data-clear-all]")) {
      clearAllReportFilters();
      return;
    }
    const button = event.target.closest("[data-clear-filter]");
    if (!button) return;
    clearReportFilter(button.dataset.clearFilter);
    renderReportsContent();
  });
  outlet.querySelector("#reports-grid").addEventListener("click", (event) => {
    if (event.target.closest("[data-reports-clear-all]")) {
      clearAllReportFilters();
      return;
    }
    const button = event.target.closest("[data-report-run]");
    if (!button || button.disabled) return;
    const card = button.closest("[data-report]");
    if (card?.dataset.link === "1") {
      window.location.hash = "#/audit-center";
      return;
    }
    exportReport(button.dataset.reportRun);
  });
  renderReportsContent();
}
