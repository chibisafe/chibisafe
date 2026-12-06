CREATE TABLE `two_factor` (
	`user_id` integer PRIMARY KEY,
	`encrypted_secret` text NOT NULL,
	`setup_session_id` integer,
	`setup_expires_at` integer,
	`last_used_step` integer,
	`recovery_hashes` text,
	CONSTRAINT `fk_two_factor_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_two_factor_setup_session_id_sessions_id_fk` FOREIGN KEY (`setup_session_id`) REFERENCES `sessions`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `upload_sessions` ADD `anonymous_token_hash` text;--> statement-breakpoint
ALTER TABLE `upload_sessions` ADD `result` text;