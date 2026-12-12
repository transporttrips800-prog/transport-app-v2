import { api } from "../../core/api.js";
import { badge, date, esc, money, number, today } from "../../core/format.js";
import { openPrint } from "../../core/print.js";
import { actionMenu, rowViewButton } from "../../core/actions.js";
import { hasPerm, loadRefs, state } from "../../core/state.js";
import { emptyState, field, formToObject, loadingBlock, openModal, setBusy, toast } from "../../core/ui.js";
import { openWhatsApp } from "../../core/wa.js";

let filters = { q: "", status: "", from: "", to: "" };

function driverOptions(selected = "") {
  return [
    `<option value="">—</option>`,
    ...(state.refs?.drivers || []).map((d) => {
      const value = String(d.id);
      return `<option value="${value}" ${String(selected) === value ? "selected" : ""}>${esc(d.name)}</option>`;
    }),
  ].join("");
}

function voucherRow(v) {
  return `<tr>
    <td class="num">${esc(v.voucher_no)}</td>
    <td>${date(v.date)}</td>
    <td>${esc(v.driver_name || "—")}</td>
    <td class="num">${number(v.trips_count ?? v.trip_count)}</td>
    <td class="money num">${money(v.total)}</td>
    <td>${badge(v.status)}</td>
    <td>${esc(v.accountant || "—")}</td>
    <td><div class="actions">${rowViewButton(`data-action="view" data-no="${esc(v.voucher_no)}"`, `عرض تفاصيل السند ${v.voucher_no}`)}${actionMenu([
      { label: "عرض السند", action: "view", data: { no: v.voucher_no }, icon: "👁️" },
      hasPerm("voucherPay") && v.status !== "تم الصرف" ? { label: "صرف السند", action: "pay", data: { no: v.voucher_no }, icon: "💵" } : null,
      { label: "طباعة السند", action: "print", data: { no: v.voucher_no }, icon: "🖨️" },
      { label: "إرسال واتساب", action: "wa", data: { no: v.voucher_no }, icon: "💬" },
    ], { label: `إجراءات السند ${v.voucher_no}` })}</div></td>
  </tr>`;
}

