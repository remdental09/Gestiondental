-- «Contáctanos»: mensajes del formulario de la aplicación y de speakdent.cl/contacto. Solo agrega una tabla (sin datos clínicos).
CREATE TABLE IF NOT EXISTS `contact_messages` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `source` text NOT NULL, `owner_id` text DEFAULT '' NOT NULL, `name` text NOT NULL, `email` text NOT NULL, `topic` text NOT NULL, `message` text NOT NULL, `created_at` text NOT NULL, `resolved_at` text);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `contact_messages_email_idx` ON `contact_messages` (`email`, `created_at`);
