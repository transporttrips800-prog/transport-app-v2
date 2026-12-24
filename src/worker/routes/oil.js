import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, nextId, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";
import { orderBy } from "../lib/sort.js";
import { computeOilStatuses } from "../lib/oil.js";

export default function oilRoutes(router) {
  router.get("/api/oil/status", async ({ request, env }) => {
    await requireUser(env, request);
    const data = await computeOilStatuses(env);
    return ok({ items: data.rows, early: data.early });
  });

  router.get("/api/oil", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(tr.plate LIKE ? OR o.oil_type LIKE ? OR o.workshop LIKE ? OR o.driver LIKE ? OR o.notes LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }
    const truckId = url.searchParams.get("truck_id");
    if (truckId) {
      where.push("o.plate = ?");
      params.push(Number(truckId));
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("o.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("o.date <= ?");
      params.push(to);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 200)));
    const sortOrder = orderBy(url.searchParams.get("sort"), ["o.date", "o.id"]);
    const [items, total] = await Promise.all([
      all(
        env,
        `SELECT o.*, tr.plate AS truck_plate, tr.make, tr.model
           FROM oil o LEFT JOIN trucks tr ON tr.id = o.plate
           ${whereSql}
          ORDER BY ${sortOrder} LIMIT ?`,
        ...params,
        limit
      ),
      first(env, `SELECT COUNT(*) AS count FROM oil o LEFT JOIN trucks tr ON tr.id = o.plate ${whereSql}`, ...params),
    ]);
    const summary = await first(
      env,
      `SELECT COALESCE(SUM(cost),0) AS cost, COUNT(*) AS count FROM oil o LEFT JOIN trucks tr ON tr.id = o.plate ${whereSql}`,
      ...params
    );
    return ok({
      items,
      total: total?.count || 0,
      summary: { cost: summary?.cost || 0, count: summary?.count || 0 },
      statuses: (await computeOilStatuses(env)).rows,
    });
  });

  router.post("/api/oil", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "oilAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const truckId = integerValue(body.truck_id ?? body.plate, "الشاحنة", { required: true, min: 1 });
    const odometer = numberValue(body.odometer_reading, "قراءة العداد", { required: true, min: 0 });
    const interval = numberValue(body.interval, "الفاصل", { min: 0 }) || 10000;
    const nextReading = numberValue(body.next_reading, "القراءة القادمة", { min: 0 }) || odometer + interval;
    const id = await nextId(env, "oil");
    const truck = await first(env, "SELECT * FROM trucks WHERE id = ?", truckId);
    if (!truck) throw new HttpError(404, "الشاحنة غير موجودة.", "not_found");
    const driverName = body.driver_id
      ? (await first(env, "SELECT name FROM drivers WHERE id = ?", Number(body.driver_id)))?.name || ""
      : str(body.driver, "السائق", { max: 100 });
    await run(
      env,
      `INSERT INTO oil (id, plate, workshop, created_by, interval, next_reading, date, cost,
        driver, odometer_reading, filter, oil_type, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      truckId,
      str(body.workshop, "الورشة", { max: 200 }),
      user.name,
      interval,
      nextReading,
      date,
      numberValue(body.cost, "التكلفة", { min: 0 }),
      driverName,
      odometer,
      str(body.filter, "الفلتر", { max: 100 }),
      str(body.oil_type, "نوع الزيت", { max: 100 }),
      str(body.notes, "ملاحظات", { max: 1000 }),
      nowIso()
    );
    await audit(env, user, "صيانة", "تسجيل غيار زيت", String(id), `${truck.plate} — ${odometer}`);
    return ok({ item: await first(env, "SELECT * FROM oil WHERE id = ?", id) }, 201);
  });

  router.patch("/api/oil/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "oilEdit");
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM oil WHERE id = ?", id);
    if (!current) throw new HttpError(404, "سجل غيار الزيت غير موجود.", "not_found");
    const body = await readJson(request);
    const date = body.date ? dateStr(body.date, "التاريخ") : current.date;
    const truckId = body.truck_id !== undefined || body.plate !== undefined
      ? integerValue(body.truck_id ?? body.plate, "الشاحنة", { required: true, min: 1 })
      : current.plate;
    const odometer = body.odometer_reading !== undefined ? numberValue(body.odometer_reading, "قراءة العداد", { min: 0 }) : current.odometer_reading;
    const interval = body.interval !== undefined ? numberValue(body.interval, "الفاصل", { min: 0 }) : current.interval;
    const nextReading = body.next_reading !== undefined
      ? numberValue(body.next_reading, "القراءة القادمة", { min: 0 })
      : Number(odometer || 0) + Number(interval || 0);
    await run(
      env,
      `UPDATE oil SET plate = ?, workshop = ?, interval = ?, next_reading = ?, date = ?, cost = ?,
        driver = ?, odometer_reading = ?, filter = ?, oil_type = ?, notes = ? WHERE id = ?`,
      truckId,
      body.workshop !== undefined ? str(body.workshop, "الورشة", { max: 200 }) : current.workshop,
      interval,
      nextReading,
      date,
      body.cost !== undefined ? numberValue(body.cost, "التكلفة", { min: 0 }) : current.cost,
      body.driver !== undefined ? str(body.driver, "السائق", { max: 100 }) : current.driver,
      odometer,
      body.filter !== undefined ? str(body.filter, "الفلتر", { max: 100 }) : current.filter,
      body.oil_type !== undefined ? str(body.oil_type, "نوع الزيت", { max: 100 }) : current.oil_type,
      body.notes !== undefined ? str(body.notes, "ملاحظات", { max: 1000 }) : current.notes,
      id
    );
    await audit(env, user, "صيانة", "تعديل غيار زيت", String(id), "");
    return ok({ item: await first(env, "SELECT * FROM oil WHERE id = ?", id) });
  });

  router.delete("/api/oil/:id", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "oilDelete");
    const id = Number(params.id);
    const current = await first(env, "SELECT * FROM oil WHERE id = ?", id);
    if (!current) throw new HttpError(404, "سجل غيار الزيت غير موجود.", "not_found");
    await run(env, "DELETE FROM oil WHERE id = ?", id);
    await audit(env, user, "صيانة", "حذف غيار زيت", String(id), `${current.plate} — ${current.date}`);
    return ok({ deleted: true });
  });

  router.post("/api/oil/odometer", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "oilAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const truckId = integerValue(body.truck_id, "الشاحنة", { required: true, min: 1 });
    const reading = numberValue(body.reading, "قراءة العداد", { required: true, min: 0 });
    const id = await nextId(env, "odometer");
    await run(
      env,
      "INSERT INTO odometer (id, truck_id, reading, date, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      id, truckId, reading, date, str(body.notes, "ملاحظات", { max: 1000 }), nowIso()
    );
    await audit(env, user, "صيانة", "تسجيل قراءة عداد", String(id), `${truckId} — ${reading}`);
    return ok({ item: await first(env, "SELECT * FROM odometer WHERE id = ?", id) }, 201);
  });

  router.get("/api/oil/odometer", async ({ request, env, url }) => {
    await requireUser(env, request);
    const truckId = url.searchParams.get("truck_id");
    const items = truckId
      ? await all(env, "SELECT * FROM odometer WHERE truck_id = ? ORDER BY date DESC, id DESC LIMIT 300", Number(truckId))
      : await all(env, "SELECT o.*, tr.plate AS truck_plate FROM odometer o LEFT JOIN trucks tr ON tr.id = o.truck_id ORDER BY o.date DESC, o.id DESC LIMIT 300");
    return ok({ items });
  });
}
