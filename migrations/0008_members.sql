-- Who may use seouk26 (anyone can get a login code; only members get in), and a log of every decision.
CREATE TABLE IF NOT EXISTS members (
  email   TEXT PRIMARY KEY,
  status  TEXT NOT NULL DEFAULT 'approved', -- approved | removed
  via     TEXT NOT NULL,                    -- auto | owner | seed
  by_email TEXT,                            -- who approved (owner e-mail), null for auto
  at      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS access_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  email   TEXT NOT NULL,
  action  TEXT NOT NULL,                    -- requested | auto-approved | approved | dismissed | removed | restored
  by_email TEXT,
  at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS access_log_at ON access_log (at DESC);
