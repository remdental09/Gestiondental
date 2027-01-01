import { sql } from "drizzle-orm";
import { integer, primaryKey, sqliteTable, text, uniqueIndex, index, real } from "drizzle-orm/sqlite-core";

/** Marcas efímeras de cancelación; no guardan audio, texto ni identidad clínica. */
export const audioRecoveryCancellations=sqliteTable("audio_recovery_cancellations",{
  ownerId:text("owner_id").notNull(),token:text("token").notNull(),expiresAt:integer("expires_at").notNull(),
}, t=>[primaryKey({columns:[t.ownerId,t.token]}),index("audio_recovery_cancellations_expiry").on(t.expiresAt)]);

export const patients = sqliteTable("patients", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  birthDate: text("birth_date").notNull().default(""),
  rut: text("rut"),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  reason: text("reason").notNull().default("Evaluación"),
  status: text("status").notNull().default("Evaluación"),
  allergies: text("allergies").notNull().default("Sin registrar"),
  history: text("history").notNull().default("Sin registrar"),
  driveFolderId: text("drive_folder_id"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [uniqueIndex("patients_owner_rut_unique").on(table.ownerId, table.rut), index("patients_owner_name_idx").on(table.ownerId, table.name)]);

/** Solo duración y costo estimado de GPT-Live; nunca audio ni transcripciones. */
export const liveSessionUsage = sqliteTable("live_session_usage", {
  sessionId: text("session_id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  model: text("model").notNull(),
  day: text("day").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  finalizedAt: text("finalized_at").notNull().default(""),
  billableSeconds: integer("billable_seconds").notNull().default(0),
  activeSeconds: integer("active_seconds").notNull().default(0),
  standbySeconds: integer("standby_seconds").notNull().default(0),
  estimatedCostMicros: integer("estimated_cost_micros").notNull().default(0),
  status: text("status").notNull().default("starting"),
  closeReason: text("close_reason").notNull().default(""),
}, table => [
  index("live_session_usage_owner_day_idx").on(table.ownerId, table.day),
]);

/** Enlaces de admisión compartidos con pacientes: solo se almacena la huella del token. */
export const patientIntakeLinks = sqliteTable("patient_intake_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt: text("created_at").notNull(),
  usedAt: text("used_at"),
  patientId: integer("patient_id").references(() => patients.id, { onDelete: "set null" }),
  submittedName: text("submitted_name"),
  submittedBirthDate: text("submitted_birth_date"),
  submittedRut: text("submitted_rut"),
  submittedPhone: text("submitted_phone"),
  submittedEmail: text("submitted_email"),
  /** Declaración de salud del paciente (JSON de `lib/health-declaration.ts`); null si el formulario no la incluyó. */
  submittedHealth: text("submitted_health"),
  /** Datos opcionales del preingreso: comuna, ciudad, ocupación y nacionalidad (JSON de `lib/intake-extra.ts`). */
  submittedExtra: text("submitted_extra"),
  /** Correo al que se envió el enlace personal (null si se compartió por QR o a mano). */
  sentTo: text("sent_to"),
  /** Resultado del envío del correo: "sent" o "failed" (null si no se pidió envío). */
  emailStatus: text("email_status"),
}, table => [
  uniqueIndex("patient_intake_links_token_idx").on(table.tokenHash),
  index("patient_intake_links_owner_created_idx").on(table.ownerId, table.createdAt),
  index("patient_intake_links_patient_idx").on(table.patientId),
]);

/** Acuse de recibo por correo de cada preingreso (solo nombre, clínica y fecha). Se reintenta cada hora durante 48 h. */
export const intakeReceiptMails = sqliteTable("intake_receipt_mails", {
  intakeId: integer("intake_id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  toEmail: text("to_email").notNull(),
  patientName: text("patient_name").notNull(),
  receivedAt: text("received_at").notNull(),
  sentAt: text("sent_at"),
  /** Envío en curso (evita que el envío inmediato y la revisión horaria manden dos correos). */
  claimedAt: text("claimed_at"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
}, table => [index("intake_receipt_mails_pending_idx").on(table.sentAt, table.receivedAt)]);

/** QR público reutilizable por espacio: solo permite enviar preingresos, nunca consultarlos. */
export const patientIntakePublicLinks = sqliteTable("patient_intake_public_links", {
  ownerId: text("owner_id").primaryKey(),
  /** Código público del QR; no es una credencial para leer fichas o preingresos. */
  publicToken: text("public_token").notNull(),
  /** Código corto del enlace que se comparte; el largo sigue valiendo para los QR ya impresos. */
  shortCode: text("short_code"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [uniqueIndex("patient_intake_public_links_token_idx").on(table.publicToken), uniqueIndex("patient_intake_public_links_short_idx").on(table.shortCode)]);

export const evolutions = sqliteTable("evolutions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  clinicalDate: text("clinical_date").notNull(),
  recordedAt: text("recorded_at").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  sourceDocumentId: text("source_document_id"),
  backupStatus: text("backup_status").notNull().default("not_configured"),
  requestId: text("request_id"),
  /**
   * «vigente» o «anulada». Por la Ley 20.584 la ficha clínica se conserva: una evolución no se borra,
   * se anula con motivo, fecha y autor, y queda visible tachada al pedir «Ver anuladas».
   */
  status: text("status").notNull().default("vigente"),
  annulledAt: text("annulled_at"),
  annulledBy: text("annulled_by"),
  annulReason: text("annul_reason"),
  /** Si esta evolución reemplaza a otra (anular + nueva), el id de la anulada. */
  replacesId: integer("replaces_id"),
  /**
   * Si esta evolución la compiló un implante (una etapa de implantología), su ficha y su fase: así se ve,
   * dentro del propio módulo, como la evolución de esa etapa (no es una nota aparte, es la misma tabla).
   * `onDelete: "set null"`: si se borra el implante, la evolución se conserva (es historia clínica real), solo
   * deja de estar vinculada a una ficha que ya no existe; si no, borrar el implante quedaría bloqueado.
   */
  implantId: integer("implant_id").references(() => implants.id, { onDelete: "set null" }),
  stagePhase: text("stage_phase"),
}, table => [index("evolutions_patient_date_idx").on(table.patientId, table.clinicalDate), index("evolutions_owner_date_idx").on(table.ownerId, table.clinicalDate, table.recordedAt), uniqueIndex("evolutions_owner_request_unique").on(table.ownerId, table.requestId), index("evolutions_implant_phase_idx").on(table.implantId, table.stagePhase)]);

/**
 * Etiquetas de diagnóstico de una evolución, confirmadas por el profesional. `code` es CIE-11 del catálogo
 * verificado (lib/icd11-catalog.ts) o "" para conceptos sin código; la pieza (FDI, p. ej. 24) y los hallazgos
 * van aparte del código. `suggestedFrom`: «AAE», «caries-pulpar», «aproximado» o «nota» (propuesto por la app según lo descrito) si no fue dictado tal cual.
 */
export const evolutionDiagnoses = sqliteTable("evolution_diagnoses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  evolutionId: integer("evolution_id").notNull().references(() => evolutions.id),
  code: text("code").notNull().default(""),
  title: text("title").notNull(),
  tooth: integer("tooth"),
  findings: text("findings").notNull().default(""),
  evidence: text("evidence").notNull().default(""),
  origin: text("origin").notNull().default("manual"),
  suggestedFrom: text("suggested_from"),
  createdAt: text("created_at").notNull(),
}, table => [
  index("evolution_diagnoses_evolution_idx").on(table.evolutionId),
  index("evolution_diagnoses_owner_id_idx").on(table.ownerId, table.id),
  index("evolution_diagnoses_patient_code_idx").on(table.patientId, table.code),
]);

export const budgets = sqliteTable("budgets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  title: text("title").notNull(),
  items: text("items").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  creationRequestId: text("creation_request_id"),
}, table => [index("budgets_patient_idx").on(table.patientId), index("budgets_owner_id_idx").on(table.ownerId, table.id), uniqueIndex("budgets_owner_creation_request_idx").on(table.ownerId, table.creationRequestId)]);

/** Durable idempotency receipts survive trash and permanent deletion. budget_id=0 is an explicitly cancelled request. */
export const budgetCreationRequests=sqliteTable("budget_creation_requests",{
  ownerId:text("owner_id").notNull(),requestId:text("request_id").notNull(),patientId:integer("patient_id").notNull(),budgetId:integer("budget_id").notNull(),createdAt:text("created_at").notNull(),
},table=>[primaryKey({columns:[table.ownerId,table.requestId]})]);

/** Presupuestos eliminados: se pueden restaurar durante 30 días y después se borran (lib/budget-trash). */
export const budgetTrash = sqliteTable("budget_trash", {
  ownerId: text("owner_id").notNull(),
  budgetId: integer("budget_id").notNull(),
  patientId: integer("patient_id").notNull(),
  /** Presupuesto que se eliminó: las alternativas que se fueron con él lo comparten. */
  groupId: integer("group_id").notNull(),
  title: text("title").notNull(),
  items: text("items").notNull(),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  deletedAt: text("deleted_at").notNull(),
  deletedBy: text("deleted_by").notNull(),
}, table => [primaryKey({ columns: [table.ownerId, table.budgetId] })]);

/** Recetas, certificados y consentimientos guardados por paciente como borradores imprimibles. */
export const patientDocuments = sqliteTable("patient_documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  content: text("content").notNull(),
  status: text("status").notNull().default("borrador"),
  createdBy: text("created_by").notNull(),
  createdByName: text("created_by_name").notNull().default(""),
  createdAt: text("created_at").notNull(),
  /** Emisión: al emitir el documento queda bloqueado, con código secreto para el QR y huella de su contenido. */
  verifyToken: text("verify_token"),
  contentHash: text("content_hash").notNull().default(""),
  issuedAt: text("issued_at").notNull().default(""),
  revokedAt: text("revoked_at").notNull().default(""),
  revokedReason: text("revoked_reason").notNull().default(""),
  replacesId: integer("replaces_id"),
}, table => [
  index("patient_documents_owner_patient_idx").on(table.ownerId, table.patientId, table.id),
  uniqueIndex("patient_documents_verify_token_idx").on(table.verifyToken),
]);

/** Firma electrónica simple del paciente en un consentimiento emitido. Una fila pendiente es un enlace de firma (solo se guarda la huella del código); al firmar pasa a «firmado». Máximo una firma por documento. */
export const consentSignatures = sqliteTable("consent_signatures", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  documentId: integer("document_id").notNull().references(() => patientDocuments.id),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  status: text("status").notNull(),
  tokenHash: text("token_hash"),
  tokenExpiresAt: text("token_expires_at").notNull().default(""),
  signerName: text("signer_name").notNull().default(""),
  signerRole: text("signer_role").notNull().default(""),
  signerRelation: text("signer_relation").notNull().default(""),
  image: text("image").notNull().default(""),
  signedAt: text("signed_at").notNull().default(""),
  method: text("method").notNull().default(""),
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  signatureHash: text("signature_hash").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, table => [
  index("consent_signatures_document_idx").on(table.documentId),
  index("consent_signatures_owner_patient_idx").on(table.ownerId, table.patientId),
  uniqueIndex("consent_signatures_token_idx").on(table.tokenHash),
  uniqueIndex("consent_signatures_one_signed_idx").on(table.documentId).where(sql`${table.status} = 'firmado'`),
]);

/** Firma/timbre gráfico personal; cada documento y presupuesto usa la imagen de su autor. */
export const professionalDocumentSettings = sqliteTable("professional_document_settings", {
  professionalId: text("professional_id").primaryKey(),
  documentMark: text("document_mark").notNull().default(""),
  /** Timbre del profesional (imagen), se imprime bajo su firma; mismo formato y protección que la firma. */
  stampMark: text("stamp_mark").notNull().default(""),
  /** Posición y tamaño del timbre (JSON {dx, dy, scale} medido desde su lugar de siempre); vacío = sin diseño propio. */
  stampLayout: text("stamp_layout").notNull().default(""),
  /** Timbre sin fondo (PNG con transparencia), generado en el navegador a partir de `stampMark`; vacío = no hay. Se borra si cambia la imagen. */
  stampClean: text("stamp_clean").notNull().default(""),
  /** Firma y timbre unidos en una sola imagen (PNG con transparencia, generada en el navegador); vacío = no hay. Se borra si cambia la firma o el timbre. */
  mergedMark: text("merged_mark").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

/** Bloqueo de la firma del profesional: huella del código enviado al correo, intentos y hasta cuándo vale el permiso de cambio. */
/** Enlaces de pago (Mercado Pago y Transbank) configurados por cada profesional. */
export const professionalPaymentLinks = sqliteTable("professional_payment_links", {
  professionalId: text("professional_id").primaryKey(),
  paymentUrl: text("payment_url").notNull(),
  transbankPaymentUrl: text("transbank_payment_url").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

export const signatureUnlock = sqliteTable("signature_unlock", {
  professionalId: text("professional_id").primaryKey(),
  codeHash: text("code_hash").notNull().default(""),
  expiresAt: text("expires_at").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  unlockedUntil: text("unlocked_until").notNull().default(""),
  lastSentAt: text("last_sent_at").notNull().default(""),
});

/** Firmas anteriores del profesional (cambiadas o quitadas), para auditoría. */
export const signatureHistory = sqliteTable("signature_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  professionalId: text("professional_id").notNull(),
  image: text("image").notNull(),
  action: text("action").notNull(),
  replacedAt: text("replaced_at").notNull(),
}, table => [index("signature_history_professional_idx").on(table.professionalId)]);

export const appointments = sqliteTable("appointments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  day: text("day").notNull(),
  time: text("time").notNull(),
  reason: text("reason").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [index("appointments_patient_day_idx").on(table.patientId, table.day), index("appointments_owner_day_idx").on(table.ownerId, table.day)]);

/** Pagos y abonos recibidos. amount en pesos chilenos enteros; paid_on en YYYY-MM-DD (America/Santiago). */
export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  budgetId: integer("budget_id").references(() => budgets.id),
  amount: integer("amount").notNull(),
  method: text("method").notNull(),
  concept: text("concept").notNull().default(""),
  paidOn: text("paid_on").notNull(),
  requestId: text("request_id"),
  createdAt: text("created_at").notNull(),
}, table => [
  index("payments_patient_idx").on(table.patientId, table.paidOn),
  index("payments_owner_paid_idx").on(table.ownerId, table.paidOn, table.id),
  uniqueIndex("payments_owner_request_unique").on(table.ownerId, table.requestId),
]);

/** Planes de cuotas acordados para un presupuesto; los pagos recibidos siguen guardándose en payments. */
export const paymentSchedules = sqliteTable("payment_schedules", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  budgetId: integer("budget_id").notNull().references(() => budgets.id),
  totalAmount: integer("total_amount").notNull(),
  installmentCount: integer("installment_count").notNull(),
  frequency: text("frequency").notNull(),
  firstDueOn: text("first_due_on").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: text("created_at").notNull(),
}, table => [index("payment_schedules_budget_idx").on(table.ownerId, table.budgetId, table.status)]);

export const paymentScheduleInstallments = sqliteTable("payment_schedule_installments", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  scheduleId: text("schedule_id").notNull().references(() => paymentSchedules.id),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  budgetId: integer("budget_id").notNull().references(() => budgets.id),
  number: integer("number").notNull(),
  amount: integer("amount").notNull(),
  dueOn: text("due_on").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [index("payment_schedule_installments_idx").on(table.ownerId, table.scheduleId, table.dueOn, table.number)]);

export const paymentScheduleAllocations = sqliteTable("payment_schedule_allocations", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  budgetId: integer("budget_id").notNull().references(() => budgets.id),
  scheduleId: text("schedule_id").notNull().references(() => paymentSchedules.id),
  installmentId: text("installment_id").notNull().references(() => paymentScheduleInstallments.id),
  paymentId: integer("payment_id").notNull().references(() => payments.id),
  amount: integer("amount").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [
  index("payment_schedule_allocations_payment_idx").on(table.ownerId, table.paymentId),
  index("payment_schedule_allocations_installment_idx").on(table.ownerId, table.installmentId),
]);

export const periodontalExams = sqliteTable("periodontal_exams", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  recordedAt: text("recorded_at").notNull(),
  teeth: text("teeth").notNull(),
}, table => [index("periodontal_patient_idx").on(table.patientId), index("periodontal_owner_id_idx").on(table.ownerId, table.id)]);

