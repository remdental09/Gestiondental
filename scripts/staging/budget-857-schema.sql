-- Schema only from synthetic D1; no data or credentials.
CREATE TABLE _gd_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE `account_events` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `owner_id` text NOT NULL, `actor_id` text NOT NULL, `actor_email` text NOT NULL, `actor_role` text NOT NULL, `kind` text NOT NULL, `ref` text DEFAULT '' NOT NULL, `detail` text DEFAULT '' NOT NULL, `at` text NOT NULL);
CREATE TABLE agenda_blocks (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, box_id INTEGER, day TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, repeat TEXT NOT NULL DEFAULT 'none', until TEXT, reason TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, removed_at TEXT);
CREATE TABLE agenda_digest (owner_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, to_email TEXT NOT NULL DEFAULT '', send_hour INTEGER NOT NULL DEFAULT 18, abbreviate INTEGER NOT NULL DEFAULT 0, last_sent_at TEXT, last_sent_day TEXT, last_result TEXT, snapshot TEXT, window_end TEXT);
CREATE TABLE `ai_usage` (`owner_id` text NOT NULL, `day` text NOT NULL, `calls` integer DEFAULT 0 NOT NULL, `input_tokens` integer DEFAULT 0 NOT NULL, `output_tokens` integer DEFAULT 0 NOT NULL, `audio_seconds` integer DEFAULT 0 NOT NULL, `updated_at` text NOT NULL, PRIMARY KEY (`owner_id`, `day`));
CREATE TABLE app_users (owner_id TEXT PRIMARY KEY, email TEXT NOT NULL, google_name TEXT NOT NULL DEFAULT '', first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 1);
CREATE TABLE appointment_attendance (owner_id TEXT NOT NULL, source TEXT NOT NULL, ref_id INTEGER NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, source, ref_id));
CREATE TABLE appointment_confirmations (owner_id TEXT NOT NULL, event_id INTEGER NOT NULL, start_at TEXT NOT NULL, confirmed_at TEXT NOT NULL, PRIMARY KEY (owner_id, event_id));
CREATE TABLE appointment_google_events (owner_id TEXT NOT NULL, appointment_id INTEGER NOT NULL, google_sub TEXT NOT NULL, calendar_id TEXT NOT NULL, event_id TEXT NOT NULL, google_updated TEXT, app_changed_at TEXT, google_status TEXT, control_cancelled INTEGER, ical_uid TEXT, PRIMARY KEY (owner_id, appointment_id));
CREATE TABLE `appointment_priorities` (
	`owner_id` text NOT NULL,
	`source` text NOT NULL,
	`ref_id` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`remind_days` integer NOT NULL,
	`ready_at` text,
	`updated_at` text NOT NULL, `repeat_every` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner_id`, `source`, `ref_id`)
);
CREATE TABLE `appointment_priority_mails` (
	`owner_id` text NOT NULL,
	`event_id` integer NOT NULL,
	`day` text NOT NULL,
	`remind_days` integer NOT NULL,
	`sent_at` text NOT NULL,
	PRIMARY KEY(`owner_id`, `event_id`, `day`, `remind_days`)
);
CREATE TABLE appointment_reminders (owner_id TEXT NOT NULL, event_id INTEGER NOT NULL, start_at TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, to_email TEXT NOT NULL, sent_at TEXT NOT NULL, response TEXT, responded_at TEXT, notify_pending INTEGER NOT NULL DEFAULT 0, notify_error TEXT, PRIMARY KEY (owner_id, event_id, start_at));
CREATE TABLE `appointment_times` (`owner_id` text NOT NULL, `source` text NOT NULL, `ref_id` integer NOT NULL, `arrived_at` text, `in_box_at` text, `done_at` text, `updated_at` text NOT NULL, PRIMARY KEY (`owner_id`, `source`, `ref_id`));
CREATE TABLE appointment_whatsapp_links (token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL, source TEXT NOT NULL, ref_id INTEGER NOT NULL, start_at TEXT NOT NULL, created_at TEXT NOT NULL, response TEXT, responded_at TEXT, handled_at TEXT, app_id INTEGER, event_id INTEGER);
CREATE TABLE `appointments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`day` text NOT NULL,
	`time` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` text NOT NULL, minutes INTEGER, box_id INTEGER, professional TEXT, professional_id INTEGER,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE audio_transcription_leases (
  owner_id TEXT PRIMARY KEY NOT NULL,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE audit_decisions (owner_id TEXT NOT NULL, finding_key TEXT NOT NULL, decision TEXT NOT NULL, decided_at TEXT NOT NULL, PRIMARY KEY (owner_id, finding_key));
CREATE TABLE audit_note_claims (owner_id TEXT NOT NULL, note_id INTEGER NOT NULL, body_hash TEXT NOT NULL, claims TEXT NOT NULL, checked_at TEXT NOT NULL, PRIMARY KEY (owner_id, note_id));
CREATE TABLE `auth_passkey_challenges` (`challenge` text PRIMARY KEY NOT NULL, `session_id` text NOT NULL, `purpose` text NOT NULL, `expires_at` integer NOT NULL);
CREATE TABLE `auth_passkeys` (`id` text PRIMARY KEY NOT NULL, `email` text NOT NULL, `public_key` text NOT NULL, `counter` integer DEFAULT 0 NOT NULL, `label` text DEFAULT '' NOT NULL, `created_at` integer NOT NULL, `last_used_at` integer);
CREATE TABLE auth_rate_limits (key text PRIMARY KEY NOT NULL, window_start integer NOT NULL, count integer NOT NULL);
CREATE TABLE auth_sessions (id text PRIMARY KEY NOT NULL, email text NOT NULL, name text DEFAULT '' NOT NULL, created_at integer NOT NULL, last_seen_at integer NOT NULL, expires_at integer NOT NULL, revoked_at integer, `shared` integer DEFAULT 0 NOT NULL, `verified` integer DEFAULT 1 NOT NULL, `code_hash` text, `code_expires_at` integer, `code_attempts` integer DEFAULT 0 NOT NULL, `code_sent_at` integer);
CREATE TABLE backup_heartbeat (owner_id TEXT PRIMARY KEY, ran_at TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE backup_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, source TEXT NOT NULL, ran_at TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT NOT NULL);
CREATE TABLE `biomedical_products` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `owner_id` text NOT NULL, `patient_id` integer NOT NULL, `image_id` integer, `category` text NOT NULL, `brand` text DEFAULT '' NOT NULL, `reference` text DEFAULT '' NOT NULL, `lot` text DEFAULT '' NOT NULL, `serial` text DEFAULT '' NOT NULL, `expiry` text DEFAULT '' NOT NULL, `manufacturer` text DEFAULT '' NOT NULL, `tooth` text DEFAULT '' NOT NULL, `note` text DEFAULT '' NOT NULL, `placed_on` text NOT NULL, `ai_read` integer DEFAULT 0 NOT NULL, `created_by` text NOT NULL, `created_by_name` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, `model` text DEFAULT '' NOT NULL, `diameter` text DEFAULT '' NOT NULL, `length` text DEFAULT '' NOT NULL, `registration` text DEFAULT '' NOT NULL, `manufactured` text DEFAULT '' NOT NULL, `gtin` text DEFAULT '' NOT NULL, `details` text DEFAULT '[]' NOT NULL, `code` text DEFAULT '' NOT NULL, `implant_id` integer, `stage` text DEFAULT '' NOT NULL, `kind` text DEFAULT '' NOT NULL, FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action);
CREATE TABLE box_schedules (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, box_id INTEGER NOT NULL, professional TEXT NOT NULL DEFAULT '', weekdays TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, valid_from TEXT, valid_to TEXT, block_minutes INTEGER NOT NULL DEFAULT 30, created_at TEXT NOT NULL, professional_id INTEGER);
CREATE TABLE budget_authors (owner_id TEXT NOT NULL, budget_id INTEGER NOT NULL, author_id TEXT NOT NULL, author_email TEXT NOT NULL, author_name TEXT NOT NULL DEFAULT '', recorded_at TEXT NOT NULL, PRIMARY KEY (owner_id, budget_id));
CREATE TABLE budget_creation_requests (owner_id TEXT NOT NULL, request_id TEXT NOT NULL, patient_id INTEGER NOT NULL, budget_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(owner_id,request_id));
CREATE TABLE budget_formats (owner_id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE budget_mail_deliveries (seq INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, budget_id INTEGER NOT NULL, receipt_id TEXT NOT NULL, document_key TEXT NOT NULL, pdf_digest TEXT NOT NULL, previous_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL CHECK(state IN ('reserved','sent','uncertain','verified_sent','verified_not_sent')), provider_id TEXT, reconciled_by TEXT, reconciled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(owner_id,receipt_id), UNIQUE(owner_id,budget_id,document_key,previous_id));
CREATE TABLE budget_protocols (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  rows_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE TABLE `budget_trash` (
	`owner_id` text NOT NULL,
	`budget_id` integer NOT NULL,
	`patient_id` integer NOT NULL,
	`group_id` integer NOT NULL,
	`title` text NOT NULL,
	`items` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text NOT NULL,
	`deleted_by` text NOT NULL,
	PRIMARY KEY(`owner_id`, `budget_id`)
);
CREATE TABLE `budgets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`title` text NOT NULL,
	`items` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL, creation_request_id TEXT,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE `cadcam_drive_folders` (
	`owner_id` text NOT NULL,
	`key` text NOT NULL,
	`folder_id` text NOT NULL,
	PRIMARY KEY(`owner_id`, `key`)
);
CREATE TABLE `cadcam_files` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`kind` text NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`format` text NOT NULL,
	`size` integer NOT NULL,
	`taken_on` text DEFAULT '' NOT NULL,
	`arch` text DEFAULT '' NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`job` text DEFAULT '' NOT NULL,
	`software` text DEFAULT '' NOT NULL,
	`teeth` text DEFAULT '' NOT NULL,
	`status` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`added_at` text NOT NULL, `storage` text DEFAULT 'app' NOT NULL, `drive_id` text DEFAULT '' NOT NULL, `is_folder` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE calendar_choices (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, calendar_id TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', is_primary INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, google_sub, calendar_id));
CREATE TABLE calendar_event_hints (owner_id TEXT NOT NULL, calendar_id TEXT NOT NULL, google_event_id TEXT NOT NULL, hint TEXT NOT NULL, PRIMARY KEY (owner_id, calendar_id, google_event_id));
CREATE TABLE `calendar_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`calendar_id` text NOT NULL,
	`google_event_id` text NOT NULL,
	`title` text NOT NULL,
	`start_at` text NOT NULL,
	`end_at` text NOT NULL,
	`source_time_zone` text DEFAULT 'America/Santiago' NOT NULL,
	`html_link` text,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`all_day` integer DEFAULT false NOT NULL,
	`patient_id` integer,
	`imported_at` text NOT NULL,
	`source_updated_at` text, needs_patient INTEGER,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE call_contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, list TEXT NOT NULL, contacted_at TEXT NOT NULL, contacted_by TEXT);
CREATE TABLE cash_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, session_id INTEGER NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, created_by_id TEXT NOT NULL, created_by_name TEXT NOT NULL, request_id TEXT, voided_at TEXT, voided_by_name TEXT);
CREATE TABLE cash_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, holder_id TEXT NOT NULL DEFAULT '', opened_at TEXT NOT NULL, opened_by_id TEXT NOT NULL, opened_by_name TEXT NOT NULL, previous_fund INTEGER, opening_amount INTEGER NOT NULL, opening_note TEXT NOT NULL DEFAULT '', closed_at TEXT, closed_by_id TEXT, closed_by_name TEXT, expected_cash INTEGER, counted_cash INTEGER, left_fund INTEGER, close_note TEXT NOT NULL DEFAULT '');
CREATE TABLE clinic_members (clinic_id TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL, invited_by TEXT NOT NULL, invited_at TEXT NOT NULL, expires_at TEXT NOT NULL, accepted_at TEXT, revoked_at TEXT, member_id TEXT, name TEXT NOT NULL DEFAULT '', PRIMARY KEY (clinic_id, email));
CREATE TABLE clinic_settings (owner_id TEXT PRIMARY KEY, address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', phone2 TEXT NOT NULL DEFAULT '', open_time TEXT NOT NULL DEFAULT '', close_time TEXT NOT NULL DEFAULT '', logo TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
CREATE TABLE `clinical_images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`size` integer NOT NULL,
	`content_type` text NOT NULL,
	`added_at` text NOT NULL, `tooth` integer,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE clinician_profiles (owner_id TEXT PRIMARY KEY, email TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, rut TEXT NOT NULL, specialty TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, extra_titles TEXT NOT NULL DEFAULT '', clinic_name TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT 'Chile', title TEXT NOT NULL DEFAULT 'Dr(a).');
CREATE TABLE consent_signatures (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, document_id integer NOT NULL REFERENCES patient_documents(id), owner_id text NOT NULL, patient_id integer NOT NULL REFERENCES patients(id), status text NOT NULL, token_hash text, token_expires_at text NOT NULL DEFAULT '', signer_name text NOT NULL DEFAULT '', signer_role text NOT NULL DEFAULT '', signer_relation text NOT NULL DEFAULT '', image text NOT NULL DEFAULT '', signed_at text NOT NULL DEFAULT '', method text NOT NULL DEFAULT '', ip text NOT NULL DEFAULT '', user_agent text NOT NULL DEFAULT '', signature_hash text NOT NULL DEFAULT '', created_at text NOT NULL);
CREATE TABLE `contact_messages` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `source` text NOT NULL, `owner_id` text DEFAULT '' NOT NULL, `name` text NOT NULL, `email` text NOT NULL, `topic` text NOT NULL, `message` text NOT NULL, `created_at` text NOT NULL, `resolved_at` text);
CREATE TABLE `cron_health` (`job` text PRIMARY KEY NOT NULL, `last_run_at` text NOT NULL, `last_ok_at` text, `last_error_at` text, `last_error` text, `runs` integer DEFAULT 0 NOT NULL, `failures` integer DEFAULT 0 NOT NULL, `partial` integer DEFAULT 0 NOT NULL, `duration_ms` integer DEFAULT 0 NOT NULL);
CREATE TABLE cron_rotation (job TEXT NOT NULL, owner_id TEXT NOT NULL, last_run_at TEXT NOT NULL, PRIMARY KEY (job, owner_id));
CREATE TABLE custom_prestaciones (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, specialty TEXT NOT NULL, name TEXT NOT NULL, price INTEGER, created_at TEXT NOT NULL);
CREATE TABLE d1_migrations(
		id         INTEGER PRIMARY KEY AUTOINCREMENT,
		name       TEXT UNIQUE,
		applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE TABLE dictation_feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER, session TEXT NOT NULL, transcript TEXT NOT NULL, corrected_text TEXT, entries TEXT NOT NULL, accepted INTEGER NOT NULL, edited INTEGER NOT NULL, rejected INTEGER NOT NULL, added INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE dictation_health_daily (owner_id TEXT NOT NULL, day TEXT NOT NULL, stage TEXT NOT NULL, event TEXT NOT NULL, platform TEXT NOT NULL, error_code TEXT NOT NULL DEFAULT 'none', duration_bucket TEXT NOT NULL DEFAULT 'none', count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, day, stage, event, platform, error_code, duration_bucket));
CREATE TABLE drive_attachment_files (owner_id TEXT NOT NULL, account TEXT NOT NULL, image_id INTEGER NOT NULL, file_id TEXT NOT NULL, size INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, account, image_id));
CREATE TABLE drive_backup_cursor (owner_id TEXT NOT NULL, account TEXT NOT NULL, after_patient_id INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, account));
CREATE TABLE drive_backup_drafts (owner_id TEXT NOT NULL, account TEXT NOT NULL, patient_id INTEGER NOT NULL, folder_id TEXT NOT NULL, document_id TEXT, PRIMARY KEY (owner_id, account, patient_id));
CREATE TABLE drive_backup_failures (owner_id TEXT NOT NULL, account TEXT NOT NULL, patient_id INTEGER NOT NULL, reason TEXT NOT NULL, failed_at TEXT NOT NULL, PRIMARY KEY (owner_id, account, patient_id));
CREATE TABLE `drive_backups` (
	`patient_id` integer PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`document_id` text NOT NULL,
	`snapshot_digest` text NOT NULL,
	`verified_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE drive_md_files (owner_id TEXT NOT NULL, account TEXT NOT NULL, patient_id INTEGER NOT NULL, file_id TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, account, patient_id));
CREATE TABLE drive_mirror_backups (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, patient_id INTEGER NOT NULL, document_id TEXT NOT NULL, folder_id TEXT, snapshot_digest TEXT NOT NULL, verified_at TEXT NOT NULL, PRIMARY KEY (owner_id, google_sub, patient_id));
CREATE TABLE endodontic_records (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, data TEXT NOT NULL, finished INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, patient_id));
CREATE TABLE endodontic_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, day TEXT NOT NULL, saved_at TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE evolution_authors (owner_id TEXT NOT NULL, evolution_id INTEGER NOT NULL, author_id TEXT NOT NULL, author_email TEXT NOT NULL, author_name TEXT NOT NULL DEFAULT '', recorded_at TEXT NOT NULL, PRIMARY KEY (owner_id, evolution_id));
CREATE TABLE `evolution_diagnoses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`evolution_id` integer NOT NULL,
	`code` text DEFAULT '' NOT NULL,
	`title` text NOT NULL,
	`tooth` integer,
	`findings` text DEFAULT '' NOT NULL,
	`evidence` text DEFAULT '' NOT NULL,
	`origin` text DEFAULT 'manual' NOT NULL,
	`suggested_from` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`evolution_id`) REFERENCES `evolutions`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE evolution_edits (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, evolution_id INTEGER NOT NULL, previous_title TEXT NOT NULL, previous_body TEXT NOT NULL, edited_by TEXT NOT NULL, edited_at TEXT NOT NULL);
