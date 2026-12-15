-- Share links: one entry copied out of a journal, encrypted under a fresh random key that only the
-- link carries (after the #, which browsers never send to a server). The server stores ciphertext,
-- the kind (journal/note/task), expiry, and, only when the owner ticks "Show preview", a short
-- plaintext title/description for link previews.
CREATE TABLE shares (
  id          TEXT PRIMARY KEY,
  user_pubkey TEXT NOT NULL,
  kind        TEXT NOT NULL,
  ciphertext  TEXT NOT NULL,
  nonce       TEXT NOT NULL,
  media_count INTEGER NOT NULL DEFAULT 0,
  media_size  INTEGER NOT NULL DEFAULT 0,
  preview     TEXT,
  has_image   INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER
);
CREATE INDEX shares_owner ON shares (user_pubkey);
CREATE INDEX shares_expiry ON shares (expires_at) WHERE expires_at IS NOT NULL;
