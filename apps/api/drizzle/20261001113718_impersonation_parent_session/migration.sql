ALTER TABLE `sessions` ADD `parent_session_id` integer REFERENCES sessions(id) ON DELETE CASCADE;
--> statement-breakpoint
DELETE FROM `sessions` WHERE `impersonated_by` IS NOT NULL;
