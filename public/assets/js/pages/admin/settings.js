import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { loadingBlock, setBusy, toast } from "../../core/ui.js";

const GROUPS = [
  {
    title: "القواعد المالية",
    hint: "النسب تُكتب كرقم مئوي. مثال: 10 تعني 10%.",
    keys: ["العملة", "نسبة_المدير", "نسبة_المشرف"],
  },
  {
    title: "حدود التنبيهات",
    hint: "تُستخدم في صفحة التنبيهات ولوحة المتابعة.",
    keys: ["تنبيه_تأخير_التوريد", "تنبيه_تأخير_البدل", "تنبيه_مبكر", "فواصل_الزيت"],
  },
  {
    title: "أحجام الطباعة",
    hint: "يمكن ضبط تفاصيل كل نموذج من صفحة إعدادات الطباعة.",
    keys: ["حجم_طباعة_التقارير", "حجم_طباعة_المستندات"],
  },
];

const COMPANY_KEYS = new Set([
  "اسم_الشركة", "اسم_الشركة_EN", "هاتف_الشركة", "عنوان_الشركة",
  "البريد_الإلكتروني", "الموقع_الالكتروني", "شعار_الشركة", "حقوق_النشر",
]);
const PRINT_KEYS = new Set(["إعدادات_الطباعة", "إعدادات_التقارير"]);
const ANNOUNCEMENT_KEYS = new Set(["اعلان_نص", "اعلان_مفعل", "اعلان_سرعة", "اعلان_لون"]);
const SYSTEM_KEYS = new Set(["إصدار_المخطط", "نسخ_آخر_تشغيل", "نسخ_تلقائي", "ميم_الشعار"]);

function settingInput(row) {
  const key = row.key;
  const value = String(row.value || "");
  const isLong = value.length > 120 || /ملاحظ|نص|وصف/.test(key);
  return `<div class="field">
    <label for="setting-${esc(key)}">${esc(key)}</label>
    ${isLong
      ? `<textarea id="setting-${esc(key)}" data-setting-key="${esc(key)}" rows="3">${esc(value)}</textarea>`
      : `<input id="setting-${esc(key)}" data-setting-key="${esc(key)}" value="${esc(value)}">`}
    ${row.notes ? `<small>${esc(row.notes)}</small>` : ""}
  </div>`;
}

function groupRows(rows, keys) {
  return keys.map((key) => rows.find((row) => row.key === key)).filter(Boolean);
}

export async function renderSettings() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/settings");
  const rows = data.settings || [];
  const used = new Set([...COMPANY_KEYS, ...PRINT_KEYS, ...ANNOUNCEMENT_KEYS, ...SYSTEM_KEYS, ...GROUPS.flatMap((g) => g.keys)]);
  const others = rows.filter((row) => !used.has(row.key));
  outlet.innerHTML = `<div class="page-head">
    <div><h3>الإعدادات العامة</h3><p>القواعد المالية وحدود التنبيهات وأحجام الطباعة الافتراضية.</p></div>
    <div class="pill-row">
      <a class="btn btn-ghost btn-sm" href="#/company">هوية الشركة</a>
      <a class="btn btn-ghost btn-sm" href="#/print-settings">إعدادات الطباعة</a>
      <button class="btn btn-primary" type="button" id="save-settings">حفظ التغييرات</button>
    </div>
  </div>
  ${GROUPS.map((group) => `<div class="card"><div class="card-head"><h3 class="card-title">${esc(group.title)}</h3></div><div class="card-body">
    ${group.hint ? `<div class="alert info">${esc(group.hint)}</div>` : ""}
    <div class="settings-grid">${groupRows(rows, group.keys).map(settingInput).join("") || `<div class="muted">لا توجد إعدادات محفوظة لهذا القسم.</div>`}</div>
  </div></div>`).join("")}
  ${others.length ? `<div class="card"><div class="card-head"><h3 class="card-title">إعدادات أخرى</h3></div><div class="card-body">
    <div class="settings-grid">${others.map(settingInput).join("")}</div>
  </div></div>` : ""}
  <div class="alert info">لإعدادات الشركة والشعار استخدم صفحة <a href="#/company">هوية الشركة</a>. لإعدادات النماذج المطبوعة استخدم صفحة <a href="#/print-settings">إعدادات الطباعة</a>.</div>`;
  outlet.querySelector("#save-settings").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, "جارٍ الحفظ...");
    try {
      const settings = {};
      outlet.querySelectorAll("[data-setting-key]").forEach((input) => {
        settings[input.dataset.settingKey] = input.value;
      });
      await api.put("/api/admin/settings", { settings });
      toast("تم حفظ الإعدادات.", "success");
      setBusy(button, false);
    } catch (error) {
      toast(error.message, "error");
      setBusy(button, false);
    }
  });
}
