import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { state } from "../../core/state.js";
import { loadingBlock, setBusy, toast } from "../../core/ui.js";

export async function renderSettings() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/settings");
  const rows = data.settings || [];
  outlet.innerHTML = `<div class="page-head"><div><h3>الإعدادات</h3><p>إعدادات الشركة والحسابات والقواعد المالية.</p></div>
    <button class="btn btn-primary" type="button" id="save-settings">حفظ التغييرات</button></div>
    <div class="card"><div class="card-body">
      ${rows.length ? `<div class="settings-grid">${rows.map((row) => `<div class="field">
        <label for="setting-${esc(row.key)}">${esc(row.key)}</label>
        <input id="setting-${esc(row.key)}" data-setting-key="${esc(row.key)}" value="${esc(row.value || "")}">
        ${row.notes ? `<small>${esc(row.notes)}</small>` : ""}
      </div>`).join("")}</div>` : `<div class="alert warning">لا توجد إعدادات مسجلة.</div>`}
    </div></div>
    <div class="alert info">هذه الإعدادات تؤثر على الحسابات والطباعة والرسائل. راجع أي تغيير قبل الحفظ.</div>`;
  const save = outlet.querySelector("#save-settings");
  save?.addEventListener("click", async () => {
    const settings = {};
    outlet.querySelectorAll("[data-setting-key]").forEach((input) => {
      settings[input.dataset.settingKey] = input.value;
    });
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      await api.put("/api/admin/settings", { settings });
      state.settings = { ...state.settings, ...settings };
      toast("تم حفظ الإعدادات.", "success");
      setBusy(save, false);
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}
