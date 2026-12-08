import { HttpError } from "./http.js";
import { money, num } from "./db.js";

export function str(value, field, { required = false, max = 500 } = {}) {
  const text = String(value ?? "").trim();
  if (required && !text) throw new HttpError(400, `الحقل «${field}» مطلوب.`, "validation");
  if (text.length > max) throw new HttpError(400, `الحقل «${field}» طويل جدًا.`, "validation");
  return text;
}

export function dateStr(value, field, { required = true } = {}) {
  const text = str(value, field, { required });
  if (!text) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new HttpError(400, `الحقل «${field}» يجب أن يكون تاريخًا بصيغة YYYY-MM-DD.`, "validation");
  }
  return text;
}

export function numberValue(value, field, { required = false, min = 0 } = {}) {
  if (value === "" || value === null || value === undefined) {
    if (required) throw new HttpError(400, `الحقل «${field}» مطلوب.`, "validation");
    return 0;
  }
  const n = num(value);
  if (!Number.isFinite(n)) throw new HttpError(400, `الحقل «${field}» يجب أن يكون رقمًا.`, "validation");
  if (n < min) throw new HttpError(400, `الحقل «${field}» لا يكون أقل من ${min}.`, "validation");
  return money(n);
}

export function integerValue(value, field, { required = false, min = 0 } = {}) {
  if (value === "" || value === null || value === undefined) {
    if (required) throw new HttpError(400, `الحقل «${field}» مطلوب.`, "validation");
    return null;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) {
    throw new HttpError(400, `الحقل «${field}» يجب أن يكون عددًا صحيحًا.`, "validation");
  }
  return n;
}

export function oneOf(value, field, allowed, fallback = "") {
  const text = str(value, field);
  if (!text && fallback) return fallback;
  if (!allowed.includes(text)) {
    throw new HttpError(400, `قيمة «${field}» غير صحيحة.`, "validation");
  }
  return text;
}
