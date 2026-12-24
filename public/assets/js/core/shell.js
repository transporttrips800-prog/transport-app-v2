import { state, canAccessAdmin, hasAnyPerm, loadRefs } from "./state.js";
import { bindLogoutButtons } from "./auth.js";
import { esc } from "./format.js";
import { api } from "./api.js";
import { bindActionMenus } from "./actions.js";

const employeeNav = [
  {
    key: "daily",
    label: "العمل اليومي",
    icon: "🗂️",
    items: [
      { path: "/home", label: "الرئيسية", icon: "🏠" },
      { path: "/dashboard", label: "لوحة المتابعة", icon: "▦" },
      { path: "/trips", label: "الرحلات", icon: "🚚", permission: "tripView" },
      { path: "/orders", label: "أذون التوريد", icon: "📋", permission: "orderView" },
      { path: "/receipts", label: "سندات الاستلام", icon: "🧾", badge: "receipts", permission: "receiptView" },
      { path: "/vouchers", label: "سندات الحوافز", icon: "💸", permission: "voucherView" },
    ],
  },
  {
    key: "follow",
    label: "المتابعة والتحليل",
    icon: "📈",
    items: [
      { path: "/notifications", label: "التنبيهات", icon: "🔔", badge: "notifications", permission: ["alertsView", "overdueView"] },
      { path: "/reports", label: "مركز التقارير", icon: "📊", permission: "reportView" },
      { path: "/statements", label: "كشوف العملاء", icon: "📑", permission: "statementView" },
      { path: "/audit-center", label: "مركز التدقيق", icon: "🔎", permission: "auditCenter" },
    ],
  },
  {
    key: "maintenance",
    label: "الصيانة والمصروفات",
    icon: "🛠️",
    items: [
      { path: "/oil", label: "الصيانة والزيوت", icon: "🛠️", permission: "oilView" },
      { path: "/expenses", label: "المصروفات", icon: "🧮", permission: "expenseView" },
      { path: "/damages", label: "التلفيات", icon: "🧯", permission: "damageView" },
    ],
  },
  {
    key: "account",
    label: "الحساب",
    icon: "👤",
    items: [
      { path: "/messages", label: "الرسائل", icon: "✉️", badge: "messages" },
      { path: "/profile", label: "الحساب", icon: "👤" },
    ],
  },
];

const adminNav = [
  {
    key: "overview",
    label: "نظرة عامة",
    icon: "▦",
    items: [
      { path: "/dashboard", label: "التحليلات ولوحة القيادة", icon: "▦", permission: "adminDashboard" },
    ],
  },
  {
    key: "people",
    label: "المستخدمون والصلاحيات",
    icon: "👥",
    items: [
      { path: "/users", label: "المستخدمون", icon: "👥", permission: "adminUsers" },
      { path: "/levels", label: "المستويات والصلاحيات", icon: "🔐", permission: "adminLevels" },
    ],
  },
  {
    key: "incentives",
    label: "الحوافز والتسويات",
    icon: "💸",
    items: [
      { path: "/incentive-rules", label: "قواعد الحوافز", icon: "💸", permission: "adminIncentiveRules" },
      { path: "/refs", label: "الجداول المرجعية", icon: "🗂️", permission: "adminRefs" },
    ],
  },
  {
    key: "settings",
    label: "إعدادات النظام",
    icon: "⚙️",
    items: [
      { path: "/settings", label: "الإعدادات العامة", icon: "⚙️", permission: "adminSettings" },
      { path: "/company", label: "هوية الشركة", icon: "🏢", permission: "adminCompany" },
      { path: "/print-settings", label: "إعدادات الطباعة", icon: "🖨️", permission: "adminPrint" },
      { path: "/announcements", label: "شريط الإعلانات", icon: "📣", permission: "adminAnnouncements" },
      { path: "/counters", label: "العدادات", icon: "🔢", permission: "adminCounters" },
    ],
  },
  {
    key: "data",
    label: "البيانات والمراجعة",
    icon: "🛡️",
    items: [
      { path: "/audit", label: "سجل التدقيق", icon: "🛡️", permission: "adminAudit" },
      { path: "/integrity", label: "سلامة البيانات", icon: "🧪", permission: "adminIntegrity" },
      { path: "/backup", label: "النسخ الاحتياطي", icon: "💾", permission: "adminBackup" },
      { path: "/whatsapp", label: "قوالب واتساب", icon: "💬", permission: "adminWhatsapp" },
    ],
  },
  {
    key: "programmer",
    label: "المبرمج",
    icon: "🛠️",
    items: [
      { path: "/programmer", label: "منطقة المبرمج", icon: "🛠️", permission: "programmerPanel" },
    ],
  },
  {
    key: "account",
    label: "الحساب",
    icon: "👤",
    items: [
      { path: "/messages", label: "الرسائل", icon: "✉️", badge: "messages" },
      { path: "/profile", label: "الحساب", icon: "👤" },
    ],
  },
];

