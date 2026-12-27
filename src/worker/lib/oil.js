import { all, first } from "./db.js";

export function oilStatusFor(remain, early, hasRecord = true) {
  if (!hasRecord) return "لا يوجد سجل";
  if (remain <= 0) return "متأخر";
  if (remain <= early) return "تنبيه";
  return "سليم";
}

export function oilAlertKind(status) {
  if (status === "متأخر") return "overdue";
  if (status === "تنبيه") return "approaching";
  if (status === "لا يوجد سجل") return "no_record";
  return "";
}

export const OIL_TICKER_DEFAULTS = {
  enabled: true,
  types: ["overdue", "approaching", "no_record"],
  speed: 28,
  scope: "all",
  early: 500,
};

const VALID_TICKER_TYPES = new Set(["overdue", "approaching", "no_record"]);
const VALID_SCOPES = new Set(["all", "office", "management"]);
const OFFICE_SCOPE_PERMISSIONS = new Set([
  "admin", "adminPanel", "tripView", "tripEdit", "tripApprove", "tripClose", "tripReopen",
  "orderView", "orderAdd", "orderEdit", "receiptView", "receiptReceive", "receiptEdit",
  "voucherView", "expenseView", "expenseAdd", "reportView", "reportSettings",
  "statementView", "oilView", "damageView", "auditCenter", "alertsView", "overdueView",
]);

function parseBool(value, fallback = true) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "on", "نعم", "yes", "مفعل"].includes(String(value).trim().toLowerCase());
}

function parseTypes(value) {
  if (value === undefined || value === null) return [...OIL_TICKER_DEFAULTS.types];
  const raw = String(value).trim();
  if (!raw) return [];
  const list = raw.split(/[,،\s]+/).map((x) => x.trim()).filter((x) => VALID_TICKER_TYPES.has(x));
  return [...new Set(list)];
}

function parseSpeed(value, fallback = 28) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(120, Math.max(8, Math.round(n)));
}

function parseScope(value) {
  const raw = String(value || "").trim();
  return VALID_SCOPES.has(raw) ? raw : "all";
}

function parseEarly(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return OIL_TICKER_DEFAULTS.early;
  return n;
}

export async function oilTickerConfig(env) {
  const rows = await all(
    env,
    `SELECT key, value FROM settings WHERE key IN (
      'تنبيه_زيوت_مفعل', 'تنبيه_زيوت_انواع', 'تنبيه_زيوت_سرعة',
      'تنبيه_زيوت_نطاق', 'تنبيه_مبكر'
    )`
  );
  const map = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return {
    enabled: parseBool(map["تنبيه_زيوت_مفعل"], true),
    types: parseTypes(map["تنبيه_زيوت_انواع"]),
    speed: parseSpeed(map["تنبيه_زيوت_سرعة"], 28),
    scope: parseScope(map["تنبيه_زيوت_نطاق"]),
    early: parseEarly(map["تنبيه_مبكر"]),
  };
}

export function oilTickerVisible(config, user, permissions = []) {
  if (!config?.enabled) return false;
  if (config.scope === "all") return true;
  const perms = new Set(permissions || []);
  const role = String(user?.role || "").toLowerCase();
  const isDriver = Number(user?.driver_id || 0) > 0
    || role.includes("سائق")
    || role.includes("driver");
  if (config.scope === "management") {
    if (isDriver) return false;
    return perms.has("*")
      || perms.has("admin")
      || perms.has("adminPanel")
      || perms.has("tripApprove")
      || perms.has("tripClose")
      || perms.has("reportSettings")
      || role.includes("مدير")
      || role.includes("مشرف")
      || role.includes("محاسب");
  }
  if (config.scope === "office") {
    if (isDriver) return false;
    return [...perms].some((perm) => OFFICE_SCOPE_PERMISSIONS.has(perm))
      || perms.has("*");
  }
  return true;
}

export async function computeOilStatuses(env) {
  const early = parseEarly((await first(env, "SELECT value FROM settings WHERE key = 'تنبيه_مبكر'"))?.value);
  const latest = await all(
    env,
    `SELECT o.*, tr.plate AS truck_plate, tr.make, tr.model
       FROM oil o LEFT JOIN trucks tr ON tr.id = o.plate
      WHERE o.id IN (SELECT MAX(id) FROM oil GROUP BY plate)
      ORDER BY tr.plate`
  );
  const odometers = await all(env, "SELECT truck_id, MAX(reading) AS reading FROM odometer GROUP BY truck_id");
  const odoMap = new Map(odometers.map((row) => [Number(row.truck_id), Number(row.reading || 0)]));
  const trips = await all(
    env,
    `SELECT truck_id, MAX(date) AS last_trip FROM trips WHERE truck_id IS NOT NULL GROUP BY truck_id`
  );
  const tripMap = new Map(trips.map((row) => [Number(row.truck_id), row.last_trip]));
  const trucks = await all(env, "SELECT * FROM trucks ORDER BY plate");
  const rows = trucks.map((truck) => {
    const row = latest.find((item) => Number(item.plate) === Number(truck.id));
    const current = Math.max(
      Number(row?.odometer_reading || 0),
      odoMap.get(Number(truck.id)) || 0
    );
    const interval = Number(row?.interval || 10000);
    const next = Number(row?.next_reading || (current ? current + interval : 0));
    const remain = next ? next - current : 0;
    const status = oilStatusFor(remain, early, Boolean(row));
    return {
      truck_id: truck.id,
      plate: truck.plate,
      make: truck.make || "",
      model: truck.model || "",
      last_date: row?.date || "",
      last_reading: Number(row?.odometer_reading || 0),
      current_reading: current,
      interval,
      next_reading: next,
      remain,
      status,
      alert_kind: oilAlertKind(status),
      last_trip: tripMap.get(Number(truck.id)) || "",
      oil_id: row?.id || null,
      oil_type: row?.oil_type || "",
      workshop: row?.workshop || "",
      cost: Number(row?.cost || 0),
    };
  });
  return { early, rows };
}
