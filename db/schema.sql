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
  is_programmer INTEGER NOT NULL DEFAULT 0,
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
  payout_cycle TEXT DEFAULT 'monthly',
  payout_cycle_day INTEGER DEFAULT 1,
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
  trip_category TEXT DEFAULT 'داخلي',
  commission_amount REAL DEFAULT 0,
  agent_name TEXT DEFAULT '',
  from_place_kind TEXT DEFAULT 'domestic',
  to_place_kind TEXT DEFAULT 'domestic',
  places_pending INTEGER DEFAULT 0,
  approval_snapshot TEXT DEFAULT '',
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
  gross_total REAL DEFAULT 0,
  deductions_total REAL DEFAULT 0,
  cycle_label TEXT DEFAULT '',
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
  settled_voucher_no TEXT DEFAULT '',
  settled_at TEXT DEFAULT '',
  settlement_voucher_no TEXT DEFAULT '',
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
  reimbursement_status TEXT DEFAULT '',
  reimbursed_amount REAL DEFAULT 0,
  reimbursed_date TEXT DEFAULT '',
  customer_collected INTEGER DEFAULT 0,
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
  actor_user_id INTEGER,
  actor_is_programmer INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_type ON audit(type);
CREATE INDEX IF NOT EXISTS idx_audit_actor_programmer ON audit(actor_is_programmer);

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

