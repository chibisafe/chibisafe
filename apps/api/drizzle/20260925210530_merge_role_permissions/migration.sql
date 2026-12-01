UPDATE `role_permissions` AS `permission`
SET (`can_upload_files`, `can_create_folders`, `can_create_folder_links`, `can_create_tags`, `can_create_snippets`, `can_manage_files`, `can_manage_folders`, `can_manage_tags`, `can_manage_snippets`, `can_manage_settings`, `can_manage_roles`, `can_manage_users`, `can_manage_ip_bans`) = (
	SELECT MAX(`can_upload_files`), MAX(`can_create_folders`), MAX(`can_create_folder_links`), MAX(`can_create_tags`), MAX(`can_create_snippets`), MAX(`can_manage_files`), MAX(`can_manage_folders`), MAX(`can_manage_tags`), MAX(`can_manage_snippets`), MAX(`can_manage_settings`), MAX(`can_manage_roles`), MAX(`can_manage_users`), MAX(`can_manage_ip_bans`)
	FROM `role_permissions` AS `duplicate`
	WHERE `duplicate`.`role_id` = `permission`.`role_id`
)
WHERE `permission`.`role_id` IS NOT NULL AND `permission`.`id` IN (
	SELECT MIN(`id`) FROM `role_permissions` GROUP BY `role_id`
);--> statement-breakpoint
DELETE FROM `role_permissions` WHERE `role_id` IS NULL OR `id` NOT IN (
	SELECT MIN(`id`) FROM `role_permissions` WHERE `role_id` IS NOT NULL GROUP BY `role_id`
);--> statement-breakpoint
INSERT INTO `role_permissions` (`role_id`, `uuid`)
SELECT `roles`.`id`, lower(hex(randomblob(16)))
FROM `roles`
LEFT JOIN `role_permissions` ON `role_permissions`.`role_id` = `roles`.`id`
WHERE `role_permissions`.`id` IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_unique_role_id` ON `role_permissions` (`role_id`);
