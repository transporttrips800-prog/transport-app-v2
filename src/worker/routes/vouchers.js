import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { all, batch, bumpCounter, first, money, nextDocNo, nextId, nowIso, run } from "../lib/db.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { dateStr, integerValue, numberValue, str } from "../lib/validate.js";
import { normalizePayoutCycle, periodClosedForDate, periodLabelForDate } from "../lib/incentives.js";
import { orderBy } from "../lib/sort.js";
import { tripSearchFilter } from "../lib/trip-search.js";

async function getVoucher(env, voucherNo) {
  const voucher = await first(
    env,
    `SELECT v.*, d.name AS driver_name, d.phone AS driver_phone
       FROM vouchers v
       LEFT JOIN drivers d ON d.id = v.driver_id
      WHERE v.voucher_no = ?`,
    voucherNo
  );
  if (!voucher) throw new HttpError(404, "سند الحافز غير موجود.", "not_found");
  const trips = await all(
    env,
    `SELECT t.*, vt.incentive_value AS voucher_incentive, d.name AS driver_name, tr.plate AS truck_plate
       FROM voucher_trips vt
       JOIN trips t ON t.id = vt.trip_id
       LEFT JOIN drivers d ON d.id = t.driver_id
       LEFT JOIN trucks tr ON tr.id = t.truck_id
      WHERE vt.voucher_no = ?
      ORDER BY t.date, t.id`,
    voucherNo
  );
  const adjustments = await all(
    env,
    `SELECT va.*, dc.claim_no, dc.remaining_amount AS claim_remaining, dc.driver_share AS claim_driver_share,
            di.seq AS installment_seq, di.amount AS installment_remaining, di.status AS installment_status
       FROM voucher_adjustments va
       LEFT JOIN damage_claims dc ON dc.id = va.claim_id
       LEFT JOIN damage_installments di ON va.kind = 'damage' AND di.id = va.ref_id
      WHERE va.voucher_no = ?
      ORDER BY va.id`,
    voucherNo
  );
  return { voucher, trips, adjustments };
}

async function cycleMap(env) {
  const rows = await all(env, "SELECT name, payout_cycle, payout_cycle_day FROM inc_types");
  const map = new Map();
  for (const row of rows) map.set(row.name, row);
  return map;
}

function tripCycleClosed(trip, map) {
  const type = map.get(trip.incentive_type);
  const cycle = normalizePayoutCycle(type?.payout_cycle || "monthly");
  return periodClosedForDate(trip.date, cycle);
}

function guaranteedCycleLabel(trips, map) {
  const labels = new Set();
  for (const trip of trips) {
    const type = map.get(trip.incentive_type);
    labels.add(periodLabelForDate(trip.date, normalizePayoutCycle(type?.payout_cycle || "monthly")));
  }
  return [...labels].join("، ");
}

async function collectDiffs(env, driverId) {
  return await all(
    env,
    `SELECT d.* FROM incentive_diffs d
       JOIN trips t ON t.id = d.trip_id
      WHERE t.driver_id = ? AND COALESCE(d.status, '') != 'مسدد'
        AND COALESCE(d.settled_voucher_no, '') = ''
      ORDER BY d.id`,
    Number(driverId)
  );
}

async function collectDueInstallments(env, driverId) {
  return await all(
    env,
    `SELECT di.*, dc.claim_no, dc.date AS claim_date, dc.description
       FROM damage_installments di
       JOIN damage_claims dc ON dc.id = di.claim_id
      WHERE dc.driver_id = ? AND dc.status = 'معتمد' AND di.status = 'مستحق'
        AND COALESCE(di.voucher_no, '') = ''
      ORDER BY dc.date, di.seq`,
    Number(driverId)
  );
}

