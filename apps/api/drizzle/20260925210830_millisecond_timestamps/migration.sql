PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_api_keys` (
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
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_api_keys`("id", "uuid", "user_id", "name", "start", "prefix", "key", "enabled", "rate_limit_enabled", "rate_limit_time_window", "rate_limit_max", "refill_interval", "refill_amount", "last_refill_at", "request_count", "remaining", "last_request", "expires_at", "permissions", "metadata", "created_at", "updated_at") SELECT "id", "uuid", "user_id", "name", "start", "prefix", "key", "enabled", "rate_limit_enabled", "rate_limit_time_window", "rate_limit_max", "refill_interval", "refill_amount", "last_refill_at", "request_count", "remaining", "last_request", "expires_at", "permissions", "metadata", "created_at", "updated_at" FROM `api_keys`;--> statement-breakpoint
DROP TABLE `api_keys`;--> statement-breakpoint
ALTER TABLE `__new_api_keys` RENAME TO `api_keys`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `api_keys_uuid_unique` ON `api_keys` (`uuid`);--> statement-breakpoint
CREATE INDEX `api_keys_idx_user_id` ON `api_keys` (`user_id`);--> statement-breakpoint
CREATE INDEX `api_keys_idx_key` ON `api_keys` (`key`);--> statement-breakpoint
CREATE TABLE `__new_audit_logs` (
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
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`actor_api_key_id`) REFERENCES `api_keys`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_audit_logs`("id", "uuid", "action", "actor_auth_method", "actor_user_id", "actor_api_key_id", "target_type", "target_uuid", "metadata", "request_ip", "user_agent", "created_at") SELECT "id", "uuid", "action", "actor_auth_method", "actor_user_id", "actor_api_key_id", "target_type", "target_uuid", "metadata", "request_ip", "user_agent", "created_at" FROM `audit_logs`;--> statement-breakpoint
DROP TABLE `audit_logs`;--> statement-breakpoint
ALTER TABLE `__new_audit_logs` RENAME TO `audit_logs`;--> statement-breakpoint
CREATE UNIQUE INDEX `audit_logs_uuid_unique` ON `audit_logs` (`uuid`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_action` ON `audit_logs` (`action`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_actor_user_id` ON `audit_logs` (`actor_user_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_actor_api_key_id` ON `audit_logs` (`actor_api_key_id`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_target_type` ON `audit_logs` (`target_type`);--> statement-breakpoint
CREATE INDEX `audit_logs_idx_created_at` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `__new_chunk_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`index` integer NOT NULL,
	`path` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_chunk_files`("id", "uuid", "index", "path", "created_at") SELECT "id", "uuid", "index", "path", "created_at" FROM `chunk_files`;--> statement-breakpoint
DROP TABLE `chunk_files`;--> statement-breakpoint
ALTER TABLE `__new_chunk_files` RENAME TO `chunk_files`;--> statement-breakpoint
CREATE UNIQUE INDEX `chunk_files_path_unique` ON `chunk_files` (`path`);--> statement-breakpoint
CREATE INDEX `chunk_files_idx_uuid` ON `chunk_files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `chunk_files_unique_uuid_index` ON `chunk_files` (`uuid`,`index`);--> statement-breakpoint
CREATE TABLE `__new_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`filename` text NOT NULL,
	`path` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_files`("id", "user_id", "uuid", "identifier", "filename", "path", "created_at") SELECT "id", "user_id", "uuid", "identifier", "filename", "path", "created_at" FROM `files`;--> statement-breakpoint
DROP TABLE `files`;--> statement-breakpoint
ALTER TABLE `__new_files` RENAME TO `files`;--> statement-breakpoint
CREATE UNIQUE INDEX `files_uuid_unique` ON `files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_identifier_unique` ON `files` (`identifier`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_filename_unique` ON `files` (`filename`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_path_unique` ON `files` (`path`);--> statement-breakpoint
CREATE INDEX `files_idx_user_id` ON `files` (`user_id`);--> statement-breakpoint
CREATE INDEX `files_idx_user_created_at` ON `files` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_quarantine_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`filename` text NOT NULL,
	`path` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_quarantine_files`("id", "file_id", "uuid", "identifier", "filename", "path", "reason", "created_at") SELECT "id", "file_id", "uuid", "identifier", "filename", "path", "reason", "created_at" FROM `quarantine_files`;--> statement-breakpoint
DROP TABLE `quarantine_files`;--> statement-breakpoint
ALTER TABLE `__new_quarantine_files` RENAME TO `quarantine_files`;--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_uuid_unique` ON `quarantine_files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_identifier_unique` ON `quarantine_files` (`identifier`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_filename_unique` ON `quarantine_files` (`filename`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_path_unique` ON `quarantine_files` (`path`);--> statement-breakpoint
CREATE INDEX `quarantine_files_idx_file_id` ON `quarantine_files` (`file_id`);--> statement-breakpoint
CREATE TABLE `__new_upload_sessions` (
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
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_upload_sessions`("id", "uuid", "user_id", "original_filename", "total_size", "chunk_size", "total_chunks", "folder_uuid", "tag_uuid", "status", "created_at", "updated_at", "expires_at") SELECT "id", "uuid", "user_id", "original_filename", "total_size", "chunk_size", "total_chunks", "folder_uuid", "tag_uuid", "status", "created_at", "updated_at", "expires_at" FROM `upload_sessions`;--> statement-breakpoint
DROP TABLE `upload_sessions`;--> statement-breakpoint
ALTER TABLE `__new_upload_sessions` RENAME TO `upload_sessions`;--> statement-breakpoint
CREATE UNIQUE INDEX `upload_sessions_uuid_unique` ON `upload_sessions` (`uuid`);--> statement-breakpoint
CREATE INDEX `upload_sessions_idx_user_id` ON `upload_sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `upload_sessions_idx_status` ON `upload_sessions` (`status`);--> statement-breakpoint
CREATE TABLE `__new_folder_share` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`folder_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_folder_share`("id", "folder_id", "uuid", "identifier", "expires_at", "created_at", "updated_at") SELECT "id", "folder_id", "uuid", "identifier", "expires_at", "created_at", "updated_at" FROM `folder_share`;--> statement-breakpoint
DROP TABLE `folder_share`;--> statement-breakpoint
ALTER TABLE `__new_folder_share` RENAME TO `folder_share`;--> statement-breakpoint
CREATE UNIQUE INDEX `folder_share_uuid_unique` ON `folder_share` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `folder_share_identifier_unique` ON `folder_share` (`identifier`);--> statement-breakpoint
CREATE INDEX `folder_share_idx_folder_id` ON `folder_share` (`folder_id`);--> statement-breakpoint
CREATE TABLE `__new_folders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_nsfw` integer DEFAULT false NOT NULL,
	`zipped_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_folders`("id", "user_id", "uuid", "name", "description", "is_nsfw", "zipped_at", "created_at", "updated_at") SELECT "id", "user_id", "uuid", "name", "description", "is_nsfw", "zipped_at", "created_at", "updated_at" FROM `folders`;--> statement-breakpoint
DROP TABLE `folders`;--> statement-breakpoint
ALTER TABLE `__new_folders` RENAME TO `folders`;--> statement-breakpoint
CREATE UNIQUE INDEX `folders_uuid_unique` ON `folders` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `folders_name_unique` ON `folders` (`name`);--> statement-breakpoint
CREATE INDEX `folders_idx_user_id` ON `folders` (`user_id`);--> statement-breakpoint
CREATE TABLE `__new_users_to_folders` (
	`user_id` integer,
	`folder_id` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_users_to_folders`("user_id", "folder_id", "created_at", "updated_at") SELECT "user_id", "folder_id", "created_at", "updated_at" FROM `users_to_folders`;--> statement-breakpoint
DROP TABLE `users_to_folders`;--> statement-breakpoint
ALTER TABLE `__new_users_to_folders` RENAME TO `users_to_folders`;--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_user_id` ON `users_to_folders` (`user_id`);--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_user_created_at` ON `users_to_folders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_folder_id` ON `users_to_folders` (`folder_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_to_folders_unique_user_id_folder_id` ON `users_to_folders` (`user_id`,`folder_id`);--> statement-breakpoint
CREATE TABLE `__new_ip_bans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`ip` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_ip_bans`("id", "uuid", "ip", "reason", "created_at", "updated_at") SELECT "id", "uuid", "ip", "reason", "created_at", "updated_at" FROM `ip_bans`;--> statement-breakpoint
DROP TABLE `ip_bans`;--> statement-breakpoint
ALTER TABLE `__new_ip_bans` RENAME TO `ip_bans`;--> statement-breakpoint
CREATE UNIQUE INDEX `ip_bans_uuid_unique` ON `ip_bans` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `ip_bans_ip_unique` ON `ip_bans` (`ip`);--> statement-breakpoint
CREATE TABLE `__new_passkeys` (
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
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_passkeys`("id", "uuid", "user_id", "credential_id", "public_key", "counter", "transports", "device_type", "backed_up", "name", "created_at", "updated_at") SELECT "id", "uuid", "user_id", "credential_id", "public_key", "counter", "transports", "device_type", "backed_up", "name", "created_at", "updated_at" FROM `passkeys`;--> statement-breakpoint
DROP TABLE `passkeys`;--> statement-breakpoint
ALTER TABLE `__new_passkeys` RENAME TO `passkeys`;--> statement-breakpoint
CREATE UNIQUE INDEX `passkeys_uuid_unique` ON `passkeys` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `passkeys_credential_id_unique` ON `passkeys` (`credential_id`);--> statement-breakpoint
CREATE INDEX `passkeys_idx_user_id` ON `passkeys` (`user_id`);--> statement-breakpoint
CREATE INDEX `passkeys_idx_credential_id` ON `passkeys` (`credential_id`);--> statement-breakpoint
CREATE TABLE `__new_role_permissions` (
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
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_role_permissions`("id", "role_id", "uuid", "can_upload_files", "can_create_folders", "can_create_folder_links", "can_create_tags", "can_create_snippets", "can_manage_files", "can_manage_folders", "can_manage_tags", "can_manage_snippets", "can_manage_settings", "can_manage_roles", "can_manage_users", "can_manage_ip_bans", "created_at") SELECT "id", "role_id", "uuid", "can_upload_files", "can_create_folders", "can_create_folder_links", "can_create_tags", "can_create_snippets", "can_manage_files", "can_manage_folders", "can_manage_tags", "can_manage_snippets", "can_manage_settings", "can_manage_roles", "can_manage_users", "can_manage_ip_bans", "created_at" FROM `role_permissions`;--> statement-breakpoint
DROP TABLE `role_permissions`;--> statement-breakpoint
ALTER TABLE `__new_role_permissions` RENAME TO `role_permissions`;--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_uuid_unique` ON `role_permissions` (`uuid`);--> statement-breakpoint
CREATE INDEX `role_permissions_idx_role_id` ON `role_permissions` (`role_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_unique_role_id` ON `role_permissions` (`role_id`);--> statement-breakpoint
CREATE TABLE `__new_roles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`storage_quota` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_roles`("id", "uuid", "name", "storage_quota", "created_at") SELECT "id", "uuid", "name", "storage_quota", "created_at" FROM `roles`;--> statement-breakpoint
DROP TABLE `roles`;--> statement-breakpoint
ALTER TABLE `__new_roles` RENAME TO `roles`;--> statement-breakpoint
CREATE UNIQUE INDEX `roles_uuid_unique` ON `roles` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `roles_name_unique` ON `roles` (`name`);--> statement-breakpoint
CREATE TABLE `__new_tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`uuid` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_tags`("id", "user_id", "uuid", "name", "created_at", "updated_at") SELECT "id", "user_id", "uuid", "name", "created_at", "updated_at" FROM `tags`;--> statement-breakpoint
DROP TABLE `tags`;--> statement-breakpoint
ALTER TABLE `__new_tags` RENAME TO `tags`;--> statement-breakpoint
CREATE UNIQUE INDEX `tags_uuid_unique` ON `tags` (`uuid`);--> statement-breakpoint
CREATE INDEX `tags_idx_user_id` ON `tags` (`user_id`);--> statement-breakpoint
CREATE INDEX `tags_idx_user_created_at` ON `tags` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_user_invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer,
	`invitee_id` integer,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invitee_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_user_invites`("id", "user_id", "invitee_id", "uuid", "identifier", "expires_at", "created_at", "updated_at") SELECT "id", "user_id", "invitee_id", "uuid", "identifier", "expires_at", "created_at", "updated_at" FROM `user_invites`;--> statement-breakpoint
DROP TABLE `user_invites`;--> statement-breakpoint
ALTER TABLE `__new_user_invites` RENAME TO `user_invites`;--> statement-breakpoint
CREATE UNIQUE INDEX `user_invites_uuid_unique` ON `user_invites` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_invites_identifier_unique` ON `user_invites` (`identifier`);--> statement-breakpoint
CREATE INDEX `user_invites_idx_user_id` ON `user_invites` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_invites_idx_invitee_id` ON `user_invites` (`invitee_id`);--> statement-breakpoint
CREATE TABLE `__new_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`impersonated_by` integer,
	`last_rotated_at` integer,
	`two_factor_verified` integer DEFAULT true,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_sessions`("id", "user_id", "token", "expires_at", "ip_address", "user_agent", "impersonated_by", "last_rotated_at", "two_factor_verified", "created_at", "updated_at") SELECT "id", "user_id", "token", "expires_at", "ip_address", "user_agent", "impersonated_by", "last_rotated_at", "two_factor_verified", "created_at", "updated_at" FROM `sessions`;--> statement-breakpoint
DROP TABLE `sessions`;--> statement-breakpoint
ALTER TABLE `__new_sessions` RENAME TO `sessions`;--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE INDEX `sessions_idx_user_id` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_idx_token` ON `sessions` (`token`);--> statement-breakpoint
CREATE TABLE `__new_users` (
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
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "uuid", "username", "display_username", "password", "email", "email_verified", "name", "image", "banned", "ban_reason", "ban_expires", "two_factor_enabled", "created_at", "updated_at") SELECT "id", "uuid", "username", "display_username", "password", "email", "email_verified", "name", "image", "banned", "ban_reason", "ban_expires", "two_factor_enabled", "created_at", "updated_at" FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
CREATE UNIQUE INDEX `users_uuid_unique` ON `users` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE INDEX `users_idx_uuid` ON `users` (`uuid`);--> statement-breakpoint
CREATE INDEX `users_idx_username` ON `users` (`username`);--> statement-breakpoint
CREATE INDEX `users_idx_email` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_idx_created_at` ON `users` (`created_at`);--> statement-breakpoint
UPDATE `api_keys` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `audit_logs` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `chunk_files` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `files` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `quarantine_files` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `upload_sessions` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `folder_share` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `folders` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `users_to_folders` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `ip_bans` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `passkeys` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `role_permissions` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `roles` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `tags` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `user_invites` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `sessions` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `users` SET `created_at` = CAST(strftime('%s', `created_at`) AS INTEGER) * 1000 WHERE typeof(`created_at`) = 'text';--> statement-breakpoint
UPDATE `upload_sessions` SET `updated_at` = CAST(strftime('%s', `updated_at`) AS INTEGER) * 1000 WHERE typeof(`updated_at`) = 'text';
--> statement-breakpoint
CREATE TRIGGER files_to_folders_zip_invalidate_insert AFTER INSERT ON files_to_folders BEGIN
  UPDATE folders SET zipped_at = NULL WHERE id = NEW.folder_id;
END;
--> statement-breakpoint
CREATE TRIGGER files_to_folders_zip_invalidate_delete AFTER DELETE ON files_to_folders BEGIN
  UPDATE folders SET zipped_at = NULL WHERE id = OLD.folder_id;
END;
--> statement-breakpoint
CREATE TRIGGER files_to_folders_zip_invalidate_update AFTER UPDATE OF folder_id, file_id ON files_to_folders BEGIN
  UPDATE folders SET zipped_at = NULL WHERE id IN (OLD.folder_id, NEW.folder_id);
END;