const NAV_STORAGE_KEY = "transport-nav-collapsed";

const NAV_KEYWORDS = {
  "/home": "home الرئيسيه",
  "/dashboard": "dashboard التحليلات لوحة القيادة",
  "/trips": "trip trips رحلة شاحنات",
  "/orders": "order orders اذن اذونات توريد",
  "/receipts": "receipt receipts سند استلام",
  "/vouchers": "voucher vouchers حافز حوافز صرف",
  "/notifications": "notifications تنبيهات المتأخرات المهام",
  "/reports": "report reports تقارير",
  "/statements": "statements كشف حساب كشوف",
  "/audit-center": "audit مطابقة تدقيق",
  "/oil": "oil صيانة زيوت غيار",
  "/expenses": "expense expenses مصروفات مصروف",
  "/damages": "damage damages تلفيات",
  "/messages": "messages رسائل رسالة inbox وارد مرسل إشعار",
  "/profile": "profile حساب بيانات المستخدم الأمان",
  "/users": "users مستخدمين حسابات",
  "/levels": "levels صلاحيات مستويات",
  "/incentive-rules": "incentive rules حوافز",
  "/refs": "refs سائقين شاحنات عملاء أسعار",
  "/settings": "settings اعدادات",
  "/company": "company الشركة شعار",
  "/print-settings": "print طباعة",
  "/announcements": "announcements اعلان",
  "/counters": "counters عداد",
  "/audit": "audit تدقيق",
  "/integrity": "integrity سلامة",
  "/backup": "backup نسخة احتياطية",
  "/whatsapp": "whatsapp واتساب",
  "/programmer": "programmer مبرمج",
};

function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildSearchIndex(groups) {
  const index = [];
  groups.forEach((group) => {
    (group.items || []).forEach((item) => {
      const haystack = normalizeSearchText([
        item.label,
        group.label,
        item.path,
        NAV_KEYWORDS[item.path] || "",
      ].join(" "));
      index.push({ item, group, haystack, order: index.length });
    });
  });
  return index;
}

function searchNavIndex(index, rawQuery) {
  const tokens = normalizeSearchText(rawQuery).split(" ").filter(Boolean);
  if (!tokens.length) return [];
  const phrase = tokens.join(" ");
  const matches = [];
  for (const entry of index) {
    if (!tokens.every((token) => entry.haystack.includes(token))) continue;
    const label = normalizeSearchText(entry.item.label);
    const group = normalizeSearchText(entry.group.label);
    let score = 4;
    if (label === phrase) score = 0;
    else if (label.startsWith(phrase)) score = 1;
    else if (label.includes(phrase)) score = 2;
    else if (group.includes(phrase)) score = 3;
    matches.push({ ...entry, score });
  }
  matches.sort((a, b) => a.score - b.score || a.order - b.order);
  return matches;
}

function resultCountLabel(count) {
  if (count === 1) return "نتيجة واحدة";
  if (count === 2) return "نتيجتان";
  if (count >= 3 && count <= 10) return `${count} نتائج`;
  return `${count} نتيجة`;
}

function searchResultMarkup(entry) {
  const { item, group } = entry;
  const badge = item.badge ? `<span class="nav-badge" data-badge="${esc(item.badge)}" hidden>0</span>` : "";
  return `<a class="nav-result" role="option" id="nav-result-${entry.order}" data-nav-result href="#${esc(item.path)}" aria-selected="false">
    <span class="ico" aria-hidden="true">${item.icon}</span>
    <span class="nav-result-copy"><span class="nav-result-label">${esc(item.label)}</span><small>${esc(group.label)}</small></span>
    ${badge}
  </a>`;
}

function syncResultBadges(root = document) {
  root.querySelectorAll(".nav [data-badge]").forEach((source) => {
    const name = source.dataset.badge;
    if (!name) return;
    root.querySelectorAll(`.nav-results [data-badge='${name}']`).forEach((badge) => {
      badge.textContent = source.textContent;
      badge.hidden = source.hidden;
    });
  });
}

let searchShortcutBound = false;
let focusActiveSearch = null;

function bindSearchShortcuts() {
  if (searchShortcutBound) return;
  searchShortcutBound = true;
  document.addEventListener("keydown", (event) => {
    if (!focusActiveSearch) return;
    if (document.querySelector(".modal-backdrop, dialog[open]")) return;
    const key = String(event.key || "").toLowerCase();
    const target = event.target;
    const isTyping = target instanceof Element && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
    if ((event.ctrlKey || event.metaKey) && key === "k") {
      event.preventDefault();
      focusActiveSearch();
      return;
    }
    if (key === "/" && !isTyping && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      focusActiveSearch();
    }
  });
}

