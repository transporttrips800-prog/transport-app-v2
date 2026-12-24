import { esc, number } from "./format.js";
import { actionMenu } from "./actions.js";
import { debounce, formToObject, toast } from "./ui.js";

const ICONS = {
  search: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>`,
  filter: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`,
  columns: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M9.5 5v14M14.5 5v14"/></svg>`,
  close: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>`,
  chevron: `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
};

export const LIST_PAGE_SIZES = [25, 50, 100];

// One listener for every list page: clicking outside an open columns panel
// closes it. The toggle itself stops propagation.
document.addEventListener("click", () => {
  document.querySelectorAll(".columns-pop:not([hidden])").forEach((pop) => {
    pop.hidden = true;
    pop.closest(".columns-wrap")?.querySelector("button")?.setAttribute("aria-expanded", "false");
  });
});

function readPageSize(storageKey) {
  try {
    const value = Number(localStorage.getItem(`${storageKey}-page-size`) || 25);
    return LIST_PAGE_SIZES.includes(value) ? value : 25;
  } catch {
    return 25;
  }
}

function persistPageSize(storageKey, value) {
  try {
    localStorage.setItem(`${storageKey}-page-size`, String(value));
  } catch {}
}

function readSort(storageKey, fallback = "desc") {
  try {
    const value = localStorage.getItem(`${storageKey}-sort`);
    if (value === "asc" || value === "desc") return value;
    return fallback === "asc" ? "asc" : "desc";
  } catch {
    return fallback === "asc" ? "asc" : "desc";
  }
}

function persistSort(storageKey, value) {
  try {
    localStorage.setItem(`${storageKey}-sort`, value === "asc" ? "asc" : "desc");
  } catch {}
}

function readHiddenColumns(storageKey, columns) {
  try {
    const raw = JSON.parse(localStorage.getItem(`${storageKey}-hidden-columns`) || "[]");
    const allowed = new Set(columns.filter((column) => !column.always && column.label).map((column) => column.key));
    return new Set((Array.isArray(raw) ? raw : []).filter((key) => allowed.has(key)));
  } catch {
    return new Set();
  }
}

function persistHiddenColumns(storageKey, hidden) {
  try {
    localStorage.setItem(`${storageKey}-hidden-columns`, JSON.stringify([...hidden]));
  } catch {}
}

