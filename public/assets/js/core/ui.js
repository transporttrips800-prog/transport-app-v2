import { esc } from "./format.js";

export function toast(message, type = "info", timeout = 3400) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.textContent = message;
  root.appendChild(node);
  setTimeout(() => {
    node.style.opacity = "0";
    node.style.transform = "translateY(6px)";
    setTimeout(() => node.remove(), 180);
  }, timeout);
}

export function field(label, inputHtml, hint = "") {
  return `<div class="field">
    <label>${esc(label)}</label>
    ${inputHtml}
    ${hint ? `<small>${esc(hint)}</small>` : ""}
  </div>`;
}

export function emptyState(title, text = "") {
  return `<div class="empty"><strong>${esc(title)}</strong>${text ? esc(text) : ""}</div>`;
}

export function spinner() {
  return `<span class="spinner" aria-label="جارٍ التحميل"></span>`;
}

export function loadingBlock(text = "جارٍ التحميل...") {
  return `<div class="empty"><span class="spinner" style="display:inline-block;vertical-align:middle;margin-inline-end:8px"></span>${esc(text)}</div>`;
}

export function openModal({ title, body = "", footer = "", small = false, onMount = null }) {
  const root = document.getElementById("modal-root");
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop";
  wrap.innerHTML = `<div class="modal ${small ? "small" : ""}" role="dialog" aria-modal="true">
    <div class="modal-head">
      <h3 class="card-title">${esc(title || "")}</h3>
      <button class="close" type="button" aria-label="إغلاق">×</button>
    </div>
    <div class="modal-body"></div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
  </div>`;
  const modalBody = wrap.querySelector(".modal-body");
  if (typeof body === "string") modalBody.innerHTML = body;
  else if (body instanceof Node) modalBody.appendChild(body);
  root.appendChild(wrap);

  const close = () => {
    wrap.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  document.addEventListener("keydown", onKey);
  wrap.addEventListener("click", (event) => {
    if (event.target === wrap) close();
  });
  wrap.querySelector(".close").addEventListener("click", close);
  if (onMount) onMount({ wrap, body: modalBody, close });
  return { wrap, body: modalBody, close };
}

export function confirmDialog({ title = "تأكيد", message = "", confirmText = "تأكيد", cancelText = "إلغاء", danger = false }) {
  return new Promise((resolve) => {
    const { body, close } = openModal({
      title,
      small: true,
      body: `<p style="margin:0;color:var(--muted)">${esc(message)}</p>`,
      footer: `<button class="btn btn-ghost" type="button" data-cancel>${esc(cancelText)}</button>
               <button class="btn ${danger ? "btn-danger" : "btn-primary"}" type="button" data-confirm>${esc(confirmText)}</button>`,
    });
    body.closest(".modal").querySelector("[data-cancel]").addEventListener("click", () => {
      close();
      resolve(false);
    });
    body.closest(".modal").querySelector("[data-confirm]").addEventListener("click", () => {
      close();
      resolve(true);
    });
  });
}

export function formToObject(form) {
  const out = {};
  for (const [key, value] of new FormData(form).entries()) {
    out[key] = typeof value === "string" ? value.trim() : value;
  }
  return out;
}

export function debounce(fn, wait = 300) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function setBusy(button, busy, label = "جارٍ التنفيذ...") {
  if (!button) return;
  if (busy) {
    button.dataset.original = button.textContent;
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.original) button.textContent = button.dataset.original;
  }
}
