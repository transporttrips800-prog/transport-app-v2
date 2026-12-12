import { api } from "../../core/api.js";
import { esc } from "../../core/format.js";
import { actionMenu, rowViewButton } from "../../core/actions.js";
import {
  confirmDialog,
  emptyState,
  field,
  loadingBlock,
  openModal,
  setBusy,
  toast,
} from "../../core/ui.js";

const PERMISSION_GROUPS = [
  {
    title: "الرحلات",
    items: [
      ["tripAdd", "إضافة رحلة"],
      ["tripView", "عرض الرحلات"],
      ["tripEdit", "تعديل رحلة"],
      ["tripDelete", "حذف رحلة"],
      ["tripApprove", "اعتماد / إلغاء اعتماد"],
      ["tripDeliver", "تسليم رحلة"],
      ["tripCancel", "إلغاء رحلة"],
      ["tripUncancel", "تراجع عن الإلغاء"],
      ["tripEditLocked", "تعديل رحلة مقفلة"],
      ["tripClose", "إقفال رحلة"],
      ["tripReopen", "إعادة فتح رحلة"],
      ["tripBulk", "العمليات الجماعية"],
      ["waSend", "إرسال واتساب"],
      ["waEdit", "تعديل رسائل واتساب"],
    ],
  },
  {
    title: "التوريد والاستلام",
    items: [
      ["orderAdd", "إنشاء إذن توريد"],
      ["orderView", "عرض الأذون"],
      ["orderEdit", "تعديل إذن"],
      ["orderEditAccountant", "تعديل محاسب الإذن"],
      ["orderDelete", "إلغاء / حذف إذن"],
      ["receiptAdd", "إضافة سند استلام"],
      ["receiptView", "عرض سندات الاستلام"],
      ["receiptEdit", "تعديل سند استلام"],
      ["receiptDelete", "حذف سند استلام"],
    ],
  },
  {
    title: "الحوافز والبدل",
    items: [
      ["allowAdd", "إنشاء سند بدل"],
      ["allowView", "عرض البدل"],
      ["allowEdit", "تعديل البدل"],
      ["allowDelete", "حذف البدل"],
      ["allowPay", "صرف البدل"],
      ["voucherAdd", "إضافة سند حافز"],
      ["voucherView", "عرض سندات الحوافز"],
      ["voucherEdit", "تعديل سند حافز"],
      ["voucherDelete", "حذف سند حافز"],
      ["voucherPay", "صرف سند حافز"],
      ["incTypeView", "عرض أنواع الحوافز"],
      ["incTypeEdit", "تعديل أنواع الحوافز"],
      ["incentiveReport", "تقرير الحوافز"],
      ["driverAllowView", "بدلي السائق"],
    ],
  },
  {
    title: "العملاء والتقارير",
    items: [
      ["customerView", "عرض العملاء"],
      ["customerEdit", "تعديل العملاء"],
      ["statementView", "كشوف العملاء"],
      ["openingBalance", "تعديل الرصيد الافتتاحي"],
      ["reportView", "عرض التقارير"],
      ["reportSettings", "إعدادات التقارير"],
      ["alertsView", "عرض التنبيهات"],
      ["overdueView", "متابعة المتأخرات"],
      ["print", "الطباعة"],
    ],
  },
  {
    title: "المصروفات والصيانة",
    items: [
      ["expenseView", "عرض المصروفات"],
      ["expenseAdd", "إضافة مصروف"],
      ["expenseUpdate", "تعديل مصروف"],
      ["expenseDelete", "حذف مصروف"],
      ["expenseEdit", "تعديل مصروفات الرحلات"],
      ["oilView", "عرض الصيانة والزيوت"],
      ["oilAdd", "إضافة غيار / عداد"],
      ["oilEdit", "تعديل غيار"],
      ["oilDelete", "حذف غيار"],
    ],
  },
  {
    title: "الإدارة",
    items: [
      ["admin", "صلاحية الإدارة الكاملة"],
      ["docDeleteAny", "حذف أي مستند"],
    ],
  },
];

function permissionsMarkup(selected = []) {
  return PERMISSION_GROUPS.map((group) => `<div class="report-block" style="margin-top:14px">
    <h4>${esc(group.title)}</h4>
    <div class="grid-3">
      ${group.items.map(([key, label]) => `<label class="check-line" style="display:flex;align-items:center;gap:8px;font-size:.84rem">
        <input type="checkbox" name="permission" value="${esc(key)}" ${selected.includes(key) ? "checked" : ""} style="width:auto">
        <span>${esc(label)}</span>
      </label>`).join("")}
    </div>
  </div>`).join("");
}

