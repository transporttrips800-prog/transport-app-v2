import { api } from "../../core/api.js";
import { dateTime, esc, money, number } from "../../core/format.js";
import { loadingBlock, toast } from "../../core/ui.js";

function stat(label, value, hint = "", tone = "primary", trend = null) {
  const trendHtml = trend
    ? `<div class="kpi-trend ${trend.dir}">${trend.dir === "up" ? "▲" : trend.dir === "down" ? "▼" : "•"} ${esc(trend.text)}</div>`
    : `<div class="hint">${esc(hint)}</div>`;
  return `<div class="stat ${tone}"><div class="label"><span>${esc(label)}</span></div><div class="value">${value}</div>${trendHtml}</div>`;
}

function delta(current, previous) {
  const c = Number(current || 0);
  const p = Number(previous || 0);
  if (!p) return c ? { dir: "up", text: "بداية النشاط" } : { dir: "flat", text: "لا تغيير" };
  const pct = ((c - p) / p) * 100;
  return { dir: pct > 0.5 ? "up" : pct < -0.5 ? "down" : "flat", text: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}% عن الفترة السابقة` };
}

function barList(rows, options = {}) {
  const valueKey = options.valueKey || "amount";
  const labelKey = options.labelKey || "name";
  const limit = options.limit || 7;
  const tone = options.tone || "";
  const items = (rows || []).slice(0, limit);
  const max = Math.max(1, ...items.map((row) => Number(row[valueKey] || 0)));
  if (!items.length) return `<div class="dash-empty">${esc(options.empty || "لا توجد بيانات")}</div>`;
  return `<div class="bar-list">${items.map((row) => `<div class="bar-row">
    <span class="bar-name" title="${esc(row[labelKey] || "—")}">${esc(row[labelKey] || "—")}</span>
    <span class="bar-track ${tone}"><span style="width:${Math.max(2, (Number(row[valueKey] || 0) / max) * 100)}%"></span></span>
    <span class="bar-value">${options.format ? options.format(row[valueKey]) : money(row[valueKey])}</span>
  </div>`).join("")}</div>`;
}

function listRows(rows, mapper) {
  if (!rows?.length) return `<div class="dash-empty">لا توجد بيانات</div>`;
  return `<div class="dash-list">${rows.map(mapper).join("")}</div>`;
}

function monthRange() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return { from, to };
}

function trendRange() {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return { from, to };
}

export async function renderAdminDashboard() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock("جارٍ تجهيز لوحة القيادة...");
  const month = monthRange();
  const trend = trendRange();
  try {
    const [dashboard, monthReport, trendReport, users, audit, integrity, oil, expenses] = await Promise.all([
      api.get("/api/dashboard"),
      api.get(`/api/reports/detail?from=${month.from}&to=${month.to}`),
      api.get(`/api/reports/detail?from=${trend.from}&to=${trend.to}`),
      api.get("/api/admin/users"),
      api.get("/api/admin/audit?limit=8"),
      api.get("/api/admin/integrity"),
      api.get("/api/oil?limit=1").catch(() => ({ statuses: [] })),
      api.get("/api/expenses?limit=1").catch(() => ({ summary: {} })),
    ]);
    const s = monthReport.summary || {};
    const prev = monthReport.previous || {};
    const collections = monthReport.collections || {};
    const aging = monthReport.aging || {};
    const notifications = dashboard.notifications || {};
    const groups = (notifications.groups || []).filter((group) => Number(group.count || 0) > 0);
    const oilAlerts = (oil.statuses || []).filter((row) => row.status === "متأخر" || row.status === "تنبيه");
    const collectionRate = Number(s.received || 0) + Number(s.remaining || 0) > 0
      ? (Number(s.received || 0) / (Number(s.received || 0) + Number(s.remaining || 0))) * 100
      : 0;
    const expenseRatio = Number(s.amount || 0) > 0 ? (Number(s.expenses || 0) / Number(s.amount || 0)) * 100 : 0;
    const latestTrips = dashboard.latest_trips || [];
    const monthName = new Date().toLocaleDateString("ar-EG-u-nu-latn", { month: "long", year: "numeric" });

    outlet.innerHTML = `<div class="dash-hero">
      <div>
        <h3>مركز القيادة والتحليلات</h3>
        <p>نظرة شاملة على التشغيل والتحصيل والصيانة والرقابة — ${esc(monthName)}. كل الأرقام محدثة من قاعدة البيانات مباشرة.</p>
        <div class="pill-row" style="margin-top:12px">
          <span class="badge primary">${number((users.users || []).length)} مستخدم</span>
          <span class="badge info">${number(s.count)} رحلة هذا الشهر</span>
          <span class="badge ${integrity.issues?.length ? "warning" : "success"}">${integrity.issues?.length ? `${number(integrity.issues.length)} ملاحظة بيانات` : "سلامة البيانات سليمة"}</span>
        </div>
      </div>
      <div class="pill-row">
        <a class="btn btn-primary btn-sm" href="#/reports">التقارير التفصيلية</a>
        <a class="btn btn-ghost btn-sm" href="#/users">المستخدمون</a>
        <a class="btn btn-ghost btn-sm" href="#/backup">نسخة احتياطية</a>
      </div>
    </div>

    <div class="stats">
      ${stat("إجمالي المبالغ", money(s.amount), "هذا الشهر", "primary", delta(s.amount, prev.amount))}
      ${stat("صافي التشغيل", money(s.net), "بعد المصروفات والحوافز", "success", delta(s.net, prev.net))}
      ${stat("تحصيل الشهر", money(s.received), `نسبة التحصيل ${collectionRate.toFixed(1)}%`, "info", delta(s.received, prev.received))}
      ${stat("متبقي التوريد", money(s.remaining), "مبالغ لم تُحصّل بعد", "warning")}
      ${stat("الرحلات", number(s.count), "رحلات الشهر", "primary", delta(s.count, prev.count))}
      ${stat("المصروفات", money(s.expenses), `تمثل ${expenseRatio.toFixed(1)}% من المبالغ`, "warning", delta(s.expenses, prev.expenses))}
      ${stat("أذون مفتوحة", number(dashboard.pending_orders), "بانتظار الاستلام", "info")}
      ${stat("تنبيهات زيوت", number(oilAlerts.length), "شاحنات تحتاج صيانة", oilAlerts.length ? "warning" : "success")}
    </div>

    <div class="insight-grid">
      <div class="insight"><span>إجمالي المصروفات المسجلة</span><strong>${money(expenses.summary?.total)}</strong><small>خلال كل الفترات المسجلة</small></div>
      <div class="insight"><span>حوافز بانتظار الصرف</span><strong>${money(dashboard.vouchers?.total)}</strong><small>${number(dashboard.vouchers?.count)} سند</small></div>
      <div class="insight"><span>اتعاب المكتب المحصلة</span><strong>${money(collections.receipts?.office_fee)}</strong><small>${number(collections.receipts?.count)} سند استلام</small></div>
      <div class="insight"><span>إجمالي التنبيهات</span><strong>${number(notifications.total)}</strong><small>${groups.length} مجموعة متابعة</small></div>
    </div>

    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">اتجاه التشغيل — آخر 6 أشهر</h3><span class="muted">المبالغ والصافي</span></div>
        <div class="card-body">
          ${barList(trendReport.by_month || [], { valueKey: "amount", labelKey: "name", limit: 6, tone: "", format: (value) => money(value) })}
          <div class="section-title" style="margin-top:16px"><h4 style="margin:0;font-size:.88rem">الصافي الشهري</h4></div>
          ${barList(trendReport.by_month || [], { valueKey: "net", labelKey: "name", limit: 6, tone: "success", format: (value) => money(value) })}
        </div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">أعمار المتبقي والتحصيل</h3><span class="muted">مبالغ تحتاج متابعة</span></div>
        <div class="card-body">
          ${[["0-30", "info"], ["31-60", "info"], ["61-90", "warning"], ["91+", "danger"]].map(([key, tone]) => `<div class="bar-row" style="margin-bottom:10px">
            <span class="bar-name">${key} يوم</span>
            <span class="bar-track ${tone}"><span style="width:${Math.min(100, (Number(aging[key] || 0) / Math.max(1, Number(s.remaining || 1))) * 100)}%"></span></span>
            <span class="bar-value">${money(aging[key])}</span>
          </div>`).join("")}
          <div class="section-title" style="margin-top:14px"><h4 style="margin:0;font-size:.88rem">نسبة التحصيل</h4></div>
          <div class="progress success" style="height:12px"><span style="width:${Math.min(100, collectionRate)}%"></span></div>
          <div class="legend" style="margin-top:8px"><span><i style="background:var(--success)"></i>محصل ${money(s.received)}</span><span><i style="background:var(--warning)"></i>متبقي ${money(s.remaining)}</span></div>
        </div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">أفضل السائقين هذا الشهر</h3><a class="btn btn-ghost btn-sm" href="#/reports">تفاصيل</a></div>
        <div class="card-body">${barList(monthReport.by_driver || [], { valueKey: "amount", labelKey: "name", limit: 7, tone: "", format: (value) => money(value) })}</div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">المسارات الأكثر تشغيلًا</h3><span class="muted">حسب المبالغ</span></div>
        <div class="card-body">${barList(monthReport.by_route || [], { valueKey: "amount", labelKey: "name", limit: 7, tone: "warning", format: (value) => money(value) })}</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">آخر الرحلات</h3><a class="btn btn-ghost btn-sm" href="#/trips">كل الرحلات</a></div>
        <div class="card-body">
          ${listRows(latestTrips, (trip) => `<div class="list-row">
            <div class="list-main"><strong>#${esc(trip.trip_no)} — ${esc(trip.from_place)} ← ${esc(trip.to_place)}</strong><small>${esc(trip.driver_name || "بدون سائق")} · ${esc(trip.truck_plate || "—")} · ${esc(trip.date)}</small></div>
            <div class="list-side"><strong>${money(trip.amount)}</strong><small>${esc(trip.approval_status || "")}</small></div>
          </div>`)}
        </div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">تنبيهات التشغيل</h3><a class="btn btn-ghost btn-sm" href="#/notifications">التنبيهات</a></div>
        <div class="card-body">
          ${groups.length ? listRows(groups, (group) => `<div class="list-row">
            <div class="list-main"><strong>${esc(group.title)}</strong><small>${esc(group.hint || "")}</small></div>
            <div class="list-side"><span class="badge ${group.tone || "info"}">${number(group.count)}</span></div>
          </div>`) : `<div class="alert success" style="margin:0">لا توجد تنبيهات تشغيلية حالياً.</div>`}
          ${oilAlerts.length ? `<div class="alert warning" style="margin-top:10px">${number(oilAlerts.length)} شاحنة تحتاج غيار زيت عاجل. <a href="#/oil">فتح الصيانة</a></div>` : ""}
        </div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">آخر العمليات الإدارية</h3><a class="btn btn-ghost btn-sm" href="#/audit">سجل التدقيق</a></div>
        <div class="card-body">
          ${listRows(audit.items || [], (row) => `<div class="list-row">
            <div class="list-main"><strong>${esc(row.operation || "—")}</strong><small>${esc(row.user || "—")} · ${esc(row.details || "")}</small></div>
            <div class="list-side"><small>${dateTime(row.created_at)}</small></div>
          </div>`)}
        </div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">سلامة البيانات والاختصارات</h3></div>
        <div class="card-body">
          ${integrity.issues?.length ? `<div class="alert warning">يوجد ${number(integrity.issues.length)} ملاحظة تحتاج مراجعة. <a href="#/integrity">عرض التفاصيل</a></div>` : `<div class="alert success">فحص سلامة البيانات سليم.</div>`}
          <div class="pill-row" style="margin-top:12px">
            <a class="btn btn-soft btn-sm" href="#/refs">الجداول المرجعية</a>
            <a class="btn btn-soft btn-sm" href="#/levels">الصلاحيات</a>
            <a class="btn btn-soft btn-sm" href="#/settings">الإعدادات</a>
            <a class="btn btn-soft btn-sm" href="#/print-settings">الطباعة</a>
            <a class="btn btn-soft btn-sm" href="#/whatsapp">قوالب واتساب</a>
          </div>
        </div>
      </div>
    </div>`;
  } catch (error) {
    toast(error.message, "error");
    outlet.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
  }
}