CREATE TABLE evolution_links (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, evolution_id INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (owner_id, evolution_id, kind, ref));
CREATE TABLE evolution_pieces (owner_id TEXT NOT NULL, evolution_id INTEGER NOT NULL, pieces TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, evolution_id));
CREATE TABLE evolution_removals (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, evolution_id INTEGER NOT NULL, clinical_date TEXT, recorded_at TEXT, title TEXT NOT NULL, body TEXT NOT NULL, status TEXT, request_id TEXT, diagnoses TEXT NOT NULL DEFAULT '[]', reason TEXT NOT NULL, removed_by TEXT NOT NULL, removed_at TEXT NOT NULL);
CREATE TABLE `evolutions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`clinical_date` text NOT NULL,
	`recorded_at` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`source_document_id` text,
	`backup_status` text DEFAULT 'not_configured' NOT NULL,
	`request_id` text, `status` text DEFAULT 'vigente' NOT NULL, `annulled_at` text, `annulled_by` text, `annul_reason` text, `replaces_id` integer, `implant_id` integer REFERENCES `implants`(`id`) ON DELETE SET NULL, `stage_phase` text,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE google_calendar_connections (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, refresh_token_ciphertext TEXT NOT NULL, connected_at TEXT NOT NULL, last_sync_at TEXT, last_result TEXT, ok INTEGER NOT NULL DEFAULT 0, can_write INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner_id, google_sub));
CREATE TABLE google_calendar_cursor (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, calendar_id TEXT NOT NULL, sync_token TEXT, page_token TEXT, updated_at TEXT, PRIMARY KEY (owner_id, google_sub, calendar_id));
CREATE TABLE google_calendar_sync (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, sync_token TEXT, page_token TEXT, last_run_at TEXT, last_result TEXT, PRIMARY KEY (owner_id, google_sub));
CREATE TABLE google_drive_connections (owner_id TEXT PRIMARY KEY, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, refresh_token_ciphertext TEXT NOT NULL, root_folder_id TEXT, connected_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE google_drive_mirrors (owner_id TEXT NOT NULL, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, refresh_token_ciphertext TEXT NOT NULL, root_folder_id TEXT, connected_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, google_sub));
CREATE TABLE google_pending_writes (owner_id TEXT NOT NULL, appointment_id INTEGER NOT NULL, op TEXT NOT NULL, google_sub TEXT, calendar_id TEXT, event_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, appointment_id, op));
CREATE TABLE hidden_prestaciones (owner_id TEXT NOT NULL, code TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (owner_id, code));
CREATE TABLE `implant_periimplant_assessments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`implant_id` integer,
	`tooth` text NOT NULL,
	`exam_date` text DEFAULT '' NOT NULL,
	`sites` text DEFAULT '{}' NOT NULL,
	`keratinized_width` real,
	`plaque` integer,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`implant_id`) REFERENCES `implants`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE TABLE `implants` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `owner_id` text NOT NULL, `patient_id` integer NOT NULL, `tooth` text NOT NULL, `phase` text DEFAULT '' NOT NULL, `brand` text DEFAULT '' NOT NULL, `system` text DEFAULT '' NOT NULL, `diameter` real, `length` real, `placed_on` text DEFAULT '' NOT NULL, `torque` integer, `isq` integer, `product_id` integer, `images` text DEFAULT '[]' NOT NULL, `note` text DEFAULT '' NOT NULL, `created_by` text NOT NULL, `created_by_name` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, `updated_at` text NOT NULL, `connection` text DEFAULT '' NOT NULL, `history` text DEFAULT '[]' NOT NULL, `stage_notes` text DEFAULT '{}' NOT NULL, treatment_plan TEXT NOT NULL DEFAULT '{}', FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action);
