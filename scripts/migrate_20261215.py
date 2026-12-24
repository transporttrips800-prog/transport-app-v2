#!/usr/bin/env python3
"""Idempotent local D1 migration for 2026-12-15 feature additions.

Usage: python scripts/migrate_20261215.py [path-to-sqlite]
Preserves all existing rows and only adds missing columns/tables/defaults.
"""
import os
import re
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(
    ROOT, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject",
    "c6c9fe2e839a026d2bc28c3710008b8d91b43bb2bed7c7b18fa3ea4062dfb1a0.sqlite",
)

COLUMNS = {
    "inc_types": [
        ("payout_cycle", "TEXT DEFAULT 'monthly'"),
        ("payout_cycle_day", "INTEGER DEFAULT 1"),
    ],
    "trips": [
        ("trip_category", "TEXT DEFAULT 'داخلي'"),
        ("commission_amount", "REAL DEFAULT 0"),
        ("agent_name", "TEXT DEFAULT ''"),
        ("from_place_kind", "TEXT DEFAULT 'domestic'"),
        ("to_place_kind", "TEXT DEFAULT 'domestic'"),
        ("places_pending", "INTEGER DEFAULT 0"),
        ("approval_snapshot", "TEXT DEFAULT ''"),
    ],
    "vouchers": [
        ("gross_total", "REAL DEFAULT 0"),
        ("deductions_total", "REAL DEFAULT 0"),
        ("cycle_label", "TEXT DEFAULT ''"),
    ],
    "incentive_diffs": [
        ("settled_voucher_no", "TEXT DEFAULT ''"),
        ("settled_at", "TEXT DEFAULT ''"),
        ("settlement_voucher_no", "TEXT DEFAULT ''"),
    ],
    "expenses": [
        ("reimbursement_status", "TEXT DEFAULT ''"),
        ("reimbursed_amount", "REAL DEFAULT 0"),
        ("reimbursed_date", "TEXT DEFAULT ''"),
        ("customer_collected", "INTEGER DEFAULT 0"),
    ],
}


def normalize_place(value):
    text = str(value or "").strip()
    text = re.sub(r"[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]", "", text)
    text = re.sub(r"[أإآٱ]", "ا", text)
    text = text.replace("ى", "ي").replace("ة", "ه")
    text = text.replace("ؤ", "و").replace("ئ", "ي").replace("ء", "")
    text = re.sub(r"[-‐‑‒–—_/\\]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def main():
    db_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_DB
    if not os.path.exists(db_path):
        raise SystemExit(f"Database not found: {db_path}")
    with open(os.path.join(ROOT, "db", "schema.sql"), encoding="utf-8") as fh:
        schema = fh.read()
    marker = "-- 2026-12-15 feature additions"
    end_marker = "-- Defaults for the new administration screens"
    if marker not in schema or end_marker not in schema:
        raise SystemExit("Feature block markers missing from db/schema.sql")
    feature_sql = schema.split(marker, 1)[1].split(end_marker, 1)[0]
    feature_sql = feature_sql.split("\n", 1)[1]

    con = sqlite3.connect(db_path, timeout=30)
    con.row_factory = sqlite3.Row
    try:
        existing_tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        for table, columns in COLUMNS.items():
            if table not in existing_tables:
                continue
            current = {r[1] for r in con.execute(f"PRAGMA table_info({table})")}
            for name, ddl in columns:
                if name not in current:
                    con.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")
                    print(f"added {table}.{name}")

        for statement in feature_sql.split(";"):
            stmt = statement.strip()
            if stmt:
                con.execute(stmt)

        # Backfill pre-existing vouchers so their full incentive total stays
        # visible as the gross amount after gross_total/deductions_total exist.
        if "vouchers" in existing_tables:
            con.execute(
                "UPDATE vouchers SET gross_total = total WHERE (gross_total IS NULL OR gross_total = 0) AND total > 0 AND COALESCE(deductions_total, 0) = 0"
            )

        # Ensure all existing route places exist in the dictionary (as approved).
        rows = con.execute("SELECT from_place, to_place FROM trips").fetchall()
        names = set()
        for r in rows:
            for value in (r[0], r[1]):
                raw = str(value or "").strip()
                if raw:
                    names.add(raw)
        existing = {(r[0], r[1]) for r in con.execute("SELECT normalized, kind FROM place_dictionary")}
        for raw in sorted(names):
            norm = normalize_place(raw)
            if not norm:
                continue
            # Check if a domestic/foreign canonical with same normalized already exists.
            hit = con.execute(
                "SELECT kind FROM place_dictionary WHERE normalized = ? ORDER BY CASE status WHEN 'معتمد' THEN 0 ELSE 1 END, id LIMIT 1",
                (norm,),
            ).fetchone()
            if hit:
                continue
            con.execute(
                "INSERT OR IGNORE INTO place_dictionary (name, normalized, kind, country, status) VALUES (?, ?, 'domestic', 'السعودية', 'معتمد')",
                (raw, norm),
            )

        # Set place kinds / trip category on historical rows based on the dictionary.
        place_kind = {}
        for r in con.execute("SELECT normalized, kind FROM place_dictionary"):
            place_kind.setdefault(r["normalized"], r["kind"])
        for r in rows:
            pass
        trips = con.execute("SELECT id, from_place, to_place, trip_category, from_place_kind, to_place_kind FROM trips").fetchall()
        foreign_names = {"الكويت", "قطر", "الامارات", "البحرين", "عمان", "الاردن", "العراق", "مصر", "سوريا", "لبنان", "اليمن"}
        for t in trips:
            fk = place_kind.get(normalize_place(t["from_place"]), "domestic")
            tk = place_kind.get(normalize_place(t["to_place"]), "domestic")
            category = "دولي" if "foreign" in (fk, tk) else "داخلي"
            if t["from_place_kind"] != fk or t["to_place_kind"] != tk or t["trip_category"] != category:
                con.execute(
                    "UPDATE trips SET from_place_kind = ?, to_place_kind = ?, trip_category = ? WHERE id = ?",
                    (fk, tk, category, t["id"]),
                )
        con.commit()
        print("migration complete:", db_path)
        print("tables:", len([r for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")]))
    finally:
        con.close()


if __name__ == "__main__":
    main()
