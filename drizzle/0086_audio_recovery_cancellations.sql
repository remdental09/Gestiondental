CREATE TABLE IF NOT EXISTS `audio_recovery_cancellations` (
	`owner_id` text NOT NULL,
	`token` text NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`owner_id`, `token`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `audio_recovery_cancellations_expiry` ON `audio_recovery_cancellations` (`expires_at`);