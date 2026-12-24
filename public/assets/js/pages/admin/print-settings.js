import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { printUrl } from "../../core/print.js";
import { loadingBlock, setBusy, toast } from "../../core/ui.js";

const DOCS = [
  ["trips", "قائمة الرحلات", true],
  ["report", "التقرير التحليلي", true],
  ["orders", "قائمة أذون التوريد", true],
  ["receipts", "قائمة سندات الاستلام", false],
  ["vouchers", "قائمة سندات الحوافز", true],
  ["assignments", "قائمة التسكين", true],
  ["oil", "سجل غيار الزيت", true],
  ["oilAll", "كشف حالة زيوت الشاحنات", true],
  ["expenses", "قائمة المصروفات", true],
  ["incentiveDiffs", "فروق الحوافز والعمولات", true],
  ["damages", "التلفيات وحصص السائق", true],
  ["audit", "نتائج المطابقة والتدقيق", true],
  ["received", "كشف المستلم", false],
  ["incentive", "كشف الحوافز", true],
  ["statement", "كشف حساب عميل", true],
  ["statementAccounting", "كشف الحساب المحاسبي", false],
  ["order", "إذن توريد (مستند)", false],
  ["receipt", "سند استلام (مستند)", false],
  ["voucher", "سند حافز (مستند)", false],
];

const DEFAULT_COLUMNS = {
  incentiveDiffs: ["date", "trip", "customer", "driver", "type", "amount", "status", "voucher", "settled", "notes"],
  damages: ["claim", "date", "trip", "driver", "description", "total", "company", "driverShare", "paid", "remaining", "installments", "status"],
  audit: ["severity", "family", "level", "ref", "date", "title", "customer", "expected", "actual", "difference"],
};

const COLUMN_LABELS = {
  no: "الرقم",
  date: "التاريخ",
  driver: "السائق",
  plate: "الشاحنة",
  route: "المسار",
  client: "العميل",
  amount: "المبلغ",
  expense: "المصروفات",
  supply: "التوريد",
  incType: "نوع الحافز",
  incValue: "قيمة الحافز",
  net: "الصافي",
  supplyStatus: "حالة التوريد",
  notes: "ملاحظات",
  accountant: "المحاسب",
  trips: "الرحلات",
  total: "الإجمالي",
  status: "الحالة",
  receipt: "سند الاستلام",
  orderNo: "رقم الإذن",
  fee: "اتعاب المكتب",
  method: "طريقة الدفع",
  receiver: "المستلم",
  from: "من",
  to: "إلى",
  odo: "العداد",
  next: "القراءة القادمة",
  oilType: "نوع الزيت",
  workshop: "الورشة",
  cost: "التكلفة",
  lastDate: "آخر غيار",
  lastOdo: "آخر قراءة",
  interval: "الفاصل",
  current: "الحالي",
  remain: "المتبقي",
  category: "الفئة",
  scope: "النطاق",
  trip: "الرحلة",
  deduct: "يخصم من العميل",
  affects: "يؤثر على الحافز",
  ref: "المرجع",
  desc: "البيان",
  debit: "مدين",
  credit: "دائن",
  remaining: "المتبقي",
  balance: "الرصيد",
  customer: "العميل",
  commission: "عمولة المكتب",
  agent: "الوسيط",
  type: "نوع الفرق",
  voucher: "سند الصرف",
  settled: "سند التسوية",
  claim: "المطالبة",
  description: "الوصف",
  company: "حصة الشركة",
  driverShare: "حصة السائق",
  paid: "المسدد",
  installments: "الأقساط",
  severity: "الخطورة",
  family: "عائلة الفحص",
  level: "المستوى",
  title: "الملاحظة",
  expected: "المتوقع",
  actual: "الفعلي",
  difference: "الفرق",
  collected: "تحصيل العميل",
  reimbursement: "حالة الاسترداد",
  reimbursed: "المسترد",
  received: "المستلم",
  make: "الماركة",
  mode: "نوع التوريد",
};