export const toothStatuses = sqliteTable("tooth_statuses", {
  patientId: integer("patient_id").primaryKey().references(() => patients.id),
  ownerId: text("owner_id").notNull(),
  data: text("data").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [index("tooth_statuses_owner_patient_idx").on(table.ownerId, table.patientId)]);

export const clinicalImages = sqliteTable("clinical_images", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  objectKey: text("object_key").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  /** Pieza FDI asignada voluntariamente al guardar esta imagen; null = imagen general. */
  tooth: integer("tooth"),
  note: text("note").notNull().default(""),
  size: integer("size").notNull(),
  contentType: text("content_type").notNull(),
  addedAt: text("added_at").notNull(),
}, table => [index("images_patient_idx").on(table.patientId), index("images_owner_id_idx").on(table.ownerId, table.id)]);

/** Informes recibidos por correo (informes@speakdent.cl) que aún no se asignan a un paciente. Pertenecen a la cuenta del remitente. */
export const reportInbox = sqliteTable("report_inbox", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  fromEmail: text("from_email").notNull(),
  subject: text("subject").notNull().default(""),
  objectKey: text("object_key").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  receivedAt: text("received_at").notNull(),
  /** Identifica todos los adjuntos de un mismo correo; el contador del menú cuenta sets, no archivos. */
  messageId: text("message_id").notNull().default(""),
  /** pendiente | leido | fallido: lectura con IA de los datos del documento. */
  readStatus: text("read_status").notNull().default("pendiente"),
  /** informe | radiografia | tomografia | examen | pase | otro (según la IA; el profesional puede corregirlo). */
  docKind: text("doc_kind").notNull().default(""),
  /** Nombre del paciente tal como figura en el documento: solo sirve para sugerir la ficha. */
  patientName: text("patient_name").notNull().default(""),
  center: text("center").notNull().default(""),
  radiologist: text("radiologist").notNull().default(""),
  reportDate: text("report_date").notNull().default(""),
  examDate: text("exam_date").notNull().default(""),
  exam: text("exam").notNull().default(""),
  /** RUT del paciente según el documento: solo sirve para sugerir la ficha. */
  patientRut: text("patient_rut").notNull().default(""),
  /** Solo exámenes y pases: copia breve de la conclusión o indicaciones, que el profesional revisa. */
  summary: text("summary").notNull().default(""),
  /** Texto del correo (con el encabezado del reenvío y la firma del centro): contexto para la lectura con IA. */
  mailBody: text("mail_body").notNull().default(""),
  /** Fecha en que el centro envió el correo original (AAAA-MM-DD), si se pudo leer. */
  mailDate: text("mail_date").notNull().default(""),
}, table => [index("report_inbox_owner_idx").on(table.ownerId, table.id), index("report_inbox_owner_message_idx").on(table.ownerId, table.messageId)]);

