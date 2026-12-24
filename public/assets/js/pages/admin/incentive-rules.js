import { api } from "../../core/api.js";
import { date, esc, money, number } from "../../core/format.js";
import { ListPage } from "../../core/list-page.js?v=20261224a";
import { confirmDialog, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

let data = null;
let rulesPage = null;

const BENEFICIARIES = [
  ["driver", "السائق"],
  ["supervisor", "المشرف"],
  ["manager", "المدير"],
];
const CATEGORIES = [
  ["all", "الكل"],
  ["domestic", "داخلي"],
  ["foreign", "دولي"],
];
const STATUS_LABELS = { "1": "نشطة", "0": "متوقفة" };

function labelOf(list, value) {
  return list.find(([key]) => key === value)?.[1] || value || "—";
}

function localNow() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function statusBadge(active) {
  return active ? `<span class="badge success">نشط</span>` : `<span class="badge">متوقف</span>`;
}

function baseLabel(value) {
  return data?.base_modes?.find((mode) => mode.value === value)?.label || value || "—";
}

function knownIncTypes() {
  if (Array.isArray(data?.inc_types) && data.inc_types.length) return data.inc_types;
  return [...new Set((data?.items || []).map((row) => row.inc_type).filter((name) => name && name !== "*"))];
}

const columns = [
  { key: "beneficiary_type", label: "المستفيد", always: true, width: "104px" },
  { key: "inc_type", label: "نوع الحافز", always: true },
  { key: "category", label: "الفئة", className: "hide-sm", width: "84px" },
  { key: "rate", label: "النسبة", always: true, className: "amount-cell", width: "84px" },
  { key: "base_mode", label: "أساس الاحتساب", className: "hide-lg", width: "180px" },
  { key: "effective_from", label: "سريان من", className: "hide-md", width: "100px" },
  { key: "payout", label: "دورة الصرف", className: "hide-lg", width: "120px" },
  { key: "active", label: "الحالة", always: true, className: "status-col", width: "84px" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function ruleCell(rule, column) {
  switch (column.key) {
    case "beneficiary_type":
      return esc(labelOf(BENEFICIARIES, rule.beneficiary_type));
    case "inc_type":
      return esc(rule.inc_type || "*");
    case "category":
      return esc(labelOf(CATEGORIES, rule.category));
    case "rate":
      return `${number(rule.rate)}%`;
    case "base_mode":
      return esc(baseLabel(rule.base_mode));
    case "effective_from":
      return rule.effective_from ? date(String(rule.effective_from).slice(0, 10)) : "—";
    case "payout":
      return `${esc(rule.payout_cycle === "semimonthly" ? "نصف شهري" : "شهري")} · ${number(rule.cycle_day || 1)}`;
    case "active":
      return statusBadge(Number(rule.active));
    default:
      return "";
  }
}

function ruleActions() {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    { label: "تعديل / نسخة جديدة", action: "edit", icon: "✏️" },
  ];
}

function ruleDetail(rule) {
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">قاعدة حافز #${esc(rule.id)}</span><h4>${esc(labelOf(BENEFICIARIES, rule.beneficiary_type))} · ${esc(rule.inc_type || "*")}</h4></div>
    <div class="trip-detail-actions">
      <button class="btn btn-soft" type="button" data-action="edit" data-id="${esc(rule.id)}">تعديل / نسخة جديدة</button>
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>المستفيد</span><strong>${esc(labelOf(BENEFICIARIES, rule.beneficiary_type))}</strong></div>
    <div class="detail-kv"><span>نوع الحافز</span><strong>${esc(rule.inc_type || "*")}</strong></div>
    <div class="detail-kv"><span>الفئة</span><strong>${esc(labelOf(CATEGORIES, rule.category))}</strong></div>
    <div class="detail-kv"><span>النسبة</span><strong class="num">${number(rule.rate)}%</strong></div>
    <div class="detail-kv"><span>أساس الاحتساب</span><strong>${esc(baseLabel(rule.base_mode))}</strong></div>
    <div class="detail-kv"><span>الحالة</span><strong>${statusBadge(Number(rule.active))}</strong></div>
    <div class="detail-kv"><span>سريان من</span><strong>${rule.effective_from ? date(String(rule.effective_from).slice(0, 10)) : "—"}</strong></div>
    <div class="detail-kv"><span>سريان إلى</span><strong>${rule.effective_to ? date(String(rule.effective_to).slice(0, 10)) : "—"}</strong></div>
    <div class="detail-kv"><span>دورة الصرف</span><strong>${esc(rule.payout_cycle === "semimonthly" ? "نصف شهري" : "شهري")} · يوم ${number(rule.cycle_day || 1)}</strong></div>
    <div class="detail-kv"><span>أنشئ بواسطة</span><strong>${esc(rule.created_by || "—")}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(rule.notes || "—")}</strong></div>
  </div>`;
}

function optionsFor(list, selected) {
  return list.map(([value, label]) => `<option value="${esc(value)}" ${String(selected) === String(value) ? "selected" : ""}>${esc(label)}</option>`).join("");
}

function beneficiaryFilterOptions(selected = "") {
  return [`<option value="">كل المستفيدين</option>`, ...BENEFICIARIES.map(([value, label]) => `<option value="${esc(value)}" ${String(selected) === value ? "selected" : ""}>${esc(label)}</option>`)].join("");
}

function categoryFilterOptions(selected = "") {
  return `<option value="">كل الفئات</option>
    <option value="domestic" ${selected === "domestic" ? "selected" : ""}>داخلي</option>
    <option value="foreign" ${selected === "foreign" ? "selected" : ""}>دولي</option>
    <option value="all" ${selected === "all" ? "selected" : ""}>عام (كل الأنواع)</option>`;
}

function openRuleForm(rule = null) {
  const isEdit = Boolean(rule);
  const baseModes = data?.base_modes || [];
  const types = knownIncTypes();
  const body = `<form id="rule-form">
    ${isEdit ? `<div class="alert info">الحفظ يُنشئ نسخة جديدة مؤرخة بسريان يبدأ من التاريخ المحدد أدناه، ولا يعدّل القاعدة السابقة ولا الرحلات السابقة. التاريخ الافتراضي هو الآن.</div>` : ""}
    <div class="field-row-3">
      ${field("المستفيد", `<select name="beneficiary_type">${optionsFor(BENEFICIARIES, rule?.beneficiary_type || "driver")}</select>`)}
      ${field("نوع الحافز", `<input name="inc_type" list="rule-inc-types" maxlength="100" value="${esc(rule?.inc_type || "*")}" placeholder="* لكل الأنواع">`)}
      <datalist id="rule-inc-types"><option value="*"></option>${types.map((name) => `<option value="${esc(name)}"></option>`).join("")}</datalist>
      ${field("الفئة", `<select name="category">${optionsFor(CATEGORIES, rule?.category || "all")}</select>`)}
    </div>
    <div class="field-row-3">
      ${field("النسبة %", `<input name="rate" type="number" min="0" max="100" step="0.01" required value="${esc(rule?.rate ?? 10)}">`)}
      ${field("أساس الاحتساب", `<select name="base_mode">${baseModes.map((mode) => `<option value="${esc(mode.value)}" ${rule?.base_mode === mode.value || (!rule && mode.value === "after_expenses_commission") ? "selected" : ""}>${esc(mode.label)}</option>`).join("")}</select>`)}
      ${field("الحالة", `<label class="check-line"><input name="active" type="checkbox" value="1" ${rule ? (Number(rule.active) ? "checked" : "") : "checked"}> نشط</label>`)}
    </div>
    <div class="field-row-3">
      ${field("سريان من (بداية النسخة الجديدة)", `<input name="effective_from" type="datetime-local" required value="${localNow()}">`)}
      ${field("سريان إلى", `<input name="effective_to" type="datetime-local" value="">`)}
      ${field("دورة الصرف", `<select name="payout_cycle"><option value="monthly" ${rule?.payout_cycle !== "semimonthly" ? "selected" : ""}>شهري</option><option value="semimonthly" ${rule?.payout_cycle === "semimonthly" ? "selected" : ""}>نصف شهري</option></select>`)}
    </div>
    <div class="field-row">
      ${field("يوم الصرف", `<input name="cycle_day" type="number" min="1" max="28" value="${esc(rule?.cycle_day || 1)}">`)}
      ${field("ملاحظات", `<input name="notes" maxlength="1000" value="${esc(rule?.notes || "")}">`)}
    </div>
    <div class="toolbar"><div class="filters">
      <button class="btn btn-ghost" type="button" id="preview-rule">معاينة الأثر</button>
    </div></div>
    <div id="rule-preview" class="alert info">عدّل القيم ثم اضغط «معاينة الأثر» لرؤية الفرق قبل الحفظ.</div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: isEdit ? `نسخة جديدة من قاعدة الحافز #${rule.id}` : "قاعدة حافز جديدة",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="rule-form">${isEdit ? "حفظ كنسخة جديدة" : "إضافة نسخة"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#rule-form");
  const fetchPreview = async (values) => {
    const query = new URLSearchParams({
      beneficiary: values.beneficiary_type || "driver",
      inc_type: values.inc_type || "*",
      category: values.category || "all",
      rate: values.rate ?? 0,
      base_mode: values.base_mode || "after_expenses_commission",
      date: String(values.effective_from || "").slice(0, 10),
    });
    return api.get(`/api/incentive-rules/preview?${query.toString()}`);
  };
  modalBody.querySelector("#preview-rule").addEventListener("click", async () => {
    const values = formToObject(formEl);
    try {
      const preview = await fetchPreview(values);
      modalBody.querySelector("#rule-preview").innerHTML = `<strong>مثال (1000 رحلة − 100 مصروف − 200 عمولة):</strong><br>
        القيمة الحالية: ${money(preview.sample.current_value)} · القيمة المقترحة: ${money(preview.sample.proposed_value)}<br>
        الأساس المقترح: ${money(preview.sample.base)} · القاعدة الحالية: ${preview.current ? `${number(preview.current.rate)}% (${esc(baseLabel(preview.current.base_mode))})` : "لا توجد قاعدة سابقة"}`;
    } catch (error) {
      modalBody.querySelector("#rule-preview").innerHTML = `<span class="danger-text">${esc(error.message)}</span>`;
    }
  });
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formToObject(formEl);
    payload.active = payload.active ? 1 : 0;
    if (isEdit && payload.active !== Number(rule.active)) {
      try {
        const preview = await fetchPreview(payload);
        const actionLabel = payload.active ? "تفعيل" : "إيقاف";
        const okToSave = await confirmDialog({
          title: `${actionLabel} قاعدة الحافز`,
          message: `الأثر على المثال (1000 رحلة − 100 مصروف − 200 عمولة): القيمة الحالية ${money(preview.sample.current_value)} ← بعد التغيير ${money(preview.sample.proposed_value)}. التاريخ الفعلي هو تاريخ السريان المحدد ولن يتأثر ما قبله. هل تريد حفظ نسخة جديدة؟`,
          confirmText: "حفظ النسخة",
        });
        if (!okToSave) return;
      } catch (error) {
        toast(error.message, "error");
        return;
      }
    }
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الحفظ...");
    try {
      // Every save from this form creates a new effective-dated version instead of
      // mutating historical terms.
      delete payload.id;
      await api.post("/api/incentive-rules", payload);
      toast("تم حفظ نسخة قاعدة الحافز بسريان من التاريخ المحدد.", "success");
      close();
      await rulesPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

export async function renderIncentiveRules() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  data = null;
  rulesPage = new ListPage({
    root: outlet,
    id: "incentive-rules",
    storageKey: "transport-incentive-rules",
    title: "قواعد الحوافز والعمولات",
    subtitle: "نسخ مؤرخة بلا أثر رجعي، مع أساس احتساب ودورة صرف لكل نوع.",
    addButton: `<button class="btn btn-primary" type="button" data-list-add>+ قاعدة جديدة</button>`,
    searchPlaceholder: "نوع الحافز، المستفيد، الأساس، الملاحظات...",
    filters: { q: "", status: "", beneficiary: "", category: "" },
    filterTitle: "تصفية قواعد الحوافز",
    filterLabels: { q: "بحث", beneficiary: "المستفيد", category: "الفئة", status: "الحالة" },
    filterDisplay: (key, value) => {
      if (key === "beneficiary") return labelOf(BENEFICIARIES, value);
      if (key === "category") return value === "all" ? "عام" : labelOf(CATEGORIES, value);
      if (key === "status") return STATUS_LABELS[value] || value;
      return value;
    },
    filterBody: (page) => `<details class="filter-group" open>
      <summary>المستفيد والفئة <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("المستفيد", `<select name="beneficiary">${beneficiaryFilterOptions(page.filters.beneficiary)}</select>`)}</div>
        <div class="filter-field">${field("الفئة", `<select name="category">${categoryFilterOptions(page.filters.category)}</select>`)}</div>
      </div>
    </details>`,
    statusTabs: [
      { value: "", label: "الكل" },
      { value: "1", label: "نشطة" },
      { value: "0", label: "متوقفة" },
    ],
    columns,
    rowId: (rule) => rule.id,
    cell: ruleCell,
    actions: ruleActions,
    actionLabel: (rule) => `إجراءات قاعدة الحافز ${rule.id}`,
    detail: ruleDetail,
    totalSuffix: "قاعدة",
    empty: {
      icon: "💸",
      title: "لا توجد قواعد حوافز مطابقة",
      text: "أضف قاعدة جديدة أو غيّر الفلاتر.",
    },
    fetch: async (page, params) => {
      const response = await api.get(`/api/incentive-rules?${params.toString()}`);
      data = response;
      return {
        items: response.items || [],
        total: Number(response.total ?? (response.items || []).length),
        counts: response.counts || {},
      };
    },
    onAction: async (action, rule, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(rule)));
        if (row) await page.toggleDetail(row, rule);
        return;
      }
      if (action === "edit") openRuleForm(rule);
    },
    onMount: (page) => {
      page.root.querySelector("[data-list-add]")?.addEventListener("click", () => openRuleForm());
    },
  });
  await rulesPage.mount();
}
