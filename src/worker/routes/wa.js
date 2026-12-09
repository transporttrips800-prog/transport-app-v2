import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, first, nowIso } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { str } from "../lib/validate.js";
import { buildStatement } from "../lib/statements.js";

const ALLOWED_TYPES = ["trip", "order", "receipt", "voucher", "statement"];

const DEFAULT_TEMPLATES = [
  {
    type: "trip",
    title: "رسالة رحلة جديدة",
    text: `🚚 رحلة جديدة
رقم الرحلة: #{{رقم_الرحلة}}
التاريخ: {{التاريخ}}
السائق: {{السائق}}
الشاحنة: {{اللوحة}}
المسار: {{من}} ← {{إلى}}
{{?نوع_العميل}}نوع العميل: {{نوع_العميل}}
مبلغ الرحلة: {{مبلغ_الرحلة}} {{العملة}}
{{?المصروفات}}المصروفات: {{المصروفات}} {{العملة}}
{{?ملاحظات}}ملاحظات: {{ملاحظات}}
{{?الحالة}}الحالة: {{الحالة}}`,
  },
  {
    type: "receipt",
    title: "رسالة سند استلام",
    text: `🧾 سند استلام
{{?رقم_السند}}رقم السند: {{رقم_السند}}
{{?التاريخ}}التاريخ: {{التاريخ}}
{{?رقم_الإذن}}رقم الإذن: {{رقم_الإذن}}
{{?العميل}}العميل: {{العميل}}
المبلغ المستلم: {{المبلغ_المستلم}} {{العملة}}
{{?اتعاب_المكتب}}اتعاب المكتب: {{اتعاب_المكتب}} {{العملة}}
{{?طريقة_الدفع}}طريقة الدفع: {{طريقة_الدفع}}
{{?المستلم}}المستلم: {{المستلم}}
{{?ملاحظات}}ملاحظات: {{ملاحظات}}`,
  },
  {
    type: "order",
    title: "رسالة إذن توريد",
    text: `📋 إذن توريد
رقم الإذن: {{رقم_الإذن}}
التاريخ: {{التاريخ}}
{{?العميل}}العميل: {{العميل}}
{{?المحاسب}}المحاسب: {{المحاسب}}
عدد الرحلات: {{عدد_الرحلات}}
الإجمالي: {{الإجمالي}} {{العملة}}
{{?الخصم}}الخصم: {{الخصم}} {{العملة}}
{{?الحالة}}الحالة: {{الحالة}}
{{?ملاحظات}}ملاحظات: {{ملاحظات}}`,
  },
  {
    type: "voucher",
    title: "رسالة سند حافز",
    text: `💸 سند حافز
رقم السند: {{رقم_السند}}
التاريخ: {{التاريخ}}
السائق: {{السائق}}
عدد الرحلات: {{عدد_الرحلات}}
الإجمالي: {{الإجمالي}} {{العملة}}
{{?الحالة}}الحالة: {{الحالة}}
{{?المحاسب}}المحاسب: {{المحاسب}}
{{?ملاحظات}}ملاحظات: {{ملاحظات}}`,
  },
  {
    type: "statement",
    title: "رسالة كشف حساب عميل",
    text: `📊 كشف حساب عميل
العميل: {{العميل}}
{{?من}}من تاريخ: {{من}}
{{?إلى}}إلى تاريخ: {{إلى}}
عدد الرحلات: {{عدد_الرحلات}}
إجمالي مبالغ الرحلات: {{إجمالي_المبالغ}} {{العملة}}
إجمالي التوريد: {{إجمالي_التوريد}} {{العملة}}
{{?الخصم}}الخصم: {{الخصم}} {{العملة}}
المستلم: {{المستلم}} {{العملة}}
الرصيد المستحق: {{الرصيد}} {{العملة}}
تاريخ الكشف: {{تاريخ_الكشف}}`,
  },
];

export function normalizePhone(value) {
  let digits = String(value || "").replace(/[^\d]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (!digits) return "";
  if (digits.startsWith("966")) return digits;
  if (digits.startsWith("0")) return `966${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("5")) return `966${digits}`;
  return digits;
}

function moneyText(value, currency = "ر.س") {
  const n = Number(value || 0);
  const safe = Number.isFinite(n) ? n : 0;
  const text = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(safe);
  return currency ? `${text} ${currency}` : text;
}

function hasValue(value) {
  return value !== null && value !== undefined && String(value).trim() !== "";
}

export function renderTemplate(template, variables = {}) {
  const lines = String(template || "").split(/\r?\n/);
  const output = [];
  for (const line of lines) {
    const conditions = [...line.matchAll(/\{\{\?([^}]+)\}\}/g)].map((match) => match[1].trim());
    if (conditions.some((key) => !hasValue(variables[key]))) continue;
    let next = line.replace(/\{\{\?([^}]+)\}\}/g, "");
    next = next.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, key) => {
      const value = variables[key.trim()];
      return hasValue(value) ? String(value) : "";
    });
    output.push(next);
  }
  return output.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function ensureTemplates(env) {
  const existing = new Set((await all(env, "SELECT type FROM wa_templates")).map((row) => row.type));
  const missing = DEFAULT_TEMPLATES.filter((template) => !existing.has(template.type));
  if (!missing.length) return;
  await batch(
    env,
    missing.map((template) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO wa_templates (type, title, text, updated_by, updated_at)
         VALUES (?, ?, ?, 'النظام', ?)`
      ).bind(template.type, template.title, template.text, nowIso())
    )
  );
}