/** Correos adicionales desde los que una cuenta puede reenviar informes a informes@speakdent.cl; cada uno se confirma con un código enviado a esa dirección. */
export const reportInboxSenders = sqliteTable("report_inbox_senders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull().default(""),
  codeExpiresAt: text("code_expires_at").notNull().default(""),
  attempts: integer("attempts").notNull().default(0),
  verifiedAt: text("verified_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, table => [uniqueIndex("report_inbox_senders_owner_email_idx").on(table.ownerId, table.email)]);

/** Trazabilidad de productos biomédicos (implantes, injertos, membranas…): foto de la etiqueta + datos confirmados por el profesional. */
export const biomedicalProducts = sqliteTable("biomedical_products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  /** Foto de la etiqueta (clinical_images, tipo «Producto biomédico»). */
  imageId: integer("image_id"),
  category: text("category").notNull(),
  brand: text("brand").notNull().default(""),
  reference: text("reference").notNull().default(""),
  lot: text("lot").notNull().default(""),
  serial: text("serial").notNull().default(""),
  expiry: text("expiry").notNull().default(""),
  manufacturer: text("manufacturer").notNull().default(""),
  /** Pieza FDI con punto («1.6») o vacío. */
  tooth: text("tooth").notNull().default(""),
  note: text("note").notNull().default(""),
  /** Fecha clínica de colocación (AAAA-MM-DD, America/Santiago). */
  placedOn: text("placed_on").notNull(),
  /** 1 si los datos se propusieron con IA desde la foto (el profesional los confirmó o corrigió); 2 si se registró solo desde la bandeja y falta revisarlo. */
  aiRead: integer("ai_read").notNull().default(0),
  createdBy: text("created_by").notNull(),
  createdByName: text("created_by_name").notNull().default(""),
  createdAt: text("created_at").notNull(),
  model: text("model").notNull().default(""),
  diameter: text("diameter").notNull().default(""),
  length: text("length").notNull().default(""),
  registration: text("registration").notNull().default(""),
  manufactured: text("manufactured").notNull().default(""),
  gtin: text("gtin").notNull().default(""),
  /** JSON [{label, value}] con el resto de lo impreso. */
  details: text("details").notNull().default("[]"),
  /** Contenido literal del código leído. */
  code: text("code").notNull().default(""),
  /** Pieza o material anotado en una fase de un implante (ficha de Implantología). null = no está en ninguna. */
  implantId: integer("implant_id"),
  /** Fase del implante donde se usó («cirugia», «conexion»…); vacío si no está en ninguna. */
  stage: text("stage").notNull().default(""),
  /** Qué es, con las palabras del profesional («Pilar», «Scan body», «Material»…). */
  kind: text("kind").notNull().default(""),
}, table => [index("biomedical_products_patient_idx").on(table.ownerId, table.patientId)]);

/** Ficha por implante (implantología). `images` es JSON: [{ imageId, view }] sobre clinical_images del mismo paciente. */
export const implants = sqliteTable("implants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  /** Pieza FDI permanente con punto («3.6»). */
  tooth: text("tooth").notNull(),
  phase: text("phase").notNull().default(""),
  brand: text("brand").notNull().default(""),
  system: text("system").notNull().default(""),
  /** Tipo de conexión confirmado por el profesional; vacío = sin registrar. */
  connection: text("connection").notNull().default(""),
  /** JSON [{phase, date}] en el orden en que se registró. */
  history: text("history").notNull().default("[]"),
  diameter: real("diameter"),
  length: real("length"),
  /** AAAA-MM-DD o vacío si aún no se instala o no se registró. */
  placedOn: text("placed_on").notNull().default(""),
  torque: integer("torque"),
  isq: integer("isq"),
  /** Etiqueta escaneada (biomedical_products, categoría implante). */
  productId: integer("product_id"),
  images: text("images").notNull().default("[]"),
  /** JSON {fase: nota} con lo que el profesional anotó en cada fase. */
  stageNotes: text("stage_notes").notNull().default("{}"),
  /** JSON de planificación prevista; separado de los datos reales del implante instalado. */
  treatmentPlan: text("treatment_plan").notNull().default("{}"),
  note: text("note").notNull().default(""),
  createdBy: text("created_by").notNull(),
  createdByName: text("created_by_name").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [index("implants_patient_idx").on(table.ownerId, table.patientId)]);

/** Mediciones periimplantarias repetibles; los hallazgos se conservan aunque se quite la ficha del implante. */
export const implantPeriImplantAssessments = sqliteTable("implant_periimplant_assessments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id, { onDelete: "cascade" }),
  implantId: integer("implant_id").references(() => implants.id, { onDelete: "set null" }),
  tooth: text("tooth").notNull(),
  examDate: text("exam_date").notNull().default(""),
  sites: text("sites").notNull().default("{}"),
  keratinizedWidth: real("keratinized_width"),
  plaque: integer("plaque"),
  note: text("note").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, table => [index("implant_periimplant_patient_date_idx").on(table.ownerId, table.patientId, table.examDate), index("implant_periimplant_implant_idx").on(table.ownerId, table.implantId)]);

export const driveBackups = sqliteTable("drive_backups", {
  patientId: integer("patient_id").primaryKey().references(() => patients.id),
  ownerId: text("owner_id").notNull(),
  documentId: text("document_id").notNull(),
  snapshotDigest: text("snapshot_digest").notNull(),
  verifiedAt: text("verified_at").notNull(),
}, table => [index("drive_backups_owner_idx").on(table.ownerId)]);

export const calendarEvents = sqliteTable("calendar_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  calendarId: text("calendar_id").notNull(),
  googleEventId: text("google_event_id").notNull(),
  title: text("title").notNull(),
  startAt: text("start_at").notNull(),
  endAt: text("end_at").notNull(),
  sourceTimeZone: text("source_time_zone").notNull().default("America/Santiago"),
  htmlLink: text("html_link"),
  status: text("status").notNull().default("confirmed"),
  allDay: integer("all_day", { mode: "boolean" }).notNull().default(false),
  patientId: integer("patient_id").references(() => patients.id),
  importedAt: text("imported_at").notNull(),
  sourceUpdatedAt: text("source_updated_at"),
}, table => [
  uniqueIndex("calendar_events_owner_source_unique").on(table.ownerId, table.calendarId, table.googleEventId),
  index("calendar_events_owner_start_idx").on(table.ownerId, table.startAt),
]);

