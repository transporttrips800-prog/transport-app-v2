import { api } from "../../core/api.js";
import { badge, date, esc, money, number } from "../../core/format.js";
import { emptyState, loadingBlock, toast } from "../../core/ui.js";

function groupCard(group) {
  return `<div class="card">
    <div class="card-head">
      <div>
        <h3 class="card-title">${esc(group.title)}</h3>
        <p class="card-sub">${esc(group.hint || "عناصر تحتاج متابعة")}</p>
      </div>
      <span class="badge ${group.tone || "info"}">${number(group.count)}</span>
    </div>
    <div class="table-wrap" style="border:0;border-radius:0">
      <table>
        <thead><tr><th>التاريخ</th><th>البيان</th><th>التفاصيل</th><th>المبلغ</th><th>المدة</th><th>فتح</th></tr></thead>
        <tbody>
          ${(group.items || []).length ? group.items.map((item) => `<tr>
            <td>${date(item.date)}</td>
            <td><strong>${esc(item.title)}</strong></td>
            <td>${esc(item.detail || "—")}</td>
            <td class="num">${money(item.amount)}</td>
            <td class="num">${number(item.days)} يوم</td>
            <td><a class="btn btn-ghost btn-sm" href="${esc(item.link || "#/dashboard")}">فتح</a></td>
          </tr>`).join("") : `<tr><td colspan="6">${emptyState("لا توجد عناصر في هذا القسم")}</td></tr>`}
        </tbody>
      </table>
    </div>
  </div>`;
}

export async function renderNotifications() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock("جارٍ حساب التنبيهات...");
  const load = async () => {
    const box = document.getElementById("notifications-content");
    if (box) box.innerHTML = loadingBlock("جارٍ تحديث التنبيهات...");
    try {
      const data = await api.get("/api/notifications");
      const groups = data.groups || [];
      const summaryKeys = ["pending_approval", "overdue_supply", "overdue_incentive", "pending_orders", "pending_vouchers", "oil_due"];
      const html = `<div class="stats">
        ${summaryKeys.map((key) => {
          const group = groups.find((g) => g.key === key) || {};
          const tone = group.tone || (key === "pending_approval" ? "warning" : key === "oil_due" ? "danger" : "info");
          return `<div class="stat ${tone}"><div class="label"><span>${esc(group.title || key)}</span></div><div class="value">${number(group.count || 0)}</div><div class="hint">${esc(group.hint || "")}</div></div>`;
        }).join("")}
      </div>
      ${groups.map(groupCard).join("")}`;
      document.getElementById("notifications-content").innerHTML = html;
    } catch (error) {
      const box = document.getElementById("notifications-content");
      if (box) box.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
      else toast(error.message, "error");
    }
  };
  outlet.innerHTML = `<div class="page-head">
    <div><h3>التنبيهات والمتأخرات</h3><p>رحلات بانتظار الاعتماد، توريد متأخر، أذون بانتظار الاستلام، حوافز غير مصروفة، وغيارات زيوت مستحقة.</p></div>
    <button class="btn btn-primary" type="button" id="refresh-notifications">تحديث التنبيهات</button>
  </div>
  <div class="alert info">التنبيهات محسوبة من حدود التأخير المحفوظة في الإعدادات العامة.</div>
  <div id="notifications-content"></div>`;
  outlet.querySelector("#refresh-notifications").addEventListener("click", load);
  await load();
}
