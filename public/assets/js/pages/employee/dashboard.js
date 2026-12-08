import { api } from "../../core/api.js";
import { badge, date, esc, money, number } from "../../core/format.js";
import { emptyState, loadingBlock } from "../../core/ui.js";

function stat(label, value, hint = "", tone = "primary") {
  return `<div class="stat ${tone}">
    <div class="label"><span>${esc(label)}</span></div>
    <div class="value">${value}</div>
    <div class="hint">${esc(hint)}</div>
  </div>`;
}

export async function renderDashboard() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const data = await api.get("/api/dashboard");
  const monthName = new Date().toLocaleDateString("ar-EG-u-nu-latn", { month: "long", year: "numeric" });
  outlet.innerHTML = `
    <div class="page-head">
      <div>
        <h3>ملخص ${esc(monthName)}</h3>
        <p>آخر الرحلات والحركة المالية خلال الشهر الحالي.</p>
      </div>
      <div class="pill-row">
        <a class="btn btn-primary btn-sm" href="#/trips">+ رحلة جديدة</a>
        <a class="btn btn-ghost btn-sm" href="#/orders">أذون التوريد</a>
      </div>
    </div>
    <div class="stats">
      ${stat("رحلات الشهر", number(data.trips?.count), "رحلة مسجلة", "primary")}
      ${stat("إجمالي الرحلات", money(data.trips?.amount), "قبل المصروفات والحوافز", "info")}
      ${stat("صافي الرحلات", money(data.trips?.net), "بعد المصروفات والحوافز", "success")}
      ${stat("أذون بانتظار الاستلام", number(data.pending_orders), "تحتاج متابعة", "warning")}
    </div>
    <div class="grid-2">
      <div class="card">
        <div class="card-head">
          <div><h3 class="card-title">آخر الرحلات</h3><p class="card-sub">أحدث 8 رحلات مسجلة</p></div>
          <a class="btn btn-ghost btn-sm" href="#/trips">عرض الكل</a>
        </div>
        <div class="table-wrap" style="border:0;border-radius:0">
          <table class="trip-table">
            <thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>المبلغ</th><th>الحالة</th></tr></thead>
            <tbody>
              ${(data.latest_trips || []).length ? data.latest_trips.map((t) => `<tr>
                <td class="num">${esc(t.trip_no)}</td>
                <td>${date(t.date)}</td>
                <td><div class="route"><strong>${esc(t.from_place)} ← ${esc(t.to_place)}</strong><small>${esc(t.driver_name || "—")} · ${esc(t.truck_plate || "—")}</small></div></td>
                <td class="money num">${money(t.amount)}</td>
                <td>${badge(t.approval_status)}</td>
              </tr>`).join("") : `<tr><td colspan="5">${emptyState("لا توجد رحلات بعد", "ابدأ بتسجيل أول رحلة.")}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
      <div class="card">
        <div class="card-head">
          <div><h3 class="card-title">حركة الشهر</h3><p class="card-sub">ملخص سندات وأذون</p></div>
        </div>
        <div class="card-body">
          <div class="detail-grid">
            <div class="item"><span>أذون التوريد</span><strong>${number(data.orders?.count)}</strong></div>
            <div class="item"><span>إجمالي الأذون</span><strong class="num">${money(data.orders?.total)}</strong></div>
            <div class="item"><span>سندات الاستلام</span><strong>${number(data.receipts?.count)}</strong></div>
            <div class="item"><span>إجمالي الاستلام</span><strong class="num">${money(data.receipts?.total)}</strong></div>
            <div class="item"><span>سندات بانتظار الصرف</span><strong>${number(data.vouchers?.count)}</strong></div>
            <div class="item"><span>إجمالي الحوافز المعلقة</span><strong class="num">${money(data.vouchers?.total)}</strong></div>
          </div>
          <div class="section-title" style="margin-top:18px"><h3>حالات الرحلات</h3></div>
          <div class="pill-row">
            ${(data.trip_statuses || []).map((s) => `<span class="badge ${s.status === "معتمد" ? "success" : "warning"}">${esc(s.status || "غير محدد")} · ${number(s.count)}</span>`).join("") || `<span class="muted">لا توجد بيانات</span>`}
          </div>
        </div>
      </div>
    </div>`;
}
