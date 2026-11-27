CREATE TABLE `api_keys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`user_id` integer NOT NULL,
	`name` text,
	`start` text,
	`prefix` text,
	`key` text NOT NULL,
	`enabled` integer DEFAULT true,
	`rate_limit_enabled` integer DEFAULT true,
	`rate_limit_time_window` integer DEFAULT 86400000,
	`rate_limit_max` integer DEFAULT 10,
	`refill_interval` integer,
	`refill_amount` integer,
	`last_refill_at` integer,
	`request_count` integer DEFAULT 0 NOT NULL,
	`remaining` integer,
	`last_request` integer,
	`expires_at` integer,
	`permissions` text,
	`metadata` text,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_uuid_unique` ON `api_keys` (`uuid`);--> statement-breakpoint
CREATE INDEX `api_keys_idx_user_id` ON `api_keys` (`user_id`);--> statement-breakpoint
CREATE INDEX `api_keys_idx_key` ON `api_keys` (`key`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`action` text NOT NULL,
	`actor_auth_method` text NOT NULL,
	`actor_user_id` integer,
	`actor_api_key_id` integer,
	`target_type` text,
	`target_uuid` text,
	`metadata` text,
	`request_ip` text,
	`user_agent` text,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`actor_api_key_id`) REFERENCES `api_keys`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `audit_logs_uuid_unique` ON `audit_logs` (`uuid`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_action` ON `audit_logs` (`action`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_actor_user_id` ON `audit_logs` (`actor_user_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_actor_api_key_id` ON `audit_logs` (`actor_api_key_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_target_type` ON `audit_logs` (`target_type`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_created_at` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `chunk_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`index` integer NOT NULL,
	`path` text NOT NULL,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chunk_files_path_unique` ON `chunk_files` (`path`);--> statement-breakpoint
CREATE INDEX `chunk_files_idx_uuid` ON `chunk_files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `chunk_files_unique_uuid_index` ON `chunk_files` (`uuid`,`index`);--> statement-breakpoint
CREATE TABLE `file_exif_metadata` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer,
	`uuid` text NOT NULL,
	`make` text,
	`model` text,
	`orientation` integer,
	`exposure_time` text,
	`f_number` real,
	`exposure_program` text,
	`iso` integer,
	`shutter_speed` text,
	`aperture` real,
	`flash` text,
	`focal_length` text,
	`focal_length_35mm` text,
	`exposure_mode` text,
	`white_balance` text,
	`lens_info` text,
	`lens_model` text,
	`megapixels` real,
	`fov` text,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `file_exif_metadata_uuid_unique` ON `file_exif_metadata` (`uuid`);--> statement-breakpoint
CREATE INDEX `file_exif_metadata_idx_file_id` ON `file_exif_metadata` (`file_id`);--> statement-breakpoint
CREATE TABLE `file_gps_metadata` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer,
	`uuid` text NOT NULL,
	`altitude` real,
	`latitude` real,
	`longitude` real,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `file_gps_metadata_uuid_unique` ON `file_gps_metadata` (`uuid`);--> statement-breakpoint
CREATE INDEX `file_gps_metadata_idx_file_id` ON `file_gps_metadata` (`file_id`);--> statement-breakpoint
CREATE TABLE `file_metadata` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer,
	`uuid` text NOT NULL,
	`original_filename` text NOT NULL,
	`mime_type` text DEFAULT 'application/octet-stream',
	`size` integer NOT NULL,
	`original_width` integer,
	`original_height` integer,
	`thumbnail_width` integer,
	`thumbnail_height` integer,
	`hash` text NOT NULL,
	`ip` text,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `file_metadata_uuid_unique` ON `file_metadata` (`uuid`);--> statement-breakpoint
CREATE INDEX `file_metadata_idx_file_id` ON `file_metadata` (`file_id`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`filename` text NOT NULL,
	`path` text NOT NULL,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `files_uuid_unique` ON `files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_identifier_unique` ON `files` (`identifier`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_filename_unique` ON `files` (`filename`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_path_unique` ON `files` (`path`);--> statement-breakpoint
CREATE INDEX `files_idx_user_id` ON `files` (`user_id`);--> statement-breakpoint
CREATE TABLE `quarantine_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`filename` text NOT NULL,
	`path` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_uuid_unique` ON `quarantine_files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_identifier_unique` ON `quarantine_files` (`identifier`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_filename_unique` ON `quarantine_files` (`filename`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_path_unique` ON `quarantine_files` (`path`);--> statement-breakpoint
CREATE INDEX `quarantine_files_idx_file_id` ON `quarantine_files` (`file_id`);--> statement-breakpoint
CREATE TABLE `upload_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`user_id` integer,
	`original_filename` text NOT NULL,
	`total_size` integer NOT NULL,
	`chunk_size` integer NOT NULL,
	`total_chunks` integer NOT NULL,
	`folder_uuid` text,
	`tag_uuid` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `upload_sessions_uuid_unique` ON `upload_sessions` (`uuid`);--> statement-breakpoint
CREATE INDEX `upload_sessions_idx_user_id` ON `upload_sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `upload_sessions_idx_status` ON `upload_sessions` (`status`);--> statement-breakpoint
CREATE TABLE `files_to_folders` (
	`file_id` integer,
	`folder_id` integer,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `files_to_folders_idx_file_id` ON `files_to_folders` (`file_id`);--> statement-breakpoint
CREATE INDEX `files_to_folders_idx_folder_id` ON `files_to_folders` (`folder_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_to_folders_unique_file_id_folder_id` ON `files_to_folders` (`file_id`,`folder_id`);--> statement-breakpoint
CREATE TABLE `folder_share` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`folder_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `folder_share_uuid_unique` ON `folder_share` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `folder_share_identifier_unique` ON `folder_share` (`identifier`);--> statement-breakpoint
CREATE INDEX `folder_share_idx_folder_id` ON `folder_share` (`folder_id`);--> statement-breakpoint
CREATE TABLE `folders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_nsfw` integer DEFAULT false NOT NULL,
	`zipped_at` integer,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `folders_uuid_unique` ON `folders` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `folders_name_unique` ON `folders` (`name`);--> statement-breakpoint
CREATE INDEX `folders_idx_user_id` ON `folders` (`user_id`);--> statement-breakpoint
CREATE TABLE `users_to_folders` (
	`user_id` integer,
	`folder_id` integer,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_user_id` ON `users_to_folders` (`user_id`);--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_folder_id` ON `users_to_folders` (`folder_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_to_folders_unique_user_id_folder_id` ON `users_to_folders` (`user_id`,`folder_id`);--> statement-breakpoint
CREATE TABLE `ip_bans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`ip` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ip_bans_uuid_unique` ON `ip_bans` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `ip_bans_ip_unique` ON `ip_bans` (`ip`);--> statement-breakpoint
CREATE TABLE `passkeys` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`user_id` integer NOT NULL,
	`credential_id` text NOT NULL,
	`public_key` text NOT NULL,
	`counter` integer DEFAULT 0 NOT NULL,
	`transports` text,
	`device_type` text NOT NULL,
	`backed_up` integer DEFAULT false NOT NULL,
	`name` text,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passkeys_uuid_unique` ON `passkeys` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `passkeys_credential_id_unique` ON `passkeys` (`credential_id`);--> statement-breakpoint
CREATE INDEX `passkeys_idx_user_id` ON `passkeys` (`user_id`);--> statement-breakpoint
CREATE INDEX `passkeys_idx_credential_id` ON `passkeys` (`credential_id`);--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` integer,
	`uuid` text NOT NULL,
	`can_upload_files` integer DEFAULT true NOT NULL,
	`can_create_folders` integer DEFAULT true NOT NULL,
	`can_create_folder_links` integer DEFAULT true NOT NULL,
	`can_create_tags` integer DEFAULT true NOT NULL,
	`can_create_snippets` integer DEFAULT true NOT NULL,
	`can_manage_files` integer DEFAULT false NOT NULL,
	`can_manage_folders` integer DEFAULT false NOT NULL,
	`can_manage_tags` integer DEFAULT false NOT NULL,
	`can_manage_snippets` integer DEFAULT false NOT NULL,
	`can_manage_settings` integer DEFAULT false NOT NULL,
	`can_manage_roles` integer DEFAULT false NOT NULL,
	`can_manage_users` integer DEFAULT false NOT NULL,
	`can_manage_ip_bans` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_uuid_unique` ON `role_permissions` (`uuid`);--> statement-breakpoint
CREATE INDEX `role_permissions_idx_role_id` ON `role_permissions` (`role_id`);--> statement-breakpoint
CREATE TABLE `roles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`storage_quota` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_uuid_unique` ON `roles` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `roles_name_unique` ON `roles` (`name`);--> statement-breakpoint
CREATE TABLE `roles_to_users` (
	`role_id` integer,
	`user_id` integer,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `roles_to_users_idx_role_id` ON `roles_to_users` (`role_id`);--> statement-breakpoint
CREATE INDEX `roles_to_users_idx_user_id` ON `roles_to_users` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `roles_to_users_unique_role_id_user_id` ON `roles_to_users` (`role_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text NOT NULL,
	`value` text DEFAULT '{"type":"string","value":""}' NOT NULL,
	`public` integer DEFAULT false NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settings_key_unique` ON `settings` (`key`);--> statement-breakpoint
CREATE TABLE `files_to_tags` (
	`file_id` integer,
	`tag_id` integer,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `files_to_tags_idx_file_id` ON `files_to_tags` (`file_id`);--> statement-breakpoint
CREATE INDEX `files_to_tags_idx_tag_id` ON `files_to_tags` (`tag_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_to_tags_unique_file_id_tag_id` ON `files_to_tags` (`file_id`,`tag_id`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_uuid_unique` ON `tags` (`uuid`);--> statement-breakpoint
CREATE INDEX `tags_idx_user_id` ON `tags` (`user_id`);--> statement-breakpoint
CREATE TABLE `tags_to_tags` (
	`parent_tag_id` integer,
	`child_tag_id` integer,
	FOREIGN KEY (`parent_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tags_to_tags_idx_parent_tag_id` ON `tags_to_tags` (`parent_tag_id`);--> statement-breakpoint
CREATE INDEX `tags_to_tags_idx_child_tag_id` ON `tags_to_tags` (`child_tag_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tags_to_tags_unique_parent_tag_id_child_tag_id` ON `tags_to_tags` (`parent_tag_id`,`child_tag_id`);--> statement-breakpoint
CREATE TABLE `user_invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`invitee_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invitee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_invites_uuid_unique` ON `user_invites` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_invites_identifier_unique` ON `user_invites` (`identifier`);--> statement-breakpoint
CREATE INDEX `user_invites_idx_user_id` ON `user_invites` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_invites_idx_invitee_id` ON `user_invites` (`invitee_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`impersonated_by` integer,
	`last_rotated_at` integer,
	`two_factor_verified` integer DEFAULT true,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE INDEX `sessions_idx_user_id` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_idx_token` ON `sessions` (`token`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`username` text NOT NULL,
	`display_username` text,
	`password` text NOT NULL,
	`email` text,
	`email_verified` integer DEFAULT false,
	`name` text,
	`image` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`two_factor_enabled` integer DEFAULT false,
	`created_at` integer DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_uuid_unique` ON `users` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE INDEX `users_idx_uuid` ON `users` (`uuid`);--> statement-breakpoint
CREATE INDEX `users_idx_username` ON `users` (`username`);--> statement-breakpoint
CREATE INDEX `users_idx_email` ON `users` (`email`);