function openLevelForm(level = null) {
  const selected = String(level?.permissions || "").split(",").map((x) => x.trim()).filter(Boolean);
  const body = `<form id="level-form">
    <div class="field-row">
      ${field("اسم المستوى", `<input name="name" required maxlength="50" value="${esc(level?.name || "")}" ${level ? "" : ""}>`)}
      ${field("الوصف", `<input name="description" maxlength="500" value="${esc(level?.description || "")}">`)}
    </div>
    <div class="alert info">اختر الصلاحيات التي يملكها أصحاب هذا المستوى. صلاحية الإدارة تفتح لوحة التحكم كاملة.</div>
    ${permissionsMarkup(selected)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: level ? `تعديل المستوى ${level.name}` : "مستوى جديد",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="level-form">${level ? "حفظ" : "إنشاء المستوى"}</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#level-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الحفظ...");
    try {
      const data = new FormData(form);
      const payload = {
        name: String(data.get("name") || "").trim(),
        description: String(data.get("description") || "").trim(),
        permissions: data.getAll("permission"),
      };
      if (level) await api.patch(`/api/admin/levels/${encodeURIComponent(level.name)}`, payload);
      else await api.post("/api/admin/levels", payload);
      toast(level ? "تم تحديث المستوى." : "تم إنشاء المستوى.", "success");
      close();
      await loadLevels();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function showLevel(level) {
  const permissions = String(level.permissions || "").split(",").map((x) => x.trim()).filter(Boolean);
  openModal({
    title: `تفاصيل المستوى ${level.name}`,
    body: `<div class="detail-grid">
      <div class="item"><span>المستوى</span><strong>${esc(level.name)}</strong></div>
      <div class="item"><span>الوصف</span><strong>${esc(level.description || "—")}</strong></div>
      <div class="item"><span>عدد المستخدمين</span><strong class="num">${Number(level.users_count || 0)}</strong></div>
      <div class="item"><span>عدد الصلاحيات</span><strong class="num">${permissions.length}</strong></div>
    </div>
    <div class="section-title" style="margin-top:16px"><h3>الصلاحيات</h3></div>
    <div class="pill-row">${permissions.length ? permissions.map((permission) => `<span class="badge info">${esc(permission)}</span>`).join("") : `<span class="muted">لا توجد صلاحيات</span>`}</div>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
    onMount: ({ wrap, close }) => wrap.querySelector("[data-close]")?.addEventListener("click", close),
  });
}

async function loadLevels() {
  const box = document.getElementById("levels-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/levels");
  const levels = data.levels || [];
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>المستوى</th><th>الوصف</th><th>المستخدمون</th><th>عدد الصلاحيات</th><th>إجراءات</th></tr></thead>
    <tbody>${levels.length ? levels.map((level) => {
      const permissions = String(level.permissions || "").split(",").map((x) => x.trim()).filter(Boolean);
      return `<tr>
        <td><strong>${esc(level.name)}</strong></td>
        <td>${esc(level.description || "—")}</td>
        <td class="num">${Number(level.users_count || 0)}</td>
        <td class="num">${permissions.length}</td>
        <td><div class="actions">${rowViewButton(`data-view="${esc(level.name)}"`, `عرض تفاصيل المستوى ${level.name}`)}${actionMenu([
          { label: "تعديل المستوى", action: "edit", attrs: `data-edit="${esc(level.name)}"`, icon: "✏️" },
          { label: "حذف المستوى", action: "delete", attrs: `data-delete="${esc(level.name)}"`, icon: "🗑️", danger: true },
        ], { label: `إجراءات المستوى ${level.name}` })}</div></td>
      </tr>`;
    }).join("") : `<tr><td colspan="5">${emptyState("لا توجد مستويات")}</td></tr>`}</tbody>
  </table></div>`;
}

export async function renderLevels() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  outlet.innerHTML = `<div class="page-head">
    <div><h3>المستويات والصلاحيات</h3><p>أنشئ مستويات وحدد صلاحيات كل مستوى. المستخدمون يرثون الصلاحيات من مستواهم.</p></div>
    <button class="btn btn-primary" type="button" id="add-level">+ مستوى جديد</button>
  </div>
  <div class="alert info">تعديل صلاحيات مستوى يؤثر على جميع المستخدمين المرتبطين به فورًا.</div>
  <div id="levels-table"></div>`;
  const openEdit = async (name) => {
    const data = await api.get("/api/admin/levels");
    const level = (data.levels || []).find((row) => row.name === name);
    if (level) openLevelForm(level);
  };
  outlet.querySelector("#add-level").addEventListener("click", () => openLevelForm());
  outlet.querySelector("#levels-table").addEventListener("click", async (event) => {
    const view = event.target.closest("[data-view]");
    if (view) {
      const data = await api.get("/api/admin/levels");
      const level = (data.levels || []).find((row) => row.name === view.dataset.view);
      if (level) showLevel(level);
      return;
    }
    const edit = event.target.closest("[data-edit]");
    if (edit) {
      await openEdit(edit.dataset.edit);
      return;
    }
    const del = event.target.closest("[data-delete]");
    if (!del) return;
    if (!(await confirmDialog({
      title: "حذف المستوى",
      message: `سيتم حذف المستوى «${del.dataset.delete}». لا يمكن الحذف إذا كان مرتبطًا بمستخدمين.`,
      confirmText: "حذف",
      danger: true,
    }))) return;
    try {
      await api.delete(`/api/admin/levels/${encodeURIComponent(del.dataset.delete)}`);
      toast("تم حذف المستوى.", "success");
      await loadLevels();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  await loadLevels();
}
