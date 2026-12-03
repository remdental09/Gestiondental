CREATE TABLE `report_inbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`from_email` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`received_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `report_inbox_owner_idx` ON `report_inbox` (`owner_id`,`id`);
