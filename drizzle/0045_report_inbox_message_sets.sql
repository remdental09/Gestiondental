ALTER TABLE `report_inbox` ADD `message_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE `report_inbox` SET `message_id` = 'legacy-' || `id` WHERE `message_id` = '';
--> statement-breakpoint
CREATE INDEX `report_inbox_owner_message_idx` ON `report_inbox` (`owner_id`, `message_id`);
