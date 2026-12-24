import { api } from "../../core/api.js";
import { esc, number } from "../../core/format.js";
import { loadRefs, state } from "../../core/state.js";
import { confirmDialog, field, formToObject, openModal, setBusy, toast } from "../../core/ui.js";

function showResetResult(data) {
  const deletedRows = Object.values(data.deleted || {}).reduce((sum, value) => sum + Number(value || 0), 0);
  const body = `<div class="alert success">تم تصفير قاعدة البيانات بنجاح وإعادة العدادات من البداية، وتم إنهاء جلسات جميع المستخدمين الآخرين.</div>
    <div class="detail-grid">
      <div class="item"><span>السجلات المحذوفة</span><strong class="num">${number(deletedRows)}</strong></div>
      <div class="item"><span>وقت التنفيذ</span><strong class="ltr">${esc(data.reset_at || "—")}</strong></div>
      <div class="item"><span>السجل في التدقيق</span><strong>مرئي للمبرمج فقط</strong></div>
    </div>
    <p class="muted" style="margin:12px 0 0;line-height:1.8">تم الاحتفاظ بالمستخدمين والمستويات والصلاحيات والإعدادات وقواعد الحوافز والبيانات المرجعية.</p>`;
  const { wrap, close } = openModal({
    title: "تم تصفير قاعدة البيانات",
    body,
    small: true,
    footer: `<button class="btn btn-primary" type="button" data-ok>حسنًا</button>`,
  });
  wrap.querySelector("[data-ok]").addEventListener("click", close);
}

function openPasswordConfirm() {
  const body = `<form id="reset-db-form" autocomplete="off">
    <div class="alert warning">لا يمكن التراجع عن هذه العملية. أدخل كلمة مرور حساب المبرمج للتأكيد.</div>
    <div class="alert error" data-reset-error hidden></div>
    ${field("كلمة مرور حساب المبرمج", `<input name="password" type="password" required maxlength="200" autocomplete="current-password" autofocus>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "تأكيد تصفير قاعدة البيانات",
    body,
    small: true,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-danger" type="submit" form="reset-db-form">تصفير قاعدة البيانات</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#reset-db-form");
  const errorBox = modalBody.querySelector("[data-reset-error]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBox.hidden = true;
    errorBox.textContent = "";
    const submit = wrap.querySelector("button[type=submit]");
    const values = formToObject(form);
    if (!values.password) {
      errorBox.textContent = "أدخل كلمة مرور حساب المبرمج.";
      errorBox.hidden = false;
      return;
    }
    setBusy(submit, true, "جارٍ تصفير قاعدة البيانات...");
    try {
      const data = await api.post("/api/programmer/reset-database", { password: values.password });
      close();
      toast("تم تصفير قاعدة البيانات بنجاح.", "success");
      state.refs = null;
      await loadRefs(true).catch(() => null);
      showResetResult(data);
    } catch (error) {
      errorBox.textContent = error.message || "تعذر تصفير قاعدة البيانات.";
      errorBox.hidden = false;
      toast(error.message || "تعذر تصفير قاعدة البيانات.", "error");
      setBusy(submit, false);
      form.password?.focus();
      form.password?.select?.();
    }
  });
}

export async function renderProgrammer() {
  const outlet = document.getElementById("page-outlet");
  const user = state.user || {};
  outlet.innerHTML = `<div class="page-head">
      <div><h3>منطقة المبرمج</h3><p>إعدادات حصرية لحساب المبرمج المخفي.</p></div>
    </div>
    <div class="alert info">هذا الحساب غير مرئي لبقية المستخدمين، ويملك جميع الصلاحيات الحالية والمستقبلية تلقائيًا، ولا يمكن حذفه أو إيقافه أو تغيير مستواه من أي حساب آخر.</div>
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h3 class="card-title">بيانات حساب المبرمج</h3></div>
        <div class="card-body">
          <div class="detail-grid">
            <div class="item"><span>الاسم</span><strong>${esc(user.name || "—")}</strong></div>
            <div class="item"><span>اسم الدخول</span><strong class="ltr">${esc(user.login || "—")}</strong></div>
            <div class="item"><span>المستوى</span><strong>${esc(user.role || "—")}</strong></div>
            <div class="item"><span>الحالة</span><strong><span class="badge success">${esc(user.status || "نشط")}</span></strong></div>
            <div class="item"><span>الصلاحيات</span><strong>جميع الصلاحيات تلقائيًا</strong></div>
            <div class="item"><span>الظهور</span><strong>مخفي عن جميع المستخدمين</strong></div>
          </div>
          <p class="muted" style="margin:14px 0 0;line-height:1.8">يمكنك تغيير كلمة مرور حسابك من صفحة «الحساب» أو من إدارة المستخدمين أثناء تسجيل دخولك.</p>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3 class="card-title danger-text">تصفير قاعدة البيانات</h3></div>
        <div class="card-body">
          <div class="alert warning">سيتم حذف جميع البيانات التشغيلية نهائيًا، وإعادة الترقيم التلقائي من البداية، وإنهاء جلسات جميع المستخدمين الآخرين. لا يمكن التراجع عن هذه العملية.</div>
          <p class="muted" style="line-height:1.9;margin:0 0 12px">
            <strong>يُحذف:</strong> الرحلات، أذون التوريد، سندات الاستلام والحوافز، العملاء، السائقون، الشاحنات، المصروفات، الصيانة والعدادات، التسكين، التلفيات، فروق الحوافز، التنبيهات، سجل التدقيق والعدادات.<br>
            <strong>يبقى:</strong> المستخدمون والمستويات والصلاحيات والإعدادات وقوالب واتساب وقواعد الحوافز وأنواع الحوافز والعملاء الرئيسيون والمحاسبون والأسعار وقاموس الأماكن.
          </p>
          <button class="btn btn-danger" type="button" id="reset-database">تصفير قاعدة البيانات</button>
        </div>
      </div>
    </div>`;

  outlet.querySelector("#reset-database").addEventListener("click", async () => {
    const confirmed = await confirmDialog({
      title: "تصفير قاعدة البيانات",
      message: "سيتم حذف جميع البيانات التشغيلية نهائيًا وإعادة العدادات من البداية وإنهاء جلسات المستخدمين الآخرين. تبقى المستخدمون والصلاحيات والإعدادات والبيانات المرجعية. هل تريد المتابعة؟",
      confirmText: "متابعة",
      cancelText: "إلغاء",
      danger: true,
    });
    if (!confirmed) return;
    openPasswordConfirm();
  });
}
