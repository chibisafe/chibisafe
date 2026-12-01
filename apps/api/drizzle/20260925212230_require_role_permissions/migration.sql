PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_role_permissions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`role_id` integer NOT NULL,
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
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_uuid_unique` ON `role_permissions` (`uuid`);--> statement-breakpoint
CREATE INDEX `role_permissions_idx_role_id` ON `role_permissions` (`role_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_unique_role_id` ON `role_permissions` (`role_id`);