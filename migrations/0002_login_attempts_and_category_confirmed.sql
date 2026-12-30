-- Counts recent failed logins per hashed client address (plus one global row).
CREATE TABLE IF NOT EXISTS login_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 1 = the user picked the category themselves, so "ทั่วไป" no longer means "not categorized yet".
ALTER TABLE transactions ADD COLUMN category_confirmed INTEGER NOT NULL DEFAULT 0;
