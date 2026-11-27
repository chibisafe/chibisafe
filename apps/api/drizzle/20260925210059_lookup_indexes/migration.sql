CREATE INDEX `file_metadata_idx_ip` ON `file_metadata` (`ip`);--> statement-breakpoint
CREATE INDEX `files_idx_user_created_at` ON `files` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_user_created_at` ON `users_to_folders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `tags_idx_user_created_at` ON `tags` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `users_idx_created_at` ON `users` (`created_at`);