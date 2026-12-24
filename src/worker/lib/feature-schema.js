// Lazy, idempotent schema extension for features added on top of the base
// schema. Existing databases keep working without a manual migration step.
const ensured = new WeakSet();

const DDL = [
  `CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    start_at TEXT DEFAULT '',
    end_at TEXT DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    audience TEXT DEFAULT 'all',
    speed INTEGER DEFAULT 28,
    color TEXT DEFAULT '#0f766e',
    created_by TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'normal',
    link TEXT DEFAULT '',
    created_by INTEGER,
    created_by_name TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS message_recipients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    read_at TEXT DEFAULT '',
    replied_at TEXT DEFAULT '',
    reply_text TEXT DEFAULT '',
    ack_at TEXT DEFAULT '',
    ack_text TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(message_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_message_recipients_user ON message_recipients(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_message_recipients_message ON message_recipients(message_id)`,
  `CREATE TABLE IF NOT EXISTS trip_settlements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL,
    settlement_type TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    category TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    expense_id INTEGER,
    closed_by TEXT DEFAULT '',
    closed_at TEXT NOT NULL,
    reverted_by TEXT DEFAULT '',
    reverted_at TEXT DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_trip_settlements_trip ON trip_settlements(trip_id)`,
];

export async function ensureFeatureSchema(env) {
  if (!env?.DB) return;
  if (typeof env === "object") {
    if (ensured.has(env)) return;
    ensured.add(env);
  }
  for (const sql of DDL) {
    try {
      await env.DB.prepare(sql).run();
    } catch (error) {
      // A failed ensure must not be cached forever.
      if (typeof env === "object") ensured.delete(env);
      throw error;
    }
  }
}
