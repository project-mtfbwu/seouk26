-- Owner-proof journals: the recovery phrase wrapped by a key only the person's passkey can
-- make (WebAuthn PRF). When set, accounts.sealed is '' and the server cannot open the journal.
ALTER TABLE accounts ADD COLUMN passkeys TEXT;
