export function printUrl(type, ref, extra = {}) {
  const params = new URLSearchParams({ type: String(type), ref: String(ref) });
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null && String(value) !== "") params.set(key, String(value));
  }
  return `./print.html?${params.toString()}`;
}

export function openPrint(type, ref, extra = {}) {
  const url = printUrl(type, ref, extra);
  const win = window.open(url, "_blank");
  if (!win) {
    window.location.href = url;
    return url;
  }
  // Show the preview tab directly; printing starts from the preview's print button.
  try { win.focus(); } catch {}
  return url;
}
