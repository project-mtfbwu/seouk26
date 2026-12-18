-- Non-OTP notification metadata. Never store a login code or journal content.
CREATE TABLE IF NOT EXISTS mail_outbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('request','joined','approved')),
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','accepted','retry','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  lease TEXT,
  recipient TEXT,
  updated_at INTEGER NOT NULL,
  error_code TEXT
);
CREATE INDEX IF NOT EXISTS mail_outbox_due ON mail_outbox(status,next_at);
CREATE INDEX IF NOT EXISTS mail_outbox_created ON mail_outbox(created_at DESC);
-- OTP send results only; never retain the code or message text for retry.
CREATE TABLE IF NOT EXISTS otp_delivery (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, status TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, error_code TEXT
);
CREATE INDEX IF NOT EXISTS otp_delivery_created ON otp_delivery(created_at DESC);
