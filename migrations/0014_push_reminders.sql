-- Explicit one-shot dates and habit end dates; existing task rows used every=366.
ALTER TABLE push_times ADD COLUMN once_day INTEGER;
ALTER TABLE push_times ADD COLUMN end_day INTEGER;
UPDATE push_times SET once_day=start_day, every=1 WHERE every=366;
-- Remember per-device reminder occurrences to prevent duplicate cron pushes.
CREATE TABLE push_receipts (
  sub_id TEXT NOT NULL REFERENCES push_subs(id) ON DELETE CASCADE,
  rid TEXT NOT NULL,
  local_day INTEGER NOT NULL,
  minute INTEGER NOT NULL,
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY(sub_id,rid,local_day,minute)
);
CREATE INDEX push_receipts_age ON push_receipts(claimed_at);
-- Also remove receipt records when a subscription is reassigned to another vault.
CREATE TRIGGER push_receipts_reassign AFTER UPDATE OF user_pubkey ON push_subs
WHEN OLD.user_pubkey != NEW.user_pubkey BEGIN
  DELETE FROM push_receipts WHERE sub_id=OLD.id;
END;
