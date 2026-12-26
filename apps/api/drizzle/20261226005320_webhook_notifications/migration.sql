CREATE TABLE `webhook_deliveries` (
	`id` text PRIMARY KEY,
	`hook_id` text NOT NULL,
	`event_id` text NOT NULL,
	`event` text NOT NULL,
	`target` text NOT NULL,
	`created` integer NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`due` integer,
	`status` integer,
	CONSTRAINT `fk_webhook_deliveries_hook_id_webhooks_id_fk` FOREIGN KEY (`hook_id`) REFERENCES `webhooks`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `webhooks` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`url` text NOT NULL,
	`secret` text,
	`events` text NOT NULL,
	`enabled` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `delivery_due` ON `webhook_deliveries` (`due`);--> statement-breakpoint
CREATE INDEX `delivery_history` ON `webhook_deliveries` (`hook_id`,`created`);