/** Cuota de almacenamiento R2 por espacio (owner_id). Ver lib/space-quota.ts. */
export const spaceQuotas = sqliteTable("space_quotas", {
  ownerId: text("owner_id").primaryKey(),
  planName: text("plan_name").notNull().default("gratis"),
  quotaBytes: integer("quota_bytes").notNull().default(524288000),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Aggregates diarios técnicos del dictado guiado; no contiene audio ni texto clínico. */
export const dictationHealthDaily = sqliteTable("dictation_health_daily", {
  ownerId: text("owner_id").notNull(),
  day: text("day").notNull(),
  stage: text("stage").notNull(),
  event: text("event").notNull(),
  platform: text("platform").notNull(),
  errorCode: text("error_code").notNull().default("none"),
  durationBucket: text("duration_bucket").notNull().default("none"),
  count: integer("count").notNull().default(0),
}, table => [
  primaryKey({ name: "dictation_health_daily_pk", columns: [table.ownerId, table.day, table.stage, table.event, table.platform, table.errorCode, table.durationBucket] }),
  index("dictation_health_daily_day_idx").on(table.day),
]);

/** Caja de la clínica (lib/cash.ts). Una abierta por espacio; holder_id '' = caja de la clínica. */
export const cashSessions = sqliteTable("cash_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  holderId: text("holder_id").notNull().default(""),
  openedAt: text("opened_at").notNull(),
  openedById: text("opened_by_id").notNull(),
  openedByName: text("opened_by_name").notNull(),
  previousFund: integer("previous_fund"),
  openingAmount: integer("opening_amount").notNull(),
  openingNote: text("opening_note").notNull().default(""),
  closedAt: text("closed_at"),
  closedById: text("closed_by_id"),
  closedByName: text("closed_by_name"),
  expectedCash: integer("expected_cash"),
  countedCash: integer("counted_cash"),
  leftFund: integer("left_fund"),
  closeNote: text("close_note").notNull().default(""),
}, table => [
  uniqueIndex("cash_sessions_one_open").on(table.ownerId, table.holderId).where(sql`closed_at IS NULL`),
  index("cash_sessions_owner_opened_idx").on(table.ownerId, table.openedAt),
]);

export const cashMovements = sqliteTable("cash_movements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  sessionId: integer("session_id").notNull(),
  kind: text("kind").notNull(),
  amount: integer("amount").notNull(),
  reason: text("reason").notNull(),
  createdAt: text("created_at").notNull(),
  createdById: text("created_by_id").notNull(),
  createdByName: text("created_by_name").notNull(),
  requestId: text("request_id"),
  voidedAt: text("voided_at"),
  voidedByName: text("voided_by_name"),
}, table => [
  index("cash_movements_session_idx").on(table.ownerId, table.sessionId),
  uniqueIndex("cash_movements_request_unique").on(table.ownerId, table.requestId),
]);

