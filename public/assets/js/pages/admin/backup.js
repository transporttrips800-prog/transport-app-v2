import { api } from "../../core/api.js";
import { toast } from "../../core/ui.js";

export function renderBackup() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = `<div class="page-head"><div><h3>النسخ الاحتياطي</h3><p>تصدير كامل لبيانات النظام بصيغة JSON — بدون Google Drive.</p></div></div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">تصدير نسخة كاملة</h3></div><div class="card-body">
        <p class="muted">يشمل التصدير المستخدمين، الرحلات، الأذون، السندات، الحوافز، المصروفات، الإعدادات، والتدقيق.</p>
        <button class="btn btn-primary" type="button" id="export-backup">تنزيل النسخة الاحتياطية</button>
      </div></div>
      <div class="card"><div class="card-head"><h3 class="card-title">سياسة النسخ</h3></div><div class="card-body">
        <div class="detail-grid">
          <div class="item"><span>التخزين</span><strong>محلي / Cloudflare</strong></div>
          <div class="item"><span>Google Drive</span><strong>غير مستخدم</strong></div>
          <div class="item"><span>الصيغة</span><strong>JSON</strong></div>
          <div class="item"><span>التكرار المقترح</span><strong>يومي</strong></div>
        </div>
        <p class="muted" style="margin:14px 0 0">احفظ النسخة في مكان آمن. لا تحتوي النسخة على كلمات المرور بصيغة مقروءة.</p>
      </div></div>
    </div>`;
  outlet.querySelector("#export-backup").addEventListener("click", async () => {
    const button = outlet.querySelector("#export-backup");
    button.disabled = true;
    button.textContent = "جارٍ التصدير...";
    try {
      await api.download("/api/admin/export", `transport-backup-${new Date().toISOString().slice(0, 10)}.json`);
      toast("تم تنزيل النسخة الاحتياطية.", "success");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      button.disabled = false;
      button.textContent = "تنزيل النسخة الاحتياطية";
    }
  });
}