async function settingsMap(env) {
  const rows = await all(env, "SELECT key, value FROM settings");
  const map = {};
  for (const row of rows) map[row.key] = row.value;
  return map;
}

async function templateFor(env, type) {
  const template = await first(env, "SELECT * FROM wa_templates WHERE type = ?", type);
  if (!template) throw new HttpError(404, `لا يوجد قالب واتساب من نوع «${type}».`, "not_found");
  return template;
}

async function tripVariables(env, ref, settings) {
  const trip = await first(
    env,
    `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name
       FROM trips t
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
       LEFT JOIN customers c ON c.id = t.customer_id
      WHERE t.id = ?`,
    Number(ref)
  );
  if (!trip) throw new HttpError(404, "الرحلة غير موجودة.", "not_found");
  const currency = settings["العملة"] || "ر.س";
  return {
    ref: trip.id,
    phone: "",
    variables: {
      رقم_الرحلة: String(trip.trip_no || trip.id),
      التاريخ: trip.date || "",
      السائق: trip.driver_name || "",
      اللوحة: trip.truck_plate || "",
      من: trip.from_place || "",
      إلى: trip.to_place || "",
      نوع_العميل: trip.client_type || "",
      العميل: trip.customer_name || "",
      مبلغ_الرحلة: moneyText(trip.amount, ""),
      المصروفات: Number(trip.expenses || 0) > 0 ? moneyText(trip.expenses, "") : "",
      ملاحظات: trip.notes || "",
      الحالة: trip.approval_status || trip.trip_status || "",
      العملة: currency,
    },
  };
}

async function orderVariables(env, ref, settings) {
  const order = await first(env, "SELECT * FROM orders WHERE order_no = ?", String(ref));
  if (!order) throw new HttpError(404, "إذن التوريد غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, c.name AS customer_name
       FROM order_trips ot JOIN trips t ON t.id = ot.trip_id
       LEFT JOIN customers c ON c.id = t.customer_id
      WHERE ot.order_no = ? ORDER BY t.date, t.id`,
    order.order_no
  );
  const customers = [...new Set(trips.map((trip) => String(trip.customer_name || "").trim()).filter(Boolean))].join("، ");
  const currency = settings["العملة"] || "ر.س";
  return {
    ref: order.order_no,
    phone: "",
    variables: {
      رقم_الإذن: order.order_no,
      التاريخ: order.date || "",
      العميل: customers,
      المحاسب: order.accountant || "",
      عدد_الرحلات: String(trips.length || order.trip_count || 0),
      الإجمالي: moneyText(order.total, ""),
      الخصم: Number(order.discount || 0) > 0 ? moneyText(order.discount, "") : "",
      الحالة: order.status || "",
      ملاحظات: order.notes || "",
      العملة: currency,
    },
  };
}

async function receiptVariables(env, ref, settings) {
  const receipt = await first(env, "SELECT * FROM receipts WHERE receipt_no = ?", String(ref));
  if (!receipt) throw new HttpError(404, "سند الاستلام غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, c.name AS customer_name
       FROM receipt_trips rt JOIN trips t ON t.id = rt.trip_id
       LEFT JOIN customers c ON c.id = t.customer_id
      WHERE rt.receipt_no = ? ORDER BY t.date, t.id`,
    receipt.receipt_no
  );
  const customers = [...new Set(trips.map((trip) => String(trip.customer_name || "").trim()).filter(Boolean))].join("، ");
  const currency = settings["العملة"] || "ر.س";
  return {
    ref: receipt.receipt_no,
    phone: "",
    variables: {
      رقم_السند: receipt.receipt_no,
      التاريخ: receipt.date || "",
      رقم_الإذن: receipt.order_no || "",
      العميل: customers,
      المبلغ_المستلم: moneyText(receipt.amount, ""),
      اتعاب_المكتب: Number(receipt.office_fee || 0) > 0 ? moneyText(receipt.office_fee, "") : "",
      طريقة_الدفع: receipt.payment_method || "",
      المستلم: receipt.recipient || "",
      ملاحظات: receipt.notes || "",
      العملة: currency,
    },
  };
}

