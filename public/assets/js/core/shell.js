import { state, isAdmin, loadRefs } from "./state.js";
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
      { path: "/dashboard", label: "لوحة المتابعة", icon: "▦" },
      { path: "/trips", label: "الرحلات", icon: "🚚" },
      { path: "/orders", label: "أذون التوريد", icon: "📋" },
      { path: "/receipts", label: "سندات الاستلام", icon: "🧾" },
      { path: "/vouchers", label: "سندات الحوافز", icon: "💸" },
    ],
  },
  {
    key: "follow",
    label: "المتابعة والتحليل",
    icon: "📈",
    items: [
      { path: "/notifications", label: "التنبيهات", icon: "🔔", badge: "notifications" },
      { path: "/reports", label: "التقارير", icon: "📊" },
      { path: "/statements", label: "كشوف العملاء", icon: "📑" },
    ],
  },
  {
    key: "maintenance",
    label: "الصيانة والمصروفات",
    icon: "🛠️",
    items: [
      { path: "/oil", label: "الصيانة والزيوت", icon: "🛠️" },
      { path: "/expenses", label: "المصروفات", icon: "🧮" },
    ],
  },
  {
    key: "account",
    label: "الحساب",
    icon: "👤",
    items: [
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
      { path: "/dashboard", label: "التحليلات ولوحة القيادة", icon: "▦" },
    ],
  },
  {
    key: "operations",
    label: "إدارة التشغيل",
    icon: "👥",
    items: [
      { path: "/users", label: "المستخدمون", icon: "👥" },
      { path: "/levels", label: "المستويات والصلاحيات", icon: "🔐" },
      { path: "/refs", label: "الجداول المرجعية", icon: "🗂️" },
    ],
  },
  {
    key: "settings",
    label: "إعدادات النظام",
    icon: "⚙️",
    items: [
      { path: "/settings", label: "الإعدادات العامة", icon: "⚙️" },
      { path: "/company", label: "هوية الشركة", icon: "🏢" },
      { path: "/print-settings", label: "إعدادات الطباعة", icon: "🖨️" },
      { path: "/announcements", label: "شريط الإعلانات", icon: "📣" },
      { path: "/counters", label: "العدادات", icon: "🔢" },
    ],
  },
  {
    key: "control",
    label: "الرقابة والنسخ",
    icon: "🛡️",
    items: [
      { path: "/audit", label: "سجل التدقيق", icon: "🛡️" },
      { path: "/integrity", label: "سلامة البيانات", icon: "🧪" },
      { path: "/backup", label: "النسخ الاحتياطي", icon: "💾" },
      { path: "/whatsapp", label: "قوالب واتساب", icon: "💬" },
    ],
  },
  {
    key: "account",
    label: "الحساب",
    icon: "👤",
    items: [
      { path: "/profile", label: "الحساب", icon: "👤" },
    ],
  },
];

const NAV_STORAGE_KEY = "transport-nav-collapsed";

function navLink(item) {
  return `<a href="#${item.path}" data-nav="${item.path}"><span class="ico">${item.icon}</span><span class="nav-label">${esc(item.label)}</span>${item.badge ? `<span class="nav-badge" data-badge="${item.badge}" hidden>0</span>` : ""}</a>`;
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
  const appName = document.body.dataset.app === "admin" ? "لوحة التحكم" : "بوابة الموظفين";
  const nav = document.body.dataset.app === "admin" ? adminNav : employeeNav;
  const isEmployee = document.body.dataset.app !== "admin";
  const admin = isAdmin();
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
      <nav class="nav">${navMarkup(nav)}</nav>
      <div class="sidebar-foot">
        <div class="user-chip">
          <div class="avatar">${esc(initial(state.user?.name))}</div>
          <div style="min-width:0">
            <strong>${esc(state.user?.name || "")}</strong>
            <small>${esc(state.user?.role || "")}</small>
          </div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-ghost btn-sm" type="button" data-theme-toggle style="flex:1">تغيير المظهر</button>
          <button class="btn btn-ghost btn-sm" type="button" data-logout>خروج</button>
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
          ${admin ? `<a class="btn btn-ghost btn-sm" href="${document.body.dataset.app === "admin" ? "./index.html" : "./admin.html"}">${document.body.dataset.app === "admin" ? "بوابة الموظفين" : "لوحة التحكم"}</a>` : ""}
          <button class="btn btn-icon btn-ghost" type="button" data-theme-toggle aria-label="تغيير المظهر">◐</button>
        </div>
      </header>
      ${isEmployee ? `<div class="announcement-bar" id="announcement-bar" hidden><div class="announcement-track" id="announcement-track"></div></div>` : ""}
      <section id="page-outlet" class="main-page"></section>
      <footer class="app-footer" id="app-footer"><span>نظام رحلات الشاحنات</span><span>نسخة 2</span></footer>
    </main>
  </div>`;

  bindLogoutButtons(app);
  bindThemeToggles(app);
  bindActionMenus();
  bindSidebar(app);
  bindNavTree(app);
  hydrateShell(isEmployee);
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
    if (isEmployee) updateAnnouncement(settings);
  } catch {
    // The page itself will surface authentication or connection errors.
  }
  if (isEmployee) {
    api.get("/api/notifications").then((data) => {
      const badge = document.querySelector("[data-badge='notifications']");
      if (!badge) return;
      const total = Number(data.total || 0);
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.hidden = total === 0;
    }).catch(() => {});
  }
}

function updateAnnouncement(settings) {
  const bar = document.getElementById("announcement-bar");
  const track = document.getElementById("announcement-track");
  if (!bar || !track) return;
  const text = String(settings["اعلان_نص"] || "").trim();
  const enabled = String(settings["اعلان_مفعل"] ?? "1") === "1";
  if (!enabled || !text) {
    bar.hidden = true;
    return;
  }
  const speed = Math.max(8, Number(settings["اعلان_سرعة"] || 28)) || 28;
  const color = String(settings["اعلان_لون"] || "#0f766e");
  bar.hidden = false;
  bar.style.setProperty("--announce-color", color);
  bar.style.setProperty("--announce-speed", `${speed}s`);
  track.innerHTML = Array.from({ length: 4 }, () => `<span>${esc(text)}</span>`).join("");
}

export function bindThemeToggles(root = document) {
  root.querySelectorAll("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("transport-theme", next); } catch {}
    });
  });
}
