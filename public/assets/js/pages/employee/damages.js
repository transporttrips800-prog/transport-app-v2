import { api } from "../../core/api.js";
import { badge, date, esc, money, number, statusClass, today } from "../../core/format.js";
import { ListPage } from "../../core/list-page.js?v=20261227a";
import { openPrint } from "../../core/print.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { initTripPicker, tripPickerHtml } from "../../core/trip-picker.js?v=20261227a";
import { field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";

const STATUSES = ["بانتظار الاعتماد", "معتمد", "مغلق"];
let damagesPage = null;

function driverOptions(selected = "") {
  return [`<option value="">اختر السائق</option>`, ...(state.refs?.drivers || []).map((driver) => {
    const value = String(driver.id);
    return `<option value="${value}" ${selected === value ? "selected" : ""}>${esc(driver.name)}</option>`;
  })].join("");
}

function driverFilterOptions(selected = "") {
  return [`<option value="">كل السائقين</option>`, ...(state.refs?.drivers || []).map((driver) => {
    const value = String(driver.id);
    return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(driver.name)}</option>`;
  })].join("");
}

function customerOptions(selected = "") {
  return [`<option value="">—</option>`, ...(state.refs?.customers || []).map((customer) => {
    const value = String(customer.id);
    return `<option value="${value}" ${selected === value ? "selected" : ""}>${esc(customer.name)}</option>`;
  })].join("");
}

const columns = [
  { key: "claim_no", label: "المطالبة", always: true, width: "128px" },
  { key: "date", label: "التاريخ", className: "hide-sm", width: "96px" },
  { key: "driver_name", label: "السائق", className: "hide-md", width: "125px" },
  { key: "description", label: "الوصف", className: "hide-sm" },
  { key: "total_amount", label: "الإجمالي", always: true, className: "amount-cell", width: "108px" },
  { key: "company_share", label: "حصة الشركة", className: "hide-lg num", width: "96px" },
  { key: "driver_share", label: "حصة السائق", className: "hide-md num", width: "96px" },
  { key: "paid_amount", label: "المسدد", className: "hide-lg num", width: "90px" },
  { key: "remaining_amount", label: "المتبقي", className: "hide-sm amount-cell", width: "108px" },
  { key: "installments", label: "الأقساط", className: "hide-md num", width: "78px" },
  { key: "status", label: "الحالة", always: true, className: "status-col", width: "124px" },
  { key: "actions", label: "", always: true, className: "actions-cell" },
  { key: "expand", label: "", always: true, className: "expand-cell" },
];

function damageCell(item, column) {
  switch (column.key) {
    case "claim_no":
      return `<div class="trip-no">${esc(item.claim_no)}
        ${item.trip_no ? `<small>رحلة #${esc(item.trip_no)}</small>` : ""}
        <small class="mobile-only">${date(item.date)}</small>
        <small class="mobile-only">${esc(item.driver_name || "—")}</small>
        <span class="mobile-only status-dot ${statusClass(item.status)}" title="${esc(item.status)}"></span>
      </div>`;
    case "date":
      return date(item.date);
    case "driver_name":
      return esc(item.driver_name || "—");
    case "description":
      return `<strong>${esc(item.description || "—")}</strong>`;
    case "total_amount":
      return money(item.total_amount);
    case "company_share":
      return money(item.company_share);
    case "driver_share":
      return money(item.driver_share);
    case "paid_amount":
      return money(item.paid_amount);
    case "remaining_amount":
      return `<span class="${Number(item.remaining_amount || 0) > 0 ? "danger-text" : ""}">${money(item.remaining_amount)}</span>`;
    case "installments":
      return `<span class="muted">${number(item.installments)} أقساط</span>`;
    case "status":
      return `${badge(item.status)}<br><small class="muted">${number(item.installments)} أقساط</small>`;
    default:
      return "";
  }
}

function damageActions(item) {
  return [
    { label: "عرض التفاصيل", action: "view", icon: "👁️" },
    hasPerm("damageApprove") && item.status !== "معتمد"
      ? { label: "اعتماد التلفية", action: "approve", icon: "✅" }
      : null,
    hasPerm("damageAdjust") && item.status === "معتمد"
      ? { label: "إدارة الأقساط", action: "adjust", icon: "🧾" }
      : null,
  ].filter(Boolean);
}

async function damageDetail(item) {
  const data = await api.get(`/api/damages/${item.id}`);
  const claim = data.claim || item;
  const installments = data.installments || [];
  const rows = installments.length
    ? installments.map((row) => `<tr>
        <td class="num">${number(row.seq)}</td>
        <td class="num">${money(row.amount)}</td>
        <td>${esc(row.status)}</td>
        <td class="num">${esc(row.voucher_no || "—")}</td>
        <td>${esc(row.notes || "—")}</td>
      </tr>`).join("")
    : `<tr><td colspan="5" class="muted">لا توجد أقساط.</td></tr>`;
  return `<div class="trip-detail-head">
    <div><span class="detail-kicker">تلفية</span><h4>${esc(claim.claim_no)} — ${esc(claim.driver_name || "—")}</h4></div>
    <div class="trip-detail-actions">
      ${hasPerm("damageApprove") && claim.status !== "معتمد" ? `<button class="btn btn-success" type="button" data-action="approve" data-id="${esc(claim.id)}">اعتماد التلفية</button>` : ""}
      ${hasPerm("damageAdjust") && claim.status === "معتمد" ? `<button class="btn btn-ghost" type="button" data-action="adjust" data-id="${esc(claim.id)}">إدارة الأقساط</button>` : ""}
    </div>
  </div>
  <div class="detail-kv-grid">
    <div class="detail-kv"><span>المطالبة</span><strong>${esc(claim.claim_no || "—")}</strong></div>
    <div class="detail-kv"><span>التاريخ</span><strong>${date(claim.date)}</strong></div>
    <div class="detail-kv"><span>الحالة</span><strong>${badge(claim.status)}</strong></div>
    <div class="detail-kv"><span>السائق</span><strong>${esc(claim.driver_name || "—")}</strong></div>
    <div class="detail-kv"><span>العميل</span><strong>${esc(claim.customer_name || "—")}</strong></div>
    <div class="detail-kv"><span>الرحلة</span><strong>${claim.trip_no ? `#${esc(claim.trip_no)}` : "—"}</strong></div>
    <div class="detail-kv"><span>الإجمالي</span><strong class="num">${money(claim.total_amount)}</strong></div>
    <div class="detail-kv"><span>حصة الشركة</span><strong class="num">${money(claim.company_share)}</strong></div>
    <div class="detail-kv"><span>حصة السائق</span><strong class="num">${money(claim.driver_share)}</strong></div>
    <div class="detail-kv"><span>المسدد</span><strong class="num">${money(claim.paid_amount)}</strong></div>
    <div class="detail-kv"><span>المتبقي</span><strong class="num">${money(claim.remaining_amount)}</strong></div>
    <div class="detail-kv"><span>التحمل</span><strong>${esc(claim.borne_by || "—")}</strong></div>
    <div class="detail-kv"><span>الوصف</span><strong>${esc(claim.description || "—")}</strong></div>
    <div class="detail-kv"><span>ملاحظات</span><strong>${esc(claim.notes || "—")}</strong></div>
  </div>
  <div class="detail-block">
    <h5>الأقساط</h5>
    <table class="detail-table">
      <thead><tr><th>#</th><th>المبلغ</th><th>الحالة</th><th>السند</th><th>ملاحظات</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function openCreate() {
  const body = `<form id="damage-form">
    <div class="field-row-3">
      ${field("التاريخ", `<input name="date" type="date" required max="${today()}" value="${today()}">`)}
      ${field("السائق", `<select name="driver_id" required>${driverOptions()}</select>`)}
      ${field("العميل", `<select name="customer_id">${customerOptions()}</select>`)}
    </div>
    <div class="field-row">
      ${field("الرحلة (اختياري)", tripPickerHtml({ name: "trip_id", placeholder: "ابحث عن الرحلة برقمها أو مسارها أو السائق..." }))}
      ${field("إجمالي التلفية", `<input name="total_amount" type="number" min="0" step="0.01" required>`)}
    </div>
    ${field("وصف التلفية", `<textarea name="description" required maxlength="1000" placeholder="وصف التلف أو الخسارة"></textarea>`)}
    <div class="field-row">
      ${field("عدد الأقساط", `<input name="installments_count" type="number" min="1" max="60" value="1">`)}
      ${field("التحمل المبدئي", `<select name="borne_by"><option value="الشركة">الشركة</option><option value="السائق">السائق</option><option value="مشترك">مشترك</option></select>`)}
    </div>
    ${field("ملاحظات", `<textarea name="notes" maxlength="1000"></textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "تسجيل تلفية جديدة",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="damage-form">تسجيل</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  initTripPicker(modalBody.querySelector("[data-trip-picker]"));
  const formEl = modalBody.querySelector("#damage-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ التسجيل...");
    try {
      await api.post("/api/damages", formToObject(formEl));
      toast("تم تسجيل التلفية بانتظار الاعتماد.", "success");
      close();
      await damagesPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

async function openApprove(item) {
  if (!item) return;
  const total = Number(item.total_amount || 0);
  let companyDefault = Number(item.company_share || 0);
  let driverDefault = Number(item.driver_share || 0);
  if (companyDefault === 0 && driverDefault === 0) {
    if (item.borne_by === "الشركة") {
      companyDefault = total;
    } else if (item.borne_by === "مشترك") {
      companyDefault = Math.round((total / 2) * 100) / 100;
      driverDefault = Math.round((total - companyDefault) * 100) / 100;
    } else {
      driverDefault = total;
    }
  }
  const body = `<form id="damage-approve-form">
    <div class="alert info">${esc(item.claim_no)} — ${esc(item.description || "")}<br>الإجمالي: ${money(item.total_amount)}</div>
    <div class="field-row-3">
      ${field("حصة الشركة", `<input name="company_share" type="number" min="0" step="0.01" value="${esc(companyDefault)}">`)}
      ${field("حصة السائق", `<input name="driver_share" type="number" min="0" step="0.01" value="${esc(driverDefault)}">`)}
      ${field("عدد الأقساط", `<input name="installments_count" type="number" min="1" max="60" value="${esc(item.installments_count || 1)}">`)}
    </div>
    ${field("التحمل", `<select name="borne_by"><option value="الشركة" ${item.borne_by === "الشركة" ? "selected" : ""}>الشركة</option><option value="السائق" ${item.borne_by === "السائق" ? "selected" : ""}>السائق</option><option value="مشترك" ${item.borne_by === "مشترك" ? "selected" : ""}>مشترك</option></select>`)}
    ${field("ملاحظات الاعتماد", `<textarea name="notes" maxlength="500"></textarea>`)}
    <p class="hint">حصة الشركة تُسجل كمصروف داخلي. حصة السائق تُقسط وتُخصم تلقائيًا من الحوافز القادمة.</p>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "اعتماد التلفية وتحديد الحصص",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-success" type="submit" form="damage-approve-form">اعتماد</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#damage-approve-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = wrap.querySelector("button[type=submit]");
    setBusy(save, true, "جارٍ الاعتماد...");
    try {
      await api.post(`/api/damages/${item.id}/approve`, formToObject(formEl));
      toast("تم اعتماد التلفية وإنشاء الأقساط.", "success");
      close();
      await damagesPage?.reload();
    } catch (error) {
      toast(error.message, "error");
      setBusy(save, false);
    }
  });
}

async function openAdjust(id) {
  let data;
  try {
    data = await api.get(`/api/damages/${id}`);
  } catch (error) {
    toast(error.message, "error");
    return;
  }
  const installments = data.installments || [];
  const rows = installments.map((item) => `<tr>
    <td class="num">${number(item.seq)}</td>
    <td class="num">${money(item.amount)}</td>
    <td>${esc(item.status)}</td>
    <td class="num">${esc(item.voucher_no || "—")}</td>
    <td><div class="pill-row">
      ${item.status === "مستحق" ? `<button class="btn btn-ghost btn-sm" type="button" data-adjust-action="stop" data-installment="${item.id}">إيقاف</button>` : ""}
      ${item.status === "موقوف" ? `<button class="btn btn-ghost btn-sm" type="button" data-adjust-action="resume" data-installment="${item.id}">استئناف</button>` : ""}
      ${item.status !== "مخصوم" ? `<button class="btn btn-soft btn-sm" type="button" data-adjust-action="amount" data-installment="${item.id}">تعديل</button>` : ""}
    </div></td>
  </tr>`).join("");
  const body = `<div class="table-wrap"><table><thead><tr><th>#</th><th>المبلغ</th><th>الحالة</th><th>السند</th><th>إجراء</th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="muted">لا توجد أقساط.</td></tr>`}</tbody></table></div>
    <p class="hint">يمكن إيقاف قسط أو استئنافه أو تعديل مبلغه. الأقساط المخصومة لا يمكن تعديلها.</p>`;
  const { wrap, body: modalBody, close } = openModal({
    title: "إدارة أقساط التلفية",
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  modalBody.querySelectorAll("[data-adjust-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.adjustAction;
      const installmentId = Number(button.dataset.installment);
      if (action === "amount") {
        const row = installments.find((item) => Number(item.id) === installmentId);
        openInstallmentAmountDialog(row, async (amount, notes) => {
          try {
            await api.post(`/api/damages/${id}/adjust`, {
              action,
              installment_id: installmentId,
              amount,
              notes,
            });
            toast("تم تحديث القسط.", "success");
            close();
            await damagesPage?.reload();
          } catch (error) {
            toast(error.message, "error");
          }
        });
        return;
      }
      try {
        await api.post(`/api/damages/${id}/adjust`, {
          action,
          installment_id: installmentId,
        });
        toast("تم تحديث القسط.", "success");
        close();
        await damagesPage?.reload();
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
}

function openInstallmentAmountDialog(row, onSave) {
  const body = `<form id="installment-amount-form">
    ${field("المبلغ الجديد", `<input name="amount" type="number" min="0" step="0.01" required value="${esc(row?.amount ?? 0)}">`)}
    ${field("ملاحظات", `<textarea name="notes" maxlength="500"></textarea>`)}
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `تعديل القسط #${row?.seq || ""}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="installment-amount-form">حفظ</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const formEl = modalBody.querySelector("#installment-amount-form");
  formEl.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = formToObject(formEl);
    const amount = Number(values.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      toast("أدخل مبلغًا صحيحًا.", "warning");
      return;
    }
    close();
    await onSave(amount, values.notes || "");
  });
}

export async function renderDamages() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs().catch(() => null);
  damagesPage = new ListPage({
    root: outlet,
    id: "damages",
    storageKey: "transport-damages",
    sortable: true,
    title: "التلفيات وحصص السائق",
    subtitle: "تسجيل التلفيات، اعتماد حصة الشركة والسائق، وتقسيط خصم السائق من الحوافز.",
    addButton: hasPerm("damageAdd") ? `<button class="btn btn-primary" type="button" data-list-add>+ تسجيل تلفية</button>` : "",
    toolbarExtra: `<button class="btn btn-ghost" type="button" data-print-list>طباعة القائمة</button>`,
    searchPlaceholder: "رقم المطالبة، الوصف، السائق، الرحلة...",
    filters: { q: "", status: "", driver_id: "", from: "", to: "" },
    filterTitle: "تصفية التلفيات",
    filterLabels: { q: "بحث", driver_id: "السائق", from: "من تاريخ", to: "إلى تاريخ", status: "الحالة" },
    filterDisplay: (key, value) => key === "driver_id"
      ? (state.refs?.drivers?.find((driver) => String(driver.id) === String(value))?.name || value)
      : value,
    filterBody: (page) => `<details class="filter-group" open>
      <summary>السائق <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("السائق", `<select name="driver_id">${driverFilterOptions(page.filters.driver_id)}</select>`)}</div>
      </div>
    </details>
    <details class="filter-group" open>
      <summary>الفترة الزمنية <span class="muted">⌄</span></summary>
      <div class="filter-group-body">
        <div class="filter-field">${field("من تاريخ", `<input name="from" type="date" value="${esc(page.filters.from)}">`)}</div>
        <div class="filter-field">${field("إلى تاريخ", `<input name="to" type="date" value="${esc(page.filters.to)}">`)}</div>
      </div>
    </details>`,
    statusTabs: [{ value: "", label: "الكل" }, ...STATUSES.map((status) => ({ value: status, label: status }))],
    summaryHtml: (summary, page) => `<span class="status-chip">المطالبات <b>${number(page.total)}</b></span>
      <span class="status-chip">إجمالي التلفيات <b>${money(summary?.total_amount || 0)}</b></span>
      <span class="status-chip">حصة الشركة <b>${money(summary?.company_share || 0)}</b></span>
      <span class="status-chip">حصة السائق <b>${money(summary?.driver_share || 0)}</b></span>
      <span class="status-chip">المتبقي <b>${money(summary?.remaining_amount || 0)}</b></span>`,
    columns,
    rowId: (item) => item.id,
    cell: damageCell,
    actions: damageActions,
    actionLabel: (item) => `إجراءات المطالبة ${item.claim_no}`,
    detail: damageDetail,
    totalSuffix: "مطالبة",
    empty: {
      icon: "🧯",
      title: "لا توجد تلفيات مطابقة",
      text: "سجّل تلفية جديدة أو غيّر الفلاتر.",
    },
    fetch: async (page, params) => {
      const data = await api.get(`/api/damages?${params.toString()}`);
      return {
        items: data.items || [],
        total: Number(data.total ?? 0),
        counts: data.counts || {},
        summary: data.summary || {},
      };
    },
    onAction: async (action, item, page) => {
      if (action === "view") {
        const row = [...page.root.querySelectorAll("tr.trip-main-row")].find((entry) => entry.dataset.rowId === String(page.rowId(item)));
        if (row) await page.toggleDetail(row, item);
        return;
      }
      if (action === "approve") {
        await openApprove(item);
        return;
      }
      if (action === "adjust") openAdjust(Number(item.id));
    },
    onMount: (page) => {
      page.root.querySelector("[data-list-add]")?.addEventListener("click", openCreate);
      page.root.querySelector("[data-print-list]")?.addEventListener("click", () => openPrint("damages", "", page.filters));
    },
  });
  await damagesPage.mount();
}
