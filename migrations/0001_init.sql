-- Everything a user writes lives inside `ciphertext`. Type, title, body, tags,
-- task state, mood, attachment list: all encrypted on the device first.
CREATE TABLE notes (
  id          TEXT PRIMARY KEY,
  user_pubkey TEXT    NOT NULL,          -- hex Ed25519 public key = the account
  ciphertext  TEXT    NOT NULL,          -- base64 XChaCha20-Poly1305 output
  nonce       TEXT    NOT NULL,          -- base64 24-byte nonce
  deleted     INTEGER NOT NULL DEFAULT 0,-- tombstone so other devices learn of deletes
  updated_at  INTEGER NOT NULL,          -- client clock, ms; last-writer-wins
  server_seq  INTEGER NOT NULL           -- server clock, ms; drives incremental pull
);
CREATE INDEX notes_user_seq ON notes (user_pubkey, server_seq);

-- One row per encrypted media object in R2 (key = "<pubkey>/<id>").
CREATE TABLE blobs (
  id          TEXT PRIMARY KEY,
  user_pubkey TEXT    NOT NULL,
  size        INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX blobs_user ON blobs (user_pubkey);
