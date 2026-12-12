import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, nextId, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";

function parseBool(value) {
  return ["1", "true", "on", "نعم", "yes"].includes(String(value ?? "").toLowerCase()) ? 1 : 0;
}

export default function expensesRoutes(router) {
  router.get("/api/expenses", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(e.category LIKE ? OR e.reference LIKE ? OR e.notes LIKE ? OR d.name LIKE ? OR tr.plate LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("e.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("e.date <= ?");
      params.push(to);
    }
    const scope = url.searchParams.get("scope");
    if (scope) {
      where.push("e.scope = ?");
      params.push(scope);
    }
    const category = url.searchParams.get("category");
    if (category) {
      where.push("e.category = ?");
      params.push(category);
    }
    const truckId = url.searchParams.get("truck_id");
    if (truckId) {
      where.push("e.truck_id = ?");
      params.push(Number(truckId));
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const baseFrom = `FROM expenses e
      LEFT JOIN trips t ON t.id = e.trip_id
      LEFT JOIN drivers d ON d.id = e.driver_id
      LEFT JOIN trucks tr ON tr.id = e.truck_id`;
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 200)));
    const [items, total, summary] = await Promise.all([
      all(
        env,
        `SELECT e.*, t.trip_no, t.from_place, t.to_place,
                d.name AS driver_name, tr.plate AS truck_plate
           ${baseFrom} ${whereSql}
          ORDER BY e.date DESC, e.id DESC LIMIT ?`,
        ...params,
        limit
      ),
      first(env, `SELECT COUNT(*) AS count ${baseFrom} ${whereSql}`, ...params),
      first(
        env,
        `SELECT COALESCE(SUM(e.amount),0) AS total,
                SUM(CASE WHEN e.deduct_from_customer = 1 THEN e.amount ELSE 0 END) AS deducted,
                SUM(CASE WHEN e.affects_incentive = 1 THEN e.amount ELSE 0 END) AS incentive_effect
           ${baseFrom} ${whereSql}`,
        ...params
      ),
    ]);
    const categories = await all(
      env,
      "SELECT DISTINCT category FROM expenses WHERE COALESCE(category,'') != '' ORDER BY category"
    );
    return ok({
      items,
      total: total?.count || 0,
      summary,
      categories: categories.map((row) => row.category),
    });
  });

  router.post("/api/expenses", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "expenseAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const amount = numberValue(body.amount, "المبلغ", { required: true, min: 0 });
    const id = await nextId(env, "expenses");
    await run(
      env,
      `INSERT INTO expenses (id, trip_id, category, payment_method, affects_incentive,
        amount, truck_id, reference, date, deduct_from_customer, driver_id, scope,
        borne_by, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      body.trip_id ? integerValue(body.trip_id, "الرحلة", { min: 1 }) : null,
      str(body.category, "الفئة", { required: true, max: 100 }),
      str(body.payment_method, "طريقة الدفع", { max: 50 }),
      parseBool(body.affects_incentive),
      amount,
      body.truck_id ? integerValue(body.truck_id, "الشاحنة", { min: 1 }) : null,
      str(body.reference, "المرجع", { max: 100 }),
      date,
      parseBool(body.deduct_from_customer),
      body.driver_id ? integerValue(body.driver_id, "السائق", { min: 1 }) : null,
      str(body.scope, "النطاق", { max: 50 }) || "عام",
      str(body.borne_by, "التحمل", { max: 100 }) || "الشركة",
      str(body.notes, "ملاحظات", { max: 1000 }),
      user.name,
      nowIso()
    );
    await audit(env, user, "مصروف", "إضافة مصروف", String(id), `${body.category || ""} — ${amount}`);
    return ok({ item: await first(env, "SELECT * FROM expenses WHERE id = ?", id) }, 201);
  });

  router.patch("/api/expenses/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "expenseUpdate");
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM expenses WHERE id = ?", id);
    if (!current) throw new HttpError(404, "المصروف غير موجود.", "not_found");
    const body = await readJson(request);
    await run(
      env,
      `UPDATE expenses SET trip_id = ?, category = ?, payment_method = ?, affects_incentive = ?,
        amount = ?, truck_id = ?, reference = ?, date = ?, deduct_from_customer = ?,
        driver_id = ?, scope = ?, borne_by = ?, notes = ? WHERE id = ?`,
      body.trip_id !== undefined ? (body.trip_id ? integerValue(body.trip_id, "الرحلة", { min: 1 }) : null) : current.trip_id,
      body.category !== undefined ? str(body.category, "الفئة", { required: true, max: 100 }) : current.category,
      body.payment_method !== undefined ? str(body.payment_method, "طريقة الدفع", { max: 50 }) : current.payment_method,
      body.affects_incentive !== undefined ? parseBool(body.affects_incentive) : current.affects_incentive,
      body.amount !== undefined ? numberValue(body.amount, "المبلغ", { min: 0 }) : current.amount,
      body.truck_id !== undefined ? (body.truck_id ? integerValue(body.truck_id, "الشاحنة", { min: 1 }) : null) : current.truck_id,
      body.reference !== undefined ? str(body.reference, "المرجع", { max: 100 }) : current.reference,
      body.date !== undefined ? dateStr(body.date, "التاريخ") : current.date,
      body.deduct_from_customer !== undefined ? parseBool(body.deduct_from_customer) : current.deduct_from_customer,
      body.driver_id !== undefined ? (body.driver_id ? integerValue(body.driver_id, "السائق", { min: 1 }) : null) : current.driver_id,
      body.scope !== undefined ? str(body.scope, "النطاق", { max: 50 }) : current.scope,
      body.borne_by !== undefined ? str(body.borne_by, "التحمل", { max: 100 }) : current.borne_by,
      body.notes !== undefined ? str(body.notes, "ملاحظات", { max: 1000 }) : current.notes,
      id
    );
    await audit(env, user, "مصروف", "تعديل مصروف", String(id), "");
    return ok({ item: await first(env, "SELECT * FROM expenses WHERE id = ?", id) });
  });

  router.delete("/api/expenses/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "expenseDelete");
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM expenses WHERE id = ?", id);
    if (!current) throw new HttpError(404, "المصروف غير موجود.", "not_found");
    await run(env, "DELETE FROM expenses WHERE id = ?", id);
    await audit(env, user, "مصروف", "حذف مصروف", String(id), `${current.category || ""} — ${current.amount}`);
    return ok({ deleted: true });
  });
}
