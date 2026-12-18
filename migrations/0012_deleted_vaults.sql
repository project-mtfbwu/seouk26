-- Minimal pseudonymous revocation record: prevents old devices from recreating deleted journals.
CREATE TABLE IF NOT EXISTS deleted_vaults (
  pubkey TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('deleting','deleted')),
  started_at INTEGER NOT NULL, finished_at INTEGER, account_id TEXT
);
CREATE TRIGGER IF NOT EXISTS guard_deleted_notes_insert BEFORE INSERT ON notes WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_notes_update BEFORE UPDATE ON notes WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_blobs_insert BEFORE INSERT ON blobs WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_blobs_update BEFORE UPDATE ON blobs WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_shares_insert BEFORE INSERT ON shares WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_shares_update BEFORE UPDATE ON shares WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_ai_usage_insert BEFORE INSERT ON ai_usage WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_ai_usage_update BEFORE UPDATE ON ai_usage WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_push_subs_insert BEFORE INSERT ON push_subs WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_push_subs_update BEFORE UPDATE ON push_subs WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_push_times_insert BEFORE INSERT ON push_times WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleted_push_times_update BEFORE UPDATE ON push_times WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE pubkey=NEW.user_pubkey) BEGIN SELECT RAISE(ABORT,'vault deleted'); END;

CREATE UNIQUE INDEX IF NOT EXISTS deleting_account_id ON deleted_vaults(account_id) WHERE account_id IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS guard_deleting_account_insert BEFORE INSERT ON accounts WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE account_id=NEW.id AND status='deleting') BEGIN SELECT RAISE(ABORT,'account deletion in progress'); END;
CREATE TRIGGER IF NOT EXISTS guard_deleting_account_update BEFORE UPDATE ON accounts WHEN EXISTS(SELECT 1 FROM deleted_vaults WHERE account_id=NEW.id AND status='deleting') BEGIN SELECT RAISE(ABORT,'account deletion in progress'); END;