CREATE TABLE import_header_mappings (owner_id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL);
CREATE TABLE `intake_receipt_mails` (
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
CREATE TABLE live_session_efficiency (
 session_id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL, created_ms INTEGER NOT NULL,
 observed_seconds INTEGER NOT NULL DEFAULT 0, speech_seconds INTEGER NOT NULL DEFAULT 0,
 work_seconds INTEGER NOT NULL DEFAULT 0, quiet_seconds INTEGER NOT NULL DEFAULT 0,
 fallback_seconds INTEGER NOT NULL DEFAULT 0, server_closed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE live_session_guard (
 owner_id TEXT PRIMARY KEY NOT NULL, token TEXT NOT NULL, session_id TEXT UNIQUE,
 lease_until INTEGER NOT NULL, hard_until INTEGER NOT NULL, provider_until INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'starting'
);
CREATE TABLE `live_session_usage` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`model` text NOT NULL,
	`day` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`finalized_at` text DEFAULT '' NOT NULL,
	`billable_seconds` integer DEFAULT 0 NOT NULL,
	`active_seconds` integer DEFAULT 0 NOT NULL,
	`standby_seconds` integer DEFAULT 0 NOT NULL,
	`estimated_cost_micros` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'starting' NOT NULL,
	`close_reason` text DEFAULT '' NOT NULL
);
CREATE TABLE mail_senders (owner_id TEXT PRIMARY KEY, google_sub TEXT NOT NULL, google_email TEXT NOT NULL, refresh_token_ciphertext TEXT NOT NULL, base_url TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0, send_hour INTEGER NOT NULL DEFAULT 9, connected_at TEXT NOT NULL, last_run_at TEXT, last_result TEXT, custom_message TEXT);
CREATE TABLE niza_incident_daily (day TEXT NOT NULL, motor TEXT NOT NULL, stage TEXT NOT NULL, code TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(day,motor,stage,code));
CREATE TABLE orthodontic_plans (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, data TEXT NOT NULL, finished INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, patient_id));
CREATE TABLE owner_prefs (owner_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, key));
CREATE TABLE patient_addresses (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, street TEXT NOT NULL DEFAULT '', commune TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT 'Chile', updated_at TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '', PRIMARY KEY (owner_id, patient_id));
CREATE TABLE patient_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE patient_anamnesis (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, patient_id));
CREATE TABLE patient_controls (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, due_on TEXT NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pendiente', evolution_id INTEGER, created_by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, appointment_id INTEGER);
CREATE TABLE `patient_documents` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `owner_id` text NOT NULL, `patient_id` integer NOT NULL, `kind` text NOT NULL, `title` text NOT NULL, `content` text NOT NULL, `status` text DEFAULT 'borrador' NOT NULL, `created_by` text NOT NULL, `created_by_name` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, `issued_at` text DEFAULT '' NOT NULL, `revoked_at` text DEFAULT '' NOT NULL, `revoked_reason` text DEFAULT '' NOT NULL, `replaces_id` integer, verify_token text, content_hash text NOT NULL DEFAULT '', FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action);
CREATE TABLE `patient_intake_links` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `owner_id` text NOT NULL, `token_hash` text NOT NULL, `expires_at` text NOT NULL, `created_at` text NOT NULL, `used_at` text, `patient_id` integer, `submitted_name` text, `submitted_birth_date` text, `submitted_rut` text, `submitted_phone` text, `submitted_email` text, `sent_to` text, `email_status` text, `submitted_health` text, `submitted_extra` text, FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE set null);
CREATE TABLE `patient_intake_public_links` (
  `owner_id` text PRIMARY KEY NOT NULL,
  `public_token` text NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
CREATE TABLE patient_profiles (owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, data TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, patient_id));
CREATE TABLE `patients` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`birth_date` text DEFAULT '' NOT NULL,
	`rut` text,
	`reason` text DEFAULT 'Evaluación' NOT NULL,
	`status` text DEFAULT 'Evaluación' NOT NULL,
	`allergies` text DEFAULT 'Sin registrar' NOT NULL,
	`history` text DEFAULT 'Sin registrar' NOT NULL,
	`drive_folder_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
, `phone` text DEFAULT '' NOT NULL, `email` text DEFAULT '' NOT NULL);
CREATE TABLE payment_allocations (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, payment_id INTEGER NOT NULL, budget_id INTEGER NOT NULL, item_index INTEGER NOT NULL, item_label TEXT NOT NULL, amount INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE payment_schedule_allocations (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  budget_id INTEGER NOT NULL REFERENCES budgets(id),
  schedule_id TEXT NOT NULL REFERENCES payment_schedules(id),
  installment_id TEXT NOT NULL REFERENCES payment_schedule_installments(id),
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT NOT NULL
);
CREATE TABLE payment_schedule_installments (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES payment_schedules(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  budget_id INTEGER NOT NULL REFERENCES budgets(id),
  number INTEGER NOT NULL CHECK (number >= 1),
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_on TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(schedule_id, number)
);
CREATE TABLE payment_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  budget_id INTEGER NOT NULL REFERENCES budgets(id),
  total_amount INTEGER NOT NULL CHECK (total_amount > 0),
  installment_count INTEGER NOT NULL CHECK (installment_count BETWEEN 2 AND 36),
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly')),
  first_due_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replaced')),
  created_at TEXT NOT NULL
);
CREATE TABLE `payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`budget_id` integer,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`concept` text DEFAULT '' NOT NULL,
	`paid_on` text NOT NULL,
	`request_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`budget_id`) REFERENCES `budgets`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE `periodontal_exams` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`patient_id` integer NOT NULL,
	`recorded_at` text NOT NULL,
	`teeth` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE prescription_review_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL UNIQUE, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, reviewer_id TEXT NOT NULL, reviewed_at TEXT NOT NULL, fingerprint TEXT NOT NULL, content_hash TEXT NOT NULL, review_version TEXT NOT NULL, engine_version TEXT NOT NULL, alert_counts TEXT NOT NULL, reason TEXT NOT NULL, source TEXT NOT NULL);
CREATE TABLE prestacion_names (owner_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, code));
CREATE TABLE prestacion_prices (owner_id TEXT NOT NULL, code TEXT NOT NULL, price INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (owner_id, code));
CREATE TABLE `professional_document_settings` (`professional_id` text PRIMARY KEY NOT NULL, `document_mark` text DEFAULT '' NOT NULL, `updated_at` text NOT NULL, `stamp_mark` text DEFAULT '' NOT NULL, `stamp_layout` text DEFAULT '' NOT NULL, `stamp_clean` text DEFAULT '' NOT NULL, `merged_mark` text DEFAULT '' NOT NULL);
CREATE TABLE `professional_payment_links` (
	`professional_id` text PRIMARY KEY NOT NULL,
	`payment_url` text NOT NULL,
	`updated_at` text NOT NULL
, `transbank_payment_url` text NOT NULL DEFAULT '');
CREATE TABLE professional_registrations (professional_id TEXT PRIMARY KEY, email TEXT NOT NULL DEFAULT '', reg_sis TEXT NOT NULL, run TEXT NOT NULL, full_name TEXT NOT NULL, profession TEXT NOT NULL, specialties TEXT NOT NULL DEFAULT '[]', issued_on TEXT NOT NULL, validation_code TEXT NOT NULL, file_hash TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pendiente', reviewed_by TEXT NOT NULL DEFAULT '', reviewed_at TEXT NOT NULL DEFAULT '', review_note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, cert_key TEXT NOT NULL DEFAULT '', cert_name TEXT NOT NULL DEFAULT '', cert_size INTEGER NOT NULL DEFAULT 0, cert_uploaded_at TEXT NOT NULL DEFAULT '', qr_key TEXT NOT NULL DEFAULT '', qr_payload TEXT NOT NULL DEFAULT '', qr_source TEXT NOT NULL DEFAULT '');
CREATE TABLE professionals (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, name TEXT NOT NULL, specialty TEXT NOT NULL DEFAULT '', rut TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#473a6d', active INTEGER NOT NULL DEFAULT 1, is_owner INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE professionals_seeded (owner_id TEXT PRIMARY KEY);
CREATE TABLE `reminders` (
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
CREATE TABLE `report_inbox` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`from_email` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`object_key` text NOT NULL,
	`name` text NOT NULL,
	`content_type` text NOT NULL,
	`size` integer NOT NULL,
	`received_at` text NOT NULL
, `read_status` text DEFAULT 'pendiente' NOT NULL, `doc_kind` text DEFAULT '' NOT NULL, `patient_name` text DEFAULT '' NOT NULL, `center` text DEFAULT '' NOT NULL, `radiologist` text DEFAULT '' NOT NULL, `report_date` text DEFAULT '' NOT NULL, `exam_date` text DEFAULT '' NOT NULL, `exam` text DEFAULT '' NOT NULL, `mail_body` text DEFAULT '' NOT NULL, `mail_date` text DEFAULT '' NOT NULL, `message_id` text DEFAULT '' NOT NULL, `patient_rut` text DEFAULT '' NOT NULL, `summary` text DEFAULT '' NOT NULL);
CREATE TABLE `report_inbox_senders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_id` text NOT NULL,
	`email` text NOT NULL,
	`code_hash` text DEFAULT '' NOT NULL,
	`code_expires_at` text DEFAULT '' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`verified_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL
);
CREATE TABLE signature_history (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, professional_id text NOT NULL, image text NOT NULL, action text NOT NULL, replaced_at text NOT NULL);
CREATE TABLE signature_unlock (professional_id text PRIMARY KEY NOT NULL, code_hash text NOT NULL DEFAULT '', expires_at text NOT NULL DEFAULT '', attempts integer NOT NULL DEFAULT 0, unlocked_until text NOT NULL DEFAULT '', last_sent_at text NOT NULL DEFAULT '');
CREATE TABLE `space_quotas` (
	`owner_id` text NOT NULL,
	`plan_name` text NOT NULL DEFAULT 'gratis',
	`quota_bytes` integer NOT NULL DEFAULT 524288000,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`owner_id`)
);
CREATE TABLE tariff_preferences (
  owner_id TEXT NOT NULL,
  tariff_key TEXT NOT NULL,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  unit TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, tariff_key)
);
CREATE TABLE `tooth_statuses` (
	`patient_id` integer PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`data` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`patient_id`) REFERENCES `patients`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE TABLE treatment_boxes (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, kind TEXT, color TEXT);
