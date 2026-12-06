ALTER TABLE `file_metadata` ADD `s3_thumbnail_base` text;--> statement-breakpoint
CREATE UNIQUE INDEX `file_metadata_idx_s3_thumbnail_base` ON `file_metadata` (`s3_thumbnail_base`);

--> statement-breakpoint
CREATE TRIGGER enqueue_replaced_s3_thumbnails AFTER UPDATE OF s3_thumbnail_base ON file_metadata
WHEN OLD.s3_thumbnail_base IS NOT NULL AND OLD.s3_thumbnail_base IS NOT NEW.s3_thumbnail_base
BEGIN
  INSERT OR IGNORE INTO media_cleanup VALUES (OLD.s3_thumbnail_base || '.webp'), (OLD.s3_thumbnail_base || '.webm');
END;
--> statement-breakpoint
CREATE TRIGGER enqueue_deleted_s3_thumbnails AFTER DELETE ON file_metadata
WHEN OLD.s3_thumbnail_base IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO media_cleanup VALUES (OLD.s3_thumbnail_base || '.webp'), (OLD.s3_thumbnail_base || '.webm');
END;
--> statement-breakpoint
CREATE TRIGGER clear_quarantined_s3_thumbnails AFTER INSERT ON quarantine_files
BEGIN
  UPDATE file_metadata SET s3_thumbnail_base = NULL WHERE file_id = NEW.file_id AND s3_thumbnail_base IS NOT NULL;
END;
