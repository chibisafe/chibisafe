PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_file_exif_metadata` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer NOT NULL,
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
INSERT INTO `__new_file_exif_metadata`("id", "file_id", "uuid", "make", "model", "orientation", "exposure_time", "f_number", "exposure_program", "iso", "shutter_speed", "aperture", "flash", "focal_length", "focal_length_35mm", "exposure_mode", "white_balance", "lens_info", "lens_model", "megapixels", "fov") SELECT "id", "file_id", "uuid", "make", "model", "orientation", "exposure_time", "f_number", "exposure_program", "iso", "shutter_speed", "aperture", "flash", "focal_length", "focal_length_35mm", "exposure_mode", "white_balance", "lens_info", "lens_model", "megapixels", "fov" FROM `file_exif_metadata` WHERE file_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `file_exif_metadata`;--> statement-breakpoint
ALTER TABLE `__new_file_exif_metadata` RENAME TO `file_exif_metadata`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `file_exif_metadata_uuid_unique` ON `file_exif_metadata` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `file_exif_metadata_unique_file_id` ON `file_exif_metadata` (`file_id`);--> statement-breakpoint
CREATE TABLE `__new_file_gps_metadata` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer NOT NULL,
	`uuid` text NOT NULL,
	`altitude` real,
	`latitude` real,
	`longitude` real,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_file_gps_metadata`("id", "file_id", "uuid", "altitude", "latitude", "longitude") SELECT "id", "file_id", "uuid", "altitude", "latitude", "longitude" FROM `file_gps_metadata` WHERE file_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `file_gps_metadata`;--> statement-breakpoint
