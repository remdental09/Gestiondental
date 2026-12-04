CREATE TABLE `implant_periimplant_assessments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`implant_id` integer,
	`tooth` text NOT NULL,
	`exam_date` text DEFAULT '' NOT NULL,
	`sites` text DEFAULT '{}' NOT NULL,
	`keratinized_width` real,
	`plaque` integer,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`implant_id`) REFERENCES `implants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `implant_periimplant_patient_date_idx` ON `implant_periimplant_assessments` (`owner_id`,`patient_id`,`exam_date`);
--> statement-breakpoint
CREATE INDEX `implant_periimplant_implant_idx` ON `implant_periimplant_assessments` (`owner_id`,`implant_id`);
