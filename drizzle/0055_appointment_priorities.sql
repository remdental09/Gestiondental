CREATE TABLE IF NOT EXISTS `appointment_priorities` (
	`owner_id` text NOT NULL,
	`source` text NOT NULL,
	`ref_id` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`remind_days` integer NOT NULL,
	`ready_at` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `source`, `ref_id`)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS calendar_events_owner_event_idx ON calendar_events (owner_id, google_event_id);