function docCard(key, label, withColumns, config) {
  const cfg = config || {};
  const configuredColumns = cfg.columns?.main && Object.keys(cfg.columns.main).length ? cfg.columns.main : null;
  const columns = configuredColumns || Object.fromEntries((DEFAULT_COLUMNS[key] || []).map((col) => [col, true]));
  const orientation = cfg.orientation === "landscape" ? "landscape" : "portrait";
  const pageSize = cfg.pageSize || "A4";
  return `<div class="card print-config" data-doc="${esc(key)}">
    <div class="card-head"><h3 class="card-title">${esc(label)}</h3><span class="badge info">${esc(key)}</span></div>
    <div class="card-body">
      <div class="field-row-3">
        <div class="field"><label>الاتجاه</label><select data-p="orientation">
          <option value="portrait" ${orientation === "portrait" ? "selected" : ""}>طولي</option>
          <option value="landscape" ${orientation === "landscape" ? "selected" : ""}>عرضي</option>
        </select></div>
        <div class="field"><label>حجم الورق</label><select data-p="pageSize">
          ${["A4", "A3", "Letter"].map((s) => `<option value="${s}" ${pageSize === s ? "selected" : ""}>${s}</option>`).join("")}
        </select></div>
        <div class="field"><label>مقياس الصفحة %</label><input type="number" min="40" max="150" step="5" data-p="pageScale" value="${esc(cfg.pageScale ?? 100)}"></div>
      </div>
      <div class="field-row-3">
        <div class="field"><label>حجم الخط (px)</label><input type="number" min="7" max="20" step="0.5" data-p="fontSize" value="${esc(cfg.fontSize ?? 8)}"></div>
        <div class="field"><label>الهوامش (mm)</label><input type="number" min="0" max="30" step="1" data-p="margin" value="${esc(cfg.margin ?? 5)}"></div>
        <div class="field"><label>الأعمدة</label><span class="help-text">${withColumns ? "اختر الأعمدة الظاهرة" : "النموذج مستند جاهز"}</span></div>
      </div>
      ${withColumns && Object.keys(columns).length ? `<div class="grid-3" style="margin-top:6px">
        ${Object.entries(columns).map(([col, visible]) => `<label style="display:flex;align-items:center;gap:7px;font-size:.82rem">
          <input type="checkbox" data-col="${esc(col)}" ${visible ? "checked" : ""} style="width:auto">
          <span>${esc(COLUMN_LABELS[col] || col)}</span>
        </label>`).join("")}
      </div>` : ""}
    </div>
  </div>`;
}

async function loadPreviewRefs() {
  const [customersRes, ordersRes, receiptsRes, vouchersRes] = await Promise.all([
    api.get("/api/refs/customers").catch(() => ({})),
    api.get("/api/orders?limit=1").catch(() => ({})),
    api.get("/api/receipts?limit=1").catch(() => ({})),
    api.get("/api/vouchers?limit=1").catch(() => ({})),
  ]);
  const customers = customersRes.customers || [];
  const customer = customers.find((row) => String(row.name || "").includes("خارجي")) || customers[0];
  return {
    customer: customer ? String(customer.id) : "",
    order: ordersRes.items?.[0]?.order_no || "",
    receipt: receiptsRes.items?.[0]?.receipt_no || "",
    voucher: vouchersRes.items?.[0]?.voucher_no || "",
  };
}

function previewTarget(doc, refs) {
  if (doc === "statement" || doc === "statementAccounting") {
    if (!refs.customer) throw new Error("لا يوجد عميل متاح لمعاينة كشف الحساب. أضف عميلًا أولًا.");
    return {
      type: "statement",
      ref: refs.customer,
      extra: { kind: doc === "statementAccounting" ? "accounting" : "combined" },
    };
  }
  if (doc === "order" || doc === "receipt" || doc === "voucher") {
    const labels = { order: "إذن توريد", receipt: "سند استلام", voucher: "سند حوافز" };
    if (!refs[doc]) throw new Error(`لا يوجد ${labels[doc]} متاح لمعاينة النموذج. أضف سجلًا أولًا.`);
    return { type: doc, ref: String(refs[doc]), extra: {} };
  }
  return { type: doc, ref: "", extra: {} };
}

