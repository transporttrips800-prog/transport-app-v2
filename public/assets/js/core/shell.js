import { state, isAdmin } from "./state.js";
import { bindLogoutButtons } from "./auth.js";
import { esc } from "./format.js";

const employeeNav = [
  { section: "العمل اليومي" },
  { path: "/dashboard", label: "لوحة المتابعة", icon: "▦" },
  { path: "/trips", label: "الرحلات", icon: "🚚" },
  { path: "/orders", label: "أذون التوريد", icon: "📋" },
  { path: "/receipts", label: "سندات الاستلام", icon: "🧾" },
  { path: "/vouchers", label: "سندات الحوافز", icon: "💸" },
  { section: "المتابعة" },
  { path: "/reports", label: "التقارير", icon: "📊" },
  { path: "/statements", label: "كشوف العملاء", icon: "📑" },
  { path: "/profile", label: "الحساب", icon: "👤" },
];

const adminNav = [
  { section: "الإدارة" },
  { path: "/dashboard", label: "نظرة عامة", icon: "▦" },
  { path: "/users", label: "المستخدمون", icon: "👥" },
  { path: "/settings", label: "الإعدادات", icon: "⚙️" },
  { path: "/counters", label: "العدادات", icon: "🔢" },
  { section: "الرقابة" },
  { path: "/audit", label: "سجل التدقيق", icon: "🛡️" },
  { path: "/integrity", label: "سلامة البيانات", icon: "🧪" },
  { path: "/backup", label: "النسخ الاحتياطي", icon: "💾" },
  { path: "/whatsapp", label: "قوالب واتساب", icon: "💬" },
  { section: "الحساب" },
  { path: "/profile", label: "الحساب", icon: "👤" },
];

function navMarkup(items) {
  return items
    .map((item) => {
      if (item.section) return `<div class="nav-title">${esc(item.section)}</div>`;
      return `<a href="#${item.path}" data-nav="${item.path}"><span class="ico">${item.icon}</span><span>${esc(item.label)}</span></a>`;
    })
    .join("");
}

function initial(name) {
  return String(name || "?").trim().slice(0, 1).toUpperCase();
}

export function renderShell() {
  const appName = document.body.dataset.app === "admin" ? "لوحة التحكم" : "بوابة الموظفين";
  const nav = document.body.dataset.app === "admin" ? adminNav : employeeNav;
  const admin = isAdmin();
  const app = document.getElementById("app");
  app.innerHTML = `<div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="brand-mark">ر</div>
        <div>
          <h1>رحلات الشاحنات</h1>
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
          <button class="btn btn-icon btn-ghost mobile-menu" type="button" data-sidebar-open aria-label="القائمة">☰</button>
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
      <section id="page-outlet" class="main-page"></section>
    </main>
  </div>`;

  bindLogoutButtons(app);
  bindThemeToggles(app);
  app.querySelector("[data-sidebar-open]")?.addEventListener("click", () => document.body.classList.add("sidebar-open"));
  app.querySelector("[data-sidebar-close]")?.addEventListener("click", () => document.body.classList.remove("sidebar-open"));
  app.querySelectorAll(".nav a").forEach((link) => link.addEventListener("click", () => document.body.classList.remove("sidebar-open")));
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
