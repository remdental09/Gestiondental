ALTER TABLE `cadcam_files` ADD `storage` text DEFAULT 'app' NOT NULL;
--> statement-breakpoint
ALTER TABLE `cadcam_files` ADD `drive_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `cadcam_files` ADD `is_folder` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE `cadcam_drive_folders` (
	`owner_id` text NOT NULL,
	`key` text NOT NULL,
	`folder_id` text NOT NULL,
	PRIMARY KEY(`owner_id`, `key`)
);
