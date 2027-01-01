CREATE TABLE `niza_sideband_returns` (
	`token` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `niza_sideband_expiry` ON `niza_sideband_returns` (`expires_at`);