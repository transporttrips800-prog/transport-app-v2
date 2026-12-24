// Search helper shared by trip lists and trip reports.
// "73 74 75 80", "73,74,75,80" and "73، 74، 75" filter by exact trip numbers.
// A single term keeps the existing fuzzy search across trip fields.

function normalizeDigits(value) {
  return String(value ?? "")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

export function parseTripNumberList(query) {
  const raw = normalizeDigits(query).trim();
  if (!raw) return [];
  const parts = raw.split(/[\s,،;]+/u).filter(Boolean);
  if (parts.length < 2 || !parts.every((part) => /^\d+$/.test(part))) return [];
  const numbers = parts
    .map(Number)
    .filter((value) => Number.isSafeInteger(value) && value > 0);
  return [...new Set(numbers)];
}

export function tripSearchFilter(query, alias = "t") {
  const tripNumbers = parseTripNumberList(query);
  if (tripNumbers.length) {
    return {
      sql: `${alias}.trip_no IN (${tripNumbers.map(() => "?").join(",")})`,
      params: tripNumbers,
    };
  }
  const like = `%${query}%`;
  return {
    sql: `(CAST(${alias}.trip_no AS TEXT) LIKE ? OR ${alias}.from_place LIKE ? OR ${alias}.to_place LIKE ?
      OR d.name LIKE ? OR tr.plate LIKE ? OR c.name LIKE ?)`,
    params: [like, like, like, like, like, like],
  };
}
