// Shared sort direction helper for list endpoints.
// Only "asc" and "desc" are accepted; anything else falls back safely.
// Column expressions passed to orderBy() are always trusted code constants,
// never user input, so the sort parameter can never reach SQL directly.

export function sortDirection(value, fallback = "desc") {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "asc" || raw === "desc") return raw;
  return String(fallback ?? "desc").trim().toLowerCase() === "asc" ? "asc" : "desc";
}

export function orderBy(sort, columns, fallback = "desc") {
  const dir = sortDirection(sort, fallback).toUpperCase();
  return columns.map((column) => `${column} ${dir}`).join(", ");
}
