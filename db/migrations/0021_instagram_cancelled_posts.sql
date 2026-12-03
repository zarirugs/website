ALTER TABLE instagram_posts ADD COLUMN cancelled_at TEXT;

CREATE TRIGGER instagram_schedule_cancelled
AFTER UPDATE OF cancelled_at ON instagram_posts
WHEN OLD.cancelled_at IS NULL AND NEW.cancelled_at IS NOT NULL
BEGIN
  INSERT INTO instagram_activity (post_id, state, message, happened_at)
  VALUES (NEW.id, 'cancelled', 'Removed from the publishing queue.', NEW.cancelled_at);
END;
