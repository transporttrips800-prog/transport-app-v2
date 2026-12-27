import { api } from "./core/api.js";
import { renderLogin } from "./core/auth.js";
import { renderShell } from "./core/shell.js?v=20261227a";
import { startRouter } from "./core/router.js";
import { canAccessAdmin, hasAnyPerm, resetState, state } from "./core/state.js";
import { toast } from "./core/ui.js";

import { renderHome } from "./pages/employee/home.js?v=20261227a";
import { renderDashboard } from "./pages/employee/dashboard.js?v=20261227a";
import { renderTrips } from "./pages/employee/trips.js?v=20261227a";
import { renderOrders } from "./pages/employee/orders.js?v=20261227a";
import { renderReceipts } from "./pages/employee/receipts.js?v=20261227a";
import { renderVouchers } from "./pages/employee/vouchers.js?v=20261227a";
import { renderReports } from "./pages/employee/reports.js?v=20261227a";
import { renderStatements } from "./pages/employee/statements.js?v=20261227a";
import { renderNotifications } from "./pages/employee/notifications.js?v=20261227a";
import { renderMessages } from "./pages/employee/messages.js?v=20261227a";
import { renderOil } from "./pages/employee/oil.js?v=20261227a";
import { renderExpenses } from "./pages/employee/expenses.js?v=20261227a";
import { renderProfile } from "./pages/employee/profile.js?v=20261227a";
import { renderDamages } from "./pages/employee/damages.js?v=20261227a";
import { renderAuditCenter } from "./pages/employee/audit-center.js?v=20261227a";

import { renderAdminDashboard } from "./pages/admin/dashboard.js?v=20261227a";
import { renderUsers } from "./pages/admin/users.js?v=20261227a";
import { renderSettings } from "./pages/admin/settings.js?v=20261227a";
import { renderLevels } from "./pages/admin/levels.js?v=20261227a";
import { renderRefs } from "./pages/admin/refs.js?v=20261227a";
import { renderCompany } from "./pages/admin/company.js?v=20261227a";
import { renderPrintSettings } from "./pages/admin/print-settings.js?v=20261227a";
import { renderAnnouncements } from "./pages/admin/announcements.js?v=20261227a";
import { renderCounters } from "./pages/admin/counters.js?v=20261227a";
import { renderAudit } from "./pages/admin/audit.js?v=20261227a";
import { renderIntegrity } from "./pages/admin/integrity.js?v=20261227a";
import { renderBackup } from "./pages/admin/backup.js?v=20261227a";
import { renderWaTemplates } from "./pages/admin/whatsapp.js?v=20261227a";
import { renderIncentiveRules } from "./pages/admin/incentive-rules.js?v=20261227a";
import { renderProgrammer } from "./pages/admin/programmer.js?v=20261227a";

const isAdminApp = document.body.dataset.app === "admin";
let loginShown = false;
let booting = false;

const employeeRoutes = [
  { path: "/home", title: "الرئيسية", subtitle: "اختر القسم الذي تريد العمل عليه", render: renderHome },
  { path: "/dashboard", title: "لوحة المتابعة", subtitle: "ملخص سريع لحركة اليوم", render: renderDashboard },
  { path: "/trips", title: "الرحلات", subtitle: "تسجيل ومتابعة الرحلات اليومية", render: renderTrips, permission: "tripView" },
  { path: "/orders", title: "أذون التوريد", subtitle: "تجميع الرحلات في أذون", render: renderOrders, permission: "orderView" },
  { path: "/receipts", title: "سندات الاستلام", subtitle: "تسجيل مبالغ التوريد", render: renderReceipts, permission: "receiptView" },
  { path: "/vouchers", title: "سندات الحوافز", subtitle: "تجميع وصرف الحوافز", render: renderVouchers, permission: "voucherView" },
  { path: "/notifications", title: "التنبيهات", subtitle: "المتأخرات والمهام المطلوبة", render: renderNotifications, permission: ["alertsView", "overdueView"] },
  { path: "/messages", title: "الرسائل", subtitle: "الرسائل الواردة والمرسلة والمتابعة", render: renderMessages },
  { path: "/reports", title: "مركز التقارير", subtitle: "رحلات وعملاء وصيانة ومصروفات وتنبيهات", render: renderReports, permission: "reportView" },
  { path: "/statements", title: "كشوف العملاء", subtitle: "التوريد والاستلام والرصيد المستحق", render: renderStatements, permission: "statementView" },
  { path: "/oil", title: "الصيانة والزيوت", subtitle: "غيارات الزيت والعدادات", render: renderOil, permission: "oilView" },
  { path: "/expenses", title: "المصروفات", subtitle: "مصروفات الرحلات والشاحنات", render: renderExpenses, permission: "expenseView" },
  { path: "/damages", title: "التلفيات", subtitle: "التلفيات وحصص الشركة والسائق والأقساط", render: renderDamages, permission: "damageView" },
  { path: "/audit-center", title: "مركز التدقيق والمطابقة", subtitle: "فحص داخلي وملاحظات وتسويات", render: renderAuditCenter, permission: "auditCenter" },
  { path: "/profile", title: "الحساب", subtitle: "بيانات المستخدم والأمان", render: renderProfile },
];

