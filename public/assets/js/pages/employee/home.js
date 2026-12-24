import { api } from "../../core/api.js";
import { esc, number } from "../../core/format.js";
import { hasAnyPerm, state, loadRefs } from "../../core/state.js";

const SECTIONS = [
  {
    path: "/trips",
    icon: "🚚",
    title: "الرحلات",
    text: "تسجيل الرحلات اليومية ومتابعة الاعتماد والتوريد والاستلام.",
    permission: "tripView",
    tone: "primary",
  },
  {
    path: "/orders",
    icon: "📋",
    title: "أذون التوريد",
    text: "تجميع الرحلات في أذون توريد كلي أو جزئي ومتابعة المتبقي.",
    permission: "orderView",
    tone: "info",
  },
  {
    path: "/receipts",
    icon: "🧾",
    title: "سندات الاستلام",
    text: "تسجيل المبالغ المستلمة وربطها بأذون التوريد.",
    permission: "receiptView",
    tone: "success",
  },
  {
    path: "/vouchers",
    icon: "💸",
    title: "سندات الحوافز",
    text: "تجميع حوافز الرحلات وصرفها ومتابعة حالتها.",
    permission: "voucherView",
    tone: "warning",
  },
  {
    path: "/reports",
    icon: "📊",
    title: "مركز التقارير",
    text: "تقارير الرحلات والعملاء والصيانة والمصروفات والتنبيهات.",
    permission: "reportView",
    tone: "primary",
  },
  {
    path: "/statements",
    icon: "📑",
    title: "كشوف العملاء",
    text: "كشف حساب رسمي للمطابقة: التوريد والاستلام والخصومات والرصيد.",
    permission: "statementView",
    tone: "info",
  },
  {
    path: "/oil",
    icon: "🛠️",
    title: "الصيانة والزيوت",
    text: "غيارات الزيت والعدادات وحالة كل شاحنة.",
    permission: "oilView",
    tone: "success",
  },
  {
    path: "/expenses",
    icon: "🧮",
    title: "المصروفات",
    text: "مصروفات الرحلات والشاحنات والمصروفات العامة.",
    permission: "expenseView",
    tone: "warning",
  },
  {
    path: "/notifications",
    icon: "🔔",
    title: "التنبيهات",
    text: "المتأخرات والمهام التي تحتاج إجراءً.",
    permission: ["alertsView", "overdueView"],
    tone: "danger",
  },
  {
    path: "/profile",
    icon: "👤",
    title: "الحساب",
    text: "بيانات المستخدم وكلمة المرور وإعدادات الحساب.",
    permission: null,
    tone: "neutral",
  },
];

function card(section, notificationTotal = 0) {
  const countHtml = section.path === "/notifications"
    ? `<span class="portal-count ${notificationTotal > 0 ? "has-alerts" : ""}" aria-label="عدد التنبيهات" title="عدد التنبيهات">${number(notificationTotal)}</span>`
    : "";
  return `<a class="portal-card ${esc(section.tone || "primary")}" href="#${esc(section.path)}">
    <span class="portal-icon" aria-hidden="true">${section.icon}</span>
    <span class="portal-copy">
      <strong>${esc(section.title)}</strong>
      <small>${esc(section.text)}</small>
    </span>
    ${countHtml}
    <span class="portal-arrow" aria-hidden="true">←</span>
  </a>`;
}

export async function renderHome() {
  const outlet = document.getElementById("page-outlet");
  const canViewAlerts = hasAnyPerm(["alertsView", "overdueView"]);
  const [, notifications] = await Promise.all([
    loadRefs().catch(() => null),
    canViewAlerts ? api.get("/api/notifications").catch(() => null) : Promise.resolve(null),
  ]);
  const notificationTotal = Number(notifications?.total || 0);
  const company = state.settings?.["اسم_الشركة"] || "رحلات الشاحنات";
  const visible = SECTIONS.filter((section) => !section.permission || hasAnyPerm(section.permission));
  const permissionLabel = state.permissions?.includes("*")
    ? "كامل الصلاحيات"
    : `${Number(state.permissions?.length || 0)} صلاحية`;
  outlet.innerHTML = `
    <section class="portal-hero">
      <div>
        <span class="portal-kicker">بوابة الموظفين</span>
        <h2>مرحبًا، ${esc(state.user?.name || "")}</h2>
        <p>اختر القسم الذي تريد العمل عليه. تظهر لك الأقسام المسموح بها حسب مستواك وصلاحياتك.</p>
      </div>
      <div class="portal-hero-meta">
        <span>${esc(company)}</span>
        <strong>${esc(permissionLabel)}</strong>
      </div>
    </section>
    <div class="section-title">
      <h3>الأقسام</h3>
      <span class="muted">${Number(visible.length)} قسم متاح</span>
    </div>
    <div class="portal-grid">
      ${visible.length ? visible.map((section) => card(section, notificationTotal)).join("") : `<div class="empty"><strong>لا توجد أقسام متاحة</strong>راجع صلاحيات حسابك مع الإدارة.</div>`}
    </div>`;
}
