import { api } from "../../core/api.js";
import { dateTime, esc, money, number } from "../../core/format.js";
import { loadingBlock, toast } from "../../core/ui.js";

function stat(label, value, hint = "", tone = "primary") {
  return `<div class="stat ${tone}"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="hint">${esc(hint)}</div></div>`;
}

export async function renderAdminDashboard() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  try {
    const [dashboard, users, audit, integrity] = await Promise.all([
      api.get("/api/dashboard"),
      api.get("/api/admin/users"),
      api.get("/api/admin/audit?limit=8"),
      api.get("/api/admin/integrity"),
    ]);
    outlet.innerHTML = `<div class="page-head"><div><h3>نظرة عامة</h3><p>حالة النظام والبيانات في مكان واحد.</p></div>
      <div class="pill-row"><a class="btn btn-primary btn-sm" href="#/users">إدارة المستخدمين</a><a class="btn btn-ghost btn-sm" href="#/integrity">فحص البيانات</a></div></div>
      <div class="stats">
        ${stat("المستخدمون", number((users.users || []).length), "حساب مسجل", "primary")}
        ${stat("رحلات الشهر", number(dashboard.trips?.count), "هذا الشهر", "info")}
        ${stat("أذون معلقة", number(dashboard.pending_orders), "بانتظار الاستلام", "warning")}
        ${stat("حوافز معلقة", money(dashboard.vouchers?.total), `${number(dashboard.vouchers?.count)} سند`, "success")}
      </div>
      ${(integrity.issues || []).length ? `<div class="alert warning"><strong>يوجد ${number(integrity.issues.length)} ملاحظة في سلامة البيانات.</strong> <a href="#/integrity">عرض التفاصيل</a></div>` : `<div class="alert success">فحص سلامة البيانات سليم — لا توجد ملاحظات حالياً.</div>`}
      <div class="grid-2">
        <div class="card"><div class="card-head"><h3 class="card-title">آخر عمليات التدقيق</h3><a class="btn btn-ghost btn-sm" href="#/audit">الكل</a></div>
          <div class="table-wrap" style="border:0;border-radius:0"><table>
            <thead><tr><th>المستخدم</th><th>العملية</th><th>الوقت</th></tr></thead>
            <tbody>${(audit.items || []).map((a) => `<tr><td>${esc(a.user || "—")}</td><td><strong>${esc(a.operation || "—")}</strong><br><small>${esc(a.details || "")}</small></td><td>${dateTime(a.created_at)}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">لا توجد عمليات</td></tr>`}</tbody>
          </table></div>
        </div>
        <div class="card"><div class="card-head"><h3 class="card-title">اختصارات إدارية</h3></div><div class="card-body">
          <div class="detail-grid">
            <div class="item"><span>أذون التوريد</span><strong>${number(dashboard.orders?.count)}</strong></div>
            <div class="item"><span>سندات الاستلام</span><strong>${number(dashboard.receipts?.count)}</strong></div>
            <div class="item"><span>إجمالي الرحلات</span><strong class="num">${money(dashboard.trips?.amount)}</strong></div>
            <div class="item"><span>صافي الرحلات</span><strong class="num">${money(dashboard.trips?.net)}</strong></div>
          </div>
          <div class="pill-row" style="margin-top:16px">
            <a class="btn btn-ghost btn-sm" href="#/settings">الإعدادات</a>
            <a class="btn btn-ghost btn-sm" href="#/counters">العدادات</a>
            <a class="btn btn-ghost btn-sm" href="#/backup">نسخة احتياطية</a>
          </div>
        </div></div>
      </div>`;
  } catch (error) {
    toast(error.message, "error");
    outlet.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
  }
}
