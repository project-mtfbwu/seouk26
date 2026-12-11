-- Daily AI call counters per account, used only to cap cost and abuse.
-- Holds no content: day, public key, number of calls, seconds of audio.
CREATE TABLE ai_usage (
  day         TEXT    NOT NULL,          -- YYYY-MM-DD (UTC)
  user_pubkey TEXT    NOT NULL,
  calls       INTEGER NOT NULL DEFAULT 0,
  audio_sec   REAL    NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_pubkey)
);