ALTER TABLE `__new_file_gps_metadata` RENAME TO `file_gps_metadata`;--> statement-breakpoint
CREATE UNIQUE INDEX `file_gps_metadata_uuid_unique` ON `file_gps_metadata` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `file_gps_metadata_unique_file_id` ON `file_gps_metadata` (`file_id`);--> statement-breakpoint
CREATE TABLE `__new_file_metadata` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer NOT NULL,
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
INSERT INTO `__new_file_metadata`("id", "file_id", "uuid", "original_filename", "mime_type", "size", "original_width", "original_height", "thumbnail_width", "thumbnail_height", "hash", "ip") SELECT "id", "file_id", "uuid", "original_filename", "mime_type", "size", "original_width", "original_height", "thumbnail_width", "thumbnail_height", "hash", "ip" FROM `file_metadata` WHERE file_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `file_metadata`;--> statement-breakpoint
ALTER TABLE `__new_file_metadata` RENAME TO `file_metadata`;--> statement-breakpoint
CREATE UNIQUE INDEX `file_metadata_uuid_unique` ON `file_metadata` (`uuid`);--> statement-breakpoint
CREATE INDEX `file_metadata_idx_ip` ON `file_metadata` (`ip`);--> statement-breakpoint
CREATE INDEX `file_metadata_idx_hash` ON `file_metadata` (`hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `file_metadata_unique_file_id` ON `file_metadata` (`file_id`);--> statement-breakpoint
CREATE TABLE `__new_quarantine_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`file_id` integer NOT NULL,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`filename` text NOT NULL,
	`path` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_quarantine_files`("id", "file_id", "uuid", "identifier", "filename", "path", "reason", "created_at") SELECT "id", "file_id", "uuid", "identifier", "filename", "path", "reason", "created_at" FROM `quarantine_files` WHERE file_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `quarantine_files`;--> statement-breakpoint
ALTER TABLE `__new_quarantine_files` RENAME TO `quarantine_files`;--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_uuid_unique` ON `quarantine_files` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_identifier_unique` ON `quarantine_files` (`identifier`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_filename_unique` ON `quarantine_files` (`filename`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_path_unique` ON `quarantine_files` (`path`);--> statement-breakpoint
CREATE UNIQUE INDEX `quarantine_files_unique_file_id` ON `quarantine_files` (`file_id`);--> statement-breakpoint
CREATE TABLE `__new_files_to_folders` (
	`file_id` integer NOT NULL,
	`folder_id` integer NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_files_to_folders`("file_id", "folder_id") SELECT "file_id", "folder_id" FROM `files_to_folders` WHERE file_id IS NOT NULL AND folder_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `files_to_folders`;--> statement-breakpoint
ALTER TABLE `__new_files_to_folders` RENAME TO `files_to_folders`;--> statement-breakpoint
CREATE INDEX `files_to_folders_idx_folder_id` ON `files_to_folders` (`folder_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_to_folders_unique_file_id_folder_id` ON `files_to_folders` (`file_id`,`folder_id`);--> statement-breakpoint
CREATE TABLE `__new_folder_share` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`folder_id` integer NOT NULL,
	`uuid` text NOT NULL,
	`identifier` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_folder_share`("id", "folder_id", "uuid", "identifier", "expires_at", "created_at", "updated_at") SELECT "id", "folder_id", "uuid", "identifier", "expires_at", "created_at", "updated_at" FROM `folder_share` WHERE folder_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `folder_share`;--> statement-breakpoint
ALTER TABLE `__new_folder_share` RENAME TO `folder_share`;--> statement-breakpoint
CREATE UNIQUE INDEX `folder_share_uuid_unique` ON `folder_share` (`uuid`);--> statement-breakpoint
CREATE UNIQUE INDEX `folder_share_identifier_unique` ON `folder_share` (`identifier`);--> statement-breakpoint
CREATE INDEX `folder_share_idx_folder_id` ON `folder_share` (`folder_id`);--> statement-breakpoint
CREATE TABLE `__new_users_to_folders` (
	`user_id` integer NOT NULL,
	`folder_id` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_users_to_folders`("user_id", "folder_id", "created_at", "updated_at") SELECT "user_id", "folder_id", "created_at", "updated_at" FROM `users_to_folders` WHERE user_id IS NOT NULL AND folder_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `users_to_folders`;--> statement-breakpoint
ALTER TABLE `__new_users_to_folders` RENAME TO `users_to_folders`;--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_user_created_at` ON `users_to_folders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `users_to_folders_idx_folder_id` ON `users_to_folders` (`folder_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_to_folders_unique_user_id_folder_id` ON `users_to_folders` (`user_id`,`folder_id`);--> statement-breakpoint
CREATE TABLE `__new_roles_to_users` (
	`role_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_roles_to_users`("role_id", "user_id") SELECT "role_id", "user_id" FROM `roles_to_users` WHERE role_id IS NOT NULL AND user_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `roles_to_users`;--> statement-breakpoint
ALTER TABLE `__new_roles_to_users` RENAME TO `roles_to_users`;--> statement-breakpoint
CREATE INDEX `roles_to_users_idx_user_id` ON `roles_to_users` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `roles_to_users_unique_role_id_user_id` ON `roles_to_users` (`role_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `__new_files_to_tags` (
	`file_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_files_to_tags`("file_id", "tag_id") SELECT "file_id", "tag_id" FROM `files_to_tags` WHERE file_id IS NOT NULL AND tag_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `files_to_tags`;--> statement-breakpoint
ALTER TABLE `__new_files_to_tags` RENAME TO `files_to_tags`;--> statement-breakpoint
CREATE INDEX `files_to_tags_idx_tag_id` ON `files_to_tags` (`tag_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_to_tags_unique_file_id_tag_id` ON `files_to_tags` (`file_id`,`tag_id`);--> statement-breakpoint
CREATE TABLE `__new_tags_to_tags` (
	`parent_tag_id` integer NOT NULL,
	`child_tag_id` integer NOT NULL,
	FOREIGN KEY (`parent_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_tags_to_tags`("parent_tag_id", "child_tag_id") SELECT "parent_tag_id", "child_tag_id" FROM `tags_to_tags` WHERE parent_tag_id IS NOT NULL AND child_tag_id IS NOT NULL;--> statement-breakpoint
DROP TABLE `tags_to_tags`;--> statement-breakpoint
ALTER TABLE `__new_tags_to_tags` RENAME TO `tags_to_tags`;--> statement-breakpoint
CREATE INDEX `tags_to_tags_idx_child_tag_id` ON `tags_to_tags` (`child_tag_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `tags_to_tags_unique_parent_tag_id_child_tag_id` ON `tags_to_tags` (`parent_tag_id`,`child_tag_id`);
