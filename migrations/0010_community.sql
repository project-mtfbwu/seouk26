-- Community (open, moderated). Unlike the journal, what is in these tables is NOT end-to-end
-- encrypted: it is what a person chose to share with every member, and the owner moderates it.
-- People are known here by uid = HMAC of their login e-mail (the same id as accounts.id), never
-- by e-mail. pubkey is the journal key they last used, so pushes reach their devices.
CREATE TABLE IF NOT EXISTS profiles (
  uid        TEXT PRIMARY KEY,
  pubkey     TEXT NOT NULL,
  handle     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name       TEXT NOT NULL DEFAULT '',
  bio        TEXT NOT NULL DEFAULT '',
  about      TEXT NOT NULL DEFAULT '{}',   -- only the fields the person set to "Community"
  photo      TEXT,                         -- community media id
  status     TEXT NOT NULL DEFAULT 'active', -- active | suspended
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS profiles_pubkey ON profiles (pubkey);

CREATE TABLE IF NOT EXISTS follows (
  uid     TEXT NOT NULL,
  follows TEXT NOT NULL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (uid, follows)
);
CREATE INDEX IF NOT EXISTS follows_rev ON follows (follows);

CREATE TABLE IF NOT EXISTS posts (
  id         TEXT PRIMARY KEY,
  uid        TEXT NOT NULL,
  kind       TEXT NOT NULL,                -- post | checkin
  text       TEXT NOT NULL DEFAULT '',
  meta       TEXT NOT NULL DEFAULT '{}',   -- checkin: {habit, icon, minutes, day, streak}
  media      TEXT NOT NULL DEFAULT '[]',   -- [{id, kind, mime, w?, h?, dur?}]
  group_id   TEXT,
  day        TEXT,                         -- the poster's local YYYY-MM-DD (check-ins)
  created_at INTEGER NOT NULL,
  hidden     INTEGER NOT NULL DEFAULT 0,   -- 1 = hidden by a moderator or the safety check
  flagged    TEXT
);
CREATE INDEX IF NOT EXISTS posts_time ON posts (created_at DESC);
CREATE INDEX IF NOT EXISTS posts_uid ON posts (uid, created_at DESC);
CREATE INDEX IF NOT EXISTS posts_group ON posts (group_id, day);

CREATE TABLE IF NOT EXISTS boosts (
  post_id TEXT NOT NULL,
  uid     TEXT NOT NULL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (post_id, uid)
);

CREATE TABLE IF NOT EXISTS comments (
  id         TEXT PRIMARY KEY,
  post_id    TEXT NOT NULL,
  uid        TEXT NOT NULL,
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  hidden     INTEGER NOT NULL DEFAULT 0,
  flagged    TEXT
);
CREATE INDEX IF NOT EXISTS comments_post ON comments (post_id, created_at);

CREATE TABLE IF NOT EXISTS blocks (
  uid     TEXT NOT NULL,
  blocked TEXT NOT NULL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (uid, blocked)
);

CREATE TABLE IF NOT EXISTS reports (
  id         TEXT PRIMARY KEY,
  by_uid     TEXT NOT NULL,                -- 'auto' for the safety check
  target     TEXT NOT NULL,                -- post | comment | person
  target_id  TEXT NOT NULL,
  reason     TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'open', -- open | done
  action     TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX IF NOT EXISTS reports_open ON reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS groups (
  id         TEXT PRIMARY KEY,
  owner_uid  TEXT NOT NULL,
  title      TEXT NOT NULL,
  icon       TEXT NOT NULL DEFAULT '',
  color      TEXT NOT NULL DEFAULT 'accent',
  minutes    INTEGER NOT NULL DEFAULT 0,
  routine    TEXT NOT NULL DEFAULT '{}',   -- {steps:[{title,minutes}], repeat, time, minimum}
  created_at INTEGER NOT NULL,
  ended      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id  TEXT NOT NULL,
  uid       TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, uid)
);
CREATE INDEX IF NOT EXISTS group_members_uid ON group_members (uid);

CREATE TABLE IF NOT EXISTS notices (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  uid     TEXT NOT NULL,                   -- who is told
  kind    TEXT NOT NULL,                   -- boost | comment | follow | join
  actor   TEXT NOT NULL,
  post_id TEXT,
  at      INTEGER NOT NULL,
  seen    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS notices_uid ON notices (uid, at DESC);

CREATE TABLE IF NOT EXISTS cmedia (
  id         TEXT PRIMARY KEY,
  uid        TEXT NOT NULL,
  mime       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cmedia_uid ON cmedia (uid);