CREATE TABLE treatment_boxes_seeded (owner_id TEXT PRIMARY KEY);
CREATE TABLE `waitlist_entries` (`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL, `owner_id` text NOT NULL, `patient_id` integer, `name` text DEFAULT '' NOT NULL, `phone` text DEFAULT '' NOT NULL, `preference` text DEFAULT 'cualquiera' NOT NULL, `note` text DEFAULT '' NOT NULL, `created_at` text NOT NULL, `created_by` text, `removed_at` text);
CREATE INDEX `account_events_owner_at_idx` ON `account_events` (`owner_id`, `at`);
CREATE INDEX agenda_blocks_owner ON agenda_blocks (owner_id, day);
CREATE INDEX appointment_whatsapp_links_owner ON appointment_whatsapp_links (owner_id, response, handled_at);
CREATE INDEX `appointments_owner_day_idx` ON `appointments` (`owner_id`,`day`);
CREATE INDEX `appointments_patient_day_idx` ON `appointments` (`patient_id`,`day`);
CREATE INDEX `auth_passkeys_email_idx` ON `auth_passkeys` (`email`);
CREATE INDEX auth_sessions_email_idx ON auth_sessions (email);
CREATE INDEX `biomedical_products_patient_idx` ON `biomedical_products` (`owner_id`, `patient_id`);
CREATE INDEX box_schedules_owner ON box_schedules (owner_id, box_id);
CREATE UNIQUE INDEX budget_mail_delivery_active ON budget_mail_deliveries(owner_id,budget_id) WHERE state IN ('reserved','uncertain');
CREATE UNIQUE INDEX budgets_owner_creation_request_idx ON budgets(owner_id, creation_request_id);
CREATE INDEX `budgets_owner_id_idx` ON `budgets` (`owner_id`,`id`);
CREATE INDEX `budgets_patient_idx` ON `budgets` (`patient_id`);
CREATE INDEX `cadcam_files_patient_idx` ON `cadcam_files` (`owner_id`,`patient_id`,`id`);
CREATE INDEX calendar_events_owner_event_idx ON calendar_events (owner_id, google_event_id);
CREATE UNIQUE INDEX `calendar_events_owner_source_unique` ON `calendar_events` (`owner_id`,`calendar_id`,`google_event_id`);
CREATE INDEX `calendar_events_owner_start_idx` ON `calendar_events` (`owner_id`,`start_at`);
CREATE INDEX call_contacts_owner_idx ON call_contacts (owner_id, patient_id, list);
CREATE UNIQUE INDEX cash_movements_request_unique ON cash_movements (owner_id, request_id);
CREATE INDEX cash_movements_session_idx ON cash_movements (owner_id, session_id);
CREATE UNIQUE INDEX cash_sessions_one_open ON cash_sessions (owner_id, holder_id) WHERE closed_at IS NULL;
CREATE INDEX cash_sessions_owner_opened_idx ON cash_sessions (owner_id, opened_at);
CREATE INDEX clinic_members_email_idx ON clinic_members (email, status);
CREATE INDEX consent_signatures_document_idx ON consent_signatures (document_id);
CREATE UNIQUE INDEX consent_signatures_one_signed_idx ON consent_signatures (document_id) WHERE status = 'firmado';
CREATE INDEX consent_signatures_owner_patient_idx ON consent_signatures (owner_id, patient_id);
CREATE UNIQUE INDEX consent_signatures_token_idx ON consent_signatures (token_hash);
CREATE INDEX `contact_messages_email_idx` ON `contact_messages` (`email`, `created_at`);
CREATE INDEX dictation_health_daily_day_idx ON dictation_health_daily (day);
CREATE INDEX `drive_backups_owner_idx` ON `drive_backups` (`owner_id`);
CREATE INDEX `evolution_diagnoses_evolution_idx` ON `evolution_diagnoses` (`evolution_id`);
CREATE INDEX `evolution_diagnoses_owner_id_idx` ON `evolution_diagnoses` (`owner_id`,`id`);
CREATE INDEX `evolution_diagnoses_patient_code_idx` ON `evolution_diagnoses` (`patient_id`,`code`);
CREATE INDEX `evolutions_implant_phase_idx` ON `evolutions` (`implant_id`, `stage_phase`);
CREATE INDEX `evolutions_owner_date_idx` ON `evolutions` (`owner_id`,`clinical_date`,`recorded_at`);
CREATE UNIQUE INDEX `evolutions_owner_request_unique` ON `evolutions` (`owner_id`,`request_id`);
CREATE INDEX `evolutions_patient_date_idx` ON `evolutions` (`patient_id`,`clinical_date`);
CREATE INDEX `images_owner_id_idx` ON `clinical_images` (`owner_id`,`id`);
CREATE INDEX `images_patient_idx` ON `clinical_images` (`patient_id`);
CREATE INDEX `implant_periimplant_implant_idx` ON `implant_periimplant_assessments` (`owner_id`,`implant_id`);
CREATE INDEX `implant_periimplant_patient_date_idx` ON `implant_periimplant_assessments` (`owner_id`,`patient_id`,`exam_date`);
CREATE INDEX `implants_patient_idx` ON `implants` (`owner_id`, `patient_id`);
CREATE INDEX `intake_receipt_mails_pending_idx` ON `intake_receipt_mails` (`sent_at`,`received_at`);
CREATE INDEX live_efficiency_owner_idx ON live_session_efficiency(owner_id,created_ms);
CREATE INDEX live_guard_deadline_idx ON live_session_guard(lease_until,hard_until);
CREATE INDEX `live_session_usage_owner_day_idx` ON `live_session_usage` (`owner_id`,`day`);
CREATE INDEX patient_alerts_owner_patient ON patient_alerts (owner_id, patient_id);
CREATE INDEX patient_controls_owner_due ON patient_controls (owner_id, due_on);
CREATE INDEX `patient_documents_owner_patient_idx` ON `patient_documents` (`owner_id`,`patient_id`,`id`);
CREATE UNIQUE INDEX patient_documents_verify_token_idx ON patient_documents (verify_token);
CREATE INDEX `patient_intake_links_owner_created_idx` ON `patient_intake_links` (`owner_id`,`created_at`);
CREATE INDEX `patient_intake_links_patient_idx` ON `patient_intake_links` (`patient_id`);
CREATE UNIQUE INDEX `patient_intake_links_token_idx` ON `patient_intake_links` (`token_hash`);
CREATE UNIQUE INDEX `patient_intake_public_links_token_idx` ON `patient_intake_public_links` (`public_token`);
CREATE INDEX `patients_owner_name_idx` ON `patients` (`owner_id`,`name`);
CREATE UNIQUE INDEX `patients_owner_rut_unique` ON `patients` (`owner_id`,`rut`);
CREATE INDEX payment_allocations_owner_payment ON payment_allocations (owner_id, payment_id);
CREATE INDEX payment_schedule_allocations_installment_idx ON payment_schedule_allocations(owner_id, installment_id);
CREATE INDEX payment_schedule_allocations_payment_idx ON payment_schedule_allocations(owner_id, payment_id);
CREATE INDEX payment_schedule_installments_due_idx ON payment_schedule_installments(owner_id, schedule_id, due_on, number);
CREATE UNIQUE INDEX payment_schedules_one_active_budget ON payment_schedules(owner_id, budget_id) WHERE status = 'active';
CREATE INDEX payment_schedules_patient_idx ON payment_schedules(owner_id, patient_id, budget_id, status);
CREATE INDEX `payments_owner_paid_idx` ON `payments` (`owner_id`,`paid_on`,`id`);
CREATE UNIQUE INDEX `payments_owner_request_unique` ON `payments` (`owner_id`,`request_id`);
CREATE INDEX `payments_patient_idx` ON `payments` (`patient_id`,`paid_on`);
CREATE INDEX `periodontal_owner_id_idx` ON `periodontal_exams` (`owner_id`,`id`);
CREATE INDEX `periodontal_patient_idx` ON `periodontal_exams` (`patient_id`);
CREATE INDEX professionals_owner ON professionals (owner_id);
CREATE INDEX `reminders_person_idx` ON `reminders` (`owner_id`,`person_id`,`removed_at`);
CREATE INDEX `report_inbox_owner_idx` ON `report_inbox` (`owner_id`,`id`);
CREATE INDEX `report_inbox_owner_message_idx` ON `report_inbox` (`owner_id`, `message_id`);
CREATE UNIQUE INDEX `report_inbox_senders_owner_email_idx` ON `report_inbox_senders` (`owner_id`,`email`);
CREATE UNIQUE INDEX `report_inbox_senders_verified_idx` ON `report_inbox_senders` (`email`) WHERE `verified_at` <> '';
CREATE INDEX signature_history_professional_idx ON signature_history (professional_id);
CREATE INDEX `tooth_statuses_owner_patient_idx` ON `tooth_statuses` (`owner_id`,`patient_id`);
CREATE INDEX treatment_boxes_owner ON treatment_boxes (owner_id);
CREATE INDEX `waitlist_entries_owner_idx` ON `waitlist_entries` (`owner_id`, `removed_at`);