const adminRoutes = [
  { path: "/dashboard", title: "نظرة عامة", subtitle: "حالة النظام والبيانات", render: renderAdminDashboard, permission: "adminDashboard" },
  { path: "/users", title: "المستخدمون", subtitle: "إدارة الحسابات والصلاحيات", render: renderUsers, permission: "adminUsers" },
  { path: "/levels", title: "المستويات والصلاحيات", subtitle: "صلاحيات كل مستوى", render: renderLevels, permission: "adminLevels" },
  { path: "/refs", title: "الجداول المرجعية", subtitle: "السائقون والشاحنات والعملاء", render: renderRefs, permission: "adminRefs" },
  { path: "/settings", title: "الإعدادات العامة", subtitle: "إعدادات الشركة والحسابات", render: renderSettings, permission: "adminSettings" },
  { path: "/company", title: "هوية الشركة", subtitle: "الاسم والشعار وبيانات التواصل", render: renderCompany, permission: "adminCompany" },
  { path: "/print-settings", title: "إعدادات الطباعة", subtitle: "تنسيق النماذج والتقارير", render: renderPrintSettings, permission: "adminPrint" },
  { path: "/announcements", title: "التعميمات الإدارية وشريط الزيوت", subtitle: "تعميمات مجدولة وتحكم شريط تنبيهات الزيوت", render: renderAnnouncements, permission: "adminAnnouncements" },
  { path: "/counters", title: "العدادات", subtitle: "أرقام الأذون والسندات", render: renderCounters, permission: "adminCounters" },
  { path: "/audit", title: "سجل التدقيق", subtitle: "العمليات الإدارية والمالية", render: renderAudit, permission: "adminAudit" },
  { path: "/integrity", title: "سلامة البيانات", subtitle: "فحص التكرار والربط", render: renderIntegrity, permission: "adminIntegrity" },
  { path: "/backup", title: "النسخ الاحتياطي", subtitle: "تصدير البيانات", render: renderBackup, permission: "adminBackup" },
  { path: "/whatsapp", title: "قوالب واتساب", subtitle: "نصوص رسائل المستندات", render: renderWaTemplates, permission: "adminWhatsapp" },
  { path: "/incentive-rules", title: "قواعد الحوافز", subtitle: "النسخ المؤرخة وأساس الاحتساب ودورات الصرف", render: renderIncentiveRules, permission: "adminIncentiveRules" },
  { path: "/programmer", title: "منطقة المبرمج", subtitle: "إعدادات حصرية لحساب المبرمج", render: renderProgrammer, permission: "programmerPanel" },
  { path: "/messages", title: "الرسائل", subtitle: "الرسائل الواردة والمرسلة والمتابعة", render: renderMessages },
  { path: "/profile", title: "الحساب", subtitle: "بيانات المستخدم والأمان", render: renderProfile },
];

function deniedState(message) {
  const isAdminApp = document.body.dataset.app === "admin";
  return `<section class="denied-state">
    <div class="denied-icon" aria-hidden="true">🔒</div>
    <h2>لا تملك صلاحية</h2>
    <p>${message}</p>
    <div class="actions">
      <a class="btn btn-primary" href="${isAdminApp ? "#/dashboard" : "#/home"}">${isAdminApp ? "العودة إلى لوحة التحكم" : "العودة إلى الرئيسية"}</a>
      <a class="btn btn-ghost" href="${isAdminApp ? "./index.html" : "./index.html#/profile"}">${isAdminApp ? "بوابة الموظفين" : "الحساب"}</a>
    </div>
  </section>`;
}

function guarded(routes) {
  return routes.map((route) => ({
    ...route,
    render: async (context) => {
      if (route.permission && !hasAnyPerm(route.permission)) {
        const outlet = document.getElementById("page-outlet");
        if (outlet) outlet.innerHTML = deniedState("هذه الصفحة غير متاحة لحسابك. تواصل مع الإدارة إذا كنت تحتاج الوصول إليها.");
        return;
      }
      await route.render(context);
    },
  }));
}

function firstPermittedPath(routes) {
  const route = routes.find((item) => !item.permission || hasAnyPerm(item.permission));
  return route?.path || "/profile";
}

function showLogin(message = "") {
  if (loginShown) return;
  loginShown = true;
  resetState();
  renderLogin({
    message,
    onSuccess: async () => {
      loginShown = false;
      await bootAuthenticated();
    },
  });
}

function renderUnauthorized() {
  const app = document.getElementById("app");
  app.innerHTML = `${deniedState("هذا الحساب لا يملك صلاحية الدخول إلى لوحة التحكم. يمكنك متابعة عملك من بوابة الموظفين.")}`;
}

async function bootAuthenticated() {
  if (booting) return;
  booting = true;
  try {
    const data = await api.get("/api/auth/me");
    state.user = data.user;
    state.permissions = data.permissions || [];
  } catch (error) {
    booting = false;
    if (error.status === 401) showLogin();
    else {
      const app = document.getElementById("app");
      app.innerHTML = `<div class="login-screen"><div class="card login-card"><div class="alert error">${String(error.message || "تعذر الاتصال بالخادم.")}</div><button class="btn btn-primary" type="button" onclick="location.reload()">إعادة المحاولة</button></div></div>`;
    }
    return;
  }
  booting = false;

  if (isAdminApp && !canAccessAdmin()) {
    renderUnauthorized();
    return;
  }

  renderShell();
  const routes = isAdminApp ? adminRoutes : employeeRoutes;
  await startRouter({
    routes: guarded(routes),
    fallback: isAdminApp ? firstPermittedPath(adminRoutes) : "/home",
  });
}

window.addEventListener("auth:expired", () => {
  if (state.user) showLogin("انتهت الجلسة. سجّل الدخول مرة أخرى.");
});

bootAuthenticated();
