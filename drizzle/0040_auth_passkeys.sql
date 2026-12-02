-- Llave de acceso (Face ID / huella) para entrar desde el teléfono sin el código del correo. Solo agrega tablas (claves públicas y desafíos de un solo uso; sin datos clínicos).
CREATE TABLE IF NOT EXISTS `auth_passkeys` (`id` text PRIMARY KEY NOT NULL, `email` text NOT NULL, `public_key` text NOT NULL, `counter` integer DEFAULT 0 NOT NULL, `label` text DEFAULT '' NOT NULL, `created_at` integer NOT NULL, `last_used_at` integer);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `auth_passkeys_email_idx` ON `auth_passkeys` (`email`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `auth_passkey_challenges` (`challenge` text PRIMARY KEY NOT NULL, `session_id` text NOT NULL, `purpose` text NOT NULL, `expires_at` integer NOT NULL);
