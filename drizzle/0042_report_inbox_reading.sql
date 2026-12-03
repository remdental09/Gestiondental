ALTER TABLE `report_inbox` ADD `read_status` text DEFAULT 'pendiente' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `doc_kind` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `patient_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `center` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `radiologist` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `report_date` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `exam_date` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `report_inbox` ADD `exam` text DEFAULT '' NOT NULL;
