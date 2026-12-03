CREATE TABLE `cadcam_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`kind` text NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`format` text NOT NULL,
	`size` integer NOT NULL,
	`taken_on` text DEFAULT '' NOT NULL,
	`arch` text DEFAULT '' NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`job` text DEFAULT '' NOT NULL,
	`software` text DEFAULT '' NOT NULL,
	`teeth` text DEFAULT '' NOT NULL,
	`status` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`added_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cadcam_files_patient_idx` ON `cadcam_files` (`owner_id`,`patient_id`,`id`);
