import { api } from "../../core/api.js";
import { dateTime, esc, number } from "../../core/format.js";
import { formToObject, loadingBlock, toast } from "../../core/ui.js";

let query = "";
let offset = 0;
const LIMIT = 100;

async function loadAudit() {
  const box = document.getElementById("audit-content");
  box.innerHTML = loadingBlock();
  const params = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
  if (query) params.set("q", query);
  const data = await api.get(`/api/admin/audit?${params.toString()}`);
  const items = data.items || [];
  const total = Number(data.total || 0);
  box.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>#</th><th>المستخدم</th><th>النوع</th><th>العملية</th><th>المرجع</th><th>التفاصيل</th><th>الوقت</th></tr></thead>
    <tbody>${items.length ? items.map((a) => `<tr>
      <td class="num">${esc(a.id)}</td><td>${esc(a.user || "—")}</td><td>${esc(a.type || "—")}</td>
      <td><strong>${esc(a.operation || "—")}</strong></td><td class="ltr">${esc(a.ref || "—")}</td>
      <td>${esc(a.details || "—")}</td><td class="ltr">${dateTime(a.created_at)}</td>
    </tr>`).join("") : `<tr><td colspan="7" class="muted">لا توجد نتائج</td></tr>`}</tbody>
  </table></div>
  <div class="toolbar" style="margin-top:10px"><span class="muted">إجمالي: <span class="num">${number(total)}</span></span>
    <div class="pill-row"><button class="btn btn-ghost btn-sm" type="button" id="audit-prev" ${offset <= 0 ? "disabled" : ""}>السابق</button>
    <button class="btn btn-ghost btn-sm" type="button" id="audit-next" ${offset + LIMIT >= total ? "disabled" : ""}>التالي</button></div></div>`;
  box.querySelector("#audit-prev")?.addEventListener("click", async () => {
    offset = Math.max(0, offset - LIMIT);
    await loadAudit();
  });
  box.querySelector("#audit-next")?.addEventListener("click", async () => {
    offset += LIMIT;
    await loadAudit();
  });
}

export async function renderAudit() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = `<div class="page-head"><div><h3>سجل التدقيق</h3><p>كل العمليات الإدارية والمالية المسجلة.</p></div></div>
    <div class="card"><div class="card-body"><form id="audit-filters" class="toolbar"><div class="filters">
      <div class="field grow"><label>بحث</label><input name="q" value="${esc(query)}" placeholder="المستخدم، العملية، التفاصيل..."></div>
      <button class="btn btn-soft" type="submit">بحث</button>
      <button class="btn btn-ghost" type="button" id="audit-clear">مسح</button>
    </div></form></div></div>
    <div id="audit-content"></div>`;
  const form = outlet.querySelector("#audit-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    query = formToObject(form).q || "";
    offset = 0;
    try { await loadAudit(); } catch (error) { toast(error.message, "error"); }
  });
  outlet.querySelector("#audit-clear").addEventListener("click", async () => {
    query = "";
    offset = 0;
    form.reset();
    await loadAudit();
  });
  await loadAudit();
}
