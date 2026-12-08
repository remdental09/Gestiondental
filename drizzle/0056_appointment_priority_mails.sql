CREATE TABLE IF NOT EXISTS `appointment_priority_mails` (
	`owner_id` text NOT NULL,
	`event_id` integer NOT NULL,
	`day` text NOT NULL,
	`remind_days` integer NOT NULL,
	`sent_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `event_id`, `day`, `remind_days`)
);
