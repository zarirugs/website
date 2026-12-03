CREATE TABLE admin_password_resets (
  token_hash TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  requested_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX admin_password_resets_by_admin ON admin_password_resets(admin_id, requested_at);

CREATE TRIGGER admin_password_changed
AFTER UPDATE OF password_hash ON admin_users
WHEN OLD.password_hash <> NEW.password_hash
BEGIN
  DELETE FROM admin_sessions WHERE admin_id = NEW.id;
  DELETE FROM admin_password_resets WHERE admin_id = NEW.id;
END;