/** Módulo CAD/CAM: escaneos 3D y resultados de diseño de un paciente. El archivo vive en R2 (`object_key`). */
export const cadcamFiles = sqliteTable("cadcam_files", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull().references(() => patients.id),
  /** escaneo | diseno */
  kind: text("kind").notNull(),
  objectKey: text("object_key").notNull(),
  name: text("name").notNull(),
  format: text("format").notNull(),
  size: integer("size").notNull(),
  takenOn: text("taken_on").notNull().default(""),
  arch: text("arch").notNull().default(""),
  source: text("source").notNull().default(""),
  job: text("job").notNull().default(""),
  software: text("software").notNull().default(""),
  teeth: text("teeth").notNull().default(""),
  status: text("status").notNull().default(""),
  note: text("note").notNull().default(""),
  addedAt: text("added_at").notNull(),
  /** app (en R2) | drive (en el Drive del profesional, creado por la app) | enlace (carpeta de Drive solo vinculada). */
  storage: text("storage").notNull().default("app"),
  /** Id del archivo o la carpeta en Drive (storage drive o enlace). */
  driveId: text("drive_id").notNull().default(""),
  isFolder: integer("is_folder").notNull().default(0),
}, table => [index("cadcam_files_patient_idx").on(table.ownerId, table.patientId, table.id)]);

