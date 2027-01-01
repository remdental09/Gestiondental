-- Código corto y al azar del enlace permanente de preingreso (speakdent.cl/ingreso/…-k7m3pq9x). El enlace largo sigue valiendo.
ALTER TABLE `patient_intake_public_links` ADD COLUMN `short_code` text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `patient_intake_public_links_short_idx` ON `patient_intake_public_links` (`short_code`);
