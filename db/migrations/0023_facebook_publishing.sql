ALTER TABLE instagram_posts ADD COLUMN platform TEXT NOT NULL DEFAULT 'instagram'
  CHECK (platform IN ('instagram', 'facebook'));
ALTER TABLE instagram_posts ADD COLUMN facebook_upload_complete INTEGER NOT NULL DEFAULT 0;
ALTER TABLE instagram_posts ADD COLUMN facebook_ai_generated INTEGER NOT NULL DEFAULT 0;

CREATE INDEX instagram_posts_platform_due ON instagram_posts(platform, state, publish_at, next_attempt);

CREATE TABLE facebook_publisher (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  lease_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  connection TEXT NOT NULL DEFAULT 'pending',
  connection_error TEXT,
  page_name TEXT,
  credential_hash TEXT,
  check_requested INTEGER NOT NULL DEFAULT 1,
  checked_at TEXT,
  last_tick TEXT
);

INSERT INTO facebook_publisher (id) VALUES (1);