/** Carpetas que la app creó en el Drive del profesional para el CAD/CAM: raíz, paciente y escaneos/diseños de cada paciente. */
export const cadcamDriveFolders = sqliteTable("cadcam_drive_folders", {
  ownerId: text("owner_id").notNull(),
  key: text("key").notNull(),
  folderId: text("folder_id").notNull(),
}, table => [primaryKey({ columns: [table.ownerId, table.key] })]);

/** Recordatorios personales del profesional (panel de Inicio, ventana amarilla con voz y Niza). Ver lib/reminders.ts. */
export const reminders = sqliteTable("reminders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull(),
  /** Quien lo anotó: cada profesional del espacio ve solo los suyos. */
  personId: text("person_id").notNull(),
  text: text("text").notNull(),
  patientId: integer("patient_id"),
  patientName: text("patient_name").notNull().default(""),
  eventDay: text("event_day").notNull(),
  remindTime: text("remind_time").notNull(),
  remindDays: integer("remind_days").notNull().default(0),
  /** 0 una vez; N > 0 cada N días; N < 0 cada -N horas. */
  repeatEvery: integer("repeat_every").notNull().default(0),
  /** El evento se repite: "" no, "semana", "mes" o "año" (cumpleaños, pagos). Migración 0070. */
  eventRepeat: text("event_repeat").notNull().default(""),
  /** Día del mes original (1-31) de un evento que se repite: 31 → 28 de febrero → 31 de marzo. Migración 0070. */
  eventAnchor: integer("event_anchor").notNull().default(0),
  nextAt: text("next_at"),
  doneAt: text("done_at"),
  lastShownAt: text("last_shown_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  removedAt: text("removed_at"),
}, table => [index("reminders_person_idx").on(table.ownerId, table.personId, table.removedAt)]);

export const tariffPreferences = sqliteTable("tariff_preferences", {
  ownerId: text("owner_id").notNull(),
  tariffKey: text("tariff_key").notNull(),
  favorite: integer("favorite").notNull().default(0),
  unit: text("unit"),
  updatedAt: text("updated_at").notNull(),
}, table => [primaryKey({ columns: [table.ownerId, table.tariffKey] })]);

export const budgetProtocols = sqliteTable("budget_protocols", {
  ownerId: text("owner_id").notNull(),
  id: text("id").notNull(),
  name: text("name").notNull(),
  rowsJson: text("rows_json").notNull(),
  updatedAt: text("updated_at").notNull(),
}, table => [primaryKey({ columns: [table.ownerId, table.id] })]);

export const visitUsageDaily=sqliteTable("visit_usage_daily",{
 day:text("day").notNull(),source:text("source").notNull(),task:text("task").notNull(),
 result:text("result").notNull(),seconds:integer("seconds").notNull(),previous:text("previous").notNull(),
 total:integer("total").notNull().default(1)
},t=>[primaryKey({columns:[t.day,t.source,t.task,t.result,t.seconds,t.previous]})]);