function bindNavSearch(app, groups) {
  const input = app.querySelector("#nav-search-input");
  const clearButton = app.querySelector("[data-search-clear]");
  const nav = app.querySelector(".nav");
  const resultsWrap = app.querySelector("#nav-results-wrap");
  const results = app.querySelector("#nav-search-results");
  const countEl = app.querySelector("[data-search-count]");
  if (!input || !nav || !resultsWrap || !results || !countEl) return;
  const index = buildSearchIndex(groups);
  let currentResults = [];
  let activeIndex = -1;

  const setActive = (next) => {
    if (!currentResults.length) return;
    activeIndex = (next + currentResults.length) % currentResults.length;
    results.querySelectorAll(".nav-result").forEach((el, i) => {
      const active = i === activeIndex;
      el.classList.toggle("active", active);
      el.setAttribute("aria-selected", String(active));
      if (active) {
        input.setAttribute("aria-activedescendant", el.id);
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  };

  const render = () => {
    const query = input.value.trim();
    const normalized = normalizeSearchText(query);
    if (clearButton) clearButton.hidden = !query;
    input.classList.toggle("has-value", Boolean(query));
    if (!normalized) {
      currentResults = [];
      activeIndex = -1;
      results.innerHTML = "";
      resultsWrap.hidden = true;
      nav.hidden = false;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      return;
    }
    currentResults = searchNavIndex(index, query);
    nav.hidden = true;
    resultsWrap.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (!currentResults.length) {
      countEl.textContent = "لا توجد نتائج";
      results.innerHTML = `<div class="nav-empty">
        <div class="nav-empty-icon" aria-hidden="true">🔍</div>
        <p>لا توجد نتائج لـ <strong>${esc(query)}</strong></p>
        <span>جرّب كلمة أخرى أو امسح البحث</span>
        <button class="btn btn-ghost btn-sm" type="button" data-search-clear-empty>مسح البحث</button>
      </div>`;
      input.removeAttribute("aria-activedescendant");
      return;
    }
    countEl.textContent = resultCountLabel(currentResults.length);
    results.innerHTML = currentResults.map(searchResultMarkup).join("");
    activeIndex = -1;
    input.removeAttribute("aria-activedescendant");
    syncResultBadges(app);
  };

  const resetSearch = (focus) => {
    input.value = "";
    render();
    if (focus) input.focus();
  };

  input.addEventListener("input", render);
  clearButton?.addEventListener("click", () => resetSearch(true));

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (currentResults.length) setActive(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (currentResults.length) setActive(activeIndex <= 0 ? currentResults.length - 1 : activeIndex - 1);
    } else if (event.key === "Enter") {
      if (!currentResults.length) return;
      event.preventDefault();
      const chosen = currentResults[activeIndex >= 0 ? activeIndex : 0];
      if (!chosen) return;
      input.value = "";
      render();
      if (window.matchMedia("(max-width: 780px)").matches) document.body.classList.remove("sidebar-open");
      location.hash = `#${chosen.item.path}`;
    } else if (event.key === "Escape") {
      if (input.value) {
        event.preventDefault();
        resetSearch(true);
      } else {
        input.blur();
      }
    }
  });

  results.addEventListener("click", (event) => {
    if (event.target.closest("[data-search-clear-empty]")) {
      event.preventDefault();
      resetSearch(true);
      return;
    }
    const link = event.target.closest("[data-nav-result]");
    if (!link) return;
    if (window.matchMedia("(max-width: 780px)").matches) document.body.classList.remove("sidebar-open");
    setTimeout(() => { if (input.value) resetSearch(false); }, 0);
  });

  window.addEventListener("hashchange", () => {
    if (input.value) resetSearch(false);
  });

  focusActiveSearch = () => {
    if (window.matchMedia("(max-width: 780px)").matches) {
      document.body.classList.add("sidebar-open");
    } else {
      document.body.classList.remove("sidebar-collapsed");
    }
    window.dispatchEvent(new Event("sidebar:refresh"));
    input.focus();
    input.select();
  };
  bindSearchShortcuts();
}

function navLink(item) {
  return `<a href="#${item.path}" data-nav="${item.path}" title="${esc(item.label)}"><span class="ico">${item.icon}</span><span class="nav-label">${esc(item.label)}</span>${item.badge ? `<span class="nav-badge" data-badge="${item.badge}" hidden>0</span>` : ""}</a>`;
}

function visibleNav(groups) {
  return groups
    .map((group) => ({
      ...group,
      items: (group.items || []).filter((item) => !item.permission || hasAnyPerm(item.permission)),
    }))
    .filter((group) => group.items.length);
}

function navMarkup(groups) {
  return `<div class="nav-tools">
      <button type="button" data-nav-all="open">إظهار الكل</button>
      <button type="button" data-nav-all="close">طي الكل</button>
    </div>
    ${groups.map((group) => `<div class="nav-group" data-nav-group="${esc(group.key)}">
      <button class="nav-group-toggle" type="button" data-nav-group-toggle="${esc(group.key)}" aria-expanded="true">
        <span class="ico">${group.icon || "▸"}</span>
        <span>${esc(group.label)}</span>
        <span class="chev">⌄</span>
      </button>
      <div class="nav-group-items">${(group.items || []).map(navLink).join("")}</div>
    </div>`).join("")}`;
}

function initial(name) {
  return String(name || "?").trim().slice(0, 1).toUpperCase();
}

export function renderShell() {
  const isAdminApp = document.body.dataset.app === "admin";
  const appName = isAdminApp ? "لوحة التحكم" : "بوابة الموظفين";
  const nav = visibleNav(isAdminApp ? adminNav : employeeNav);
  const isEmployee = !isAdminApp;
  const admin = canAccessAdmin();
  const currentTheme = document.documentElement.dataset.theme === "light" ? "فاتح" : "داكن";
  const portalHref = isAdminApp ? "./index.html" : "./admin.html";
  const portalLabel = isAdminApp ? "بوابة الموظفين" : "لوحة التحكم";
  const shortcutLabel = /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘K" : "Ctrl K";
  const userName = state.user?.name || "";
  const userRole = state.user?.role || "";
  let desktopCollapsed = false;
  try { desktopCollapsed = localStorage.getItem("transport-sidebar-collapsed") === "1"; } catch {}
  if (desktopCollapsed && window.matchMedia("(min-width: 781px)").matches) {
    document.body.classList.add("sidebar-collapsed");
  }
  const app = document.getElementById("app");
  app.innerHTML = `<div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="brand-mark" id="brand-mark">ر</div>
        <div>
          <h1 id="brand-name">رحلات الشاحنات</h1>
          <p>${esc(appName)}</p>
        </div>
      </div>
      <div class="nav-search" role="search">
        <span class="nav-search-icon" aria-hidden="true">🔍</span>
        <input class="nav-search-input" id="nav-search-input" type="search" placeholder="ابحث عن صفحة أو قسم…" aria-label="بحث سريع في القائمة" autocomplete="off" spellcheck="false" aria-controls="nav-search-results" aria-expanded="false">
        <kbd class="nav-search-kbd" aria-hidden="true">${shortcutLabel}</kbd>
        <button class="nav-search-clear" type="button" data-search-clear aria-label="مسح البحث" hidden>×</button>
      </div>
      <div class="nav-results-wrap" id="nav-results-wrap" hidden>
        <div class="nav-results-head"><span data-search-count></span><span aria-hidden="true">Enter للفتح</span></div>
        <div class="nav-results" id="nav-search-results" role="listbox" aria-label="نتائج البحث"></div>
      </div>
      <nav class="nav" aria-label="القائمة الرئيسية">${navMarkup(nav)}</nav>
      <div class="sidebar-foot">
        <div class="user-chip" title="${esc(userName)} — ${esc(userRole)}">
          <div class="avatar">${esc(initial(userName))}</div>
          <div style="min-width:0">
            <strong>${esc(userName)}</strong>
            <small>${esc(userRole)}</small>
          </div>
        </div>
      </div>
    </aside>
    <div class="sidebar-backdrop" data-sidebar-close></div>
    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <button class="btn btn-ghost sidebar-toggle" type="button" data-sidebar-toggle aria-label="إخفاء أو إظهار القائمة">
            <span aria-hidden="true">☰</span><span class="toggle-label" data-sidebar-label>إخفاء القائمة</span>
          </button>
          <div>
            <h2 id="page-title">لوحة المتابعة</h2>
            <p class="sub" id="page-sub">ملخص سريع لحركة اليوم</p>
          </div>
        </div>
        <div class="topbar-actions">
          <button class="topbar-bell" id="messages-bell" type="button" aria-label="الرسائل" title="الرسائل">
            <span class="bell-icon" aria-hidden="true">🔔</span>
            <span class="bell-badge" id="bell-badge" hidden>0</span>
          </button>
          <div class="action-menu account-menu">
            <button class="account-toggle" type="button" data-action-menu-toggle aria-haspopup="menu" aria-expanded="false" aria-label="قائمة الحساب">
              <span class="avatar" aria-hidden="true">${esc(initial(userName))}</span>
              <span class="account-chev" aria-hidden="true">⌄</span>
            </button>
            <div class="action-menu-list account-menu-list" role="menu" hidden>
              <div class="account-head">
                <div class="avatar" aria-hidden="true">${esc(initial(userName))}</div>
                <div class="account-head-copy">
                  <strong>${esc(userName)}</strong>
                  <small>${esc(userRole)}</small>
                </div>
              </div>
              <a class="action-menu-item" role="menuitem" href="#/profile" data-menu-close>
                <span class="action-menu-icon" aria-hidden="true">👤</span><span>الحساب</span>
              </a>
              ${admin ? `<a class="action-menu-item" role="menuitem" href="${portalHref}" data-menu-close>
                <span class="action-menu-icon" aria-hidden="true">🔄</span><span>${portalLabel}</span>
              </a>` : ""}
              <button class="action-menu-item" role="menuitem" type="button" data-theme-toggle data-menu-close>
                <span class="action-menu-icon" aria-hidden="true">🌓</span><span data-theme-label>المظهر: ${currentTheme}</span>
              </button>
              <div class="account-sep" role="separator"></div>
              <button class="action-menu-item danger" role="menuitem" type="button" data-logout data-menu-close>
                <span class="action-menu-icon" aria-hidden="true">⏻</span><span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
        </div>
      </header>
      ${isEmployee ? `<div class="announcement-bar" id="announcement-bar" hidden role="region" aria-label="التعميمات الإدارية"><div class="announcement-track" id="announcement-track"></div></div>
      <div class="announcement-mobile-wrap" id="announcement-mobile-wrap" hidden>
        <button class="announcement-chip" id="announcement-chip" type="button" aria-expanded="false" aria-controls="announcement-mobile-panel">
          <span aria-hidden="true">📣</span><span>تعميم</span><b id="announcement-chip-count" hidden>0</b>
        </button>
        <div class="announcement-mobile-panel" id="announcement-mobile-panel" hidden></div>
      </div>
      <div class="oil-ticker" id="oil-ticker" role="link" tabindex="0" aria-label="تنبيهات الزيوت" hidden>
        <div class="oil-ticker-track" id="oil-ticker-track"></div>
      </div>` : ""}
      <section id="page-outlet" class="main-page"></section>
      <footer class="app-footer" id="app-footer"><span>نظام رحلات الشاحنات</span><span>نسخة 2</span></footer>
    </main>
    <button class="to-top" id="to-top" type="button" aria-label="العودة إلى أعلى الصفحة" title="أعلى الصفحة" hidden>↑</button>
  </div>`;

  bindLogoutButtons(app);
  bindThemeToggles(app);
  bindActionMenus();
  bindSidebar(app);
  bindNavSearch(app, nav);
  bindNavTree(app);
  bindToTop(app);
  syncTopbarOffset(app);
  bindPortalNotices(app, isEmployee);
  hydrateShell(isEmployee);
}

function syncTopbarOffset(app) {
  const topbar = app.querySelector(".topbar");
  if (!topbar) return;
  const apply = () => {
    document.documentElement.style.setProperty("--topbar-offset", `${Math.ceil(topbar.getBoundingClientRect().height)}px`);
  };
  apply();
  window.addEventListener("resize", apply);
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(apply).observe(topbar);
  }
}

