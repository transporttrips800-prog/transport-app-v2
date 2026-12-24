import { api } from "../../core/api.js";
import { esc, dateTime } from "../../core/format.js";
import { confirmDialog, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

const OIL_TYPES = [
  { key: "overdue", label: "متأخر (المتبقي ≤ 0)" },
  { key: "approaching", label: "قريب من الغيار (ضمن الحد)" },
  { key: "no_record", label: "شاحنة بدون سجل زيوت" },
];

const AUDIENCE_OPTIONS = [
  ["all", "الجميع"],
  ["accountants", "المحاسبون"],
  ["supervisors", "المشرفون"],
  ["drivers", "السائقون"],
  ["managers", "المديرون"],
  ["admins", "الإدارة / لوحة التحكم"],
];

const SCOPE_OPTIONS = [
  ["all", "جميع مستخدمي البوابة"],
  ["office", "المستخدمون المكتبيون فقط (دون السائقين)"],
  ["management", "الإدارة والمشرفون والمحاسبون فقط"],
];

let pageState = { items: [], legacy: {}, settings: {} };

function settingValue(key, fallback = "") {
  const value = pageState.settings[key];
  return value === undefined || value === null ? fallback : String(value);
}

function parseEnabledSetting(value, fallback = true) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "on", "نعم", "yes", "مفعل"].includes(String(value).trim().toLowerCase());
}

function parseOilTypes() {
  const raw = pageState.settings["تنبيه_زيوت_انواع"];
  if (raw === undefined || raw === null) return OIL_TYPES.map((item) => item.key);
  const values = String(raw || "").split(/[,،\s]+/).map((x) => x.trim()).filter(Boolean);
  return values.filter((x) => OIL_TYPES.some((item) => item.key === x));
}

