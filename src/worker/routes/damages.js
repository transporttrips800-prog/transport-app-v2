import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, first, money, nextId, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";
import { orderBy } from "../lib/sort.js";

function claimNo(date) {
  const d = new Date(date || new Date().toISOString().slice(0, 10));
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `DMG-${yy}${mm}-${String(Date.now()).slice(-6)}`;
}

function splitInstallments(total, count) {
  const parts = [];
  const n = Math.max(1, Number(count || 1));
  const value = money(total);
  const base = Math.floor((value / n) * 100) / 100;
  let allocated = 0;
  for (let i = 1; i <= n; i += 1) {
    const amount = i === n ? money(value - allocated) : base;
    allocated = money(allocated + amount);
    parts.push({ seq: i, amount });
  }
  return parts;
}

async function getDamage(env, id) {
  const claim = await first(
    env,
    `SELECT dc.*, d.name AS driver_name, t.trip_no, c.name AS customer_name
       FROM damage_claims dc
       LEFT JOIN drivers d ON d.id = dc.driver_id
       LEFT JOIN trips t ON t.id = dc.trip_id
       LEFT JOIN customers c ON c.id = dc.customer_id
      WHERE dc.id = ?`,
    Number(id)
  );
  if (!claim) throw new HttpError(404, "سجل التلفية غير موجود.", "not_found");
  const installments = await all(env, "SELECT * FROM damage_installments WHERE claim_id = ? ORDER BY seq, id", claim.id);
  return { claim, installments };
}

