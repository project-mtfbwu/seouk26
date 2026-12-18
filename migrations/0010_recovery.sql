-- User-consented support cases. No journal data, authentication tokens or recovery keys.
CREATE TABLE IF NOT EXISTS recovery_cases (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','dismissed','cancelled')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT,
  decision_nonce TEXT,
  owner_mail TEXT NOT NULL DEFAULT 'pending',
  user_mail TEXT
);
CREATE INDEX IF NOT EXISTS recovery_by_email ON recovery_cases(email, created_at DESC);
CREATE INDEX IF NOT EXISTS recovery_by_status ON recovery_cases(status, expires_at);
