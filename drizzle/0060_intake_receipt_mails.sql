-- Acuse de recibo por correo de cada preingreso (sin datos clínicos). La app también la crea si falta (IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS `intake_receipt_mails` (
	`intake_id` integer PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`to_email` text NOT NULL,
	`patient_name` text NOT NULL,
	`received_at` text NOT NULL,
	`sent_at` text,
	`claimed_at` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `intake_receipt_mails_pending_idx` ON `intake_receipt_mails` (`sent_at`,`received_at`);
