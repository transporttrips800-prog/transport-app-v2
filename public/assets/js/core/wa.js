import { api } from "./api.js";
import { esc } from "./format.js";
import { openModal, toast } from "./ui.js";
import { state } from "./state.js";

const TYPE_LABELS = {
  trip: "رحلة",
  order: "إذن توريد",
  receipt: "سند استلام",
  voucher: "سند حافز",
  statement: "كشف عميل",
};

export function normalizePhone(value) {
  let digits = String(value || "").replace(/[^\d]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits) return "";
  if (digits.startsWith("966")) return digits;
  if (digits.startsWith("0")) return `966${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("5")) return `966${digits}`;
  return digits;
}

export function whatsappUrl(phone, text) {
  const number = normalizePhone(phone);
  if (!number) return "";
  return `https://wa.me/${number}?text=${encodeURIComponent(String(text || ""))}`;
}

async function loadTemplates() {
  const data = await api.get("/api/wa/templates");
  return data.templates || [];
}

export async function openWhatsApp({ type, ref, phone = "", extra = {}, title = "" } = {}) {
  const employeePortal = document.body.dataset.app !== "admin";
  // Statements are addressed to the customer, so always show the composer and
  // let the employee enter the destination number instead of using their own.
  const directEmployeeSend = employeePortal && type !== "statement";
  if (directEmployeeSend) {
    const employeePhone = normalizePhone(phone || state.user?.phone || "");
    if (!employeePhone) {
      toast("رقم جوالك غير مسجل. راجع الإدارة لتحديث بيانات الحساب.", "warning", 5200);
      return;
    }
    try {
      const data = await api.post("/api/wa/render", {
        type,
        ref,
        phone: employeePhone,
        ...extra,
      });
      const text = String(data.text || "").trim();
      if (!text) {
        toast("قالب واتساب فارغ. راجع الإدارة.", "warning");
        return;
      }
      const number = normalizePhone(data.phone || employeePhone);
      const url = whatsappUrl(number, text);
      if (!url) {
        toast("تعذر تجهيز رابط واتساب.", "error");
        return;
      }
      window.open(url, "_blank", "noopener");
      api.post("/api/wa/log", { type, ref, phone: number }).catch(() => {});
      toast(`تم فتح واتساب وإرسال ${TYPE_LABELS[type] || "الرسالة"} مباشرة.`, "success");
    } catch (error) {
      toast(error.message, "error");
    }
    return;
  }

  let templates;
  try {
    templates = (await loadTemplates()).filter((template) => template.type === type);
  } catch (error) {
    toast(error.message, "error");
    return;
  }
  if (!templates.length) {
    toast(`لا يوجد قالب واتساب لنوع «${TYPE_LABELS[type] || type}».`, "warning");
    return;
  }

  const options = templates
    .map((template, index) => `<option value="${esc(template.type)}" data-index="${index}">${esc(template.title || template.type)}</option>`)
    .join("");

  const { wrap, body, close } = openModal({
    title: title || `إرسال واتساب — ${TYPE_LABELS[type] || type}`,
    body: `<div class="field">
        <label for="wa-template">القالب</label>
        <select id="wa-template">${options}</select>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="wa-phone">رقم واتساب</label>
          <input id="wa-phone" dir="ltr" inputmode="tel" value="${esc(phone)}" placeholder="05xxxxxxxx أو 9665xxxxxxxx">
          <small>يمكن إدخال الرقم المحلي أو الدولي، ويُحوَّل تلقائيًا إلى 966.</small>
        </div>
        <div class="field">
          <label>ملاحظة</label>
          <div class="alert info" style="margin:0">يفتح واتساب بالرسالة جاهزة للإرسال. راجع النص قبل الإرسال.</div>
        </div>
      </div>
      <div class="field">
        <label for="wa-text">نص الرسالة</label>
        <textarea id="wa-text" style="min-height:260px" placeholder="جارٍ تحضير الرسالة..."></textarea>
      </div>`,
    footer: `<button class="btn btn-ghost" type="button" data-copy>نسخ النص</button>
      <button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-success" type="button" data-send>فتح واتساب</button>`,
  });

  const templateSelect = body.querySelector("#wa-template");
  const phoneInput = body.querySelector("#wa-phone");
  const textArea = body.querySelector("#wa-text");
  const sendButton = wrap.querySelector("[data-send]");
  let currentTitle = templates[0].title || templates[0].type;

  const render = async () => {
    const index = Number(templateSelect.selectedOptions[0]?.dataset.index || 0);
    const template = templates[index] || templates[0];
    currentTitle = template.title || template.type;
    textArea.value = "جارٍ تحضير الرسالة...";
    sendButton.disabled = true;
    try {
      const data = await api.post("/api/wa/render", {
        type,
        ref,
        phone: phoneInput.value,
        ...extra,
      });
      textArea.value = data.text || "";
      if (!phoneInput.value && data.phone) phoneInput.value = data.phone;
      sendButton.disabled = false;
    } catch (error) {
      textArea.value = `تعذر تحضير الرسالة: ${error.message}`;
      toast(error.message, "error");
    }
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(textArea.value);
      toast("تم نسخ نص الرسالة.", "success");
    } catch {
      textArea.focus();
      textArea.select();
      document.execCommand("copy");
      toast("تم نسخ نص الرسالة.", "success");
    }
  };

  const send = () => {
    const number = normalizePhone(phoneInput.value);
    if (!number) {
      toast("أدخل رقم واتساب أولًا.", "warning");
      phoneInput.focus();
      return;
    }
    if (!textArea.value.trim()) {
      toast("نص الرسالة فارغ.", "warning");
      return;
    }
    const url = whatsappUrl(number, textArea.value);
    window.open(url, "_blank", "noopener");
    api.post("/api/wa/log", { type, ref, phone: number }).catch(() => {});
    toast(`تم فتح واتساب — ${currentTitle}.`, "success");
  };

  wrap.querySelector("[data-close]").addEventListener("click", close);
  wrap.querySelector("[data-copy]").addEventListener("click", copyText);
  sendButton.addEventListener("click", send);
  templateSelect.addEventListener("change", render);
  wrap.addEventListener("click", (event) => {
    if (event.target === wrap) close();
  });

  await render();
}
