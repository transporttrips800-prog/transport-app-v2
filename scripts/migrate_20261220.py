#!/usr/bin/env python3
"""Idempotent local D1 migration for the hidden programmer account.

Usage: python scripts/migrate_20261220.py [path-to-sqlite]
Adds users.is_programmer and audit actor columns, converts the existing admin
(id=1) into a normal admin, and creates the hidden programmer account farid.
"""
import hashlib
import os
import secrets
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(
    ROOT, ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject",
    "c6c9fe2e839a026d2bc28c3710008b8d91b43bb2bed7c7b18fa3ea4062dfb1a0.sqlite",
)

PROGRAMMER_LOGIN = "farid"
PROGRAMMER_NAME = "المبرمج"
PROGRAMMER_ROLE = "مبرمج"
PROGRAMMER_PASSWORD = "Farid@1982"


def hash_password(password, salt):
    # Cloudflare Workers supports PBKDF2 up to 100000 iterations.
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100000, dklen=32)
    return digest.hex()


def ensure_column(con, table, name, ddl):
    existing_tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if table not in existing_tables:
        return False
    current = {r[1] for r in con.execute(f"PRAGMA table_info({table})")}
    if name in current:
        return False
    con.execute(f'ALTER TABLE "{table}" ADD COLUMN {name} {ddl}')
    print(f"added {table}.{name}")
    return True


def main():
    db_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_DB
    if not os.path.exists(db_path):
        raise SystemExit(f"Database not found: {db_path}")
    con = sqlite3.connect(db_path, timeout=30)
    try:
        ensure_column(con, "users", "is_programmer", "INTEGER NOT NULL DEFAULT 0")
        ensure_column(con, "audit", "actor_user_id", "INTEGER")
        ensure_column(con, "audit", "actor_is_programmer", "INTEGER NOT NULL DEFAULT 0")
        con.execute("CREATE INDEX IF NOT EXISTS idx_audit_actor_programmer ON audit(actor_is_programmer)")

        # The legacy id=1 admin keeps its history, sessions, and references as a
        # normal system admin with every non-programmer permission.
        con.execute("UPDATE users SET is_programmer = 0 WHERE CAST(login AS TEXT) != ?", (PROGRAMMER_LOGIN,))

        existing = con.execute(
            "SELECT id, is_programmer FROM users WHERE CAST(login AS TEXT) = ?",
            (PROGRAMMER_LOGIN,),
        ).fetchone()
        if existing:
            user_id = existing[0]
            con.execute(
                "UPDATE users SET is_programmer = 1, status = 'نشط' WHERE id = ?",
                (user_id,),
            )
            print(f"programmer account already exists: id={user_id}")
        else:
            next_id = con.execute("SELECT COALESCE(MAX(id), 0) + 1 FROM users").fetchone()[0]
            salt = secrets.token_hex(8)
            password_hash = hash_password(PROGRAMMER_PASSWORD, salt)
            con.execute(
                """INSERT INTO users (id, login, name, email, phone, role, manager_id, driver_id, status,
                       is_programmer, password_hash, salt, password_algo, default_rate, notes, created_at, updated_at)
                   VALUES (?, ?, ?, '', '', ?, NULL, NULL, 'نشط', 1, ?, ?, 'pbkdf2', 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)""",
                (
                    next_id,
                    PROGRAMMER_LOGIN,
                    PROGRAMMER_NAME,
                    PROGRAMMER_ROLE,
                    password_hash,
                    salt,
                    "حساب المبرمج المخفي — يملك جميع الصلاحيات ولا يظهر إلا لصاحبه",
                ),
            )
            print(f"created programmer account: id={next_id}, login={PROGRAMMER_LOGIN}")

        con.commit()
        row = con.execute(
            "SELECT id, login, name, role, status, is_programmer FROM users WHERE CAST(login AS TEXT) = ?",
            (PROGRAMMER_LOGIN,),
        ).fetchone()
        print("programmer:", row)
        print("users:", con.execute("SELECT COUNT(*) FROM users").fetchone()[0])
        for table in ("users", "audit"):
            print(f"{table} columns:", [r[1] for r in con.execute(f"PRAGMA table_info({table})")])
    finally:
        con.close()


if __name__ == "__main__":
    main()
