CREATE TABLE `budget_trash` (
	`owner_id` text NOT NULL,
	`budget_id` integer NOT NULL,
	`patient_id` integer NOT NULL,
	`group_id` integer NOT NULL,
	`title` text NOT NULL,
	`items` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text NOT NULL,
	`deleted_by` text NOT NULL,
	PRIMARY KEY(`owner_id`, `budget_id`)
);
