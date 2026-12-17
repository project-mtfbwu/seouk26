-- People asking to join from the public front page. Plain text on purpose: the owner reads them.
CREATE TABLE access_requests (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL,
  name       TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  ip_hash    TEXT NOT NULL,          -- HMAC of the IP, only to limit requests per day
  status     TEXT NOT NULL DEFAULT 'pending', -- pending | approved | dismissed
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX access_requests_status ON access_requests (status, created_at);
CREATE INDEX access_requests_ip ON access_requests (ip_hash, created_at);
