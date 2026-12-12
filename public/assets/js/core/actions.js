import { esc } from "./format.js";

let bound = false;

function closeMenus(except = null) {
  document.querySelectorAll(".action-menu.open").forEach((menu) => {
    if (menu === except) return;
    menu.classList.remove("open");
    const list = menu.querySelector(".action-menu-list");
    if (list) {
      list.hidden = true;
      list.style.removeProperty("position");
      list.style.removeProperty("top");
      list.style.removeProperty("left");
      list.style.removeProperty("right");
    }
    const toggle = menu.querySelector("[data-action-menu-toggle]");
    if (toggle) toggle.setAttribute("aria-expanded", "false");
  });
}

function openMenu(menu, toggle, list) {
  closeMenus(menu);
  list.hidden = false;
  menu.classList.add("open");
  toggle.setAttribute("aria-expanded", "true");
  list.style.position = "fixed";
  list.style.right = "auto";
  const rect = toggle.getBoundingClientRect();
  const width = Math.max(180, Math.min(260, list.offsetWidth || 200));
  const height = list.offsetHeight || 200;
  const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width));
  const top = rect.bottom + 6 + height > window.innerHeight - 8
    ? Math.max(8, rect.top - height - 6)
    : rect.bottom + 6;
  list.style.left = `${left}px`;
  list.style.top = `${top}px`;
  list.style.width = `${width}px`;
}

export function bindActionMenus() {
  if (bound) return;
  bound = true;
  document.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-action-menu-toggle]");
    if (toggle) {
      event.preventDefault();
      event.stopPropagation();
      const menu = toggle.closest(".action-menu");
      const list = menu?.querySelector(".action-menu-list");
      if (!menu || !list) return;
      if (menu.classList.contains("open")) closeMenus();
      else openMenu(menu, toggle, list);
      return;
    }
    if (event.target.closest(".action-menu-list [data-menu-close]")) {
      closeMenus();
      return;
    }
    if (!event.target.closest(".action-menu")) closeMenus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenus();
  });
  window.addEventListener("scroll", () => closeMenus(), true);
  window.addEventListener("resize", () => closeMenus());
}

export function rowViewButton(attrs = "", label = "عرض التفاصيل") {
  return `<button class="btn btn-icon btn-ghost row-view" type="button" ${attrs} aria-label="${esc(label)}" title="${esc(label)}"><span aria-hidden="true">👁️</span></button>`;
}

export function actionMenu(items = [], options = {}) {
  const rows = (items || []).filter(Boolean);
  if (!rows.length) return "";
  return `<div class="action-menu ${options.className || ""}">
    <button class="btn btn-icon btn-ghost action-menu-toggle" type="button"
      aria-label="${esc(options.label || "الإجراءات")}" aria-haspopup="menu" aria-expanded="false"
      data-action-menu-toggle title="${esc(options.label || "الإجراءات")}">⋮</button>
    <div class="action-menu-list" role="menu" hidden>
      ${rows.map((item) => {
        const classes = ["action-menu-item", item.danger ? "danger" : "", item.className || ""].filter(Boolean).join(" ");
        const attrs = [
          item.action ? `data-action="${esc(item.action)}"` : "",
          item.id !== undefined && item.id !== null ? `data-id="${esc(item.id)}"` : "",
          item.value !== undefined && item.value !== null ? `data-value="${esc(item.value)}"` : "",
          item.menu ? `data-menu="${esc(item.menu)}"` : "",
          ...Object.entries(item.data || {}).map(([key, value]) => `data-${esc(key)}="${esc(value)}"`),
          item.attrs ? String(item.attrs) : "",
          "data-menu-close",
        ].filter(Boolean).join(" ");
        const icon = item.icon ? `<span class="action-menu-icon">${esc(item.icon)}</span>` : "";
        if (item.href) {
          return `<a class="${classes}" role="menuitem" href="${esc(item.href)}" ${attrs}>${icon}<span>${esc(item.label)}</span></a>`;
        }
        return `<button class="${classes}" role="menuitem" type="button" ${attrs} ${item.disabled ? "disabled" : ""}>${icon}<span>${esc(item.label)}</span></button>`;
      }).join("")}
    </div>
  </div>`;
}
