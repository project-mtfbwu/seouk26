-- Monotonic sequence allocation for new writes; older equal timestamps are paged by id.
CREATE TABLE IF NOT EXISTS sync_sequence(id INTEGER PRIMARY KEY CHECK(id=1),seq INTEGER NOT NULL);
INSERT OR IGNORE INTO sync_sequence(id,seq) SELECT 1,COALESCE(MAX(server_seq),0) FROM notes;
CREATE INDEX IF NOT EXISTS notes_user_seq_id ON notes(user_pubkey,server_seq,id);
