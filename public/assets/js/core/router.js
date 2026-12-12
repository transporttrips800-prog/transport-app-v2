let routes = [];
let fallback = "/dashboard";
let current = "";
let onChange = null;
let rendering = false;
let pending = false;

export function currentPath() {
  return current;
}

export function navigate(path) {
  const target = path.startsWith("#") ? path : `#${path}`;
  if (location.hash === target) return;
  location.hash = target;
}

function parse() {
  const raw = location.hash.replace(/^#/, "") || fallback;
  const [path, queryString = ""] = raw.split("?");
  return { path: path || fallback, query: new URLSearchParams(queryString) };
}

async function render() {
  if (rendering) {
    pending = true;
    return;
  }
  rendering = true;
  try {
    do {
      pending = false;
      const { path, query } = parse();
      current = path;
      const route = routes.find((r) => r.path === path) || routes.find((r) => r.path === fallback);
      document.querySelectorAll("[data-nav]").forEach((link) => {
        link.classList.toggle("active", link.dataset.nav === path);
      });
      if (route?.title) {
        const title = document.getElementById("page-title");
        const sub = document.getElementById("page-sub");
        if (title) title.textContent = route.title;
        if (sub) sub.textContent = route.subtitle || "";
      }
      if (onChange) await onChange(path);
      if (route?.render) {
        try {
          await route.render({ path, query });
        } catch (error) {
          console.error(error);
          const outlet = document.getElementById("page-outlet");
          if (outlet) {
            outlet.innerHTML = `<div class="alert error">تعذر تحميل الصفحة: ${String(error.message || error)}</div>`;
          }
        }
      }
    } while (pending);
  } finally {
    rendering = false;
  }
}

export function startRouter(config) {
  routes = config.routes || [];
  fallback = config.fallback || "/dashboard";
  onChange = config.onChange || null;
  window.addEventListener("hashchange", render);
  if (!location.hash) location.hash = `#${fallback}`;
  return render();
}

export function refreshRoute() {
  return render();
}
