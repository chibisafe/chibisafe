ALTER TABLE `user_invites` RENAME COLUMN `identifier` TO `token_hash`;--> statement-breakpoint
ALTER TABLE `user_invites` ADD `redeemed_at` integer;--> statement-breakpoint
ALTER TABLE `user_invites` ADD `revoked_at` integer;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_user_invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`user_id` integer,
	`invitee_id` integer,
	`uuid` text NOT NULL UNIQUE,
	`token_hash` text NOT NULL UNIQUE,
	`redeemed_at` integer,
	`revoked_at` integer,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_user_invites_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_user_invites_invitee_id_users_id_fk` FOREIGN KEY (`invitee_id`) REFERENCES `users`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
INSERT INTO `__new_user_invites`(`id`, `user_id`, `invitee_id`, `uuid`, `token_hash`, `redeemed_at`, `expires_at`, `created_at`, `updated_at`) SELECT `id`, `user_id`, `invitee_id`, `uuid`, files_invite_hash(`token_hash`), CASE WHEN `invitee_id` IS NOT NULL THEN coalesce(nullif(`updated_at`, 0), `created_at`) END, `expires_at`, `created_at`, `updated_at` FROM `user_invites`;--> statement-breakpoint
DROP TABLE `user_invites`;--> statement-breakpoint
ALTER TABLE `__new_user_invites` RENAME TO `user_invites`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `user_invites_idx_user_id` ON `user_invites` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_invites_idx_invitee_id` ON `user_invites` (`invitee_id`);
--> statement-breakpoint
UPDATE audit_logs SET metadata = json_remove(metadata, '$.identifier') WHERE action IN ('invite.created', 'invite.updated', 'invite.deleted') AND json_valid(metadata);
