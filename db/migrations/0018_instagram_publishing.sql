CREATE TABLE IF NOT EXISTS instagram_posts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  caption TEXT NOT NULL,
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('REELS', 'IMAGE')),
  media_sha256 TEXT,
  category TEXT CHECK (category IN ('education', 'trend')),
  publish_at TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('scheduled', 'processing', 'failed', 'published', 'native', 'archived', 'deferred')),
  approved_by TEXT,
  container_id TEXT,
  publish_requested_at TEXT,
  published_at TEXT,
  media_id TEXT,
  next_attempt INTEGER NOT NULL DEFAULT 0,
  retry_requested INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS instagram_posts_due
  ON instagram_posts(state, publish_at, next_attempt);

CREATE TABLE IF NOT EXISTS instagram_publisher (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  lease_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  check_requested INTEGER NOT NULL DEFAULT 1,
  connection TEXT NOT NULL DEFAULT 'pending',
  connection_error TEXT,
  checked_at TEXT,
  last_tick TEXT,
  refresh_at INTEGER,
  expires_at TEXT,
  seed_hash TEXT,
  token_cipher TEXT,
  token_iv TEXT
);

INSERT OR IGNORE INTO instagram_publisher (id) VALUES (1);

CREATE TABLE IF NOT EXISTS instagram_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id TEXT REFERENCES instagram_posts(id),
  state TEXT NOT NULL,
  message TEXT,
  happened_at TEXT NOT NULL
);