function bindToTop(app) {
  const button = app.querySelector("#to-top");
  if (!button) return;
  const update = () => {
    button.hidden = window.scrollY < 620;
  };
  button.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  window.addEventListener("scroll", update, { passive: true });
  update();
}

function readCollapsedGroups() {
  try {
    const value = JSON.parse(localStorage.getItem(NAV_STORAGE_KEY) || "[]");
    return new Set(Array.isArray(value) ? value.map(String) : []);
  } catch {
    return new Set();
  }
}

function persistCollapsedGroups(set) {
  try { localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify([...set])); } catch {}
}

function bindSidebar(app) {
  const isMobile = () => window.matchMedia("(max-width: 780px)").matches;
  const autoHideWidth = 1100;
  let wasWide = window.innerWidth >= autoHideWidth;
  let wasMobile = isMobile();
  let storedCollapsed = false;
  try { storedCollapsed = localStorage.getItem("transport-sidebar-collapsed") === "1"; } catch {}
  let autoCollapsed = !wasWide && !wasMobile && !storedCollapsed;
  const label = app.querySelector("[data-sidebar-label]");
  const updateLabel = () => {
    if (!label) return;
    const hidden = isMobile()
      ? !document.body.classList.contains("sidebar-open")
      : document.body.classList.contains("sidebar-collapsed");
    label.textContent = hidden ? "إظهار القائمة" : "إخفاء القائمة";
  };
  const toggle = () => {
    autoCollapsed = false;
    if (isMobile()) {
      document.body.classList.toggle("sidebar-open");
    } else {
      const collapsed = document.body.classList.toggle("sidebar-collapsed");
      try { localStorage.setItem("transport-sidebar-collapsed", collapsed ? "1" : "0"); } catch {}
    }
    updateLabel();
  };
  app.querySelector("[data-sidebar-toggle]")?.addEventListener("click", toggle);
  app.querySelector("[data-sidebar-close]")?.addEventListener("click", () => {
    document.body.classList.remove("sidebar-open");
    updateLabel();
  });
  app.querySelectorAll(".nav a").forEach((link) => link.addEventListener("click", () => {
    if (isMobile()) document.body.classList.remove("sidebar-open");
    updateLabel();
  }));
  const handleResize = () => {
    const wide = window.innerWidth >= autoHideWidth;
    const mobile = isMobile();
    // Hide automatically when the browser becomes narrower, and restore it
    // when it becomes wide again if the user has not toggled it manually.
    if (!wide && wasWide) {
      autoCollapsed = !document.body.classList.contains("sidebar-collapsed");
      document.body.classList.add("sidebar-collapsed");
      document.body.classList.remove("sidebar-open");
    } else if (!wide && wasMobile && !mobile) {
      autoCollapsed = !document.body.classList.contains("sidebar-collapsed");
      document.body.classList.add("sidebar-collapsed");
    } else if (wide && !wasWide && autoCollapsed) {
      document.body.classList.remove("sidebar-collapsed");
      autoCollapsed = false;
    }
    if (mobile && !wasMobile) document.body.classList.remove("sidebar-open");
    wasWide = wide;
    wasMobile = mobile;
    updateLabel();
  };
  // Start collapsed when the window is already narrow on first load.
  if (autoCollapsed) document.body.classList.add("sidebar-collapsed");
  window.addEventListener("resize", handleResize);
  window.addEventListener("sidebar:refresh", updateLabel);
  updateLabel();
}

