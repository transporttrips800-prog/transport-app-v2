import { api } from "./core/api.js";
import { renderLogin } from "./core/auth.js";
import { renderShell } from "./core/shell.js";
import { startRouter } from "./core/router.js";
import { isAdmin, resetState, state } from "./core/state.js";
import { toast } from "./core/ui.js";

import { renderDashboard } from "./pages/employee/dashboard.js";
import { renderTrips } from "./pages/employee/trips.js";
import { renderOrders } from "./pages/employee/orders.js";
import { renderReceipts } from "./pages/employee/receipts.js";
import { renderVouchers } from "./pages/employee/vouchers.js";
import { renderReports } from "./pages/employee/reports.js";
import { renderStatements } from "./pages/employee/statements.js";
import { renderNotifications } from "./pages/employee/notifications.js";
import { renderOil } from "./pages/employee/oil.js";
import { renderExpenses } from "./pages/employee/expenses.js";
import { renderProfile } from "./pages/employee/profile.js";

import { renderAdminDashboard } from "./pages/admin/dashboard.js";
import { renderUsers } from "./pages/admin/users.js";
import { renderSettings } from "./pages/admin/settings.js";
import { renderLevels } from "./pages/admin/levels.js";
import { renderRefs } from "./pages/admin/refs.js";
import { renderCompany } from "./pages/admin/company.js";
import { renderPrintSettings } from "./pages/admin/print-settings.js";
import { renderAnnouncements } from "./pages/admin/announcements.js";
import { renderCounters } from "./pages/admin/counters.js";
import { renderAudit } from "./pages/admin/audit.js";
import { renderIntegrity } from "./pages/admin/integrity.js";
import { renderBackup } from "./pages/admin/backup.js";
import { renderWaTemplates } from "./pages/admin/whatsapp.js";

const isAdminApp = document.body.dataset.app === "admin";
let loginShown = false;
let booting = false;

const employeeRoutes = [
  { path: "/dashboard", title: "لوحة المتابعة", subtitle: "ملخص سريع لحركة اليوم", render: renderDashboard },
  { path: "/trips", title: "الرحلات", subtitle: "تسجيل ومتابعة الرحلات اليومية", render: renderTrips },
  { path: "/orders", title: "أذون التوريد", subtitle: "تجميع الرحلات في أذون", render: renderOrders },
  { path: "/receipts", title: "سندات الاستلام", subtitle: "تسجيل مبالغ التوريد", render: renderReceipts },
  { path: "/vouchers", title: "سندات الحوافز", subtitle: "تجميع وصرف الحوافز", render: renderVouchers },
  { path: "/notifications", title: "التنبيهات", subtitle: "المتأخرات والمهام المطلوبة", render: renderNotifications },
  { path: "/reports", title: "التقارير", subtitle: "ملخص مالي وتشغيلي", render: renderReports },
  { path: "/statements", title: "كشوف العملاء", subtitle: "التوريد والاستلام والرصيد المستحق", render: renderStatements },
  { path: "/oil", title: "الصيانة والزيوت", subtitle: "غيارات الزيت والعدادات", render: renderOil },
  { path: "/expenses", title: "المصروفات", subtitle: "مصروفات الرحلات والشاحنات", render: renderExpenses },
  { path: "/profile", title: "الحساب", subtitle: "بيانات المستخدم والأمان", render: renderProfile },
];

const adminRoutes = [
  { path: "/dashboard", title: "نظرة عامة", subtitle: "حالة النظام والبيانات", render: renderAdminDashboard },
  { path: "/users", title: "المستخدمون", subtitle: "إدارة الحسابات والصلاحيات", render: renderUsers },
  { path: "/levels", title: "المستويات والصلاحيات", subtitle: "صلاحيات كل مستوى", render: renderLevels },
  { path: "/refs", title: "الجداول المرجعية", subtitle: "السائقون والشاحنات والعملاء", render: renderRefs },
  { path: "/settings", title: "الإعدادات العامة", subtitle: "إعدادات الشركة والحسابات", render: renderSettings },
  { path: "/company", title: "هوية الشركة", subtitle: "الاسم والشعار وبيانات التواصل", render: renderCompany },
  { path: "/print-settings", title: "إعدادات الطباعة", subtitle: "تنسيق النماذج والتقارير", render: renderPrintSettings },
  { path: "/announcements", title: "شريط الإعلانات", subtitle: "نص وإعدادات الإعلان المتحرك", render: renderAnnouncements },
  { path: "/counters", title: "العدادات", subtitle: "أرقام الأذون والسندات", render: renderCounters },
  { path: "/audit", title: "سجل التدقيق", subtitle: "العمليات الإدارية والمالية", render: renderAudit },
  { path: "/integrity", title: "سلامة البيانات", subtitle: "فحص التكرار والربط", render: renderIntegrity },
  { path: "/backup", title: "النسخ الاحتياطي", subtitle: "تصدير البيانات", render: renderBackup },
  { path: "/whatsapp", title: "قوالب واتساب", subtitle: "نصوص رسائل المستندات", render: renderWaTemplates },
  { path: "/profile", title: "الحساب", subtitle: "بيانات المستخدم والأمان", render: renderProfile },
];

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
  app.innerHTML = `<div class="login-screen"><div class="card login-card">
    <h2 style="margin-top:0">غير مصرح</h2>
    <p class="muted">هذا الحساب لا يملك صلاحية الدخول إلى لوحة التحكم.</p>
    <a class="btn btn-primary" href="./index.html">العودة إلى بوابة الموظفين</a>
  </div></div>`;
  setTimeout(() => { location.href = "./index.html"; }, 1200);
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

  if (isAdminApp && !isAdmin()) {
    renderUnauthorized();
    return;
  }

  renderShell();
  await startRouter({
    routes: isAdminApp ? adminRoutes : employeeRoutes,
    fallback: "/dashboard",
  });
}

window.addEventListener("auth:expired", () => {
  if (state.user) showLogin("انتهت الجلسة. سجّل الدخول مرة أخرى.");
});

bootAuthenticated();
