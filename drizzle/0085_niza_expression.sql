CREATE TABLE IF NOT EXISTS `niza_expression_signals` (
	`evolution_id` integer PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`author_id` text NOT NULL,
	`at_ms` integer NOT NULL,
	`revised` integer NOT NULL,
	`edited` integer NOT NULL,
	`sensitive` integer NOT NULL,
	`guided` integer NOT NULL,
	`hint` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `niza_expression_author` ON `niza_expression_signals` (`owner_id`,`author_id`,`at_ms`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `niza_expression_time` ON `niza_expression_signals` (`at_ms`);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_expression_changed
AFTER UPDATE OF owner_id,patient_id,clinical_date,title,body,status,request_id ON evolutions
BEGIN
  DELETE FROM niza_expression_signals WHERE evolution_id = OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS niza_expression_removed
AFTER DELETE ON evolutions
BEGIN
  DELETE FROM niza_expression_signals WHERE evolution_id = OLD.id;
END;