function bindNavTree(app) {
  const collapsed = readCollapsedGroups();
  const groups = [...app.querySelectorAll("[data-nav-group]")];
  const setCollapsed = (group, value) => {
    const key = group.dataset.navGroup;
    group.classList.toggle("collapsed", value);
    const toggle = group.querySelector("[data-nav-group-toggle]");
    if (toggle) toggle.setAttribute("aria-expanded", String(!value));
    if (value) collapsed.add(key);
    else collapsed.delete(key);
    persistCollapsedGroups(collapsed);
  };
  groups.forEach((group) => {
    const currentHash = location.hash.replace(/^#/, "").split("?")[0];
    const active = Boolean(group.querySelector(".nav a.active") || (currentHash && group.querySelector(`.nav a[data-nav="${currentHash}"]`)));
    setCollapsed(group, !active && collapsed.has(group.dataset.navGroup));
    group.querySelector("[data-nav-group-toggle]")?.addEventListener("click", () => {
      setCollapsed(group, !group.classList.contains("collapsed"));
    });
  });
  app.querySelectorAll("[data-nav-all]").forEach((button) => {
    button.addEventListener("click", () => {
      const collapse = button.dataset.navAll === "close";
      groups.forEach((group) => setCollapsed(group, collapse));
    });
  });
  const expandActive = () => {
    app.querySelectorAll("[data-nav-group]").forEach((group) => {
      if (group.querySelector(".nav a.active")) setCollapsed(group, false);
    });
  };
  window.addEventListener("hashchange", () => setTimeout(expandActive, 30));
}

let activeAnnouncements = [];
let announcementExpiryTimer = null;
let shellLiveCleanup = null;

function safeColor(value, fallback = "#0f766e") {
  const color = String(value || "").trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : fallback;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function formatEndTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function applyAnnouncements(rawItems) {
  const bar = document.getElementById("announcement-bar");
  const track = document.getElementById("announcement-track");
  const mobileWrap = document.getElementById("announcement-mobile-wrap");
  const chip = document.getElementById("announcement-chip");
  const chipCount = document.getElementById("announcement-chip-count");
  const panel = document.getElementById("announcement-mobile-panel");
  if (!bar || !track || !mobileWrap || !chip || !panel) return;
  if (announcementExpiryTimer) {
    clearTimeout(announcementExpiryTimer);
    announcementExpiryTimer = null;
  }
  const now = Date.now();
  const items = (rawItems || []).filter((item) => {
    const start = item.start_at ? Date.parse(item.start_at) : -Infinity;
    const end = item.end_at ? Date.parse(item.end_at) : Infinity;
    if (Number.isNaN(start) || Number.isNaN(end)) return false;
    return start <= now && end > now;
  });
  activeAnnouncements = items;
  if (!items.length) {
    bar.hidden = true;
    mobileWrap.hidden = true;
    track.innerHTML = "";
    panel.hidden = true;
    panel.innerHTML = "";
    chip.setAttribute("aria-expanded", "false");
    return;
  }
  bar.hidden = false;
  mobileWrap.hidden = false;
  const primary = items[0];
  const speed = clampNumber(primary.speed, 8, 120, 28);
  const color = safeColor(primary.color);
  bar.style.setProperty("--announce-color", color);
  bar.style.setProperty("--announce-speed", `${speed}s`);
  bar.dataset.count = String(items.length);
  const separator = `<span class="announcement-sep" aria-hidden="true">•</span>`;
  const pass = items.map((item) => `<span class="announcement-item">${esc(item.text)}</span>`).join(separator);
  track.innerHTML = prefersReducedMotion()
    ? pass
    : Array.from({ length: 3 }, () => pass).join(separator);
  chipCount.textContent = String(items.length);
  chipCount.hidden = items.length <= 1;
  panel.innerHTML = items.map((item) => `<div class="announcement-mobile-item">
    <span class="announcement-dot" style="background:${safeColor(item.color)}"></span>
    <div>
      <p>${esc(item.text)}</p>
      ${item.end_at ? `<small>ينتهي: ${esc(formatEndTime(item.end_at))}</small>` : ""}
    </div>
  </div>`).join("");
  const expiries = items.map((item) => Date.parse(item.end_at)).filter(Number.isFinite);
  if (expiries.length) {
    const next = Math.min(...expiries);
    const delay = next - Date.now() + 60;
    if (delay > 0 && delay < 2147483647) {
      announcementExpiryTimer = setTimeout(() => {
        applyAnnouncements(activeAnnouncements);
        refreshAnnouncements();
      }, delay);
    }
  }
}

function refreshAnnouncements() {
  if (document.body.dataset.app === "admin") return Promise.resolve();
  return api.get("/api/announcements/active")
    .then((data) => applyAnnouncements(data.items || []))
    .catch(() => {});
}

function applyOilTicker(data) {
  const bar = document.getElementById("oil-ticker");
  const track = document.getElementById("oil-ticker-track");
  if (!bar || !track) return;
  const config = data?.oil_ticker || {};
  const allowed = new Set(Array.isArray(config.types) ? config.types : ["overdue", "approaching", "no_record"]);
  const items = (data?.oil_alerts?.items || []).filter((item) => allowed.has(item.alert_kind));
  if (!config.enabled || !config.visible || !items.length) {
    bar.hidden = true;
    track.innerHTML = "";
    return;
  }
  bar.hidden = false;
  const speed = clampNumber(config.speed, 8, 120, 28);
  bar.style.setProperty("--oil-speed", `${speed}s`);
  const hasOverdue = items.some((item) => item.alert_kind === "overdue");
  bar.classList.toggle("danger", hasOverdue);
  bar.classList.toggle("warning", !hasOverdue);
  const pass = items.map((item) => {
    const icon = item.alert_kind === "overdue" ? "⛔" : item.alert_kind === "approaching" ? "⚠️" : "📋";
    return `<span class="oil-ticker-item ${esc(item.alert_kind || "")}">${icon} ${esc(item.title || item.ref || "")} — ${esc(item.detail || "")}</span>`;
  }).join(`<span class="ticker-sep" aria-hidden="true">•</span>`);
  track.innerHTML = prefersReducedMotion()
    ? pass
    : [pass, pass].join(`<span class="ticker-sep" aria-hidden="true">•</span>`);
  bar.setAttribute("aria-label", `تنبيهات الزيوت: ${items.length} تنبيه — اضغط لفتح صفحة الصيانة والزيوت`);
}

function applySidebarBadge(name, count) {
  const total = Math.max(0, Number(count || 0));
  const text = total > 99 ? "99+" : String(total);
  document.querySelectorAll(`[data-badge='${name}']`).forEach((badge) => {
    badge.textContent = text;
    badge.hidden = total === 0;
  });
}

function updateMessagesBell(summary) {
  const bell = document.getElementById("messages-bell");
  if (!bell) return;
  const unread = Math.max(0, Number(summary?.unread || 0));
  const strictPending = Math.max(0, Number(summary?.strict_pending || 0));
  const badge = document.getElementById("bell-badge");
  if (badge) {
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.hidden = unread === 0;
  }
  bell.classList.toggle("has-strict", strictPending > 0);
  bell.classList.toggle("has-unread", unread > 0);
  bell.dataset.strictPending = String(strictPending);
  bell.dataset.unread = String(unread);
  applySidebarBadge("messages", unread);
  const label = strictPending > 0
    ? `الرسائل: ${unread} غير مقروءة، ويوجد ${strictPending} تنبيه صارم بانتظار إجراء`
    : `الرسائل: ${unread} غير مقروءة`;
  bell.setAttribute("aria-label", label);
  bell.title = label;
}

function refreshMessagesSummary() {
  return api.get("/api/messages/summary")
    .then((summary) => updateMessagesBell(summary))
    .catch(() => {});
}

function refreshNotifications() {
  if (document.body.dataset.app === "admin") return Promise.resolve();
  return api.get("/api/notifications").then((data) => {
    applySidebarBadge("notifications", data.total);
    applySidebarBadge("receipts", data.counts?.pending_orders);
    applyOilTicker(data);
  }).catch(() => {});
}

function refreshShellLive(isEmployee) {
  const tasks = [refreshMessagesSummary()];
  if (isEmployee) tasks.push(refreshAnnouncements(), refreshNotifications());
  return Promise.allSettled(tasks);
}

function bindPortalNotices(app, isEmployee) {
  app.querySelector("#messages-bell")?.addEventListener("click", () => {
    if (location.hash === "#/messages") {
      document.getElementById("messages-page")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      location.hash = "#/messages";
    }
  });
  if (!isEmployee) return;
  const chip = app.querySelector("#announcement-chip");
  const panel = app.querySelector("#announcement-mobile-panel");
  chip?.addEventListener("click", () => {
    if (!panel) return;
    panel.hidden = !panel.hidden;
    chip.setAttribute("aria-expanded", String(!panel.hidden));
  });
  const ticker = app.querySelector("#oil-ticker");
  const openOil = () => {
    if (location.hash === "#/oil") {
      document.getElementById("oil-overview")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      location.hash = "#/oil";
    }
  };
  ticker?.addEventListener("click", openOil);
  ticker?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openOil();
    }
  });
}