function isoToLocal(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localToIso(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toISOString();
}

function audienceLabel(value) {
  const key = String(value || "all").trim();
  return AUDIENCE_OPTIONS.find(([token]) => token === key)?.[1] || key || "الجميع";
}

function statusInfo(item) {
  const now = Date.now();
  if (Number(item.enabled || 0) !== 1) return { label: "متوقف", tone: "muted" };
  const start = item.start_at ? Date.parse(item.start_at) : -Infinity;
  const end = item.end_at ? Date.parse(item.end_at) : Infinity;
  if (!Number.isNaN(start) && start > now) return { label: "مجدول", tone: "warning" };
  if (!Number.isNaN(end) && end <= now) return { label: "منتهي", tone: "muted" };
  return { label: "نشط", tone: "success" };
}

function periodText(item) {
  const start = item.start_at ? dateTime(item.start_at) : "فورًا";
  const end = item.end_at ? dateTime(item.end_at) : "دون نهاية";
  return `${start} ← ${end}`;
}

function announcementsTableHtml(items) {
  if (!items.length) {
    return `<div class="empty-list compact-empty">
      <div class="empty-icon" aria-hidden="true">📣</div>
      <strong>لا توجد تعميمات إدارية بعد</strong>
      <p>أضف تعميمًا بنص وفترة ظهور وفئة مستهدفة. يمكن تعديله أو إيقافه في أي وقت.</p>
    </div>`;
  }
  return `<div class="table-wrap admin-table-wrap" style="border:0;border-radius:0">
    <table class="admin-table announcements-table">
      <thead><tr>
        <th>نص التعميم</th>
        <th class="hide-sm">فترة الظهور</th>
        <th class="hide-md">الفئة المستهدفة</th>
        <th class="hide-md">السرعة</th>
        <th>الحالة</th>
        <th>إجراءات</th>
      </tr></thead>
      <tbody>
        ${items.map((item) => {
          const info = statusInfo(item);
          const active = Number(item.enabled || 0) === 1;
          return `<tr data-announcement-row="${esc(item.id)}">
            <td class="announcement-text-cell">
              <div class="announcement-text-preview"><span class="color-dot" style="background:${esc(item.color || "#0f766e")}"></span><strong>${esc(String(item.text || "").slice(0, 160))}${String(item.text || "").length > 160 ? "…" : ""}</strong></div>
              <small class="mobile-only">${esc(periodText(item))} · ${esc(audienceLabel(item.audience))}</small>
            </td>
            <td class="hide-sm"><small class="muted">${esc(periodText(item))}</small></td>
            <td class="hide-md">${esc(audienceLabel(item.audience))}</td>
            <td class="hide-md num">${esc(item.speed || 28)} ث</td>
            <td><span class="badge ${info.tone}">${esc(info.label)}</span></td>
            <td>
              <div class="pill-row row-actions">
                <button class="btn btn-soft btn-sm" type="button" data-announcement-edit="${esc(item.id)}">تعديل</button>
                <button class="btn btn-ghost btn-sm" type="button" data-announcement-toggle="${esc(item.id)}">${active ? "إيقاف" : "تشغيل"}</button>
                <button class="btn btn-ghost btn-sm danger-text" type="button" data-announcement-delete="${esc(item.id)}">حذف</button>
              </div>
            </td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>
  </div>`;
}

function legacyNoticeHtml() {
  const legacy = pageState.legacy || {};
  if (pageState.items.length || !legacy.text) return "";
  const state = legacy.enabled ? "مفعل" : "متوقف";
  return `<div class="alert warning compact-alert">
    <strong>شريط الإعلان القديم (${esc(state)})</strong>
    <span>لا توجد تعميمات في الجدول الجديد، لذلك يُستخدم الإعداد القديم: «${esc(String(legacy.text).slice(0, 120))}».</span>
    <small>بمجرد إنشاء أي تعميم جديد يتوقف الرجوع إلى الإعداد القديم تلقائيًا.</small>
  </div>`;
}

function oilConfigHtml() {
  const enabled = parseEnabledSetting(pageState.settings["تنبيه_زيوت_مفعل"], true);
  const types = new Set(parseOilTypes());
  const speedRaw = Number(settingValue("تنبيه_زيوت_سرعة", "28"));
  const speed = Number.isFinite(speedRaw) ? Math.min(120, Math.max(8, speedRaw)) : 28;
  const scope = settingValue("تنبيه_زيوت_نطاق", "all");
  const earlyRaw = Number(settingValue("تنبيه_مبكر", "500"));
  const early = Number.isFinite(earlyRaw) && earlyRaw >= 0 ? earlyRaw : 500;
  return `<form id="oil-ticker-form" class="oil-admin-form">
    <div class="ticker-admin-grid">
      <label class="switch-line">
        <input type="checkbox" name="oil_enabled" ${enabled ? "checked" : ""}>
        <span class="switch-track" aria-hidden="true"></span>
        <span>تشغيل شريط تنبيهات الزيوت تلقائيًا</span>
      </label>
      ${field("الحد المبكر للتنبيه (كم)", `<input type="number" name="early" min="0" step="1" value="${esc(early)}" required>`)}
      ${field("سرعة الشريط (ثانية للدورة)", `<input type="number" name="speed" min="8" max="120" step="1" value="${esc(speed)}" required>`)}
      ${field("نطاق الظهور", `<select name="scope">${SCOPE_OPTIONS.map(([value, label]) => `<option value="${value}" ${scope === value ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`)}
    </div>
    <div class="field">
      <label>أنواع التنبيه الظاهرة في الشريط</label>
      <div class="ticker-type-options">
        ${OIL_TYPES.map((item) => `<label class="col-check ticker-type-check">
          <input type="checkbox" name="oil_type" value="${item.key}" ${types.has(item.key) ? "checked" : ""}>
          <span>${esc(item.label)}</span>
        </label>`).join("")}
      </div>
    </div>
    <p class="help-text">الحد المبكر نفسه المستخدم في صفحة الصيانة والزيوت وحساب حالة «تنبيه». الشريط يظهر فقط عند وجود تنبيهات مفعلة ومطابقة للنطاق، ويختفي تلقائيًا عند عدم وجودها.</p>
    <div class="form-actions">
      <button class="btn btn-primary" type="submit">حفظ إعدادات شريط الزيوت</button>
    </div>
  </form>`;
}

function paint() {
  const outlet = document.getElementById("page-outlet");
  if (!outlet) return;
  outlet.innerHTML = `<div class="page-head announcements-head">
      <div>
        <h3>التعميمات الإدارية وشريط الزيوت</h3>
        <p>تعميمات متعددة بفترة ظهور وفئة مستهدفة، مع تحكم شريط تنبيهات الزيوت التلقائي في بوابة الموظفين.</p>
      </div>
      <button class="btn btn-primary" type="button" id="add-announcement">+ تعميم جديد</button>
    </div>
    <section class="card admin-section">
      <div class="card-head">
        <div>
          <h3 class="card-title">التعميمات الإدارية</h3>
          <p class="card-sub">تظهر كشريط متحرك أعلى بوابة الموظف ضمن الفئة والفترة المحددتين، ويختفي المنتهي تلقائيًا.</p>
        </div>
        <span class="badge info">${pageState.items.length} تعميم</span>
      </div>
      <div class="card-body admin-section-body">
        ${legacyNoticeHtml()}
        <div id="announcements-list">${announcementsTableHtml(pageState.items)}</div>
      </div>
    </section>
    <section class="card admin-section">
      <div class="card-head">
        <div>
          <h3 class="card-title">شريط تنبيهات الزيوت التلقائي</h3>
          <p class="card-sub">يُبنى تلقائيًا من تنبيهات الزيوت: المتأخرة، القريبة من الغيار، والشاحنات بدون سجل زيوت.</p>
        </div>
        <span class="badge ${parseEnabledSetting(pageState.settings["تنبيه_زيوت_مفعل"], true) ? "success" : "muted"}">${parseEnabledSetting(pageState.settings["تنبيه_زيوت_مفعل"], true) ? "مفعل" : "متوقف"}</span>
      </div>
      <div class="card-body admin-section-body">
        ${oilConfigHtml()}
      </div>
    </section>`;
  bindPage();
}

function openAnnouncementModal(item = null) {
  const isEdit = Boolean(item);
  const current = item || {
    text: "",
    start_at: "",
    end_at: "",
    enabled: 1,
    audience: "all",
    speed: 28,
    color: "#0f766e",
  };
  const body = `<form id="announcement-form" class="announcement-form">
    ${field("نص التعميم", `<textarea name="text" rows="3" maxlength="1000" required placeholder="اكتب نص التعميم الإداري...">${esc(current.text || "")}</textarea>`)}
    <div class="field-row">
      ${field("بداية الظهور", `<input type="datetime-local" name="start_at" value="${esc(isoToLocal(current.start_at))}">`, "اتركه فارغًا للظهور الفوري.")}
      ${field("نهاية الظهور", `<input type="datetime-local" name="end_at" value="${esc(isoToLocal(current.end_at))}">`, "اتركه فارغًا للاستمرار دون نهاية.")}
    </div>
    <div class="field-row-3">
      ${field("الفئة المستهدفة", `<select name="audience">${AUDIENCE_OPTIONS.map(([value, label]) => `<option value="${value}" ${String(current.audience || "all") === value ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>`)}
      ${field("سرعة الشريط (ثانية)", `<input type="number" name="speed" min="8" max="120" step="1" required value="${esc(current.speed || 28)}">`)}
      ${field("لون الشريط", `<input type="color" name="color" value="${esc(current.color || "#0f766e")}" class="color-input">`)}
    </div>
    <label class="switch-line">
      <input type="checkbox" name="enabled" ${Number(current.enabled ?? 1) === 1 ? "checked" : ""}>
      <span class="switch-track" aria-hidden="true"></span>
      <span>التعميم مفعّل</span>
    </label>
    <div class="announcement-live-preview" id="announcement-live-preview" aria-live="polite"></div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: isEdit ? `تعديل تعميم إداري #${item.id}` : "إضافة تعميم إداري",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-cancel>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="announcement-form">${isEdit ? "حفظ التعديل" : "إضافة التعميم"}</button>`,
  });
  const form = modalBody.querySelector("#announcement-form");
  const preview = modalBody.querySelector("#announcement-live-preview");
  const updatePreview = () => {
    const data = formToObject(form);
    const enabled = form.querySelector("[name=enabled]").checked;
    const text = data.text || "نص التعميم سيظهر هنا...";
    preview.style.setProperty("--preview-color", data.color || "#0f766e");
    preview.innerHTML = `<span class="preview-label">معاينة سريعة</span>
      <div class="preview-bar" style="background:${esc(data.color || "#0f766e")}">
        <span>${enabled ? "📣" : "⏸"} ${esc(text.slice(0, 160))}</span>
      </div>`;
  };
  form.addEventListener("input", updatePreview);
  updatePreview();
  wrap.querySelector("[data-cancel]")?.addEventListener("click", close);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    const values = formToObject(form);
    if (!values.text) {
      toast("نص التعميم مطلوب.", "error");
      return;
    }
    const startAt = localToIso(values.start_at);
    const endAt = localToIso(values.end_at);
    if (startAt && endAt && Date.parse(endAt) <= Date.parse(startAt)) {
      toast("وقت النهاية يجب أن يكون بعد وقت البداية.", "error");
      return;
    }
    const payload = {
      text: values.text,
      start_at: startAt,
      end_at: endAt,
      enabled: form.querySelector("[name=enabled]").checked ? 1 : 0,
      audience: values.audience || "all",
      speed: Number(values.speed || 28),
      color: values.color || "#0f766e",
    };
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      if (isEdit) await api.patch(`/api/admin/announcements/${item.id}`, payload);
      else await api.post("/api/admin/announcements", payload);
      toast(isEdit ? "تم تحديث التعميم الإداري." : "تمت إضافة التعميم الإداري.", "success");
      close();
      await reloadPage();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function bindPage() {
  const outlet = document.getElementById("page-outlet");
  if (!outlet) return;
  outlet.querySelector("#add-announcement")?.addEventListener("click", () => openAnnouncementModal());

  outlet.querySelector("#announcements-list")?.addEventListener("click", async (event) => {
    const editBtn = event.target.closest("[data-announcement-edit]");
    const toggleBtn = event.target.closest("[data-announcement-toggle]");
    const deleteBtn = event.target.closest("[data-announcement-delete]");
    const id = Number((editBtn || toggleBtn || deleteBtn)?.dataset?.announcementEdit
      || (editBtn || toggleBtn || deleteBtn)?.dataset?.announcementToggle
      || (editBtn || toggleBtn || deleteBtn)?.dataset?.announcementDelete || 0);
    const item = pageState.items.find((row) => Number(row.id) === id);
    if (!item) return;
    if (editBtn) {
      openAnnouncementModal(item);
      return;
    }
    if (toggleBtn) {
      setBusy(toggleBtn, true, "جارٍ...");
      try {
        await api.patch(`/api/admin/announcements/${id}`, { enabled: Number(item.enabled || 0) === 1 ? 0 : 1 });
        toast(Number(item.enabled || 0) === 1 ? "تم إيقاف التعميم." : "تم تشغيل التعميم.", "success");
        await reloadPage();
      } catch (error) {
        toast(error.message, "error");
        setBusy(toggleBtn, false);
      }
      return;
    }
    if (deleteBtn) {
      const ok = await confirmDialog({
        title: "حذف التعميم الإداري",
        message: "سيتم حذف هذا التعميم نهائيًا. هل تريد المتابعة؟",
        confirmText: "حذف",
        danger: true,
      });
      if (!ok) return;
      setBusy(deleteBtn, true, "جارٍ...");
      try {
        await api.delete(`/api/admin/announcements/${id}`);
        toast("تم حذف التعميم الإداري.", "success");
        await reloadPage();
      } catch (error) {
        toast(error.message, "error");
        setBusy(deleteBtn, false);
      }
    }
  });

  outlet.querySelector("#oil-ticker-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector("button[type=submit]");
    const values = formToObject(form);
    const types = [...form.querySelectorAll("[name=oil_type]:checked")].map((input) => input.value);
    const early = Number(values.early);
    const speed = Number(values.speed);
    if (!Number.isFinite(early) || early < 0) {
      toast("الحد المبكر يجب أن يكون صفرًا أو أكثر.", "error");
      return;
    }
    if (!Number.isFinite(speed) || speed < 8 || speed > 120) {
      toast("سرعة الشريط يجب أن تكون بين 8 و120 ثانية.", "error");
      return;
    }
    const payload = {
      settings: {
        "تنبيه_زيوت_مفعل": form.querySelector("[name=oil_enabled]").checked ? "1" : "0",
        "تنبيه_زيوت_انواع": types.join(","),
        "تنبيه_زيوت_سرعة": String(Math.round(speed)),
        "تنبيه_زيوت_نطاق": values.scope || "all",
        "تنبيه_مبكر": String(early),
      },
    };
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      await api.put("/api/admin/settings", payload);
      pageState.settings = { ...pageState.settings, ...payload.settings };
      toast("تم حفظ إعدادات شريط تنبيهات الزيوت.", "success");
      paint();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

async function reloadPage() {
  const [announcements, settings] = await Promise.all([
    api.get("/api/admin/announcements"),
    api.get("/api/admin/settings"),
  ]);
  pageState = {
    items: announcements.items || [],
    legacy: announcements.legacy || {},
    settings: Object.fromEntries((settings.settings || []).map((row) => [row.key, row.value])),
  };
  paint();
}

export async function renderAnnouncements() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  try {
    await reloadPage();
  } catch (error) {
    outlet.innerHTML = `<div class="alert error">${esc(error.message || "تعذر تحميل إعدادات التعميمات.")}</div>`;
  }
}
