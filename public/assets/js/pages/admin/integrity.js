import { api } from "../../core/api.js";
import { esc, number } from "../../core/format.js";
import { confirmDialog, loadingBlock, toast } from "../../core/ui.js";

const labels = {
  duplicate_users: "أسماء دخول مكررة",
  orphan_trips: "رحلات مرتبطة بسائق أو شاحنة غير موجودة",
  negative_amounts: "مبالغ أو مصروفات سالبة",
  counters_behind: "عدادات أقل من أعلى رقم فعلي",
};

function issueCard(issue) {
  const severity = issue.severity === "high" ? "danger" : "warning";
  return `<div class="integrity-item">
    <div><strong>${esc(labels[issue.code] || issue.code)}</strong><br><small class="muted">${esc(issue.rows ? `${issue.rows.length} صف` : issue.count ? `${number(issue.count)} حالة` : "")}</small></div>
    <span class="badge ${severity}">${issue.severity === "high" ? "حرج" : "متوسط"}</span>
  </div>`;
}

async function loadIntegrity() {
  const box = document.getElementById("integrity-content");
  box.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/integrity");
  const issues = data.issues || [];
  box.innerHTML = `${data.ok ? `<div class="alert success">الفحص سليم — لا توجد ملاحظات.</div>` : `<div class="alert warning">تم العثور على ${number(issues.length)} ملاحظة تحتاج مراجعة.</div>`}
    <div class="integrity-list">${issues.length ? issues.map(issueCard).join("") : `<div class="integrity-item"><div><strong>لا توجد ملاحظات</strong><br><small class="muted">تم فحص تكرار المستخدمين، الربط، المبالغ، والعدادات.</small></div><span class="badge success">سليم</span></div>`}</div>
    ${issues.some((i) => i.code === "counters_behind") ? `<div class="alert info">يمكن إصلاح تأخر العدادات تلقائياً بإعادة بنائها من البيانات الفعلية.</div>` : ""}`;
}

export async function renderIntegrity() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = `<div class="page-head"><div><h3>سلامة البيانات</h3><p>فحص سريع للتكرار والربط والمبالغ والعدادات.</p></div>
    <div class="pill-row"><button class="btn btn-ghost" type="button" id="recheck">إعادة الفحص</button>
    <button class="btn btn-primary" type="button" id="fix-counters">إصلاح العدادات</button></div></div>
    <div id="integrity-content"></div>
    <div class="card"><div class="card-head"><h3 class="card-title">ملاحظات الإصلاح</h3></div><div class="card-body">
      <p class="muted" style="margin:0">الفحص الحالي لا يعدل البيانات تلقائياً. إصلاح العدادات آمن ويعيد احتساب الأرقام من الجداول. أي تعديل آخر يتم بعد مراجعة السجل.</p>
    </div></div>`;
  outlet.querySelector("#recheck").addEventListener("click", async () => {
    try { await loadIntegrity(); toast("تم إعادة الفحص.", "success"); } catch (error) { toast(error.message, "error"); }
  });
  outlet.querySelector("#fix-counters").addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "إصلاح العدادات", message: "سيتم إعادة بناء العدادات من أعلى رقم فعلي. هل تريد المتابعة؟", confirmText: "إصلاح" }))) return;
    try {
      await api.post("/api/admin/integrity/rebuild-counters", {});
      toast("تم إصلاح العدادات.", "success");
      await loadIntegrity();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  await loadIntegrity();
}