/** Immutable audit of payment corrections and reversals. */
export const paymentAdjustments = sqliteTable("payment_adjustments", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  patientId: integer("patient_id").notNull(),
  paymentId: integer("payment_id").notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  reason: text("reason").notNull(),
  before: text("before_json").notNull(),
  after: text("after_json").notNull(),
  createdAt: text("created_at").notNull(),
}, table => [index("payment_adjustments_patient_idx").on(table.ownerId, table.patientId, table.paymentId)]);

/** Vínculo privado entre bloqueos de agenda y eventos de Google Calendar. */
export const agendaBlockGoogleSync = sqliteTable("agenda_block_google_sync", {
  ownerId: text("owner_id").notNull(),
  blockId: integer("block_id").notNull(),
  googleSub: text("google_sub"),
  calendarId: text("calendar_id"),
  eventId: text("event_id"),
  localHash: text("local_hash"),
  googleEtag: text("google_etag"),
  googleExcludedDays: text("google_excluded_days").notNull().default("[]"),
  status: text("status").notNull().default("pendiente"),
  lastError: text("last_error"),
  checkedAt: text("checked_at"),
  leaseToken: text("lease_token"),
  leaseUntil: integer("lease_until"),
  revision: integer("revision").notNull().default(0),
}, table => [primaryKey({ columns: [table.ownerId, table.blockId] }), index("agenda_block_google_sync_work").on(table.status, table.checkedAt)]);

// Fondo y asignaciones personales de Niza. Los disparadores se crean en 0075_niza_allocations.sql.
export const nizaAllocationPool = sqliteTable("niza_allocation_pool", {
  id: integer("id").primaryKey(), enabled: integer("enabled").notNull().default(0),
  fundedSeconds: integer("funded_seconds").notNull().default(0), frozen: integer("frozen").notNull().default(0),
  revision: integer("revision").notNull().default(0), updatedAt: text("updated_at").notNull().default(""),
  updatedBy: text("updated_by").notNull().default(""),
});
export const nizaAllocations = sqliteTable("niza_allocations", {
  ownerId: text("owner_id").primaryKey(), grantedSeconds: integer("granted_seconds").notNull().default(0),
  spentSeconds: integer("spent_seconds").notNull().default(0), revision: integer("revision").notNull().default(0),
  updatedAt: text("updated_at").notNull().default(""), updatedBy: text("updated_by").notNull().default(""),
});
export const nizaAllocationSessions = sqliteTable("niza_allocation_sessions", {
  token: text("token").primaryKey(), ownerId: text("owner_id").notNull().references(() => nizaAllocations.ownerId),
  sessionId: text("session_id").unique(), reservedSeconds: integer("reserved_seconds").notNull(),
  startedMs: integer("started_ms").notNull(), state: text("state").notNull().default("held"),
  chargedSeconds: integer("charged_seconds").notNull().default(0), overrunSeconds: integer("overrun_seconds").notNull().default(0),
  reason: text("reason"), closedAt: text("closed_at"),
});

// Historial escrito privado de cada profesional dentro de su espacio.
export const nizaChatConversations = sqliteTable("niza_chat_conversations", {
  id: text("id").primaryKey(),
  spaceId: text("space_id").notNull(),
  userId: text("user_id").notNull(),
  title: text("title").notNull().default("Nueva conversación"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
}, t => [index("niza_chat_owner_updated_idx").on(t.spaceId, t.userId, t.updatedAt, t.id)]);
export const nizaChatTurns = sqliteTable("niza_chat_turns", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  conversationId: text("conversation_id").notNull().references(() => nizaChatConversations.id, { onDelete: "cascade" }),
  turnId: text("turn_id").notNull(),
  userText: text("user_text").notNull(),
  assistantText: text("assistant_text"),
  status: text("status").notNull().default("pending"),
  nextStep: integer("next_step").notNull().default(0),
  leaseToken: text("lease_token"),
  createdAt: text("created_at").notNull(),
  completedAt: text("completed_at"),
}, t => [uniqueIndex("niza_chat_turn_id_unique").on(t.conversationId, t.turnId), index("niza_chat_turns_page_idx").on(t.conversationId, t.seq)]);

// Audio de los mensajes hablados; el archivo está en R2 (0091).
export const nizaChatAudio = sqliteTable("niza_chat_audio", {
  conversationId: text("conversation_id").notNull().references(() => nizaChatConversations.id, { onDelete: "cascade" }),
  turnId: text("turn_id").notNull(), objectKey: text("object_key").notNull(), mime: text("mime").notNull(),
  bytes: integer("bytes").notNull(), durationMs: integer("duration_ms").notNull(), createdAt: text("created_at").notNull(),
}, t => [primaryKey({ columns: [t.conversationId, t.turnId] })]);

// Inventario de la clínica. Los movimientos actualizan la existencia mediante el disparador de 0077.
export const clinicInventoryItems = sqliteTable("clinic_inventory_items", {
  id: integer("id").primaryKey({ autoIncrement: true }), ownerId: text("owner_id").notNull(),
  requestId: text("request_id").notNull(), name: text("name").notNull(), detail: text("detail").notNull().default(""),
  category: text("category").notNull(), quantity: real("quantity").notNull(), unit: text("unit").notNull(),
  minimum: real("minimum").notNull(), location: text("location").notNull(), expiration: text("expiration").notNull().default(""),
  createdAt: text("created_at").notNull(),
}, t => [uniqueIndex("clinic_inventory_item_request_idx").on(t.ownerId, t.requestId), index("clinic_inventory_owner_idx").on(t.ownerId, t.id)]);
export const clinicInventoryMovements = sqliteTable("clinic_inventory_movements", {
  id: integer("id").primaryKey({ autoIncrement: true }), ownerId: text("owner_id").notNull(),
  requestId: text("request_id").notNull(), itemId: integer("item_id").notNull().references(() => clinicInventoryItems.id),
  type: text("type").notNull(), quantity: real("quantity").notNull(), location: text("location").notNull(), createdAt: text("created_at").notNull(),
}, t => [uniqueIndex("clinic_inventory_movement_request_idx").on(t.ownerId, t.requestId), index("clinic_inventory_movements_owner_idx").on(t.ownerId, t.id)]);