-- 2026-12-15 feature additions: places, incentives, damages, audit.
CREATE TABLE IF NOT EXISTS place_dictionary (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  normalized TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'domestic',
  country TEXT DEFAULT '',
  status TEXT DEFAULT 'معتمد',
  aliases TEXT DEFAULT '',
  usage_count INTEGER DEFAULT 0,
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_place_dictionary_norm_kind ON place_dictionary(normalized, kind);

CREATE TABLE IF NOT EXISTS incentive_rules (
  id INTEGER PRIMARY KEY,
  beneficiary_type TEXT NOT NULL,
  inc_type TEXT DEFAULT '*',
  name TEXT DEFAULT '',
  category TEXT DEFAULT 'all',
  rate REAL DEFAULT 0,
  base_mode TEXT DEFAULT '',
  active INTEGER DEFAULT 1,
  effective_from TEXT NOT NULL,
  effective_to TEXT DEFAULT '',
  payout_cycle TEXT DEFAULT '',
  cycle_day INTEGER DEFAULT 1,
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_incentive_rules_version ON incentive_rules(beneficiary_type, inc_type, category, effective_from);

CREATE TABLE IF NOT EXISTS damage_claims (
  id INTEGER PRIMARY KEY,
  claim_no TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  trip_id INTEGER,
  customer_id INTEGER,
  driver_id INTEGER,
  description TEXT DEFAULT '',
  total_amount REAL DEFAULT 0,
  company_share REAL DEFAULT 0,
  driver_share REAL DEFAULT 0,
  status TEXT DEFAULT 'بانتظار الاعتماد',
  installments_count INTEGER DEFAULT 1,
  paid_amount REAL DEFAULT 0,
  remaining_amount REAL DEFAULT 0,
  borne_by TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT DEFAULT '',
  approved_by TEXT DEFAULT '',
  approved_at TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_damage_claims_driver ON damage_claims(driver_id);

CREATE TABLE IF NOT EXISTS damage_installments (
  id INTEGER PRIMARY KEY,
  claim_id INTEGER NOT NULL,
  seq INTEGER DEFAULT 1,
  amount REAL DEFAULT 0,
  status TEXT DEFAULT 'مستحق',
  voucher_no TEXT DEFAULT '',
  deducted_at TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_damage_installments_claim ON damage_installments(claim_id);

CREATE TABLE IF NOT EXISTS voucher_adjustments (
  id INTEGER PRIMARY KEY,
  voucher_no TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id INTEGER,
  claim_id INTEGER,
  description TEXT DEFAULT '',
  amount REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_voucher_adjustments_voucher ON voucher_adjustments(voucher_no);

CREATE TABLE IF NOT EXISTS settlement_vouchers (
  id INTEGER PRIMARY KEY,
  voucher_no TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  settlement_type TEXT DEFAULT '',
  driver_id INTEGER,
  amount REAL DEFAULT 0,
  reference TEXT DEFAULT '',
  description TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'مسجل',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_notes (
  id INTEGER PRIMARY KEY,
  finding_key TEXT NOT NULL,
  family TEXT DEFAULT '',
  level TEXT DEFAULT '',
  note TEXT DEFAULT '',
  status TEXT DEFAULT 'ملاحظة',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_notes_finding ON audit_notes(finding_key);

CREATE TABLE IF NOT EXISTS audit_settlements (
  id INTEGER PRIMARY KEY,
  settlement_no TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  finding_key TEXT DEFAULT '',
  family TEXT DEFAULT '',
  ref TEXT DEFAULT '',
  description TEXT DEFAULT '',
  debit_account TEXT DEFAULT '',
  credit_account TEXT DEFAULT '',
  amount REAL DEFAULT 0,
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'مسجل',
  created_by TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Defaults for places and incentive rules (idempotent).
INSERT OR IGNORE INTO place_dictionary (name, normalized, kind, country, status) VALUES
  ('جدة', 'جده', 'domestic', 'السعودية', 'معتمد'),
  ('الرياض', 'الرياض', 'domestic', 'السعودية', 'معتمد'),
  ('الدمام', 'الدمام', 'domestic', 'السعودية', 'معتمد'),
  ('المدينة', 'المدينه', 'domestic', 'السعودية', 'معتمد'),
  ('مكة', 'مكه', 'domestic', 'السعودية', 'معتمد'),
  ('الطائف', 'الطايف', 'domestic', 'السعودية', 'معتمد'),
  ('القصيم', 'القصيم', 'domestic', 'السعودية', 'معتمد'),
  ('بريدة', 'بريده', 'domestic', 'السعودية', 'معتمد'),
  ('عنيزة', 'عنيزه', 'domestic', 'السعودية', 'معتمد'),
  ('حائل', 'حايل', 'domestic', 'السعودية', 'معتمد'),
  ('الخرج', 'الخرج', 'domestic', 'السعودية', 'معتمد'),
  ('سدير', 'سدير', 'domestic', 'السعودية', 'معتمد'),
  ('رابغ', 'رابغ', 'domestic', 'السعودية', 'معتمد'),
  ('ينبع', 'ينبع', 'domestic', 'السعودية', 'معتمد'),
  ('الجبيل', 'الجبيل', 'domestic', 'السعودية', 'معتمد'),
  ('صعبر', 'صعبر', 'domestic', 'السعودية', 'معتمد'),
  ('أبها', 'ابها', 'domestic', 'السعودية', 'معتمد'),
  ('تبوك', 'تبوك', 'domestic', 'السعودية', 'معتمد'),
  ('نجران', 'نجران', 'domestic', 'السعودية', 'معتمد'),
  ('جيزان', 'جيزان', 'domestic', 'السعودية', 'معتمد'),
  ('الأحساء', 'الاحساء', 'domestic', 'السعودية', 'معتمد'),
  ('الهفوف', 'الهفوف', 'domestic', 'السعودية', 'معتمد'),
  ('الجوف', 'الجوف', 'domestic', 'السعودية', 'معتمد'),
  ('سكاكا', 'سكاكا', 'domestic', 'السعودية', 'معتمد'),
  ('عرعر', 'عرعر', 'domestic', 'السعودية', 'معتمد'),
  ('الباحة', 'الباحه', 'domestic', 'السعودية', 'معتمد'),
  ('الكويت', 'الكويت', 'foreign', 'الكويت', 'معتمد'),
  ('قطر', 'قطر', 'foreign', 'قطر', 'معتمد'),
  ('الإمارات', 'الامارات', 'foreign', 'الإمارات', 'معتمد'),
  ('البحرين', 'البحرين', 'foreign', 'البحرين', 'معتمد'),
  ('عمان', 'عمان', 'foreign', 'عمان', 'معتمد'),
  ('الأردن', 'الاردن', 'foreign', 'الأردن', 'معتمد'),
  ('العراق', 'العراق', 'foreign', 'العراق', 'معتمد'),
  ('مصر', 'مصر', 'foreign', 'مصر', 'معتمد'),
  ('سوريا', 'سوريا', 'foreign', 'سوريا', 'معتمد'),
  ('لبنان', 'لبنان', 'foreign', 'لبنان', 'معتمد'),
  ('اليمن', 'اليمن', 'foreign', 'اليمن', 'معتمد');

INSERT OR IGNORE INTO incentive_rules
  (beneficiary_type, inc_type, name, category, rate, base_mode, active, effective_from, payout_cycle, cycle_day, notes)
SELECT 'driver', it.name, it.name, 'all', COALESCE(it.rate, 0), 'after_expenses_commission', COALESCE(it.active, 1),
       '2026-01-01T00:00:00.000Z', COALESCE(it.payout_cycle, 'monthly'), COALESCE(it.payout_cycle_day, 1), 'قاعدة افتراضية مشتقة من نوع الحافز'
  FROM inc_types it;

INSERT OR IGNORE INTO incentive_rules
  (beneficiary_type, inc_type, name, category, rate, base_mode, active, effective_from, payout_cycle, cycle_day, notes)
SELECT 'supervisor', '*', 'حافز المشرف', 'all',
       CAST(COALESCE((SELECT value FROM settings WHERE key = 'نسبة_المشرف'), '0') AS REAL),
       'after_driver', 1, '2026-01-01T00:00:00.000Z', 'monthly', 1, 'قاعدة افتراضية'

UNION ALL
SELECT 'manager', '*', 'حافز المدير', 'all',
       CAST(COALESCE((SELECT value FROM settings WHERE key = 'نسبة_المدير'), '0') AS REAL),
       'after_supervisor', 1, '2026-01-01T00:00:00.000Z', 'monthly', 1, 'قاعدة افتراضية';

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

-- Feature block: announcements, targeted messages, trip settlement
CREATE TABLE IF NOT EXISTS announcements (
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
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  link TEXT DEFAULT '',
  created_by INTEGER,
  created_by_name TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS message_recipients (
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
);
CREATE INDEX IF NOT EXISTS idx_message_recipients_user ON message_recipients(user_id);
CREATE INDEX IF NOT EXISTS idx_message_recipients_message ON message_recipients(message_id);
CREATE TABLE IF NOT EXISTS trip_settlements (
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
);
CREATE INDEX IF NOT EXISTS idx_trip_settlements_trip ON trip_settlements(trip_id);