export default function vouchersRoutes(router) {
  router.get("/api/vouchers", async ({ request, env, url }) => {
    await requireUser(env, request);
    const where = [];
    const params = [];
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      where.push("(v.voucher_no LIKE ? OR v.accountant LIKE ? OR v.requested_by LIKE ?)");
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const from = url.searchParams.get("from");
    if (from) {
      where.push("v.date >= ?");
      params.push(from);
    }
    const to = url.searchParams.get("to");
    if (to) {
      where.push("v.date <= ?");
      params.push(to);
    }
    const countWhere = [...where];
    const countParams = [...params];
    const status = url.searchParams.get("status");
    if (status) {
      where.push("v.status = ?");
      params.push(status);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const countWhereSql = countWhere.length ? `WHERE ${countWhere.join(" AND ")}` : "";
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 100)));
    const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
    const sortOrder = orderBy(url.searchParams.get("sort"), ["v.date", "v.voucher_no"]);
    const [items, count, statusRows, totals] = await Promise.all([
      all(
        env,
        `SELECT v.*, d.name AS driver_name,
                (SELECT COUNT(*) FROM voucher_trips vt WHERE vt.voucher_no = v.voucher_no) AS trips_count
           FROM vouchers v LEFT JOIN drivers d ON d.id = v.driver_id
           ${whereSql} ORDER BY ${sortOrder} LIMIT ? OFFSET ?`,
        ...params,
        limit,
        offset
      ),
      first(env, `SELECT COUNT(*) AS count FROM vouchers v ${whereSql}`, ...params),
      all(env, `SELECT COALESCE(NULLIF(v.status, ''), '') AS status, COUNT(*) AS count FROM vouchers v ${countWhereSql} GROUP BY v.status`, ...countParams),
      first(env, `SELECT COALESCE(SUM(v.total), 0) AS amount, COALESCE(SUM(v.trip_count), 0) AS trips FROM vouchers v ${countWhereSql}`, ...countParams),
    ]);
    const counts = { "": 0 };
    for (const row of statusRows) {
      counts[row.status || ""] = Number(row.count || 0);
      counts[""] += Number(row.count || 0);
    }
    return ok({
      items,
      total: count?.count || 0,
      counts,
      summary: { amount: Number(totals?.amount || 0), trips: Number(totals?.trips || 0) },
    });
  });

  router.get("/api/vouchers/candidates", async ({ request, env, url }) => {
    await requireUser(env, request);
    const driverId = url.searchParams.get("driver_id");
    const where = [
      "t.approval_status = 'معتمد'",
      "t.trip_status != 'ملغاة'",
      "t.incentive_value > 0",
      "(t.voucher_no IS NULL OR t.voucher_no = '')",
    ];
    const params = [];
    if (driverId) {
      where.push("t.driver_id = ?");
      params.push(Number(driverId));
    }
    const q = String(url.searchParams.get("q") || "").trim();
    if (q) {
      const search = tripSearchFilter(q, "t");
      where.push(search.sql);
      params.push(...search.params);
    }
    const sortOrder = orderBy(url.searchParams.get("sort"), ["t.date", "t.id"]);
    const raw = await all(
      env,
      `SELECT t.*, d.name AS driver_name, tr.plate AS truck_plate, c.name AS customer_name
         FROM trips t
         LEFT JOIN drivers d ON d.id = t.driver_id
         LEFT JOIN trucks tr ON tr.id = t.truck_id
         LEFT JOIN customers c ON c.id = t.customer_id
        WHERE ${where.join(" AND ")}
        ORDER BY ${sortOrder} LIMIT 500`,
      ...params
    );
    const map = await cycleMap(env);
    const items = raw.filter((trip) => tripCycleClosed(trip, map)).map((trip) => {
      const type = map.get(trip.incentive_type);
      return {
        ...trip,
        payout_cycle: normalizePayoutCycle(type?.payout_cycle || "monthly"),
        cycle_label: periodLabelForDate(trip.date, normalizePayoutCycle(type?.payout_cycle || "monthly")),
      };
    });
    const openCount = raw.length - items.length;
    return ok({ items, open_count: openCount });
  });

  router.get("/api/vouchers/:no", async ({ request, env, params }) => {
    await requireUser(env, request);
    return ok(await getVoucher(env, params.no));
  });

  router.post("/api/vouchers", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "voucherAdd");
    const body = await readJson(request);
    const date = dateStr(body.date, "التاريخ");
    const driverId = integerValue(body.driver_id, "السائق", { required: true, min: 1 });
    const accountant = str(body.accountant, "المحاسب", { max: 100 });
    const notes = str(body.notes, "ملاحظات", { max: 1000 });
    let tripIds = Array.isArray(body.trip_ids) ? [...new Set(body.trip_ids.map(Number))] : [];

    let trips;
    if (tripIds.length) {
      const marks = tripIds.map(() => "?").join(",");
      trips = await all(env, `SELECT * FROM trips WHERE id IN (${marks}) ORDER BY date, id`, ...tripIds);
    } else {
      trips = await all(
        env,
        `SELECT * FROM trips
          WHERE driver_id = ? AND approval_status = 'معتمد' AND trip_status != 'ملغاة'
            AND incentive_value > 0 AND (voucher_no IS NULL OR voucher_no = '')
          ORDER BY date, id`,
        driverId
      );
    }
    if (!trips.length) throw new HttpError(400, "لا توجد رحلات مؤهلة لسند الحافز.", "validation");
    const map = await cycleMap(env);
    for (const trip of trips) {
      if (Number(trip.driver_id) !== Number(driverId)) {
        throw new HttpError(400, `الرحلة #${trip.trip_no} ليست لهذا السائق.`, "validation");
      }
      if (trip.voucher_no) {
        throw new HttpError(400, `الرحلة #${trip.trip_no} مرتبطة بسند آخر.`, "validation");
      }
      if (!tripCycleClosed(trip, map)) {
        throw new HttpError(400, `الرحلة #${trip.trip_no} لم تُغلق فترة صرف حافزها بعد.`, "validation");
      }
    }

    const grossTotal = money(
      trips.reduce((sum, t) => sum + Number(t.incentive_value || 0), 0)
    );
    const diffs = await collectDiffs(env, driverId);
    const installments = await collectDueInstallments(env, driverId);
    const positiveDiffs = diffs.filter((item) => Number(item.amount || 0) > 0);
    const negativeDiffs = diffs.filter((item) => Number(item.amount || 0) < 0);
    const positiveDiffTotal = money(positiveDiffs.reduce((sum, item) => sum + Number(item.amount || 0), 0));
    let available = money(grossTotal + positiveDiffTotal);

    // Negative differences are recovered only up to what this voucher can cover.
    // Any unpaid remainder stays as a pending difference for a later voucher.
    const diffLines = [];
    for (const diff of negativeDiffs) {
      const owed = Math.abs(Number(diff.amount || 0));
      if (available <= 0) break;
      const applied = money(Math.min(owed, available));
      if (applied <= 0) continue;
      available = money(available - applied);
      diffLines.push({ diff, applied, full: applied + 0.009 >= owed });
    }

    // Driver-borne damage installments are deducted in order only up to the
    // remaining incentive. A partially covered installment keeps its unpaid
    // remainder as due for future incentives.
    const damageLines = [];
    let damageAppliedTotal = 0;
    for (const item of installments) {
      const amount = Number(item.amount || 0);
      if (available <= 0) break;
      if (amount <= 0) continue;
      const applied = money(Math.min(amount, available));
      if (applied <= 0) continue;
      available = money(available - applied);
      damageAppliedTotal = money(damageAppliedTotal + applied);
      damageLines.push({ item, applied, full: applied + 0.009 >= amount });
    }

    const netDiffTotal = money(positiveDiffTotal - diffLines.reduce((sum, line) => sum + line.applied, 0));
    const total = money(Math.max(0, available));
    const deductionsTotal = money(diffLines.reduce((sum, line) => sum + line.applied, 0) + damageAppliedTotal);
    const adjustmentCount = positiveDiffs.length + diffLines.length + damageLines.length;
    const cycleLabel = guaranteedCycleLabel(trips, map);
    const counter = await nextDocNo(env, 3, date);
    const statements = [
      env.DB.prepare(
        `INSERT INTO vouchers (voucher_no, date, driver_id, accountant, requested_by, total, trip_count,
           settlement_count, carried_diff, gross_total, deductions_total, cycle_label, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'بانتظار الصرف', ?, ?)`
      ).bind(
        counter.no, date, driverId, accountant, user.name, total, trips.length,
        adjustmentCount, grossTotal, deductionsTotal,
        cycleLabel, notes, nowIso()
      ),
    ];
    for (const trip of trips) {
      statements.push(
        env.DB.prepare(
          "INSERT INTO voucher_trips (voucher_no, trip_id, incentive_value) VALUES (?, ?, ?)"
        ).bind(counter.no, trip.id, trip.incentive_value || 0)
      );
      statements.push(
        env.DB.prepare(
          "UPDATE trips SET voucher_no = ?, incentive_status = 'في انتظار الصرف', updated_at = ? WHERE id = ?"
        ).bind(counter.no, nowIso(), trip.id)
      );
    }
    for (const diff of positiveDiffs) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO voucher_adjustments (voucher_no, kind, ref_id, description, amount, notes, created_at)
           VALUES (?, 'incentive_diff', ?, ?, ?, ?, ?)`
        ).bind(
          counter.no, diff.id,
          `فرق حافز إضافة — ${diff.diff_type || ""}`,
          Number(diff.amount || 0), diff.notes || "", nowIso()
        )
      );
      statements.push(
        env.DB.prepare(
          "UPDATE incentive_diffs SET status = 'مسدد', settled_voucher_no = ?, settled_at = ? WHERE id = ?"
        ).bind(counter.no, nowIso(), diff.id)
      );
    }
    for (const line of diffLines) {
      const { diff, applied, full } = line;
      statements.push(
        env.DB.prepare(
          `INSERT INTO voucher_adjustments (voucher_no, kind, ref_id, description, amount, notes, created_at)
           VALUES (?, 'incentive_diff', ?, ?, ?, ?, ?)`
        ).bind(
          counter.no, diff.id,
          `فرق حافز خصم${full ? "" : " (خصم جزئي)"} — ${diff.diff_type || ""}`,
          -applied, diff.notes || "", nowIso()
        )
      );
      if (full) {
        statements.push(
          env.DB.prepare(
            "UPDATE incentive_diffs SET status = 'مسدد', settled_voucher_no = ?, settled_at = ? WHERE id = ?"
          ).bind(counter.no, nowIso(), diff.id)
        );
      } else {
        statements.push(
          env.DB.prepare(
            "UPDATE incentive_diffs SET amount = ?, notes = ? WHERE id = ?"
          ).bind(
            money(Number(diff.amount || 0) + applied),
            [diff.notes || "", `خصم جزئي ${applied} ضمن ${counter.no}`].filter(Boolean).join(" — "),
            diff.id
          )
        );
      }
    }
    for (const line of damageLines) {
      const { item, applied, full } = line;
      statements.push(
        env.DB.prepare(
          `INSERT INTO voucher_adjustments (voucher_no, kind, ref_id, claim_id, description, amount, notes, created_at)
           VALUES (?, 'damage', ?, ?, ?, ?, ?, ?)`
        ).bind(
          counter.no, item.id, item.claim_id,
          `${full ? "قسط" : "خصم جزئي من قسط"} خصم تلفية ${item.claim_no || ""} (${item.seq || ""})`,
          -applied, item.notes || "", nowIso()
        )
      );
      if (full) {
        statements.push(
          env.DB.prepare(
            "UPDATE damage_installments SET status = 'مرصود', voucher_no = ?, deducted_at = ? WHERE id = ?"
          ).bind(counter.no, nowIso(), item.id)
        );
      } else {
        statements.push(
          env.DB.prepare(
            "UPDATE damage_installments SET amount = ?, notes = ? WHERE id = ?"
          ).bind(
            money(Number(item.amount || 0) - applied),
            [item.notes || "", `خصم جزئي ${applied} ضمن ${counter.no}`].filter(Boolean).join(" — "),
            item.id
          )
        );
      }
    }
    await batch(env, statements);
    await bumpCounter(env, counter);
    await audit(
      env, user, "سند حافز", "إنشاء سند", counter.no,
      `${trips.length} رحلة — ${total}${differencesOrDamagesLabel(positiveDiffs.length + diffLines.length, damageLines.length)}`
    );
    return ok(await getVoucher(env, counter.no), 201);
  });

  router.post("/api/vouchers/:no/pay", async ({ request, env, params }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "voucherPay");
    const current = await getVoucher(env, params.no);
    if (current.voucher.status === "تم الصرف") return ok(current);
    const body = await readJson(request);
    const paymentNo = str(body.payment_no, "رقم سند الصرف", { max: 50 });
    const paidDate = dateStr(body.date || new Date().toISOString().slice(0, 10), "تاريخ الصرف");
    const statements = [
      env.DB.prepare(
        `UPDATE vouchers SET status = 'تم الصرف', paid_at = ?, paid_by = ?, payment_no = ?, updated_at = ? WHERE voucher_no = ?`
      ).bind(paidDate, user.name, paymentNo, nowIso(), current.voucher.voucher_no),
    ];
    for (const trip of current.trips) {
      statements.push(
        env.DB.prepare(
          "UPDATE trips SET incentive_status = 'تم الصرف', updated_at = ? WHERE id = ?"
        ).bind(nowIso(), trip.id)
      );
    }
    const affectedClaims = new Set();
    for (const adjustment of current.adjustments || []) {
      if (adjustment.kind === "damage") {
        if (adjustment.claim_id) affectedClaims.add(Number(adjustment.claim_id));
        const installment = await first(
          env,
          "SELECT * FROM damage_installments WHERE id = ?",
          adjustment.ref_id
        );
        // Only fully reserved installments switch to deducted when the voucher
        // is paid. Partially covered installments stay due for their remainder.
        if (installment && installment.status === "مرصود" && installment.voucher_no === current.voucher.voucher_no) {
          statements.push(
            env.DB.prepare(
              "UPDATE damage_installments SET status = 'مخصوم', deducted_at = ? WHERE id = ?"
            ).bind(paidDate, adjustment.ref_id)
          );
        }
      }
    }
    const diffTotal = money((current.adjustments || [])
      .filter((item) => item.kind === "incentive_diff")
      .reduce((sum, item) => sum + Number(item.amount || 0), 0));
    if (diffTotal) {
      const settlementNo = `STL-${current.voucher.voucher_no}`;
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO settlement_vouchers
            (voucher_no, date, settlement_type, driver_id, amount, reference, description, notes, status, created_by, created_at)
           VALUES (?, ?, 'تسوية فروق حوافز', ?, ?, ?, ?, '', 'مسجل', ?, ?)`
        ).bind(
          settlementNo, paidDate, current.voucher.driver_id, diffTotal, current.voucher.voucher_no,
          `تسوية فروق حوافز مع سند ${current.voucher.voucher_no}`, user.name, nowIso()
        )
      );
    }
    await batch(env, statements);
    // Refresh paid/remaining on damage claims using the unpaid installment sums
    // (partially deducted installments keep their reduced remainder as due).
    for (const claimId of affectedClaims) {
      const claim = await first(env, "SELECT * FROM damage_claims WHERE id = ?", claimId);
      if (!claim) continue;
      const pending = await first(
        env,
        "SELECT COALESCE(SUM(amount), 0) AS remaining FROM damage_installments WHERE claim_id = ? AND status != 'مخصوم'",
        claimId
      );
      const remaining = money(pending?.remaining || 0);
      const paid = money(Math.max(0, Number(claim.driver_share || 0) - remaining));
      await run(
        env,
        "UPDATE damage_claims SET paid_amount = ?, remaining_amount = ?, updated_at = ? WHERE id = ?",
        paid, remaining, nowIso(), claimId
      );
    }
    await audit(env, user, "سند حافز", "صرف سند", current.voucher.voucher_no, `${current.voucher.total}`);
    return ok(await getVoucher(env, current.voucher.voucher_no));
  });
}

function differencesOrDamagesLabel(diffs, damages) {
  const parts = [];
  if (diffs) parts.push(`${diffs} فرق حافز`);
  if (damages) parts.push(`${damages} خصم تلفية`);
  return parts.length ? ` — ${parts.join(" و ")}` : "";
}