// Modelos de voz de Niza (0078): configuración única editable por el desarrollador y registro técnico sin datos clínicos.
export const nizaVoiceSettings = sqliteTable("niza_voice_settings", {
  id: integer("id").primaryKey(), config: text("config").notNull(),
  primaryBlockedUntil: integer("primary_blocked_until").notNull().default(0), blockedReason: text("blocked_reason"),
  updatedAt: text("updated_at").notNull(), updatedBy: text("updated_by"),
});
export const nizaVoiceEvents = sqliteTable("niza_voice_events", {
  id: integer("id").primaryKey({ autoIncrement: true }), atMs: integer("at_ms").notNull(), model: text("model").notNull(),
  kind: text("kind").notNull(), ok: integer("ok").notNull(), status: integer("status"), code: text("code"),
  latencyMs: integer("latency_ms"), detail: text("detail"),
}, t => [index("niza_voice_events_model_at_idx").on(t.model, t.atMs)]);


// Bitácora transaccional de pagos. Las altas, cambios y bajas se registran mediante triggers en D1.
export const financePaymentAudit = sqliteTable("finance_payment_audit", {
  id: integer("id").primaryKey({autoIncrement:true}),
  ownerId: text("owner_id").notNull(),
  paymentId: integer("payment_id").notNull(),
  patientId: integer("patient_id").notNull(),
  budgetId: integer("budget_id"),
  action: text("action").notNull(),
  beforeAmount: integer("before_amount"),
  afterAmount: integer("after_amount"),
  beforeMethod: text("before_method"),
  afterMethod: text("after_method"),
  beforeDay: text("before_day"),
  afterDay: text("after_day"),
  at: text("at").notNull(),
}, table => [index("finance_payment_audit_owner_at").on(table.ownerId, table.at, table.id)]);

/** Reajustes del arancel por porcentaje; `items` guarda [clave, precio anterior, precio nuevo] para deshacer. */
export const tariffAdjustments = sqliteTable("tariff_adjustments", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  percent: integer("percent").notNull(),
  rounding: integer("rounding").notNull(),
  changed: integer("changed").notNull(),
  items: text("items").notNull(),
  createdAt: text("created_at").notNull(),
  undoneAt: text("undone_at"),
}, table => [index("tariff_adjustments_owner").on(table.ownerId)]);

// Solo mediciones técnicas. No existe vínculo con cuentas, pacientes ni sesiones de autenticación.
export const nizaOperations = sqliteTable("niza_operations", {
  id: text("id").primaryKey(), flow: text("flow").notNull(),
  atMs: integer("at_ms").notNull(), day: text("day").notNull(), build: integer("build").notNull(),
  platform: text("platform").notNull(), browser: text("browser").notNull(), mode: text("mode").notNull(),
  tool: text("tool").notNull(), result: text("result").notNull(), signal: text("signal").notNull(),
  ms: integer("ms").notNull(), requested: integer("requested").notNull(), confirmed: integer("confirmed").notNull(),
  checked: integer("checked"), points: text("points").notNull(),
}, t => [index("niza_operations_at").on(t.atMs), index("niza_operations_flow").on(t.flow,t.atMs)]);

/** Indicadores de revisión por profesional y espacio. Nunca guarda el relato ni el contenido de la nota. */
export const nizaExpressionSignals = sqliteTable("niza_expression_signals", {
  evolutionId: integer("evolution_id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  authorId: text("author_id").notNull(),
  atMs: integer("at_ms").notNull(),
  revised: integer("revised").notNull(),
  edited: integer("edited").notNull(),
  sensitive: integer("sensitive").notNull(),
  guided: integer("guided").notNull(),
  hint: text("hint").notNull(),
}, t => [
  index("niza_expression_author").on(t.ownerId, t.authorId, t.atMs),
  index("niza_expression_time").on(t.atMs),
]);

export const nizaEngineHealth = sqliteTable("niza_engine_health", {
  id:integer("id").primaryKey({autoIncrement:true}), atMs:integer("at_ms").notNull(),
  build:integer("build").notNull(), platform:text("platform").notNull(), engine:text("engine").notNull(),
  bytes:integer("bytes").notNull(), ms:integer("ms").notNull(), toolCount:integer("tool_count").notNull(),
  split:integer("split").notNull(), recovered:integer("recovered").notNull(), result:text("result").notNull(),
}, t=>[index("niza_engine_health_at").on(t.atMs)]);

/** Reserva técnica de devolución, sin contenido ni claves clínicas. */
export const sidebandReturns=sqliteTable("niza_sideband_returns",{
  token:text("token").primaryKey(),expiresAt:integer("expires_at").notNull(),
}, t=>[index("niza_sideband_expiry").on(t.expiresAt)]);

/** Observación del Sideband activada en la cuenta de un desarrollador, hasta que la desactive. */
export const sidebandWatch=sqliteTable("niza_sideband_watch",{
  ownerId:text("owner_id").primaryKey(),updatedAt:integer("updated_at").notNull(),
});
