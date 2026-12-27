import { api } from "../../core/api.js";
import { badge, date, esc, money, number } from "../../core/format.js";
import { hasPerm, state } from "../../core/state.js";
import { emptyState, loadingBlock } from "../../core/ui.js";

function stat(label, value, hint = "", tone = "primary") {
  return `<div class="stat ${tone}">
    <div class="label"><span>${esc(label)}</span></div>
    <div class="value">${value}</div>
    <div class="hint">${esc(hint)}</div>
  </div>`;
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "صباح الخير";
  if (hour < 17) return "طاب يومك";
  return "مساء الخير";
}

function quickActions() {
  const actions = [];
  if (hasPerm("tripAdd")) actions.push({ href: "#/trips", label: "إضافة رحلة", icon: "🚚" });
  if (hasPerm("orderAdd")) actions.push({ href: "#/orders", label: "إذن توريد", icon: "📋" });
  if (hasPerm("receiptReceive")) actions.push({ href: "#/receipts", label: "سند استلام", icon: "🧾" });
  if (hasPerm("allowAdd")) actions.push({ href: "#/vouchers", label: "سند حافز", icon: "💸" });
  if (hasPerm("expenseAdd")) actions.push({ href: "#/expenses", label: "مصروف", icon: "🧮" });
  if (hasPerm("oilAdd")) actions.push({ href: "#/oil", label: "غيار زيت", icon: "🛠️" });
  if (!actions.length) return "";
  return `<div class="card"><div class="card-head"><h3 class="card-title">إجراءات سريعة</h3><small class="muted">حسب صلاحياتك</small></div>
    <div class="card-body"><div class="pill-row">${actions.map((action) => `<a class="btn btn-soft btn-sm" href="${action.href}">${action.icon} ${esc(action.label)}</a>`).join("")}</div></div>
  </div>`;
}

function notificationSummary(notifications) {
  const groups = (notifications?.groups || []).filter((group) => Number(group.count || 0) > 0);
  if (!groups.length) {
    return `<div class="card"><div class="card-head"><h3 class="card-title">تنبيهاتك</h3><a class="btn btn-ghost btn-sm" href="#/notifications">عرض الكل</a></div>
      <div class="card-body"><div class="alert success" style="margin:0">لا توجد متأخرات أو مهام عاجلة الآن.</div></div></div>`;
  }
  return `<div class="card"><div class="card-head"><h3 class="card-title">تنبيهاتك</h3><a class="btn btn-ghost btn-sm" href="#/notifications">فتح التنبيهات</a></div>
    <div class="card-body"><div class="dash-list">
      ${groups.map((group) => `<div class="list-row">
        <div class="list-main"><strong>${esc(group.title)}</strong><small>${esc(group.hint || "")}</small></div>
        <div class="list-side"><span class="badge ${group.tone || "info"}">${number(group.count)}</span></div>
      </div>`).join("")}
    </div></div></div>`;
}

export async function renderDashboard() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const data = await api.get("/api/dashboard");
  const features = data.features || {};
  const monthName = new Date().toLocaleDateString("ar-EG-u-nu-latn", { month: "long", year: "numeric" });
  const latest = data.latest_trips || [];
  const notifications = data.notifications || {};
  const kpis = [];
  if (features.trips && hasPerm("tripView")) {
    kpis.push(stat("رحلات الشهر", number(data.trips?.count), `${monthName} — ${money(data.trips?.amount)}`, "primary"));
    if (hasPerm("tripApprove")) {
      const pending = (data.trip_statuses || []).find((row) => row.status === "بانتظار الاعتماد")?.count || 0;
      kpis.push(stat("بانتظار الاعتماد", number(pending), "رحلات تحتاج مراجعتك", "warning"));
    }
  }
  if (features.orders && hasPerm("orderView")) {
    kpis.push(stat("أذون التوريد", number(data.orders?.count), `${monthName} — ${money(data.orders?.total)}`, "info"));
    kpis.push(stat("أذون مفتوحة", number(data.pending_orders), "بانتظار الاستلام أو استلام جزئي", "warning"));
  }
  if (features.receipts && hasPerm("receiptView")) {
    kpis.push(stat("سندات الاستلام", number(data.receipts?.count), `${monthName} — ${money(data.receipts?.total)}`, "success"));
  }
  if (features.vouchers && (hasPerm("allowView") || hasPerm("allowPay"))) {
    kpis.push(stat("حوافز بانتظار الصرف", money(data.vouchers?.total), `${number(data.vouchers?.count)} سند`, "success"));
  }
  if (Number(notifications.total || 0) > 0) {
    kpis.push(stat("إجمالي التنبيهات", number(notifications.total), "عناصر تحتاج متابعة", "warning"));
  }

  outlet.innerHTML = `<div class="dash-hero">
    <div>
      <h3>${esc(greeting())}، ${esc(state.user?.name || "")}</h3>
      <p>ملخص عملك في ${esc(monthName)} — تظهر لك البيانات والإجراءات المسموح بها حسب صلاحياتك فقط.</p>
      <div class="pill-row" style="margin-top:12px">
        <span class="badge primary">${esc(state.user?.role || "مستخدم")}</span>
        <span class="badge info">${state.permissions?.includes("*") ? "كامل الصلاحيات" : `${number(state.permissions?.length || 0)} صلاحية`}</span>
      </div>
    </div>
    <div class="pill-row">
      <a class="btn btn-primary btn-sm" href="#/profile">بيانات حسابي</a>
      ${hasPerm("reportView") ? `<a class="btn btn-ghost btn-sm" href="#/reports">فتح التقارير</a>` : ""}
    </div>
  </div>
  ${kpis.length ? `<div class="stats">${kpis.join("")}</div>` : `<div class="alert info">لا توجد صلاحيات تشغيلية لعرض ملخص. يمكنك تحديث بيانات حسابك من صفحة الحساب.</div>`}
  <div class="grid-2">
    ${quickActions()}
    ${notificationSummary(notifications)}
  </div>
  <div class="card">
    <div class="card-head"><h3 class="card-title">آخر الرحلات</h3>${hasPerm("tripView") ? `<a class="btn btn-ghost btn-sm" href="#/trips">كل الرحلات</a>` : ""}</div>
    ${features.trips && hasPerm("tripView") ? `<div class="table-wrap" style="border:0;border-radius:0">
      <table class="trip-table"><thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>السائق</th><th>المبلغ</th><th>الحالة</th></tr></thead>
      <tbody>${latest.length ? latest.map((trip) => `<tr>
        <td class="num">${esc(trip.trip_no)}</td>
        <td>${date(trip.date)}</td>
        <td><div class="route"><strong>${esc(trip.from_place)} ← ${esc(trip.to_place)}</strong><small>${esc(trip.truck_plate || "—")}</small></div></td>
        <td>${esc(trip.driver_name || "—")}</td>
        <td class="money num">${money(trip.amount)}</td>
        <td><div class="pill-row">${badge(trip.approval_status)}${badge(trip.supply_status)}</div></td>
      </tr>`).join("") : `<tr><td colspan="6">${emptyState("لا توجد رحلات مسجلة")}</td></tr>`}</tbody></table>
    </div>` : `<div class="card-body"><div class="alert info" style="margin:0">ليست لديك صلاحية عرض الرحلات.</div></div>`}
  </div>`;
}