function pagerHtml(current, pages) {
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

function skeletonHtml(columns) {
  const count = Math.max(5, Math.min(9, columns.length));
  return `<div class="table-skeleton" aria-hidden="true">
    ${Array.from({ length: 6 }).map(() => `<div class="skeleton-row" style="grid-template-columns:repeat(${count},minmax(0,1fr))">${Array.from({ length: count }).map(() => "<span></span>").join("")}</div>`).join("")}
  </div>`;
}

function statusTabsHtml(tabs, active, counts) {
  const hasCounts = counts && Object.keys(counts).length > 0;
  return tabs.map((tab) => {
    const isActive = String(active || "") === String(tab.value || "");
    const count = hasCounts ? (counts[tab.value] ?? 0) : undefined;
    return `<button type="button" class="status-chip ${isActive ? "active" : ""}" data-status="${esc(tab.value)}">
      ${esc(tab.label)}${count !== undefined ? `<b>${number(count)}</b>` : ""}
    </button>`;
  }).join("");
}

export function filterChipsHtml(entries) {
  return entries.map((entry) => `<span class="filter-chip">
      <span>${esc(entry.label)}</span><b>${esc(entry.value)}</b>
      <button type="button" data-clear-filter="${esc(entry.key)}" aria-label="إزالة ${esc(entry.label)}">×</button>
    </span>`).join("") + (entries.length > 1 ? `<button type="button" class="clear-all-filters" data-clear-all>مسح الكل</button>` : "");
}

export function openFilterDrawer({ title, subtitle = "اختر الشروط ثم اضغط تطبيق.", body, onSubmit, onReset }) {
  document.querySelector(".filter-backdrop")?.remove();
  const wrap = document.createElement("div");
  wrap.className = "filter-backdrop";
  wrap.innerHTML = `<aside class="filter-drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="filter-head">
      <div><h3>${esc(title)}</h3><p>${esc(subtitle)}</p></div>
      <button class="icon-btn" type="button" data-filter-close aria-label="إغلاق">${ICONS.close}</button>
    </div>
    <form class="filter-body" id="list-page-filter-form">${body}</form>
    <div class="filter-foot">
      <button class="btn btn-ghost" type="button" data-filter-reset>إعادة تعيين</button>
      <button class="btn btn-primary" type="submit" form="list-page-filter-form">تطبيق الفلاتر</button>
    </div>
  </aside>`;
  wrap.classList.add("open");
  document.body.appendChild(wrap);
  document.body.classList.add("drawer-open");

  const form = wrap.querySelector("form");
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
  const onHash = () => close();
  document.addEventListener("keydown", onKey);
  window.addEventListener("hashchange", onHash, { once: true });
  wrap.addEventListener("click", (event) => {
    if (event.target === wrap) close();
  });
  wrap.querySelector("[data-filter-close]")?.addEventListener("click", close);
  wrap.querySelector("[data-filter-reset]")?.addEventListener("click", () => {
    form.querySelectorAll("input, select, textarea").forEach((input) => {
      if (input.type === "radio") input.checked = input.value === "";
      else if (input.type === "checkbox") input.checked = false;
      else input.value = "";
    });
    onReset?.(form);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmit?.(form, close);
  });
  return { wrap, form, close };
}

export function downloadCsv(filename, rows) {
  const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const content = "\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

/**
 * Shared operational list workspace, used by orders, receipts, vouchers,
 * expenses and oil pages. It keeps the same look and behaviour as /trips:
 * compact status strip, side filter drawer, responsive columns, inline row
 * details, pagination, column customisation and optional bulk actions.
 */
export class ListPage {
  constructor(config) {
    this.config = config;
    this.storageKey = config.storageKey || `transport-list-${config.id}`;
    this.filters = { ...(config.filters || {}) };
    if (config.sortable) this.filters.sort = readSort(this.storageKey, config.sort || "desc");
    this.page = 1;
    this.pageSize = readPageSize(this.storageKey);
    this.items = [];
    this.currentItems = [];
    this.total = 0;
    this.counts = config.counts || {};
    this.summary = null;
    this.selected = new Set();
    this.expanded = new Set();
    this.hidden = readHiddenColumns(this.storageKey, config.columns || []);
    this.loadSeq = 0;
    this.detailCache = new Map();
    this.root = typeof config.root === "string" ? document.querySelector(config.root) : config.root;
  }

  get id() {
    return this.config.id;
  }

  get columns() {
    return this.config.columns || [];
  }

  visibleColumns() {
    return this.columns.filter((column) => column.always || !this.hidden.has(column.key));
  }

  rowId(item) {
    return String(this.config.rowId ? this.config.rowId(item) : item.id);
  }

  shortTotal() {
    const shown = this.config.clientPagination ? this.items.length : this.total;
    return Number(shown || 0);
  }

  shell() {
    const c = this.config;
    return `<div class="list-page" id="${esc(c.id)}-page">
      <div class="list-head">
        <div class="list-title"><h2>${esc(c.title)}</h2><p>${esc(c.subtitle || "")}</p></div>
        <div class="list-actions">${c.addButton || ""}</div>
      </div>
      ${c.statusTabs?.length ? `<div class="status-strip" id="${esc(c.id)}-status"></div>` : ""}
      ${c.summaryHtml ? `<div class="status-strip summary-strip" id="${esc(c.id)}-summary"></div>` : ""}
      <div class="list-panel">
        <div class="list-toolbar">
          <label class="list-search">${ICONS.search}<input id="${esc(c.id)}-search" type="search" value="${esc(this.filters.q || "")}" placeholder="${esc(c.searchPlaceholder || "بحث...")}" autocomplete="off"></label>
          <button class="btn btn-ghost filter-btn" id="${esc(c.id)}-filter-btn" type="button">${ICONS.filter}<span>فلاتر</span><span class="filter-count" id="${esc(c.id)}-filter-count" hidden></span></button>
          <div class="columns-wrap">
            <button class="btn btn-ghost" id="${esc(c.id)}-columns-btn" type="button" aria-expanded="false">${ICONS.columns}<span>الأعمدة</span></button>
            <div class="columns-pop" id="${esc(c.id)}-columns-pop" hidden>
              <p class="columns-pop-title">الأعمدة الظاهرة</p>
              ${this.columns.filter((column) => !column.always && column.label).map((column) => `<label class="col-check"><input type="checkbox" data-col="${esc(column.key)}" ${this.hidden.has(column.key) ? "" : "checked"}> ${esc(column.label)}</label>`).join("")}
              <div class="columns-foot"><button class="btn btn-ghost btn-sm" type="button" data-columns-reset>إعادة الكل</button><button class="btn btn-primary btn-sm" type="button" data-columns-apply>تطبيق</button></div>
            </div>
          </div>
          <label class="page-size">عرض <select id="${esc(c.id)}-page-size">${LIST_PAGE_SIZES.map((size) => `<option value="${size}" ${size === this.pageSize ? "selected" : ""}>${size}</option>`).join("")}</select></label>
          ${c.sortable ? `<label class="sort-control">الترتيب <select id="${esc(c.id)}-sort" aria-label="ترتيب النتائج">
            <option value="desc" ${this.filters.sort !== "asc" ? "selected" : ""}>الأحدث أولاً</option>
            <option value="asc" ${this.filters.sort === "asc" ? "selected" : ""}>الأقدم أولاً</option>
          </select></label>` : ""}
          ${c.toolbarExtra || ""}
        </div>
        <div class="active-filters" id="${esc(c.id)}-active-filters"></div>
        ${c.selection ? `<div class="bulk-bar" id="${esc(c.id)}-selection" hidden>
          <span>المحدد: <strong id="${esc(c.id)}-selected-count">0</strong></span>
          <span class="muted">اختر الإجراء المطلوب على العناصر المحددة.</span>
          <div class="bulk-actions">${c.selectionActions || ""}</div>
        </div>` : ""}
        ${c.beforeTable || ""}
        <div class="trips-table-wrap" id="${esc(c.id)}-table"></div>
        <div class="list-foot" id="${esc(c.id)}-foot"></div>
      </div>
    </div>`;
  }

  async mount() {
    if (!this.root) return;
    this.root.innerHTML = this.shell();
    this.bind();
    await this.load();
  }

  bind() {
    const c = this.config;
    const root = this.root;
    root.querySelector(`#${c.id}-search`)?.addEventListener("input", debounce((event) => {
      this.filters.q = event.target.value.trim();
      this.page = 1;
      this.selected.clear();
      this.load();
    }, 320));

    root.querySelector(`#${c.id}-filter-btn`)?.addEventListener("click", () => this.openFilters());

    const columnsBtn = root.querySelector(`#${c.id}-columns-btn`);
    const columnsPop = root.querySelector(`#${c.id}-columns-pop`);
    columnsBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = columnsPop.hidden;
      columnsPop.hidden = !open;
      columnsBtn.setAttribute("aria-expanded", String(open));
    });
    columnsPop?.addEventListener("click", (event) => event.stopPropagation());
    columnsPop?.querySelector("[data-columns-apply]")?.addEventListener("click", () => {
      this.hidden = new Set([...columnsPop.querySelectorAll("input[data-col]")].filter((input) => !input.checked).map((input) => input.dataset.col));
      persistHiddenColumns(this.storageKey, this.hidden);
      columnsPop.hidden = true;
      columnsBtn?.setAttribute("aria-expanded", "false");
      this.expanded.clear();
      this.renderTable();
      this.renderFooter();
    });
    columnsPop?.querySelector("[data-columns-reset]")?.addEventListener("click", () => {
      this.hidden = new Set();
      persistHiddenColumns(this.storageKey, this.hidden);
      columnsPop.querySelectorAll("input[data-col]").forEach((input) => { input.checked = true; });
      this.expanded.clear();
      this.renderTable();
      this.renderFooter();
    });

    root.querySelector(`#${c.id}-page-size`)?.addEventListener("change", (event) => {
      this.pageSize = Number(event.target.value) || 25;
      persistPageSize(this.storageKey, this.pageSize);
      this.page = 1;
      this.load();
    });

    root.querySelector(`#${c.id}-sort`)?.addEventListener("change", (event) => {
      this.filters.sort = event.target.value === "asc" ? "asc" : "desc";
      persistSort(this.storageKey, this.filters.sort);
      this.page = 1;
      this.selected.clear();
      this.load();
    });

    root.querySelector(`#${c.id}-status`)?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-status]");
      if (!button) return;
      this.filters.status = button.dataset.status || "";
      if ("statuses" in this.filters) this.filters.statuses = "";
      this.page = 1;
      this.selected.clear();
      this.load();
    });

    root.querySelector(`#${c.id}-active-filters`)?.addEventListener("click", (event) => {
      if (event.target.closest("[data-clear-all]")) {
        this.clearFilters();
        return;
      }
      const button = event.target.closest("[data-clear-filter]");
      if (!button) return;
      this.filters[button.dataset.clearFilter] = "";
      this.page = 1;
      this.selected.clear();
      this.load();
    });

    root.querySelector(`#${c.id}-table`)?.addEventListener("click", async (event) => {
      const toggle = event.target.closest('[data-action="toggle"]');
      if (toggle) {
        event.preventDefault();
        const row = toggle.closest("tr[data-row-id]");
        const id = row?.dataset.rowId;
        const item = this.items.find((entry) => this.rowId(entry) === id);
        if (item) await this.toggleDetail(row, item);
        return;
      }
      const selectAll = event.target.closest("[data-select-all]");
      if (selectAll) {
        this.currentItems.forEach((item) => {
          if (this.config.canSelect?.(item) === false) return;
          if (selectAll.checked) this.selected.add(this.rowId(item));
          else this.selected.delete(this.rowId(item));
        });
        this.renderTable();
        this.renderSelection();
        return;
      }
      const check = event.target.closest("[data-select]");
      if (check) {
        if (check.checked) this.selected.add(check.value);
        else this.selected.delete(check.value);
        this.renderSelection();
        this.updateSelectAll();
        return;
      }
      const button = event.target.closest("[data-action]");
      if (button && button.dataset.action !== "toggle" && !button.closest("[data-action-menu-toggle]")) {
        const row = button.closest("tr[data-row-id]");
        const id = row?.dataset.rowId || button.dataset.id;
        const item = this.items.find((entry) => this.rowId(entry) === id);
        if (item) await c.onAction?.(button.dataset.action, item, this, button);
      }
    });

    root.querySelector(`#${c.id}-foot`)?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-page]");
      if (!button || button.disabled) return;
      const value = Number(button.dataset.page);
      if (!value) return;
      this.page = value;
      this.expanded.clear();
      this.load();
    });

    root.querySelector(`#${c.id}-selection`)?.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-bulk-action]");
      if (!button) return;
      const items = this.items.filter((item) => this.selected.has(this.rowId(item)));
      await c.onSelectionAction?.(button.dataset.bulkAction, items, this);
    });

    c.onMount?.(this);
  }

  async load() {
    const box = this.root?.querySelector(`#${this.id}-table`);
    if (!box) return;
    const seq = ++this.loadSeq;
    this.expanded.clear();
    this.detailCache.clear();
    box.innerHTML = skeletonHtml(this.visibleColumns());
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(this.filters)) {
      if (value !== "" && value !== null && value !== undefined) params.set(key, value);
    }
    if (this.config.clientPagination) {
      params.set("limit", String(this.config.fetchLimit || 500));
    } else {
      params.set("limit", String(this.pageSize));
      params.set("offset", String((this.page - 1) * this.pageSize));
    }
    try {
      const data = await this.config.fetch(this, params);
      if (seq !== this.loadSeq) return;
      this.items = data.items || [];
      this.total = Number(data.total ?? this.items.length ?? 0);
      this.counts = data.counts || {};
      this.summary = data.summary || null;
      if (this.config.clientPagination) {
        const maxPage = Math.max(1, Math.ceil(this.items.length / this.pageSize));
        if (this.page > maxPage) this.page = maxPage;
        this.currentItems = this.items.slice((this.page - 1) * this.pageSize, this.page * this.pageSize);
      } else {
        this.currentItems = this.items;
        const maxPage = Math.max(1, Math.ceil(this.total / this.pageSize));
        if (this.page > maxPage) {
          this.page = maxPage;
          return this.load();
        }
      }
      const visibleIds = new Set(this.currentItems.map((item) => this.rowId(item)));
      this.selected = new Set([...this.selected].filter((id) => visibleIds.has(id) || this.config.clientPagination));
      this.renderStatus();
      this.renderSummary();
      this.renderTable();
      this.renderFooter();
      this.renderSelection();
      this.updateActiveFilters();
      this.config.onLoaded?.(data, this);
    } catch (error) {
      if (seq !== this.loadSeq) return;
      box.innerHTML = `<div class="alert error" style="margin:14px">تعذر تحميل البيانات: ${esc(error.message)}</div>`;
      toast(error.message, "error");
    }
  }

  async reload() {
    return this.load();
  }

  clearFilters() {
    for (const key of Object.keys(this.filters)) {
      if (key === "sort") continue;
      this.filters[key] = "";
    }
    this.page = 1;
    this.selected.clear();
    const search = this.root.querySelector(`#${this.id}-search`);
    if (search) search.value = "";
    this.load();
  }

  openFilters() {
    const c = this.config;
    openFilterDrawer({
      title: c.filterTitle || `تصفية ${c.title}`,
      body: c.filterBody ? c.filterBody(this) : "",
      onSubmit: (form, close) => {
        const values = c.collectFilters
          ? c.collectFilters(form, this)
          : formToObject(form);
        Object.assign(this.filters, values);
        this.page = 1;
        this.selected.clear();
        close();
        this.load();
      },
      onReset: (form) => {
        c.onFilterReset?.(form, this);
      },
    });
  }

  activeFilterEntries() {
    const labels = this.config.filterLabels || {};
    const entries = [];
    for (const [key, value] of Object.entries(this.filters)) {
      if (value === "" || value === null || value === undefined || key === "status" || key === "sort") continue;
      const display = this.config.filterDisplay ? this.config.filterDisplay(key, value, this) : value;
      entries.push({ key, label: labels[key] || (key === "q" ? "بحث" : key), value: display });
    }
    if (this.filters.status && this.config.statusTabs?.length) {
      const tab = this.config.statusTabs.find((entry) => String(entry.value) === String(this.filters.status));
      if (tab) entries.unshift({ key: "status", label: labels.status || "الحالة", value: tab.label });
    }
    return entries;
  }

  updateActiveFilters() {
    const box = this.root.querySelector(`#${this.id}-active-filters`);
    const badge = this.root.querySelector(`#${this.id}-filter-count`);
    const search = this.root.querySelector(`#${this.id}-search`);
    if (search && search.value !== (this.filters.q || "")) search.value = this.filters.q || "";
    if (!box) return;
    const entries = this.activeFilterEntries();
    if (badge) {
      badge.hidden = entries.length === 0;
      badge.textContent = String(entries.length);
    }
    box.innerHTML = filterChipsHtml(entries);
  }

  renderStatus() {
    const box = this.root.querySelector(`#${this.id}-status`);
    if (!box || !this.config.statusTabs?.length) return;
    box.innerHTML = statusTabsHtml(this.config.statusTabs, this.filters.status || "", this.counts);
  }

  renderSummary() {
    const box = this.root.querySelector(`#${this.id}-summary`);
    if (!box) return;
    box.innerHTML = this.config.summaryHtml ? this.config.summaryHtml(this.summary, this) : "";
    box.hidden = !box.innerHTML;
  }

  renderTable() {
    const box = this.root.querySelector(`#${this.id}-table`);
    if (!box) return;
    const columns = this.visibleColumns();
    const special = new Set(["select", "expand", "actions"]);
    const fallbackOrder = ["category", "title", "inc_type", "oil_type", "route", "description", "notes", "recipient", "driver", "claim_no", "accountant", "order_no", "receipt_no", "voucher_no"];
    const hiddenOnScreen = (column) => {
      const cls = String(column.className || "");
      if (cls.includes("hide-lg") && window.innerWidth <= 1460) return true;
      if (cls.includes("hide-md") && window.innerWidth <= 1200) return true;
      return cls.includes("hide-sm") && window.innerWidth <= 760;
    };
    const contentColumns = columns.filter((column) => !special.has(column.key) && !hiddenOnScreen(column));
    let flexKeys = new Set(contentColumns.filter((column) => !column.width).map((column) => column.key));
    if (!flexKeys.size) {
      const fallback = fallbackOrder.map((key) => contentColumns.find((column) => column.key === key)).find(Boolean)
        || contentColumns[0];
      if (fallback) flexKeys = new Set([fallback.key]);
    }
    if (!this.currentItems.length) {
      const empty = this.config.empty || {};
      box.innerHTML = `<div class="empty-list">
        <div class="empty-icon" aria-hidden="true">${empty.icon || "📄"}</div>
        <strong>${esc(empty.title || "لا توجد نتائج مطابقة")}</strong>
        <p>${esc(empty.text || "جرّب تغيير الفلاتر أو البحث بكلمة أخرى.")}</p>
        <button class="btn btn-soft" type="button" data-clear-all>مسح كل الفلاتر</button>
      </div>`;
      box.querySelector("[data-clear-all]")?.addEventListener("click", () => this.clearFilters());
      return;
    }
    const head = columns.map((column) => {
      const classes = [column.className, `col-${column.key}`].filter(Boolean).join(" ");
      const attrs = [
        `class="${esc(classes)}"`,
        column.width && !flexKeys.has(column.key) ? `style="width:${column.width}"` : "",
      ].filter(Boolean).join(" ");
      let content = esc(column.label || "");
      if (column.key === "select") {
        content = `<input type="checkbox" data-select-all aria-label="تحديد الكل في الصفحة">`;
      }
      return `<th ${attrs}>${content}</th>`;
    }).join("");
    const rows = this.currentItems.map((item) => {
      const id = this.rowId(item);
      const cells = columns.map((column) => {
        const className = [column.className, `col-${column.key}`].filter(Boolean).join(" ");
        if (column.key === "select") {
          const disabled = this.config.canSelect?.(item) === false;
          return `<td class="${esc(className)}"><input type="checkbox" data-select value="${esc(id)}" aria-label="تحديد العنصر" ${this.selected.has(id) ? "checked" : ""} ${disabled ? "disabled" : ""}></td>`;
        }
        if (column.key === "expand") {
          return `<td class="${esc(className)}"><button class="expand-btn" type="button" data-action="toggle" data-id="${esc(id)}" aria-expanded="${this.expanded.has(id)}" aria-label="توسيع التفاصيل">${ICONS.chevron}</button></td>`;
        }
        if (column.key === "actions") {
          const items = this.config.actions?.(item, this) || [];
          return `<td class="${esc(className)}">${actionMenu(items, { label: this.config.actionLabel?.(item) || "الإجراءات" })}</td>`;
        }
        return `<td class="${esc(className)}">${this.config.cell?.(item, column, this) ?? ""}</td>`;
      }).join("");
      return `<tr class="trip-main-row" data-row-id="${esc(id)}">${cells}</tr>`;
    }).join("");
    box.innerHTML = `<table class="trips-table">
      <thead><tr>${head}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  updateSelectAll() {
    const input = this.root.querySelector("[data-select-all]");
    if (!input) return;
    const selectable = this.currentItems.filter((item) => this.config.canSelect?.(item) !== false);
    input.checked = selectable.length > 0 && selectable.every((item) => this.selected.has(this.rowId(item)));
    input.indeterminate = selectable.some((item) => this.selected.has(this.rowId(item))) && !input.checked;
  }

  renderSelection() {
    if (!this.config.selection) return;
    const bar = this.root.querySelector(`#${this.id}-selection`);
    const count = this.root.querySelector(`#${this.id}-selected-count`);
    if (count) count.textContent = String(this.selected.size);
    if (bar) bar.hidden = this.selected.size === 0;
  }

  renderFooter() {
    const foot = this.root.querySelector(`#${this.id}-foot`);
    if (!foot) return;
    const shownTotal = this.config.clientPagination ? this.items.length : this.total;
    const start = shownTotal ? (this.page - 1) * this.pageSize + 1 : 0;
    const end = Math.min(this.page * this.pageSize, shownTotal);
    const pages = Math.max(1, Math.ceil(shownTotal / this.pageSize));
    const suffix = this.config.totalSuffix || "عنصر";
    const limited = this.config.clientPagination && this.total > this.items.length
      ? ` <span class="muted">(من أصل ${esc(number(this.total))})</span>`
      : "";
    foot.innerHTML = `<p class="list-count">عرض <b>${number(start)}–${number(end)}</b> من <b>${number(shownTotal)}</b> ${esc(suffix)}${limited}</p>
      <div class="pager">${pagerHtml(this.page, pages)}</div>`;
    this.updateSelectAll();
  }

  async toggleDetail(row, item) {
    const id = this.rowId(item);
    const existing = row.nextElementSibling;
    if (existing?.classList.contains("trip-detail-row") && existing.dataset.detailFor === id) {
      existing.remove();
      row.classList.remove("expanded");
      row.querySelector(".expand-btn")?.setAttribute("aria-expanded", "false");
      this.expanded.delete(id);
      return;
    }
    row.classList.add("expanded");
    row.querySelector(".expand-btn")?.setAttribute("aria-expanded", "true");
    this.expanded.add(id);
    const detailRow = document.createElement("tr");
    detailRow.className = "trip-detail-row";
    detailRow.dataset.detailFor = id;
    detailRow.dataset.rowId = id;
    detailRow.innerHTML = `<td colspan="${this.visibleColumns().length}"><div class="trip-detail-panel"><div class="detail-loading"><span class="spinner"></span> جارٍ تحميل التفاصيل...</div></div></td>`;
    row.after(detailRow);
    try {
      let html = this.detailCache.get(id);
      if (html === undefined) {
        html = await this.config.detail?.(item, this);
        if (html !== undefined && html !== null) this.detailCache.set(id, html);
      }
      const panel = detailRow.querySelector(".trip-detail-panel");
      if (panel) panel.innerHTML = html || `<div class="detail-empty">لا توجد تفاصيل إضافية.</div>`;
      this.config.onDetailRendered?.(detailRow, item, this);
    } catch (error) {
      const panel = detailRow.querySelector(".trip-detail-panel");
      if (panel) panel.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    }
  }
}


