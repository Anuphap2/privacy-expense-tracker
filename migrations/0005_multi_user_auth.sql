-- Multi-user accounts (Google OAuth, simple username/password, 1-tap guest, and legacy owner)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  auth_provider TEXT NOT NULL DEFAULT 'local',
  google_sub TEXT UNIQUE,
  email TEXT UNIQUE,
  username TEXT UNIQUE,
  password_hash TEXT,
  display_name TEXT,
  avatar_url TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Short-lived single-use codes for Android external browser OAuth handoff
CREATE TABLE IF NOT EXISTS android_auth_codes (
  code TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- Rebuild transactions with user_id scoping and per-user slip_hash uniqueness
-- Preserves 100% of existing single-user rows under user_id = 'owner'
CREATE TABLE IF NOT EXISTS transactions_v2 (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  amount REAL NOT NULL,
  type TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('income', 'expense')),
  category TEXT NOT NULL DEFAULT 'ทั่วไป',
  note TEXT,
  slip_hash TEXT,
  source TEXT,
  transaction_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  category_confirmed INTEGER NOT NULL DEFAULT 0
);

INSERT INTO transactions_v2 (
  id, user_id, amount, type, category, note, slip_hash, source, transaction_date, created_at, category_confirmed
)
SELECT
  id, 'owner', amount, type, category, note, slip_hash, source, transaction_date, created_at, COALESCE(category_confirmed, 0)
FROM transactions;

DROP TABLE transactions;
ALTER TABLE transactions_v2 RENAME TO transactions;

CREATE INDEX IF NOT EXISTS idx_transactions_user_date
  ON transactions(user_id, transaction_date DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_slip_hash
  ON transactions(user_id, slip_hash)
  WHERE slip_hash IS NOT NULL;

-- Rebuild app_settings with composite (user_id, key) primary key
CREATE TABLE IF NOT EXISTS app_settings_v2 (
  user_id TEXT NOT NULL DEFAULT 'owner',
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);

INSERT INTO app_settings_v2 (user_id, key, value, updated_at)
SELECT 'owner', key, value, updated_at
FROM app_settings;

DROP TABLE app_settings;
ALTER TABLE app_settings_v2 RENAME TO app_settings;
