import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { loadingBlock, setBusy, toast } from "../../core/ui.js";

const TYPE_LABELS = {
  trip: "الرحلات",
  order: "أذون التوريد",
  receipt: "سندات الاستلام",
  voucher: "سندات الحوافز",
  statement: "كشوف العملاء",
};

const PLACEHOLDERS = {
  trip: "{{رقم_الرحلة}} · {{التاريخ}} · {{السائق}} · {{اللوحة}} · {{من}} · {{إلى}} · {{نوع_العميل}} · {{مبلغ_الرحلة}} · {{المصروفات}} · {{ملاحظات}} · {{الحالة}} · {{العملة}}",
  order: "{{رقم_الإذن}} · {{التاريخ}} · {{العميل}} · {{المحاسب}} · {{عدد_الرحلات}} · {{الإجمالي}} · {{الخصم}} · {{الحالة}} · {{ملاحظات}} · {{العملة}}",
  receipt: "{{رقم_السند}} · {{التاريخ}} · {{رقم_الإذن}} · {{العميل}} · {{المبلغ_المستلم}} · {{اتعاب_المكتب}} · {{طريقة_الدفع}} · {{المستلم}} · {{ملاحظات}} · {{العملة}}",
  voucher: "{{رقم_السند}} · {{التاريخ}} · {{السائق}} · {{عدد_الرحلات}} · {{الإجمالي}} · {{الحالة}} · {{المحاسب}} · {{ملاحظات}} · {{العملة}}",
  statement: "{{العميل}} · {{من}} · {{إلى}} · {{عدد_الرحلات}} · {{إجمالي_المبالغ}} · {{إجمالي_التوريد}} · {{الخصم}} · {{المستلم}} · {{الرصيد}} · {{تاريخ_الكشف}} · {{العملة}}",
};

export async function renderWaTemplates() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  let templates = [];
  try {
    const data = await api.get("/api/wa/templates");
    templates = data.templates || [];
  } catch (error) {
    outlet.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    return;
  }

  outlet.innerHTML = `<div class="page-head">
    <div><h3>قوالب واتساب</h3><p>تعديل نصوص الرسائل الجاهزة لكل نوع مستند.</p></div>
    <button class="btn btn-primary" type="button" id="save-wa-templates">حفظ القوالب</button>
  </div>
  <div class="alert info">
    استخدم المتغيرات بين الأقواس داخل النص. السطر الذي يبدأ بمتغير شرطي مثل <span class="ltr">{{?ملاحظات}}</span> يُحذف تلقائيًا إذا كانت القيمة فارغة.
  </div>
  <div class="grid-2">
    ${templates.map((template) => `<div class="card" data-template-card data-type="${esc(template.type)}">
      <div class="card-head"><h3 class="card-title">${esc(TYPE_LABELS[template.type] || template.type)}</h3><span class="badge">${esc(template.type)}</span></div>
      <div class="card-body">
        <div class="field">
          <label>عنوان القالب</label>
          <input data-template-title maxlength="200" value="${esc(template.title || "")}">
        </div>
        <div class="field">
          <label>نص الرسالة</label>
          <textarea data-template-text style="min-height:220px">${esc(template.text || "")}</textarea>
          <small>المتغيرات المتاحة: ${esc(PLACEHOLDERS[template.type] || "—")}</small>
        </div>
        <small class="muted">آخر تحديث: ${esc(template.updated_at || "—")} ${template.updated_by ? `· ${esc(template.updated_by)}` : ""}</small>
      </div>
    </div>`).join("")}
  </div>`;

  const saveButton = outlet.querySelector("#save-wa-templates");
  saveButton.addEventListener("click", async () => {
    const cards = [...outlet.querySelectorAll("[data-template-card]")];
    const payload = cards.map((card) => ({
      type: card.dataset.type,
      title: card.querySelector("[data-template-title]")?.value || "",
      text: card.querySelector("[data-template-text]")?.value || "",
    }));
    setBusy(saveButton, true, "جارٍ الحفظ...");
    try {
      await api.put("/api/admin/wa-templates", { templates: payload });
      toast("تم حفظ قوالب واتساب.", "success");
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(saveButton, false);
    }
  });
}
