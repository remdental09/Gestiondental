CREATE TABLE `live_session_usage` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`model` text NOT NULL,
	`day` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`finalized_at` text DEFAULT '' NOT NULL,
	`billable_seconds` integer DEFAULT 0 NOT NULL,
	`active_seconds` integer DEFAULT 0 NOT NULL,
	`standby_seconds` integer DEFAULT 0 NOT NULL,
	`estimated_cost_micros` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'starting' NOT NULL,
	`close_reason` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `live_session_usage_owner_day_idx` ON `live_session_usage` (`owner_id`,`day`);--> statement-breakpoint
