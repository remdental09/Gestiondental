CREATE TABLE `report_inbox_senders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`email` text NOT NULL,
	`code_hash` text DEFAULT '' NOT NULL,
	`code_expires_at` text DEFAULT '' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`verified_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_inbox_senders_owner_email_idx` ON `report_inbox_senders` (`owner_id`,`email`);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_inbox_senders_verified_idx` ON `report_inbox_senders` (`email`) WHERE `verified_at` <> '';
