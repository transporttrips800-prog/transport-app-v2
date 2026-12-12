import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { field, loadingBlock, setBusy, toast } from "../../core/ui.js";

const KEYS = [
  "اسم_الشركة",
  "اسم_الشركة_EN",
  "هاتف_الشركة",
  "عنوان_الشركة",
  "البريد_الإلكتروني",
  "الموقع_الالكتروني",
  "شعار_الشركة",
  "حقوق_النشر",
];

function valueOf(rows, key) {
  return String((rows || []).find((row) => row.key === key)?.value || "");
}

export async function renderCompany() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/settings");
  const rows = data.settings || [];
  const val = (key) => valueOf(rows, key);
  const logo = val("شعار_الشركة");
  outlet.innerHTML = `<div class="page-head">
    <div><h3>هوية الشركة</h3><p>الاسم والشعار وبيانات التواصل التي تظهر في الواجهة والمطبوعات.</p></div>
    <button class="btn btn-primary" type="button" id="save-company">حفظ الهوية</button>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3 class="card-title">البيانات الأساسية</h3></div><div class="card-body">
      <div class="field-row">
        ${field("اسم الشركة بالعربية", `<input data-setting-key="اسم_الشركة" value="${esc(val("اسم_الشركة"))}" maxlength="200">`)}
        ${field("اسم الشركة بالإنجليزية", `<input data-setting-key="اسم_الشركة_EN" value="${esc(val("اسم_الشركة_EN"))}" maxlength="200" dir="ltr">`)}
      </div>
      <div class="field-row">
        ${field("هاتف الشركة", `<input data-setting-key="هاتف_الشركة" value="${esc(val("هاتف_الشركة"))}" maxlength="50" dir="ltr">`)}
        ${field("البريد الإلكتروني", `<input data-setting-key="البريد_الإلكتروني" value="${esc(val("البريد_الإلكتروني"))}" maxlength="200" dir="ltr">`)}
      </div>
      <div class="field-row">
        ${field("الموقع الإلكتروني", `<input data-setting-key="الموقع_الالكتروني" value="${esc(val("الموقع_الالكتروني"))}" maxlength="200" dir="ltr">`)}
        ${field("العنوان", `<input data-setting-key="عنوان_الشركة" value="${esc(val("عنوان_الشركة"))}" maxlength="300">`)}
      </div>
      ${field("حقوق النشر", `<textarea data-setting-key="حقوق_النشر" maxlength="500">${esc(val("حقوق_النشر"))}</textarea>`, "تظهر في تذييل الواجهة وجميع المطبوعات.")}
    </div></div>
    <div class="card"><div class="card-head"><h3 class="card-title">شعار الشركة</h3></div><div class="card-body">
      <div class="logo-preview" style="min-height:140px;display:grid;place-items:center;border:1px dashed var(--line);border-radius:12px;margin-bottom:12px">
        ${logo ? `<img src="${esc(logo)}" alt="شعار الشركة" style="max-width:220px;max-height:130px;object-fit:contain">` : `<span class="muted">لا يوجد شعار محفوظ</span>`}
      </div>
      ${field("رابط الشعار أو Data URL", `<input data-setting-key="شعار_الشركة" value="${esc(logo)}" placeholder="https://... أو ارفع صورة" dir="ltr">`)}
      ${field("رفع صورة شعار", `<input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp,image/svg+xml">`, "يُحوّل الملف إلى Data URL ويُحفظ مع الإعدادات.")}
      <div class="alert info">استخدم شعارًا بخلفية شفافة أو بيضاء لظهور أفضل في الطباعة.</div>
    </div></div>
  </div>
  <div class="card"><div class="card-body">
    <h3 class="card-title">معاينة الترويسة</h3>
    <div class="company-preview" style="border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:10px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:2px solid var(--primary);padding-bottom:8px">
        <strong style="color:var(--primary)">${esc(val("اسم_الشركة") || "اسم الشركة")}</strong>
        ${logo ? `<img src="${esc(logo)}" alt="" style="height:54px;max-width:180px;object-fit:contain">` : `<span class="muted">الشعار</span>`}
        <span class="ltr" style="color:var(--muted)">${esc(val("اسم_الشركة_EN") || "Company Name")}</span>
      </div>
      <p class="muted" style="margin:8px 0 0">${esc(val("عنوان_الشركة") || "عنوان الشركة")} · ${esc(val("هاتف_الشركة") || "الهاتف")} · ${esc(val("البريد_الإلكتروني") || "البريد")}</p>
    </div>
  </div></div>`;
  const file = outlet.querySelector("#logo-file");
  file.addEventListener("change", () => {
    const selected = file.files?.[0];
    if (!selected) return;
    if (selected.size > 900000) {
      toast("حجم الشعار كبير. استخدم صورة أصغر من 900KB.", "error");
      file.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      outlet.querySelector("[data-setting-key='شعار_الشركة']").value = String(reader.result || "");
      const preview = outlet.querySelector(".logo-preview");
      if (preview) preview.innerHTML = `<img src="${esc(reader.result)}" alt="شعار الشركة" style="max-width:220px;max-height:130px;object-fit:contain">`;
    };
    reader.readAsDataURL(selected);
  });
  // Keep the live preview in sync while editing fields.
  outlet.querySelectorAll("[data-setting-key]").forEach((input) => {
    input.addEventListener("input", () => {
      const preview = outlet.querySelector(".company-preview");
      if (!preview) return;
      const value = (key) => outlet.querySelector(`[data-setting-key='${key}']`)?.value || "";
      const logoValue = value("شعار_الشركة");
      preview.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:2px solid var(--primary);padding-bottom:8px">
        <strong style="color:var(--primary)">${esc(value("اسم_الشركة") || "اسم الشركة")}</strong>
        ${logoValue ? `<img src="${esc(logoValue)}" alt="" style="height:54px;max-width:180px;object-fit:contain">` : `<span class="muted">الشعار</span>`}
        <span class="ltr" style="color:var(--muted)">${esc(value("اسم_الشركة_EN") || "Company Name")}</span>
      </div>
      <p class="muted" style="margin:8px 0 0">${esc(value("عنوان_الشركة") || "عنوان الشركة")} · ${esc(value("هاتف_الشركة") || "الهاتف")} · ${esc(value("البريد_الإلكتروني") || "البريد")}</p>`;
    });
  });
  outlet.querySelector("#save-company").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, "جارٍ الحفظ...");
    try {
      const settings = {};
      for (const key of KEYS) {
        settings[key] = outlet.querySelector(`[data-setting-key='${key}']`)?.value || "";
      }
      await api.put("/api/admin/settings", { settings });
      toast("تم حفظ هوية الشركة.", "success");
      setBusy(button, false);
      await renderCompany();
    } catch (error) {
      toast(error.message, "error");
      setBusy(button, false);
    }
  });
}
