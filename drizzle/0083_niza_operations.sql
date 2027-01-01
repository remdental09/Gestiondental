CREATE TABLE IF NOT EXISTS `niza_operations` (
  `id` text PRIMARY KEY NOT NULL,
  `flow` text NOT NULL,
  `at_ms` integer NOT NULL,
  `day` text NOT NULL,
  `build` integer NOT NULL,
  `platform` text NOT NULL,
  `browser` text NOT NULL,
  `mode` text NOT NULL,
  `tool` text NOT NULL,
  `result` text NOT NULL,
  `signal` text NOT NULL,
  `ms` integer NOT NULL,
  `requested` integer NOT NULL,
  `confirmed` integer NOT NULL,
  `checked` integer,
  `points` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `niza_operations_at` ON `niza_operations` (`at_ms`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `niza_operations_flow` ON `niza_operations` (`flow`, `at_ms`);