function startShellLive(isEmployee) {
  if (shellLiveCleanup) shellLiveCleanup();
  const refresh = () => { refreshShellLive(isEmployee); };
  const onFocus = () => refresh();
  const onVisible = () => {
    if (document.visibilityState === "visible") refresh();
  };
  const onMessagesChanged = () => { refreshMessagesSummary(); };
  const onHashChange = () => {
    const panel = document.getElementById("announcement-mobile-panel");
    const chip = document.getElementById("announcement-chip");
    if (panel && !panel.hidden) {
      panel.hidden = true;
      chip?.setAttribute("aria-expanded", "false");
    }
    if (isEmployee) refreshNotifications();
    else refreshMessagesSummary();
  };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("messages:refresh", onMessagesChanged);
  window.addEventListener("hashchange", onHashChange);
  const interval = window.setInterval(refresh, 25000);
  shellLiveCleanup = () => {
    window.clearInterval(interval);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("messages:refresh", onMessagesChanged);
    window.removeEventListener("hashchange", onHashChange);
    if (announcementExpiryTimer) {
      clearTimeout(announcementExpiryTimer);
      announcementExpiryTimer = null;
    }
  };
}

async function hydrateShell(isEmployee) {
  try {
    await loadRefs();
    const settings = state.settings || {};
    const company = settings["اسم_الشركة"] || "رحلات الشاحنات";
    const nameEl = document.getElementById("brand-name");
    if (nameEl) nameEl.textContent = company;
    const logo = String(settings["شعار_الشركة"] || "").trim();
    const mark = document.getElementById("brand-mark");
    if (mark && logo) {
      mark.innerHTML = `<img src="${esc(logo)}" alt="${esc(company)}">`;
      mark.classList.add("has-logo");
    }
    const footer = document.getElementById("app-footer");
    if (footer) {
      const copyright = settings["حقوق_النشر"] || `جميع الحقوق محفوظة — ${company}`;
      footer.innerHTML = `<span>${esc(copyright)}</span><span>نظام رحلات الشاحنات — نسخة 2</span>`;
    }
  } catch {
    // The page itself will surface authentication or connection errors.
  }
  startShellLive(isEmployee);
  refreshShellLive(isEmployee);
}

export function bindThemeToggles(root = document) {
  root.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("transport-theme", next); } catch {}
      updateThemeLabels();
    });
  });
}

function updateThemeLabels(root = document) {
  const label = document.documentElement.dataset.theme === "light" ? "فاتح" : "داكن";
  root.querySelectorAll("[data-theme-label]").forEach((node) => {
    node.textContent = `المظهر: ${label}`;
  });
}
