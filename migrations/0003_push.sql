-- HabitStack reminders (Web Push). No habit names or content: an opaque reminder id,
-- a local minute of the day, weekday mask / every-N-days, and the time zone.
CREATE TABLE push_subs (
  id          TEXT PRIMARY KEY,           -- hash of the push endpoint
  user_pubkey TEXT NOT NULL,
  endpoint    TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX push_subs_user ON push_subs (user_pubkey);
CREATE TABLE push_times (
  user_pubkey TEXT NOT NULL,
  rid         TEXT NOT NULL,              -- opaque reminder id (HMAC of the habit id)
  minute      INTEGER NOT NULL,           -- 0..1439, local time
  days        INTEGER NOT NULL,           -- bit 0 = Sunday … bit 6 = Saturday
  every       INTEGER NOT NULL DEFAULT 1, -- every N days (1 = use the weekday mask)
  start_day   INTEGER NOT NULL DEFAULT 0, -- days since 1970-01-01 of the start date, for every N days
  tz          TEXT NOT NULL,
  PRIMARY KEY (user_pubkey, rid)
);
CREATE INDEX push_times_due ON push_times (tz, minute);
