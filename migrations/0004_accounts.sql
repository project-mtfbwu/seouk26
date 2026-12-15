-- Sign-in (Cloudflare Access) keeps each person's journal key so any signed-in device opens it.
-- No e-mail is stored: id is an HMAC of the e-mail under a server secret; the phrase is sealed
-- with XChaCha20-Poly1305 under a key derived from that secret (wrangler secret ACCOUNT_SECRET).
CREATE TABLE accounts (
  id         TEXT PRIMARY KEY,
  sealed     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