async function voucherVariables(env, ref, settings) {
  const voucher = await first(
    env,
    `SELECT v.*, d.name AS driver_name, d.phone AS driver_phone
       FROM vouchers v LEFT JOIN drivers d ON d.id = v.driver_id
      WHERE v.voucher_no = ?`,
    String(ref)
  );
  if (!voucher) throw new HttpError(404, "سند الحافز غير موجود.", "not_found");
  const currency = settings["العملة"] || "ر.س";
  return {
    ref: voucher.voucher_no,
    phone: voucher.driver_phone || "",
    variables: {
      رقم_السند: voucher.voucher_no,
      التاريخ: voucher.date || "",
      السائق: voucher.driver_name || "",
      عدد_الرحلات: String(voucher.trip_count || 0),
      الإجمالي: moneyText(voucher.total, ""),
      الحالة: voucher.status || "",
      المحاسب: voucher.accountant || "",
      ملاحظات: voucher.notes || "",
      العملة: currency,
    },
  };
}

async function statementVariables(env, ref, from, to, settings) {
  const statement = await buildStatement(env, ref, from, to);
  const currency = settings["العملة"] || "ر.س";
  return {
    ref: statement.customer.id,
    phone: "",
    variables: {
      العميل: statement.customer.name || "",
      من: statement.range.from || "",
      إلى: statement.range.to || "",
      عدد_الرحلات: String(statement.summary.trips_count || 0),
      إجمالي_المبالغ: moneyText(statement.summary.total_amount, ""),
      إجمالي_التوريد: moneyText(statement.summary.total_supply, ""),
      الخصم: Number(statement.summary.total_discounts || 0) > 0 ? moneyText(statement.summary.total_discounts, "") : "",
      المستلم: moneyText(statement.summary.total_received, ""),
      الرصيد: moneyText(statement.summary.closing_balance, ""),
      تاريخ_الكشف: new Date().toISOString().slice(0, 10),
      العملة: currency,
    },
  };
}

export default function waRoutes(router) {
  router.get("/api/wa/templates", async ({ request, env }) => {
    await requireUser(env, request);
    await ensureTemplates(env);
    const templates = await all(env, "SELECT * FROM wa_templates ORDER BY type");
    return ok({ templates });
  });

  router.post("/api/wa/render", async ({ request, env }) => {
    await requireUser(env, request);
    const body = await readJson(request);
    const type = str(body.type, "نوع القالب", { required: true, max: 30 });
    if (!ALLOWED_TYPES.includes(type)) throw new HttpError(400, "نوع قالب واتساب غير معروف.", "validation");
    const ref = str(body.ref, "المرجع", { required: true, max: 100 });
    const phone = normalizePhone(body.phone);
    await ensureTemplates(env);
    const template = await templateFor(env, type);
    const settings = await settingsMap(env);
    let data;
    if (type === "trip") data = await tripVariables(env, ref, settings);
    else if (type === "order") data = await orderVariables(env, ref, settings);
    else if (type === "receipt") data = await receiptVariables(env, ref, settings);
    else if (type === "voucher") data = await voucherVariables(env, ref, settings);
    else data = await statementVariables(env, ref, body.from || "", body.to || "", settings);

    const text = renderTemplate(template.text, data.variables);
    const finalPhone = phone || normalizePhone(data.phone);
    const waUrl = finalPhone ? `https://wa.me/${finalPhone}?text=${encodeURIComponent(text)}` : "";
    return ok({
      type,
      ref: data.ref,
      template: { type: template.type, title: template.title, text: template.text },
      text,
      phone: finalPhone,
      wa_url: waUrl,
      variables: data.variables,
    });
  });

  router.post("/api/wa/log", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requireUser(env, request);
    const body = await readJson(request);
    const type = str(body.type, "نوع القالب", { max: 30 });
    const ref = str(body.ref, "المرجع", { max: 100 });
    const phone = normalizePhone(body.phone);
    await audit(env, user, "واتساب", "فتح محادثة", ref, `${type}${phone ? ` — ${phone}` : ""}`);
    return ok({ logged: true });
  });

  router.put("/api/admin/wa-templates", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "admin");
    const body = await readJson(request);
    const templates = Array.isArray(body.templates) ? body.templates : [];
    if (!templates.length) throw new HttpError(400, "لا توجد قوالب للحفظ.", "validation");
    const statements = [];
    for (const item of templates) {
      const type = str(item.type, "نوع القالب", { required: true, max: 30 });
      if (!ALLOWED_TYPES.includes(type)) throw new HttpError(400, "نوع قالب واتساب غير معروف.", "validation");
      const title = str(item.title, "عنوان القالب", { max: 200 });
      const text = str(item.text, "نص القالب", { required: true, max: 5000 });
      statements.push(
        env.DB.prepare(
          `INSERT INTO wa_templates (type, title, text, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(type) DO UPDATE SET
             title = excluded.title,
             text = excluded.text,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        ).bind(type, title, text, user.name || user.login || "admin", nowIso())
      );
    }
    await batch(env, statements);
    await audit(env, user, "واتساب", "حفظ القوالب", "wa_templates", `${statements.length} قالب`);
    return ok({ saved: statements.length });
  });
}
