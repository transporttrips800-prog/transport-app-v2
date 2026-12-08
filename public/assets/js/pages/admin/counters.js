import { api } from "../../core/api.js";
import { esc, number } from "../../core/format.js";
import { confirmDialog, emptyState, loadingBlock, setBusy, toast } from "../../core/ui.js";

const typeName = { 1: "إذن توريد", 2: "سند استلام", 3: "سند حافز", 4: "سند صرف" };

async function loadCounters() {
  const box = document.getElementById("counters-content");
  box.innerHTML = loadingBlock();
  const data = await api.get("/api/admin/counters");
  const actualRows = Object.entries(data.actual || {}).flatMap(([kind, rows]) =>
    (rows || []).map((r) => ({ kind, ...r }))
  );
  box.innerHTML = `<div class="grid-2">
    <div class="card"><div class="card-head"><h3 class="card-title">العدادات المحفوظة</h3></div>
      <div class="table-wrap" style="border:0;border-radius:0"><table>
        <thead><tr><th>المفتاح</th><th>النوع</th><th>الفترة</th><th>آخر تسلسل</th></tr></thead>
        <tbody>${(data.counters || []).map((c) => `<tr><td class="ltr num">${esc(c.key)}</td><td>${esc(typeName[c.type] || c.type)}</td><td class="num">${esc(c.period)}</td><td class="num">${number(c.last_seq)}</td></tr>`).join("") || `<tr><td colspan="4">${emptyState("لا توجد عدادات")}</td></tr>`}</tbody>
      </table></div>
    </div>
    <div class="card"><div class="card-head"><h3 class="card-title">أعلى تسلسل فعلي في البيانات</h3></div>
      <div class="table-wrap" style="border:0;border-radius:0"><table>
        <thead><tr><th>المفتاح</th><th>المصدر</th><th>آخر تسلسل</th></tr></thead>
        <tbody>${actualRows.map((r) => `<tr><td class="ltr num">${esc(r.period)}</td><td>${esc(r.kind)}</td><td class="num">${number(r.max_seq)}</td></tr>`).join("") || `<tr><td colspan="3">${emptyState("لا توجد بيانات")}</td></tr>`}</tbody>
      </table></div>
    </div>
  </div>`;
}

export async function renderCounters() {
  const outlet = document.getElementById("page-outlet");
  outlet.innerHTML = `<div class="page-head"><div><h3>العدادات</h3><p>أرقام الأذون والسندات ونقاط الاستمرار.</p></div>
    <button class="btn btn-primary" type="button" id="rebuild-counters">إعادة بناء العدادات</button></div>
    <div id="counters-content"></div>`;
  outlet.querySelector("#rebuild-counters").addEventListener("click", async () => {
    if (!(await confirmDialog({ title: "إعادة بناء العدادات", message: "سيتم احتساب العدادات من أعلى رقم فعلي في كل جدول. لن يتم حذف أي بيانات.", confirmText: "إعادة البناء" }))) return;
    try {
      await api.post("/api/admin/counters/rebuild", {});
      toast("تم إعادة بناء العدادات.", "success");
      await loadCounters();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  await loadCounters();
}
