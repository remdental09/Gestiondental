-- Recordatorios personales del profesional (ventana amarilla con voz). La app también la crea si falta (IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS `reminders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`person_id` text NOT NULL,
	`text` text NOT NULL,
	`patient_id` integer,
	`patient_name` text DEFAULT '' NOT NULL,
	`event_day` text NOT NULL,
	`remind_time` text NOT NULL,
	`remind_days` integer DEFAULT 0 NOT NULL,
	`repeat_every` integer DEFAULT 0 NOT NULL,
	`next_at` text,
	`done_at` text,
	`last_shown_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`removed_at` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reminders_person_idx` ON `reminders` (`owner_id`,`person_id`,`removed_at`);
