import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { field, loadingBlock, setBusy, toast } from "../../core/ui.js";

const KEYS = ["اعلان_نص", "اعلان_مفعل", "اعلان_سرعة", "اعلان_لون"];

function valueOf(rows, key) {
  return String((rows || []).find((row) => row.key === key)?.value ?? "");
}

export async function renderAnnouncements() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/settings");
  const rows = data.settings || [];
  const text = valueOf(rows, "اعلان_نص");
  const enabled = valueOf(rows, "اعلان_مفعل") === "1";
  const speed = valueOf(rows, "اعلان_سرعة") || "28";
  const color = valueOf(rows, "اعلان_لون") || "#0f766e";
  outlet.innerHTML = `<div class="page-head">
    <div><h3>شريط الإعلانات</h3><p>نص إعلان متحرك يظهر أعلى بوابة الموظفين مع تحكم كامل في السرعة واللون.</p></div>
    <button class="btn btn-primary" type="button" id="save-announcement">حفظ الإعلان</button>
  </div>
  <div class="grid-2">
    <div class="card"><div class="card-head"><h3 class="card-title">إعدادات الإعلان</h3></div><div class="card-body">
      ${field("نص الإعلان", `<textarea data-setting-key="اعلان_نص" rows="4" maxlength="1000" placeholder="اكتب نص الإعلان الذي سيظهر للجميع">${esc(text)}</textarea>`)}
      <div class="field-row-3">
        ${field("مفعل", `<select data-setting-key="اعلان_مفعل"><option value="1" ${enabled ? "selected" : ""}>نعم</option><option value="0" ${!enabled ? "selected" : ""}>لا</option></select>`)}
        ${field("سرعة الحركة (ثانية)", `<input data-setting-key="اعلان_سرعة" type="number" min="8" max="120" step="1" value="${esc(speed)}">`)}
        ${field("اللون", `<input data-setting-key="اعلان_لون" type="color" value="${esc(color)}" style="min-height:42px">`)}
      </div>
      <div class="alert info">إذا كان الإعلان غير مفعل أو النص فارغًا فلن يظهر الشريط في الواجهة.</div>
    </div></div>
    <div class="card"><div class="card-head"><h3 class="card-title">معاينة</h3></div><div class="card-body">
      <div class="announcement-bar" id="announce-preview" style="--announce-color:${esc(color)};--announce-speed:${esc(speed)}s">
        <div class="announcement-track" id="announce-preview-track">${esc(text || "نص الإعلان سيظهر هنا")}</div>
      </div>
      <p class="help-text">المعاينة تحاكي الشريط المتحرك في بوابة الموظفين.</p>
    </div></div>
  </div>`;
  const updatePreview = () => {
    const preview = outlet.querySelector("#announce-preview");
    const track = outlet.querySelector("#announce-preview-track");
    if (!preview || !track) return;
    preview.style.setProperty("--announce-color", outlet.querySelector("[data-setting-key='اعلان_لون']")?.value || "#0f766e");
    preview.style.setProperty("--announce-speed", `${outlet.querySelector("[data-setting-key='اعلان_سرعة']")?.value || 28}s`);
    track.innerHTML = Array.from({ length: 3 }, () => `<span>${esc(outlet.querySelector("[data-setting-key='اعلان_نص']")?.value || "نص الإعلان سيظهر هنا")}</span>`).join("");
  };
  outlet.querySelectorAll("[data-setting-key]").forEach((input) => input.addEventListener("input", updatePreview));
  outlet.querySelector("#save-announcement").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, "جارٍ الحفظ...");
    try {
      const settings = {};
      text && (settings["اعلان_نص"] = outlet.querySelector("[data-setting-key='اعلان_نص']")?.value || "");
      for (const key of KEYS) {
        const input = outlet.querySelector(`[data-setting-key='${key}']`);
        if (input) settings[key] = input.value;
      }
      await api.put("/api/admin/settings", { settings });
      toast("تم حفظ شريط الإعلانات.", "success");
      setBusy(button, false);
    } catch (error) {
      toast(error.message, "error");
      setBusy(button, false);
    }
  });
}
