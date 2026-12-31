-- Additive, non-destructive migration (preserves 100% of existing transactions & users)
-- 1. Support self-transfers excluded from expense/income/budget totals without rebuilding transactions
ALTER TABLE transactions ADD COLUMN is_transfer INTEGER NOT NULL DEFAULT 0;

-- 2. Server-side per-user auto-categorize & transfer rules shared across Web + Android auto-sync
CREATE TABLE IF NOT EXISTS category_rules (
  user_id TEXT NOT NULL,
  recipient_key TEXT NOT NULL,
  category TEXT NOT NULL,
  is_transfer INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, recipient_key)
);
