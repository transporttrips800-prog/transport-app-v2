import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { loadRefs, state } from "../../core/state.js";
import { emptyState, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

let levels = [];

function roleOptions(selected = "") {
  const names = (levels.length ? levels.map((l) => l.name) : ["مدير", "محاسب", "مشرف", "سائق"]);
  return names.map((name) => `<option value="${esc(name)}" ${selected === name ? "selected" : ""}>${esc(name)}</option>`).join("");
}

function driverOptions(selected = "") {
  return [`<option value="">—</option>`, ...(state.refs?.drivers || []).map((d) => `<option value="${d.id}" ${Number(selected) === Number(d.id) ? "selected" : ""}>${esc(d.name)}</option>`)].join("");
}

function userRow(user) {
  return `<tr>
    <td class="num">${esc(user.id)}</td>
    <td><strong>${esc(user.name)}</strong><br><small class="muted ltr">${esc(user.login)}</small></td>
    <td>${esc(user.role || "—")}</td>
    <td>${esc(state.refs?.drivers?.find((d) => Number(d.id) === Number(user.driver_id))?.name || "—")}</td>
    <td><span class="badge ${user.status === "نشط" ? "success" : "danger"}">${esc(user.status || "—")}</span></td>
    <td class="ltr">${esc(user.email || "—")}</td>
    <td><button class="btn btn-soft btn-sm" type="button" data-edit="${user.id}">تعديل</button></td>
  </tr>`;
}

async function loadUsers() {
  const box = document.getElementById("users-table");
  box.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/users");
  const users = data.users || [];
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>#</th><th>المستخدم</th><th>المستوى</th><th>السائق</th><th>الحالة</th><th>البريد</th><th>إجراء</th></tr></thead>
    <tbody>${users.length ? users.map(userRow).join("") : `<tr><td colspan="7">${emptyState("لا يوجد مستخدمون")}</td></tr>`}</tbody>
  </table></div>`;
}

function openUserForm(user = null) {
  const isEdit = Boolean(user);
  const body = `<form id="user-form">
    <div class="field-row">
      ${field("اسم الدخول", `<input name="login" required maxlength="100" value="${esc(user?.login || "")}" ${isEdit ? "disabled" : ""}>`, isEdit ? "لا يمكن تغيير اسم الدخول بعد الإنشاء." : "")}
      ${field("الاسم", `<input name="name" required maxlength="100" value="${esc(user?.name || "")}">`)}
    </div>
    <div class="field-row-3">
      ${field("المستوى", `<select name="role" required>${roleOptions(user?.role || "محاسب")}</select>`)}
      ${field("السائق المرتبط", `<select name="driver_id">${driverOptions(user?.driver_id)}</select>`)}
      ${field("الحالة", `<select name="status">${["نشط", "موقوف"].map((v) => `<option value="${v}" ${user?.status === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
    </div>
    <div class="field-row">
      ${field("البريد", `<input name="email" type="email" maxlength="200" value="${esc(user?.email || "")}">`)}
      ${field("الجوال", `<input name="phone" maxlength="50" value="${esc(user?.phone || "")}">`)}
    </div>
    <div class="field-row">
      ${field(isEdit ? "كلمة مرور جديدة (اختياري)" : "كلمة المرور", `<input name="password" type="password" minlength="8" ${isEdit ? "" : "required"} autocomplete="new-password">`)}
      ${field("النسبة الافتراضية", `<input name="default_rate" type="number" min="0" step="0.01" value="${esc(user?.default_rate ?? 0)}">`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000">${esc(user?.notes || "")}</textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: isEdit ? `تعديل المستخدم ${user.name}` : "مستخدم جديد",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="user-form">${isEdit ? "حفظ" : "إنشاء المستخدم"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#user-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const payload = formToObject(form);
      if (!payload.password) delete payload.password;
      if (isEdit) await api.patch(`/api/admin/users/${user.id}`, payload);
      else await api.post("/api/admin/users", payload);
      toast(isEdit ? "تم تحديث المستخدم." : "تم إنشاء المستخدم.", "success");
      close();
      await loadUsers();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

export async function renderUsers() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  const data = await api.get("/api/admin/levels");
  levels = data.levels || [];
  outlet.innerHTML = `<div class="page-head"><div><h3>المستخدمون</h3><p>إدارة الحسابات والمستويات والصلاحيات.</p></div>
    <button class="btn btn-primary" type="button" id="add-user">+ مستخدم</button></div>
    <div id="users-table"></div>`;
  outlet.querySelector("#add-user").addEventListener("click", () => openUserForm());
  outlet.querySelector("#users-table").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-edit]");
    if (!button) return;
    const data = await api.get("/api/admin/users");
    const user = (data.users || []).find((u) => Number(u.id) === Number(button.dataset.edit));
    if (user) openUserForm(user);
  });
  await loadUsers();
}
