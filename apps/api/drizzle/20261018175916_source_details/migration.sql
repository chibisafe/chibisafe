ALTER TABLE `file_metadata` ADD `source_creator_url` text;--> statement-breakpoint
ALTER TABLE `file_metadata` ADD `source_title` text;--> statement-breakpoint
ALTER TABLE `file_metadata` ADD `source_notes` text;--> statement-breakpoint
ALTER TABLE `file_metadata` ADD `source_published_date` text;--> statement-breakpoint
ALTER TABLE `upload_sessions` ADD `source_creator_url` text;--> statement-breakpoint
ALTER TABLE `upload_sessions` ADD `source_title` text;--> statement-breakpoint
ALTER TABLE `upload_sessions` ADD `source_notes` text;--> statement-breakpoint
ALTER TABLE `upload_sessions` ADD `source_published_date` text;