async function loadVouchers() {
  const box = document.getElementById("vouchers-table");
  if (!box) return;
  box.innerHTML = loadingBlock();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  params.set("limit", "200");
  const data = await api.get(`/api/vouchers?${params.toString()}`);
  const items = data.items || [];
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>رقم السند</th><th>التاريخ</th><th>السائق</th><th>الرحلات</th><th>الإجمالي</th><th>الحالة</th><th>المحاسب</th><th>إجراءات</th></tr></thead>
    <tbody>${items.length ? items.map(voucherRow).join("") : `<tr><td colspan="8">${emptyState("لا توجد سندات حوافز")}</td></tr>`}</tbody>
  </table></div>
  <p class="muted" style="margin:8px 2px 0">إجمالي النتائج: <span class="num">${number(data.total ?? items.length)}</span></p>`;
}

async function showVoucher(voucherNo) {
  try {
    const data = await api.get(`/api/vouchers/${encodeURIComponent(voucherNo)}`);
    const v = data.voucher;
    openModal({
      title: `سند الحافز ${v.voucher_no}`,
      body: `<div class="detail-grid">
        <div class="item"><span>التاريخ</span><strong>${date(v.date)}</strong></div>
        <div class="item"><span>السائق</span><strong>${esc(v.driver_name || "—")}</strong></div>
        <div class="item"><span>الحالة</span><strong>${badge(v.status)}</strong></div>
        <div class="item"><span>الإجمالي</span><strong class="num">${money(v.total)}</strong></div>
        <div class="item"><span>عدد الرحلات</span><strong class="num">${number(v.trip_count)}</strong></div>
        <div class="item"><span>المحاسب</span><strong>${esc(v.accountant || "—")}</strong></div>
        <div class="item"><span>طالب الصرف</span><strong>${esc(v.requested_by || "—")}</strong></div>
        <div class="item"><span>تاريخ الصرف</span><strong>${date(v.paid_at)}</strong></div>
        <div class="item"><span>صرف بواسطة</span><strong>${esc(v.paid_by || "—")}</strong></div>
        <div class="item"><span>رقم سند الصرف</span><strong class="num">${esc(v.payment_no || "—")}</strong></div>
        <div class="item"><span>ملاحظات</span><strong>${esc(v.notes || "—")}</strong></div>
      </div>
      <div class="section-title" style="margin-top:18px"><h3>رحلات السند</h3></div>
      <div class="table-wrap"><table><thead><tr><th>#</th><th>التاريخ</th><th>المسار</th><th>الشاحنة</th><th>الحافز</th></tr></thead><tbody>
        ${(data.trips || []).map((t) => `<tr><td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td><td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td>${esc(t.truck_plate || "—")}</td><td class="num">${money(t.voucher_incentive)}</td></tr>`).join("") || `<tr><td colspan="5">${emptyState("لا توجد رحلات")}</td></tr>`}
      </tbody></table></div>`,
      footer: `<button class="btn btn-ghost" type="button" data-print>طباعة</button>
        <button class="btn btn-success" type="button" data-wa>واتساب</button>
        <button class="btn btn-ghost" type="button" data-close>إغلاق</button>`,
      onMount: ({ wrap, close }) => {
        wrap.querySelector("[data-close]")?.addEventListener("click", close);
        wrap.querySelector("[data-print]")?.addEventListener("click", () => openPrint("voucher", v.voucher_no));
        wrap.querySelector("[data-wa]")?.addEventListener("click", () => {
          const driverPhone = state.refs?.drivers?.find((driver) => Number(driver.id) === Number(v.driver_id))?.phone || "";
          openWhatsApp({ type: "voucher", ref: v.voucher_no, phone: driverPhone, title: `إرسال واتساب — السند ${v.voucher_no}` });
        });
      },
    });
  } catch (error) {
    toast(error.message, "error");
  }
}

async function openVoucherForm() {
  const { body, wrap, close } = openModal({
    title: "سند حافز جديد",
    body: `<form id="voucher-form">
      <div class="field-row-3">
        ${field("السائق", `<select name="driver_id" required>${driverOptions()}</select>`)}
        ${field("التاريخ", `<input name="date" type="date" required value="${today()}">`)}
        ${field("المحاسب", `<select name="accountant">
          <option value="">—</option>
          ${(state.refs?.accountants || []).map((a) => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join("")}
        </select>`)}
      </div>
      ${field("ملاحظات", `<textarea name="notes" maxlength="1000"></textarea>`)}
      <div class="section-title"><h3>الرحلات المؤهلة</h3><span class="muted">الإجمالي المحدد: <strong class="num" id="voucher-total">0</strong></span></div>
      <div id="voucher-candidates"><div class="alert info">اختر السائق لعرض الرحلات المؤهلة.</div></div>
    </form>`,
    footer: `<button class="btn btn-ghost" type="button" data-close>إلغاء</button>
      <button class="btn btn-primary" type="submit" form="voucher-form" disabled>إنشاء السند</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = body.querySelector("#voucher-form");
  const driverSelect = form.querySelector("[name=driver_id]");
  const candidates = body.querySelector("#voucher-candidates");
  const totalEl = body.querySelector("#voucher-total");
  const submit = wrap.querySelector("button[type=submit]");
  let checks = [];

  const updateTotal = () => {
    const total = checks.filter((c) => c.checked).reduce((sum, c) => sum + Number(c.dataset.amount || 0), 0);
    totalEl.textContent = money(total);
    submit.disabled = !checks.some((c) => c.checked);
  };

  const loadCandidates = async () => {
    checks = [];
    submit.disabled = true;
    totalEl.textContent = money(0);
    const driverId = driverSelect.value;
    if (!driverId) {
      candidates.innerHTML = `<div class="alert info">اختر السائق لعرض الرحلات المؤهلة.</div>`;
      return;
    }
    candidates.innerHTML = loadingBlock("جارٍ تحميل الرحلات...");
    try {
      const data = await api.get(`/api/vouchers/candidates?driver_id=${encodeURIComponent(driverId)}`);
      const items = data.items || [];
      candidates.innerHTML = items.length ? `<div class="table-wrap" style="max-height:360px"><table>
        <thead><tr><th><input id="voucher-select-all" type="checkbox" style="width:auto"></th><th>#</th><th>التاريخ</th><th>المسار</th><th>الحافز</th></tr></thead>
        <tbody>${items.map((t) => `<tr>
          <td><input class="voucher-check" type="checkbox" name="trip_id" value="${t.id}" data-amount="${Number(t.incentive_value || 0)}" style="width:auto"></td>
          <td class="num">${esc(t.trip_no)}</td><td>${date(t.date)}</td>
          <td>${esc(t.from_place)} ← ${esc(t.to_place)}</td><td class="num">${money(t.incentive_value)}</td>
        </tr>`).join("")}</tbody>
      </table></div>` : `<div class="alert warning">لا توجد رحلات مؤهلة لهذا السائق.</div>`;
      checks = [...candidates.querySelectorAll(".voucher-check")];
      checks.forEach((c) => c.addEventListener("change", updateTotal));
      candidates.querySelector("#voucher-select-all")?.addEventListener("change", (event) => {
        checks.forEach((c) => { c.checked = event.target.checked; });
        updateTotal();
      });
      updateTotal();
    } catch (error) {
      candidates.innerHTML = `<div class="alert error">${esc(error.message)}</div>`;
    }
  };
  driverSelect.addEventListener("change", loadCandidates);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = formToObject(form);
    payload.trip_ids = checks.filter((c) => c.checked).map((c) => Number(c.value));
    if (!payload.driver_id || !payload.trip_ids.length) {
      toast("اختر السائق ورحلة واحدة على الأقل.", "warning");
      return;
    }
    setBusy(submit, true, "جارٍ الإنشاء...");
    try {
      const result = await api.post("/api/vouchers", payload);
      toast(`تم إنشاء سند الحافز ${result.voucher.voucher_no}.`, "success");
      close();
      await loadVouchers();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

function openPayVoucher(voucherNo) {
  const body = `<form id="pay-voucher-form">
    <div class="field-row">
      ${field("تاريخ الصرف", `<input name="date" type="date" required value="${today()}">`)}
      ${field("رقم سند الصرف", `<input name="payment_no" maxlength="50" placeholder="اختياري">`)}
    </div>
  </form>`;
  const { wrap, body: modalBody, close } = openModal({
    title: `صرف سند الحافز ${voucherNo}`,
    body,
    footer: `<button class="btn btn-ghost" type="button" data-close>رجوع</button>
      <button class="btn btn-success" type="submit" form="pay-voucher-form">تأكيد الصرف</button>`,
  });
  wrap.querySelector("[data-close]").addEventListener("click", close);
  const form = modalBody.querySelector("#pay-voucher-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = wrap.querySelector("button[type=submit]");
    setBusy(submit, true, "جارٍ الصرف...");
    try {
      await api.post(`/api/vouchers/${encodeURIComponent(voucherNo)}/pay`, formToObject(form));
      toast("تم صرف سند الحافز.", "success");
      close();
      await loadVouchers();
    } catch (error) {
      toast(error.message, "error");
      setBusy(submit, false);
    }
  });
}

export async function renderVouchers() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = loadingBlock();
  await loadRefs();
  outlet.innerHTML = `<div class="page-head">
    <div><h3>سندات الحوافز</h3><p>تجميع حوافز السائقين وصرفها.</p></div>
    <button class="btn btn-primary" type="button" id="add-voucher">+ سند حافز</button>
  </div>
  <div class="card"><div class="card-body">
    <form id="voucher-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(filters.q)}" placeholder="رقم السند، السائق..."></div>
      <div class="field"><label>الحالة</label><select name="status">
        ${["", "بانتظار الصرف", "تم الصرف"].map((v) => `<option value="${esc(v)}" ${filters.status === v ? "selected" : ""}>${v || "الكل"}</option>`).join("")}
      </select></div>
      <div class="field"><label>من تاريخ</label><input name="from" type="date" value="${esc(filters.from)}"></div>
      <div class="field"><label>إلى تاريخ</label><input name="to" type="date" value="${esc(filters.to)}"></div>
      <button class="btn btn-soft" type="submit">تصفية</button>
      <button class="btn btn-ghost" type="button" id="clear-voucher-filters">مسح</button>
    </div></form>
  </div></div>
  <div id="vouchers-table"></div>`;
  outlet.querySelector("#add-voucher").addEventListener("click", openVoucherForm);
  const filterForm = outlet.querySelector("#voucher-filters");
  filterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    filters = { ...filters, ...formToObject(filterForm) };
    await loadVouchers();
  });
  outlet.querySelector("#clear-voucher-filters").addEventListener("click", async () => {
    filters = { q: "", status: "", from: "", to: "" };
    filterForm.reset();
    await loadVouchers();
  });
  outlet.querySelector("#vouchers-table").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    if (button.dataset.action === "view") showVoucher(button.dataset.no);
    if (button.dataset.action === "pay") openPayVoucher(button.dataset.no);
    if (button.dataset.action === "print") openPrint("voucher", button.dataset.no);
    if (button.dataset.action === "wa") openWhatsApp({ type: "voucher", ref: button.dataset.no });
  });
  await loadVouchers();
}
