import { api } from "./api.js";

export const state = {
  user: null,
  permissions: [],
  refs: null,
  settings: {},
};

export function hasPerm(permission) {
  return state.permissions.includes("*") || state.permissions.includes(permission);
}

export function isAdmin() {
  return hasPerm("admin") || String(state.user?.role || "") === "مدير";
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