export default function damagesRoutes(router) {
  router.get("/api/damages", async ({ request, env, url }) => {
    await requirePermission(env, request, "damageView");
    const status = String(url.searchParams.get("status") || "").trim();
    const commonWhere = [];
    const commonParams = [];
    const driverId = url.searchParams.get("driver_id");
    if (driverId) { commonWhere.push("dc.driver_id = ?"); commonParams.push(Number(driverId)); }
    const from = url.searchParams.get("from");
    if (from) { commonWhere.push("dc.date >= ?"); commonParams.push(from); }
    const to = url.searchParams.get("to");
    if (to) { commonWhere.push("dc.date <= ?"); commonParams.push(to); }
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      commonWhere.push("(dc.claim_no LIKE ? OR dc.description LIKE ? OR d.name LIKE ? OR t.trip_no LIKE ?)");
      const like = `%${q}%`;
      commonParams.push(like, like, like, like);
    }
    const joins = `FROM damage_claims dc
      LEFT JOIN drivers d ON d.id = dc.driver_id
      LEFT JOIN trips t ON t.id = dc.trip_id`;
    const commonSql = commonWhere.length ? `WHERE ${commonWhere.join(" AND ")}` : "";

    const statusCountRows = await all(
      env,
      `SELECT dc.status AS status, COUNT(*) AS count ${joins} ${commonSql} GROUP BY dc.status`,
      ...commonParams
    );
    const counts = { "": 0 };
    for (const row of statusCountRows) {
      const count = Number(row.count || 0);
      counts[row.status] = count;
      counts[""] += count;
    }

    const where = [...commonWhere];
    const params = [...commonParams];
    if (status) { where.push("dc.status = ?"); params.push(status); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const totals = await first(
      env,
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(dc.total_amount), 0) AS total_amount,
              COALESCE(SUM(dc.company_share), 0) AS company_share,
              COALESCE(SUM(dc.driver_share), 0) AS driver_share,
              COALESCE(SUM(dc.paid_amount), 0) AS paid_amount,
              COALESCE(SUM(dc.remaining_amount), 0) AS remaining_amount
         ${joins} ${whereSql}`,
      ...params
    );
    const total = Number(totals?.count || 0);

    const limitParam = url.searchParams.get("limit");
    const offsetParam = url.searchParams.get("offset");
    const hasPaging = limitParam !== null || offsetParam !== null;
    let pagingSql = "";
    const itemParams = [...params];
    if (hasPaging) {
      const limit = Math.min(1000, Math.max(1, Number(limitParam || 500) || 500));
      const offset = Math.max(0, Number(offsetParam || 0) || 0);
      pagingSql = " LIMIT ? OFFSET ?";
      itemParams.push(limit, offset);
    }
    const sortOrder = orderBy(url.searchParams.get("sort"), ["dc.date", "dc.id"]);
    const items = await all(
      env,
      `SELECT dc.*, d.name AS driver_name, t.trip_no,
              (SELECT COUNT(*) FROM damage_installments di WHERE di.claim_id = dc.id) AS installments,
              (SELECT COUNT(*) FROM damage_installments di WHERE di.claim_id = dc.id AND di.status = 'مستحق') AS due_installments
         ${joins}
         ${whereSql}
         ORDER BY ${sortOrder}${pagingSql}`,
      ...itemParams
    );
    return ok({
      items,
      total,
      counts,
      summary: {
        count: total,
        total_amount: money(totals?.total_amount),
        company_share: money(totals?.company_share),
        driver_share: money(totals?.driver_share),
        paid_amount: money(totals?.paid_amount),
        remaining_amount: money(totals?.remaining_amount),
      },
    });
  });

  router.get("/api/damages/installments", async ({ request, env, url }) => {
    await requirePermission(env, request, "damageView");
    const driverId = url.searchParams.get("driver_id");
    if (!driverId) throw new HttpError(400, "السائق مطلوب.", "validation");
    const where = ["di.status = 'مستحق'", "dc.status = 'معتمد'", "dc.driver_id = ?"];
    const params = [Number(driverId)];
    const voucherNo = url.searchParams.get("voucher_no");
    if (voucherNo) { where.push("COALESCE(di.voucher_no,'') = ''"); }
    const items = await all(
      env,
      `SELECT di.*, dc.claim_no, dc.date AS claim_date, dc.description, dc.driver_share
         FROM damage_installments di
         JOIN damage_claims dc ON dc.id = di.claim_id
        WHERE ${where.join(" AND ")}
        ORDER BY dc.date, di.seq`,
      ...params
    );
    return ok({ items });
  });

  router.get("/api/damages/:id", async ({ request, env, params }) => {
    await requirePermission(env, request, "damageView");
    return ok(await getDamage(env, params.id));
  });

  router.post("/api/damages", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "damageAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const total = numberValue(body.total_amount, "إجمالي التلفية", { required: true, min: 0 });
    const id = await nextId(env, "damage_claims");
    const no = str(body.claim_no, "رقم المطالبة", { max: 50 }) || claimNo(date);
    const installments = Math.min(60, Math.max(1, Number(body.installments_count || 1)));
    await run(
      env,
      `INSERT INTO damage_claims
        (id, claim_no, date, trip_id, customer_id, driver_id, description, total_amount,
         company_share, driver_share, status, installments_count, paid_amount, remaining_amount,
         borne_by, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'بانتظار الاعتماد', ?, 0, 0, ?, ?, ?, ?, ?)`,
      id, no, date,
      body.trip_id ? integerValue(body.trip_id, "الرحلة", { min: 1 }) : null,
      body.customer_id ? integerValue(body.customer_id, "العميل", { min: 1 }) : null,
      body.driver_id ? integerValue(body.driver_id, "السائق", { min: 1 }) : null,
      str(body.description, "وصف التلفية", { required: true, max: 1000 }),
      total,
      numberValue(body.company_share ?? 0, "حصة الشركة", { min: 0 }),
      numberValue(body.driver_share ?? 0, "حصة السائق", { min: 0 }),
      installments,
      str(body.borne_by, "التحمل", { max: 100 }) || "الشركة",
      str(body.notes, "ملاحظات", { max: 1000 }),
      user.name, nowIso(), nowIso()
    );
    await audit(env, user, "تلفيات", "تسجيل تلفية", no, `${total}`);
    return ok(await getDamage(env, id), 201);
  });

  router.post("/api/damages/:id/approve", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "damageApprove");
    const data = await getDamage(env, params.id);
    const current = data.claim;
    if (current.status === "معتمد") return ok(data);
    const body = await readJson(request);
    const total = money(current.total_amount);
    const companyShare = numberValue(body.company_share ?? current.company_share ?? 0, "حصة الشركة", { min: 0 });
    const driverShare = body.driver_share !== undefined
      ? numberValue(body.driver_share, "حصة السائق", { min: 0 })
      : money(total - companyShare);
    if (money(companyShare + driverShare) > money(total) + 0.009) {
      throw new HttpError(400, "مجموع حصة الشركة والسائق أكبر من إجمالي التلفية.", "validation");
    }
    const installmentsCount = Math.min(60, Math.max(1, Number(body.installments_count || current.installments_count || 1)));
    const borneBy = str(body.borne_by, "التحمل", { max: 100 }) || (driverShare > 0 ? "السائق" : "الشركة");
    const statements = [
      env.DB.prepare(
        `UPDATE damage_claims SET company_share = ?, driver_share = ?, borne_by = ?,
          installments_count = ?, remaining_amount = ?, status = 'معتمد',
          approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`
      ).bind(companyShare, driverShare, borneBy, installmentsCount, driverShare, user.name, nowIso(), nowIso(), current.id),
      env.DB.prepare("DELETE FROM damage_installments WHERE claim_id = ?").bind(current.id),
    ];
    for (const part of splitInstallments(driverShare, installmentsCount)) {
      if (!part.amount) continue;
      statements.push(
        env.DB.prepare(
          `INSERT INTO damage_installments (claim_id, seq, amount, status, notes, created_at)
           VALUES (?, ?, ?, 'مستحق', ?, ?)`
        ).bind(current.id, part.seq, part.amount, str(body.notes, "ملاحظات", { max: 500 }), nowIso())
      );
    }
    if (companyShare > 0) {
      const existing = await first(
        env,
        "SELECT id FROM expenses WHERE reference = ? AND category = 'تلفية' LIMIT 1",
        current.claim_no
      );
      if (!existing) {
        const expenseId = await nextId(env, "expenses");
        statements.push(
          env.DB.prepare(
            `INSERT INTO expenses (id, trip_id, category, payment_method, affects_incentive,
              amount, truck_id, reference, date, deduct_from_customer, driver_id, scope,
              borne_by, reimbursement_status, notes, created_by, created_at)
             VALUES (?, ?, 'تلفية', '', 0, ?, ?, ?, ?, 0, ?, ?, 'الشركة', 'داخلي', ?, ?, ?)`
          ).bind(
            expenseId, current.trip_id || null, companyShare, null, current.claim_no,
            current.date, current.driver_id || null, "تلفية",
            `${current.description || ""}${current.notes ? ` — ${current.notes}` : ""}`,
            user.name, nowIso()
          )
        );
      }
    }
    await env.DB.batch(statements);
    await audit(env, user, "تلفيات", "اعتماد تلفية", current.claim_no, `شركة ${companyShare} / سائق ${driverShare}`);
    return ok(await getDamage(env, current.id));
  });

  router.post("/api/damages/:id/adjust", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "damageAdjust");
    const data = await getDamage(env, params.id);
    const current = data.claim;
    const body = await readJson(request);
    const action = String(body.action || "amount");
    const installmentId = body.installment_id ? Number(body.installment_id) : null;
    if (installmentId) {
      const row = data.installments.find((item) => Number(item.id) === installmentId);
      if (!row) throw new HttpError(404, "القسط غير موجود.", "not_found");
      if (row.status === "مخصوم") {
        throw new HttpError(409, "لا يمكن تعديل قسط تم خصمه بالفعل.", "linked");
      }
      if (row.status === "مرصود") {
        throw new HttpError(409, "هذا القسط مدرج في سند حافز لم يُصرف بعد. احذف/عدّل السند أولًا.", "linked");
      }
      if (action === "stop") {
        await run(env, "UPDATE damage_installments SET status = 'موقوف', notes = ? WHERE id = ?", str(body.notes, "ملاحظات", { max: 500 }), row.id);
      } else if (action === "resume") {
        await run(env, "UPDATE damage_installments SET status = 'مستحق', notes = ? WHERE id = ?", str(body.notes, "ملاحظات", { max: 500 }), row.id);
      } else {
        const amount = numberValue(body.amount, "المبلغ", { required: true, min: 0 });
        await run(env, "UPDATE damage_installments SET amount = ?, notes = ? WHERE id = ?", amount, str(body.notes, "ملاحظات", { max: 500 }), row.id);
      }
    } else if (action === "stop" || action === "resume") {
      const status = action === "stop" ? "موقوف" : "مستحق";
      await run(
        env,
        "UPDATE damage_installments SET status = ? WHERE claim_id = ? AND status NOT IN ('مخصوم', 'مرصود')",
        status, current.id
      );
    } else {
      throw new HttpError(400, "حدد القسط أو الإجراء المطلوب.", "validation");
    }
    const installments = await all(env, "SELECT * FROM damage_installments WHERE claim_id = ?", current.id);
    let driverShare = money(Number(current.driver_share || 0));
    let companyShare = money(Number(current.company_share || 0));
    if (installmentId && action !== "stop" && action !== "resume") {
      // Rescheduling an installment changes the driver's scheduled share; the
      // company share absorbs the difference so the claim stays balanced.
      driverShare = money(installments.reduce((sum, item) => sum + Number(item.amount || 0), 0));
      companyShare = money(Math.max(0, Number(current.total_amount || 0) - driverShare));
    }
    const unpaid = money(installments
      .filter((item) => item.status !== "مخصوم")
      .reduce((sum, item) => sum + Number(item.amount || 0), 0));
    const remaining = money(Math.max(0, Math.min(driverShare, unpaid)));
    const paid = money(Math.max(0, driverShare - remaining));
    await run(
      env,
      "UPDATE damage_claims SET company_share = ?, driver_share = ?, paid_amount = ?, remaining_amount = ?, updated_at = ? WHERE id = ?",
      companyShare, driverShare, paid, remaining, nowIso(), current.id
    );
    if (installmentId && action !== "stop" && action !== "resume") {
      const linkedExpense = await first(
        env,
        "SELECT id FROM expenses WHERE reference = ? AND category = 'تلفية' LIMIT 1",
        current.claim_no
      );
      if (linkedExpense) {
        await run(env, "UPDATE expenses SET amount = ? WHERE id = ?", companyShare, linkedExpense.id);
      } else if (companyShare > 0) {
        const expenseId = await nextId(env, "expenses");
        await run(
          env,
          `INSERT INTO expenses (id, trip_id, category, payment_method, affects_incentive,
            amount, truck_id, reference, date, deduct_from_customer, driver_id, scope,
            borne_by, reimbursement_status, notes, created_by, created_at)
           VALUES (?, ?, 'تلفية', '', 0, ?, ?, ?, ?, ?, 0, ?, ?, 'الشركة', 'داخلي', ?, ?, ?)`,
          expenseId, current.trip_id || null, companyShare, null, current.claim_no,
          current.date, current.driver_id || null, "تلفية",
          `${current.description || ""}${current.notes ? ` — ${current.notes}` : ""}`,
          user.name, nowIso()
        );
      }
    }
    await audit(env, user, "تلفيات", "تعديل أقساط تلفية", current.claim_no, action);
    return ok(await getDamage(env, current.id));
  });
}
