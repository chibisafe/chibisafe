DROP INDEX `chunk_files_idx_uuid`;--> statement-breakpoint
DROP INDEX `file_exif_metadata_idx_file_id`;--> statement-breakpoint
DELETE FROM `file_exif_metadata` WHERE `file_id` IS NOT NULL AND `id` NOT IN (SELECT MAX(`id`) FROM `file_exif_metadata` GROUP BY `file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `file_exif_metadata_unique_file_id` ON `file_exif_metadata` (`file_id`);--> statement-breakpoint
DROP INDEX `file_gps_metadata_idx_file_id`;--> statement-breakpoint
DELETE FROM `file_gps_metadata` WHERE `file_id` IS NOT NULL AND `id` NOT IN (SELECT MAX(`id`) FROM `file_gps_metadata` GROUP BY `file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `file_gps_metadata_unique_file_id` ON `file_gps_metadata` (`file_id`);--> statement-breakpoint
DROP INDEX `file_metadata_idx_file_id`;--> statement-breakpoint
DELETE FROM `file_metadata` WHERE `file_id` IS NOT NULL AND `id` NOT IN (SELECT MAX(`id`) FROM `file_metadata` GROUP BY `file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `file_metadata_unique_file_id` ON `file_metadata` (`file_id`);--> statement-breakpoint
DROP INDEX `files_idx_user_id`;--> statement-breakpoint
DROP INDEX `quarantine_files_idx_file_id`;--> statement-breakpoint
DELETE FROM `quarantine_files` WHERE `file_id` IS NOT NULL AND `id` NOT IN (SELECT MAX(`id`) FROM `quarantine_files` GROUP BY `file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_unique_file_id` ON `quarantine_files` (`file_id`);--> statement-breakpoint
DROP INDEX `files_to_folders_idx_file_id`;--> statement-breakpoint
DROP INDEX `folders_name_unique`;--> statement-breakpoint
DROP INDEX `folders_idx_user_id`;--> statement-breakpoint
CREATE UNIQUE INDEX `folders_unique_user_name` ON `folders` (`user_id`,`name`);--> statement-breakpoint
DROP INDEX `users_to_folders_idx_user_id`;--> statement-breakpoint
DROP INDEX `passkeys_idx_credential_id`;--> statement-breakpoint
DROP INDEX `roles_to_users_idx_role_id`;--> statement-breakpoint
DROP INDEX `files_to_tags_idx_file_id`;--> statement-breakpoint
DROP INDEX `tags_idx_user_id`;--> statement-breakpoint
DROP INDEX `tags_to_tags_idx_parent_tag_id`;--> statement-breakpoint
DROP INDEX `sessions_idx_token`;--> statement-breakpoint
ALTER TABLE `sessions` DROP COLUMN `two_factor_verified`;--> statement-breakpoint
DROP INDEX `users_idx_uuid`;--> statement-breakpoint
DROP INDEX `users_idx_username`;--> statement-breakpoint
DROP INDEX `users_idx_email`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `display_username`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `email`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `email_verified`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `name`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `image`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `ban_reason`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `ban_expires`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `two_factor_enabled`;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_upload_files` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_create_folders` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_create_folder_links` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_create_tags` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_files` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_folders` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_tags` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_settings` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_roles` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_users` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `roles` ADD `can_manage_ip_bans` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `roles` SET
  `can_upload_files` = role_permissions.can_upload_files,
  `can_create_folders` = role_permissions.can_create_folders,
  `can_create_folder_links` = role_permissions.can_create_folder_links,
  `can_create_tags` = role_permissions.can_create_tags,
  `can_manage_files` = role_permissions.can_manage_files,
  `can_manage_folders` = role_permissions.can_manage_folders,
  `can_manage_tags` = role_permissions.can_manage_tags,
  `can_manage_settings` = role_permissions.can_manage_settings,
  `can_manage_roles` = role_permissions.can_manage_roles,
  `can_manage_users` = role_permissions.can_manage_users,
  `can_manage_ip_bans` = role_permissions.can_manage_ip_bans
FROM `role_permissions` WHERE role_permissions.role_id = roles.id;--> statement-breakpoint
DROP TABLE `role_permissions`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `rate_limit_enabled`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `rate_limit_time_window`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `rate_limit_max`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `refill_interval`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `refill_amount`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `last_refill_at`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `request_count`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `remaining`;--> statement-breakpoint
ALTER TABLE `api_keys` DROP COLUMN `last_request`;--> statement-breakpoint
DELETE FROM `settings` WHERE `key` IN (
  'siteUploadsUrl', 'siteDescription', 'siteKeywords', 'siteAuthor', 'siteTheme',
  'siteLogoUrl', 'siteBackgroundUrl', 'siteMinimalisticUi', 'urlShorteningEnabled',
  'uploadChunkSize', 'snippetIdentifierLength', 'urlShorteningIdentifierLength'
);
