import { api } from "./api.js";

export const state = {
  user: null,
  permissions: [],
  refs: null,
  settings: {},
};

// Must stay in sync with PROGRAMMER_ONLY_PERMISSIONS on the Worker.
export const PROGRAMMER_ONLY_PERMISSIONS = new Set([
  "programmerPanel",
  "dbReset",
  "manageProgrammer",
  "viewProgrammerAudit",
]);

export function isProgrammer() {
  return Boolean(state.user?.is_programmer) || (state.permissions || []).includes("*");
}

export function hasPerm(permission) {
  if (!permission) return true;
  const permissions = state.permissions || [];
  if (permissions.includes("*")) return true;
  // Full administration covers every normal permission, never the hidden
  // programmer-only permissions.
  if (PROGRAMMER_ONLY_PERMISSIONS.has(permission)) return false;
  return permissions.includes("admin") || permissions.includes(permission);
}

export function hasAnyPerm(permissions) {
  if (!permissions) return true;
  const list = Array.isArray(permissions) ? permissions : [permissions];
  return list.some((permission) => hasPerm(permission));
}

export function isAdmin() {
  return hasPerm("admin");
}

export function canAccessAdmin() {
  return hasPerm("admin") || hasPerm("adminPanel");
}

export function resetState() {
  state.user = null;
  state.permissions = [];
  state.refs = null;
  state.settings = {};
}

export async function loadRefs(force = false) {
  if (state.refs && !force) return state.refs;
  const data = await api.get("/api/refs");
  state.refs = {
    drivers: data.drivers || [],
    trucks: data.trucks || [],
    customers: data.customers || [],
    roots: data.roots || [],
    accountants: data.accountants || [],
    inc_types: data.inc_types || [],
  };
  state.settings = data.settings || {};
  return state.refs;
}

export function driverName(id) {
  return state.refs?.drivers?.find((d) => Number(d.id) === Number(id))?.name || "—";
}

export function truckPlate(id) {
  return state.refs?.trucks?.find((t) => Number(t.id) === Number(id))?.plate || "—";
}

export function customerName(id) {
  return state.refs?.customers?.find((c) => Number(c.id) === Number(id))?.name || "—";
}
