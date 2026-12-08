import { api } from "./api.js";
import { esc } from "./format.js";
import { toast } from "./ui.js";
import { resetState, state } from "./state.js";

export function renderLogin({ onSuccess, message = "" } = {}) {
  const app = document.getElementById("app");
  app.innerHTML = `<div class="login-screen">
    <div class="card login-card">
      <div class="login-brand">
        <div class="brand-mark">ر</div>
        <div>
          <h1>رحلات الشاحنات</h1>
          <p>${document.body.dataset.app === "admin" ? "لوحة التحكم والإدارة" : "بوابة الموظفين"}</p>
        </div>
      </div>
      ${message ? `<div class="alert error login-error">${esc(message)}</div>` : ""}
      <form id="login-form" autocomplete="on">
        <div class="field">
          <label for="login">اسم الدخول</label>
          <input id="login" name="login" type="text" inputmode="text" autocomplete="username" required autofocus>
        </div>
        <div class="field">
          <label for="password">كلمة المرور</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required>
        </div>
        <div id="login-error"></div>
        <button class="btn btn-primary" type="submit" style="width:100%">تسجيل الدخول</button>
      </form>
      <p class="login-note">الدخول مخصص للموظفين المصرح لهم فقط.</p>
    </div>
  </div>`;

  const form = document.getElementById("login-form");
  const errorBox = document.getElementById("login-error");
  const button = form.querySelector("button[type=submit]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBox.innerHTML = "";
    button.disabled = true;
    button.textContent = "جارٍ الدخول...";
    try {
      const data = await api.post("/api/auth/login", {
        login: form.login.value.trim(),
        password: form.password.value,
      });
      state.user = data.user;
      state.permissions = data.permissions || [];
      if (onSuccess) await onSuccess(data);
    } catch (error) {
      errorBox.innerHTML = `<div class="alert error login-error">${esc(error.message)}</div>`;
      button.disabled = false;
      button.textContent = "تسجيل الدخول";
    }
  });
}

export async function logout() {
  try {
    await api.post("/api/auth/logout");
  } catch {
    // ignore network errors; clear local state anyway
  }
  resetState();
  location.href = document.body.dataset.app === "admin" ? "./admin.html" : "./index.html";
}

export function bindLogoutButtons(root = document) {
  root.querySelectorAll("[data-logout]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      await logout();
    });
  });
}

export function requireAdminOrRedirect() {
  if (!state.permissions.includes("*") && !state.permissions.includes("admin") && state.user?.role !== "مدير") {
    toast("هذه الصفحة مخصصة للإدارة.", "error");
    setTimeout(() => {
      location.href = "./index.html";
    }, 700);
    return false;
  }
  return true;
}
