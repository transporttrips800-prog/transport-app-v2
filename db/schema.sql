-- Transport App v2 — D1 schema
-- Arabic UI, English column names.
-- All money columns are REAL; dates are ISO strings (YYYY-MM-DD).
-- Run: wrangler d1 execute transport-db --file=db/schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'محاسب',
  manager_id INTEGER,
  driver_id INTEGER,
  status TEXT NOT NULL DEFAULT 'نشط',
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  password_algo TEXT NOT NULL DEFAULT 'sha256',
  default_rate REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS counters (
  key TEXT PRIMARY KEY,
  type INTEGER NOT NULL,
  period INTEGER NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS levels (
  name TEXT PRIMARY KEY,
  permissions TEXT DEFAULT '',
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  supervisor_id INTEGER,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS trucks (
  id INTEGER PRIMARY KEY,
  plate TEXT DEFAULT '',
  make TEXT DEFAULT '',
  model TEXT DEFAULT '',
  year INTEGER,
  registration TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  root_id INTEGER,
  opening_balance REAL DEFAULT 0,
  opening_date TEXT DEFAULT '',
  grace_days INTEGER DEFAULT 0,
  supply_account TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS customer_roots (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT DEFAULT '',
  status TEXT DEFAULT 'نشط',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS accountants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  branch TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS prices (
  id INTEGER PRIMARY KEY,
  from_place TEXT DEFAULT '',
  to_place TEXT DEFAULT '',
  price REAL DEFAULT 0,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS inc_types (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  rate REAL DEFAULT 0,
  active INTEGER DEFAULT 1,
  is_default INTEGER DEFAULT 0,
  sort_order INTEGER DEFAULT 0,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS orders (
  order_no TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  accountant TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  total REAL DEFAULT 0,
  discount REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'مكتمل',
  trip_count INTEGER DEFAULT 0,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(date);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS order_trips (
  order_no TEXT NOT NULL,
  trip_id INTEGER NOT NULL,
  supplied_amount REAL DEFAULT 0,
  discount REAL DEFAULT 0,
  PRIMARY KEY (order_no, trip_id)
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY,
  trip_no INTEGER,
  date TEXT NOT NULL,
  year INTEGER,
  driver_id INTEGER,
  truck_id INTEGER,
  customer_id INTEGER,
  from_place TEXT DEFAULT '',
  to_place TEXT DEFAULT '',
  client_type TEXT DEFAULT 'خارجي',
  amount REAL DEFAULT 0,
  net_amount REAL DEFAULT 0,
  supply_amount REAL DEFAULT 0,
  expenses REAL DEFAULT 0,
  incentive_type TEXT DEFAULT '',
  incentive_rate REAL DEFAULT 0,
  incentive_value REAL DEFAULT 0,
  manager_incentive REAL DEFAULT 0,
  supervisor_incentive REAL DEFAULT 0,
  trip_status TEXT DEFAULT 'جديدة',
  approval_status TEXT DEFAULT 'بانتظار الاعتماد',
  supply_status TEXT DEFAULT 'لم يتم التوريد',
  incentive_status TEXT DEFAULT 'لم تصرف',
  close_status TEXT DEFAULT '',
  payment_method TEXT DEFAULT 'آجل',
  order_no TEXT,
  receipt_no TEXT,
  voucher_no TEXT,
  delivery_date TEXT DEFAULT '',
  approval_date TEXT DEFAULT '',
  close_date TEXT DEFAULT '',
  cancel_date TEXT DEFAULT '',
  cancel_reason TEXT DEFAULT '',
  approved_by TEXT DEFAULT '',
  closed_by TEXT DEFAULT '',
  canceled_by TEXT DEFAULT '',
  previous_status TEXT DEFAULT '',
  driver_received TEXT DEFAULT 'لا',
  fixed_rate REAL,
  fixed_manager_rate REAL,
  fixed_supervisor_rate REAL,
  fixed_client_type TEXT,
  supervisor TEXT DEFAULT '',
  manager TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_trips_date ON trips(date);
CREATE INDEX IF NOT EXISTS idx_trips_driver ON trips(driver_id);
CREATE INDEX IF NOT EXISTS idx_trips_truck ON trips(truck_id);
CREATE INDEX IF NOT EXISTS idx_trips_order ON trips(order_no);
CREATE INDEX IF NOT EXISTS idx_trips_receipt ON trips(receipt_no);
CREATE INDEX IF NOT EXISTS idx_trips_voucher ON trips(voucher_no);
CREATE INDEX IF NOT EXISTS idx_trips_approval ON trips(approval_status);
CREATE INDEX IF NOT EXISTS idx_trips_supply ON trips(supply_status);

CREATE TABLE IF NOT EXISTS receipts (
  receipt_no TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  order_no TEXT,
  amount REAL DEFAULT 0,
  office_fee REAL DEFAULT 0,
  payment_method TEXT DEFAULT '',
  recipient TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_receipts_date ON receipts(date);
CREATE INDEX IF NOT EXISTS idx_receipts_order ON receipts(order_no);

CREATE TABLE IF NOT EXISTS receipt_trips (
  receipt_no TEXT NOT NULL,
  trip_id INTEGER NOT NULL,
  received_amount REAL DEFAULT 0,
  PRIMARY KEY (receipt_no, trip_id),
  FOREIGN KEY (receipt_no) REFERENCES receipts(receipt_no) ON DELETE CASCADE,
  FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vouchers (
  voucher_no TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  driver_id INTEGER,
  accountant TEXT DEFAULT '',
  requested_by TEXT DEFAULT '',
  total REAL DEFAULT 0,
  trip_count INTEGER DEFAULT 0,
  settlement_count INTEGER DEFAULT 0,
  carried_diff REAL DEFAULT 0,
  status TEXT DEFAULT 'بانتظار الصرف',
  paid_at TEXT DEFAULT '',
  paid_by TEXT DEFAULT '',
  payment_no TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_vouchers_date ON vouchers(date);
CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(status);

CREATE TABLE IF NOT EXISTS voucher_trips (
  voucher_no TEXT NOT NULL,
  trip_id INTEGER NOT NULL,
  incentive_value REAL DEFAULT 0,
  PRIMARY KEY (voucher_no, trip_id),
  FOREIGN KEY (voucher_no) REFERENCES vouchers(voucher_no) ON DELETE CASCADE,
  FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS incentive_diffs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_no TEXT,
  trip_id INTEGER,
  amount REAL DEFAULT 0,
  diff_type TEXT DEFAULT '',
  status TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY,
  trip_id INTEGER,
  category TEXT DEFAULT '',
  payment_method TEXT DEFAULT '',
  affects_incentive INTEGER DEFAULT 0,
  amount REAL DEFAULT 0,
  truck_id INTEGER,
  reference TEXT DEFAULT '',
  date TEXT DEFAULT '',
  deduct_from_customer INTEGER DEFAULT 0,
  driver_id INTEGER,
  scope TEXT DEFAULT '',
  borne_by TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_expenses_trip ON expenses(trip_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);

CREATE TABLE IF NOT EXISTS oil (
  id INTEGER PRIMARY KEY,
  plate INTEGER,
  workshop TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  interval INTEGER DEFAULT 0,
  next_reading REAL DEFAULT 0,
  date TEXT DEFAULT '',
  cost REAL DEFAULT 0,
  driver TEXT DEFAULT '',
  odometer_reading REAL DEFAULT 0,
  filter TEXT DEFAULT '',
  oil_type TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS odometer (
  id INTEGER PRIMARY KEY,
  truck_id INTEGER,
  reading REAL DEFAULT 0,
  date TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY,
  driver_id INTEGER,
  truck_id INTEGER,
  from_date TEXT DEFAULT '',
  to_date TEXT DEFAULT '',
  status TEXT DEFAULT 'نشط',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS approval_log (
  id INTEGER PRIMARY KEY,
  trip_id INTEGER,
  trip_no INTEGER,
  action TEXT DEFAULT '',
  incentive REAL DEFAULT 0,
  expenses REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  date TEXT DEFAULT '',
  by_user TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user TEXT DEFAULT '',
  type TEXT DEFAULT '',
  operation TEXT DEFAULT '',
  ref TEXT DEFAULT '',
  details TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_type ON audit(type);

CREATE TABLE IF NOT EXISTS wa_templates (
  type TEXT PRIMARY KEY,
  title TEXT DEFAULT '',
  text TEXT DEFAULT '',
  updated_by TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);

-- For any future/legacy collection not yet normalised.
CREATE TABLE IF NOT EXISTS legacy_records (
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (collection, id)
);

-- Defaults for the new administration screens. Existing values are kept.
INSERT OR IGNORE INTO settings (key, value, notes) VALUES
  ('حقوق_النشر', 'جميع الحقوق محفوظة — شركة ثمان مائة لصناعة الورق', 'تظهر في الواجهة وتذييل المطبوعات'),
  ('هاتف_الشركة', '', 'هاتف الشركة'),
  ('عنوان_الشركة', '', 'عنوان الشركة'),
  ('البريد_الإلكتروني', '', 'بريد الشركة'),
  ('الموقع_الإلكتروني', '', 'موقع الشركة'),
  ('شعار_الشركة', '', 'رابط أو Data URL لشعار الشركة'),
  ('اعلان_نص', 'مرحبًا بكم في نظام رحلات الشاحنات — يرجى متابعة الرحلات والتوريدات أولًا بأول.', 'نص الشريط المتحرك في بوابة الموظفين'),
  ('اعلان_مفعل', '1', '1 لتفعيل شريط الإعلانات'),
  ('اعلان_سرعة', '28', 'مدة الحركة بالثواني (كلما زاد الرقم كانت أبطأ)'),
  ('اعلان_لون', '#0f766e', 'لون خلفية شريط الإعلانات');
