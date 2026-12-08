import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { state } from "../../core/state.js";
import { field, formToObject, setBusy, toast } from "../../core/ui.js";

export function renderProfile() {
  const outlet = document.getElementById("page-outlet");
  const user = state.user || {};
  outlet.innerHTML = `<div class="page-head"><div><h3>الحساب</h3><p>بيانات المستخدم وإعدادات الأمان.</p></div></div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3 class="card-title">بيانات المستخدم</h3></div>
        <div class="card-body"><div class="detail-grid">
          <div class="item"><span>الاسم</span><strong>${esc(user.name || "—")}</strong></div>
          <div class="item"><span>اسم الدخول</span><strong class="ltr">${esc(user.login || "—")}</strong></div>
          <div class="item"><span>المستوى</span><strong>${esc(user.role || "—")}</strong></div>
          <div class="item"><span>البريد</span><strong class="ltr">${esc(user.email || "—")}</strong></div>
          <div class="item"><span>الجوال</span><strong class="ltr">${esc(user.phone || "—")}</strong></div>
          <div class="item"><span>الحالة</span><strong>${esc(user.status || "—")}</strong></div>
        </div></div>
      </div>
      <div class="card"><div class="card-head"><h3 class="card-title">تغيير كلمة المرور</h3></div>
        <div class="card-body">
          <form id="password-form">
            ${field("كلمة المرور الحالية", `<input name="old_password" type="password" autocomplete="current-password" required>`)}
            ${field("كلمة المرور الجديدة", `<input name="new_password" type="password" minlength="8" autocomplete="new-password" required>`)}
            ${field("تأكيد كلمة المرور الجديدة", `<input name="confirm_password" type="password" minlength="8" autocomplete="new-password" required>`)}
            <button class="btn btn-primary" type="submit">تحديث كلمة المرور</button>
          </form>
          <p class="muted" style="margin:14px 0 0">سيتم إنهاء جميع الجلسات بعد التغيير.</p>
        </div>
      </div>
    </div>`;
  const form = outlet.querySelector("#password-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = formToObject(form);
    if (values.new_password !== values.confirm_password) {
      toast("كلمتا المرور غير متطابقتين.", "warning");
      return;
    }
    const button = form.querySelector("button[type=submit]");
    setBusy(button, true, "جارٍ التحديث...");
    try {
      await api.post("/api/auth/change-password", {
        old_password: values.old_password,
        new_password: values.new_password,
      });
      toast("تم تغيير كلمة المرور. سجّل الدخول مرة أخرى.", "success");
      setTimeout(() => {
        location.href = document.body.dataset.app === "admin" ? "./admin.html" : "./index.html";
      }, 800);
    } catch (error) {
      toast(error.message, "error");
      setBusy(button, false);
    }
  });
}
