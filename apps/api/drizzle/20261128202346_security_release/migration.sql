CREATE TABLE `media_cleanup` (
	`path` text PRIMARY KEY
);
--> statement-breakpoint
ALTER TABLE `user_invites` ADD `issuer_grant` text;
--> statement-breakpoint
UPDATE user_invites SET issuer_grant = '{"system":true}' WHERE user_id IS NULL AND EXISTS
(SELECT 1 FROM audit_logs WHERE action = 'invite.created' AND actor_auth_method = 'system' AND target_uuid = user_invites.uuid);
--> statement-breakpoint
UPDATE user_invites SET revoked_at = unixepoch() * 1000 WHERE issuer_grant IS NULL AND revoked_at IS NULL AND redeemed_at IS NULL;
--> statement-breakpoint
CREATE TRIGGER enqueue_file_cleanup AFTER DELETE ON files BEGIN
  INSERT OR IGNORE INTO media_cleanup VALUES (OLD.path);
  INSERT OR IGNORE INTO media_cleanup VALUES ('uploads/thumbnails/' || OLD.identifier || '.webp');
  INSERT OR IGNORE INTO media_cleanup VALUES ('uploads/thumbnails/' || OLD.identifier || '.webm');
END;
--> statement-breakpoint
CREATE TRIGGER enqueue_quarantine_cleanup AFTER DELETE ON quarantine_files BEGIN
  INSERT OR IGNORE INTO media_cleanup VALUES (OLD.path);
END;
--> statement-breakpoint
CREATE TRIGGER enqueue_quarantined_previews AFTER INSERT ON quarantine_files BEGIN
  INSERT OR IGNORE INTO media_cleanup SELECT 'uploads/thumbnails/' || identifier || '.webp' FROM files WHERE id = NEW.file_id;
  INSERT OR IGNORE INTO media_cleanup SELECT 'uploads/thumbnails/' || identifier || '.webm' FROM files WHERE id = NEW.file_id;
END;