export async function renderPrintSettings() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  const [data, previewRefs] = await Promise.all([
    api.get("/api/admin/settings"),
    loadPreviewRefs(),
  ]);
  const settings = Object.fromEntries((data.settings || []).map((row) => [row.key, row.value]));
  let printConfig = {};
  try { printConfig = JSON.parse(settings["إعدادات_الطباعة"] || "{}"); } catch { printConfig = {}; }
  outlet.innerHTML = `<div class="page-head">
    <div><h3>إعدادات الطباعة</h3><p>اتجاه الورق والمقياس وحجم الخط والأعمدة لكل نموذج مطبوع.</p></div>
    <div class="pill-row">
      <select id="preview-doc" aria-label="نموذج المعاينة" style="width:auto;min-width:190px;max-width:100%;padding:8px 10px;border-radius:9px;background:var(--panel)">
        ${DOCS.map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`).join("")}
      </select>
      <button class="btn btn-ghost btn-sm" type="button" id="preview-sample">معاينة نموذج</button>
      <button class="btn btn-primary" type="button" id="save-print-settings">حفظ إعدادات الطباعة</button>
    </div>
  </div>
  <div class="alert info">اختر النموذج من القائمة ثم اضغط «معاينة نموذج» لفتحه بالتنسيق الحالي. تُطبّق الإعدادات عند الطباعة وعند فتح المستند.</div>
  <div class="grid-2">${DOCS.map(([key, label, withColumns]) => docCard(key, label, withColumns, printConfig[key])).join("")}</div>
  <div class="card"><div class="card-head"><h3 class="card-title">إعدادات التقارير التفصيلية</h3></div><div class="card-body">
    <div class="field-row-3">
      ${["showSummary", "showAging", "showCompare", "showSupplyRec", "showSignatures", "zebra", "repeatHeader"].map((key) => `<label style="display:flex;align-items:center;gap:7px;font-size:.84rem">
        <input type="checkbox" data-report-key="${key}" ${reportValue(settings["إعدادات_التقارير"], key) ? "checked" : ""} style="width:auto">
        <span>${esc(reportLabel(key))}</span>
      </label>`).join("")}
    </div>
    <div class="field" style="margin-top:10px;max-width:260px"><label>حجم خط التقرير</label><input type="number" min="7" max="16" step="0.5" id="report-font-size" value="${esc(reportValue(settings["إعدادات_التقارير"], "fontSize", 8))}"></div>
  </div></div>`;
  outlet.querySelector("#save-print-settings").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    setBusy(button, true, "جارٍ الحفظ...");
    try {
      const next = { ...printConfig };
      outlet.querySelectorAll(".print-config").forEach((card) => {
        const key = card.dataset.doc;
        const current = next[key] || {};
        const cfg = { ...current, columns: { ...(current.columns || {}) } };
        card.querySelectorAll("[data-p]").forEach((input) => {
          const prop = input.dataset.p;
          cfg[prop] = ["fontSize", "pageScale", "margin"].includes(prop) ? Number(input.value) : input.value;
        });
        const cols = card.querySelectorAll("[data-col]");
        if (cols.length) {
          cfg.columns = cfg.columns || {};
          cfg.columns.main = { ...(current.columns?.main || {}) };
          cols.forEach((input) => { cfg.columns.main[input.dataset.col] = input.checked; });
        }
        next[key] = cfg;
      });
      let reportSettings = {};
      try { reportSettings = JSON.parse(settings["إعدادات_التقارير"] || "{}"); } catch { reportSettings = {}; }
      outlet.querySelectorAll("[data-report-key]").forEach((input) => {
        reportSettings[input.dataset.reportKey] = input.checked;
      });
      reportSettings.fontSize = Number(outlet.querySelector("#report-font-size").value || 8);
      await api.put("/api/admin/settings", {
        settings: {
          "إعدادات_الطباعة": JSON.stringify(next),
          "إعدادات_التقارير": JSON.stringify(reportSettings),
        },
      });
      printConfig = next;
      toast("تم حفظ إعدادات الطباعة.", "success");
      setBusy(button, false);
    } catch (error) {
      toast(error.message, "error");
      setBusy(button, false);
    }
  });
  outlet.querySelector("#preview-sample").addEventListener("click", () => {
    const doc = outlet.querySelector("#preview-doc")?.value || "trips";
    try {
      const target = previewTarget(doc, previewRefs);
      window.open(printUrl(target.type, target.ref, { ...target.extra, auto: "0" }), "_blank");
    } catch (error) {
      toast(error.message, "warning");
    }
  });
}

function reportValue(raw, key, fallback = false) {
  try {
    const obj = JSON.parse(raw || "{}");
    return obj[key] ?? fallback;
  } catch {
    return fallback;
  }
}

function reportLabel(key) {
  return {
    showSummary: "ملخص التقرير",
    showAging: "أعمار المبالغ",
    showCompare: "مقارنة بالفترة السابقة",
    showSupplyRec: "توريد التحصيل",
    showSignatures: "التوقيعات",
    zebra: "تظليل الصفوف",
    repeatHeader: "تكرار الترويسة",
  }[key] || key;
}
