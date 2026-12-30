import { and, count, desc, eq, gt, inArray, ne, notLike, sum } from "drizzle-orm";
import { cleanStoredNoteBody } from "@/lib/rich-text";
import { isFdiTooth } from "@/lib/tooth-numbering";
import { ALL_TOOTH_STATUSES, EXFOLIATED_PERMANENT_ERROR, statusAllowedForTooth } from "@/lib/tooth-status";
import { readDentalChart } from "@/app/mcp-chart-read";
import { agendaAvailabilityTool, agendaConfirmationsTool, agendaReadTool, listAgenda, listAgendaConfirmations, searchAgendaAvailability } from "@/app/mcp-agenda";
import { agendaCancelTool, agendaMoveTool, cancelAgendaEvent, moveAgendaEvent } from "@/app/mcp-agenda-cancel";
import { agendaStatusTool, setAppointmentStatus } from "@/app/mcp-agenda-status";
import { dayLoad } from "@/lib/day-load";
import { fuzzyPatientMatches } from "@/lib/patient-fuzzy";
import { mobileNameMatches, mobilePatientQuestion, saysPatientName } from "@/lib/mobile-patient-choice";
import { evolutionReadTools, getEvolution, listPatientEvolutions } from "@/app/mcp-evolutions";
import { budgetTreatmentsTool, listBudgetTreatments } from "@/app/mcp-budget-treatments";
import { periodontalExamTool, savePeriodontalExam } from "@/app/mcp-periodontal";
import { persistMcpToothStatus } from "@/app/mcp-tooth-status";
import { persistMcpToothSurface } from "@/app/mcp-tooth-surface";
import { ClinicalImportError, runDriveRecordImport } from "@/app/clinical-import";
import { confirmExternalSnapshot, getDriveSnapshot, listDriveBackupQueue } from "@/app/drive-backup";
import { getDb } from "@/db";
import { syncInstalledImplants } from "@/app/sync-odontogram";
import { bestStoredNameMatches, hasMinimumPatientName, normalizePatientName, pendingPatientData, storedNameMatchScore } from "@/app/patient-identity";
import { calendarEvents, clinicalImages, evolutions, patients, payments } from "@/db/schema";
import { listBlocks, loadBoxAppointments, setBoxStatus, updateBoxAppointment, validateAppointmentBooking } from "@/app/agenda-box-db";
import { db as calendarDatabase } from "@/app/box-db";
import { ensureTwoWay } from "@/app/calendar-two-way";
import { appointmentGoogleSyncState, cancelLinkedAppointmentInGoogle, pushAppointmentToGoogle, queueAppointmentForGoogle, syncAppEventsFromGoogle } from "@/app/drive-oauth";
import { chileDateTime, isFutureChileAppointment } from "@/lib/appointment-booking";
import { agendaBlockWriteGuard, blocksOn, isAppointmentMinutes } from "@/lib/agenda-box";
import { cutLeaf, radiographLeaf } from "@/lib/image-tree";
import { isMedicalKind, MEDICAL_KINDS_SQL, MEDICAL_LABEL } from "@/lib/report-reading";
import { emailFromInput, spokenRut } from "@/lib/live-patient-intake";

export const runtime = "edge";
export const dynamic = "force-dynamic";

type JsonRecord = Record<string, unknown>;
type JsonRpcId = string | number | null;

const now = () => new Date().toISOString();
const string = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const cleanRut = (value: string) => value.toUpperCase().replace(/[^0-9K]/g, "");
// Pasaporte o documento extranjero (DNI, cédula, DPI): misma regla que lib/patient-document.ts, copiada aquí porque las pruebas cargan este archivo sin alias.
const cleanForeignDocument = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const asDocumentType = (value: unknown): "rut" | "pasaporte" | "extranjero" => (value === "pasaporte" ? "pasaporte" : value === "extranjero" ? "extranjero" : "rut");
const isValidDocument = (value: string, type: string) => type !== "rut" ? (() => { const clean = cleanForeignDocument(value); return clean.length >= 4 && clean.length <= 20 && /\d/.test(clean); })() : validRut(value);
const storedDocument = (value: string, type: string) => (type !== "rut" ? cleanForeignDocument(value) : cleanRut(value));
/** Marca en los datos adicionales si el documento es pasaporte (o extranjero) y su país; si falla, el tipo se sigue deduciendo del número. */
async function rememberDocumentKind(ownerId: string, patientId: number, kind: "" | "pasaporte" | "extranjero", country: string | undefined) {
  try { const { saveDocumentKind } = await import("@/app/patient-profile-db"); await saveDocumentKind(ownerId, patientId, kind, country); } catch { /* sin datos adicionales */ }
}
const stripDocumentWords = (value: string) => value.replace(/^\s*(?:(?:el|su)\s+)?(?:pasaporte|passport|documento(?:\s+extranjero)?|dni|cedula|cédula)(?:\s+(?:n(?:u|ú)mero|nro\.?|n°|es))?\s*[:#]?\s*/iu, "");
/** Un pasaporte tiene letras y números (o viene precedido de «pasaporte»); un nombre no tiene cifras. */
const passportLike = (query: string) => { const clean = cleanForeignDocument(stripDocumentWords(query)); return clean.length >= 4 && clean.length <= 20 && /\d/.test(clean) && (/[A-Z]/.test(clean) || /^\s*(?:pasaporte|passport|documento|dni|c[eé]dula)/iu.test(query)); };
const validPhone = (value: string) => !value || (/^[+\d()\s.-]{7,24}$/.test(value) && value.replace(/\D/g, "").length >= 8);
const validEmail = (value: string) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validRut = (value: string) => {
  const normalized = cleanRut(value), body = normalized.slice(0, -1), digit = normalized.slice(-1);
  if (!/^\d{1,9}$/.test(body) || !/^[0-9K]$/.test(digit)) return false;
  let sum = 0, multiplier = 2;
  for (let i = body.length - 1; i >= 0; i--) { sum += Number(body[i]) * multiplier; multiplier = multiplier === 7 ? 2 : multiplier + 1; }
  const result = 11 - sum % 11;
  return (result === 11 ? "0" : result === 10 ? "K" : String(result)) === digit;
};
const dateInChile = (value = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const dateIsFuture = (value: string) => value > dateInChile();
const driveIdPattern = /^[A-Za-z0-9_-]{10,200}$/;
async function verifyWriteIdentity(ownerId: string, patientId: number, storedName: string, args: JsonRecord, db: ReturnType<typeof getDb>) {
  const selectedNameScore = storedNameMatchScore(args.fullName, storedName);
  if (selectedNameScore === 0) return { identityMismatch: true, patientName: storedName, message: "El nombre dictado no coincide con los componentes registrados en esta ficha; no se escribió." };
  const rut = spokenRutText(string(args.identityRut, 120)).slice(0, 20);
  const birthDate = string(args.identityBirthDate, 10);
  if (rut && (!/^[0-9kK.\-]+$/.test(rut) || !validRut(rut))) return { identityMismatch: true, patientName: storedName, message: "El RUT adicional no valida; no se escribió." };
  if (birthDate && !validDate(birthDate)) return { identityMismatch: true, patientName: storedName, message: "La fecha de nacimiento adicional no es válida; no se escribió." };
  const ownerPatients = await db.select({ id: patients.id, name: patients.name, rut: patients.rut, birthDate: patients.birthDate }).from(patients).where(and(eq(patients.ownerId, ownerId))).limit(10000);
  const compatibleNames = ownerPatients.filter(candidate => storedNameMatchScore(args.fullName, candidate.name) > 0);
  const identifiedNames = compatibleNames.filter(candidate => (!rut || candidate.rut === cleanRut(rut)) && (!birthDate || candidate.birthDate === birthDate));
  if ((rut || birthDate) && !identifiedNames.length) return { identityMismatch: true, patientName: storedName, message: "El RUT o la fecha de nacimiento no identifica esta ficha; no se escribió." };
  const sameName = bestStoredNameMatches(string(args.fullName, 180), (rut || birthDate) ? identifiedNames : compatibleNames);
  if (!sameName.some(candidate => candidate.id === patientId)) return { identityMismatch: true, patientName: storedName, message: "La ficha seleccionada no es la que mejor coincide con el nombre dictado; no se escribió." };
  if (sameName.length > 1) {
    const resolved = sameName.filter(candidate => (!rut || candidate.rut === cleanRut(rut)) && (!birthDate || candidate.birthDate === birthDate));
    if ((!rut && !birthDate) || resolved.length !== 1 || resolved[0].id !== patientId) return { needsClarification: true, patientName: storedName, matches: sameName.map(candidate => ({ name: candidate.name, birthDate: candidate.birthDate, rut: candidate.rut || "" })), message: "Hay fichas homónimas. Indica RUT o fecha de nacimiento que distinga exactamente esta ficha; no se escribió." };
  } else if (sameName.length === 1 && sameName[0].id !== patientId) {
    return { identityMismatch: true, patientName: storedName, message: "La ficha seleccionada no corresponde al nombre indicado; no se escribió." };
  }
  return null;
}
const patientFields = { id: patients.id, name: patients.name, birthDate: patients.birthDate, rut: patients.rut, phone: patients.phone, email: patients.email, reason: patients.reason, status: patients.status, driveFolderId: patients.driveFolderId };

const blockReadAnnotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const blockWriteAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const blockRangeProps = { from: { type: "string", description: "Fecha inicial AAAA-MM-DD, Chile" }, to: { type: "string", description: "Fecha final AAAA-MM-DD, inclusive" }, offset: { type: "integer", minimum: 0 } };
const agendaBlockProps = {
  editBlockId: {type:"integer",description:"Solo al editar un bloqueo individual, ID de list_agenda_blocks. Conserva día y alcance."},
  editRevision: {type:"string",description:"Revisión exacta del bloqueo a editar, junto con editBlockId."},
  day: { type: "string", description: "Primer día AAAA-MM-DD, Chile" },
  start: { type: "string", description: "Hora inicial HH:MM. Día completo: 00:00" },
  end: { type: "string", description: "Hora final HH:MM. Día completo: 24:00" },
  scope: { type: "string", enum: ["all", "box", "professional"], description: "all solo para toda la clínica, box para un box concreto, professional para un profesional en todos sus boxes. No adivinar." },
  boxId: { type: "integer", description: "ID real del box cuando scope=box; consulta list_agenda_blocks para conocer los boxes" },
  professionalId: { type: "integer", description: "ID del profesional activo cuando scope=professional; usa list_agenda_blocks" },
  reason: { type: "string", description: "Opcional. Incluir solo si el profesional dio un motivo." },
  note: { type: "string" },
  repeat: { type: "string", enum: ["none", "daily", "weekly"], description: "daily para varios días consecutivos; weekly cada semana" },
  until: { type: "string", description: "Último día de la repetición AAAA-MM-DD" },
};
const blockRequired = ["day", "start", "end", "scope"];
const agendaBlockTools = [
  { name: "list_agenda_blocks", title: "Consultar bloqueos de agenda", description: "Lista bloqueos activos que ocurren en el rango y los boxes y profesionales del espacio. Cada bloqueo incluye su revisión y el alcance exacto. Sigue nextOffset. No modifica agenda.", inputSchema: { type: "object", properties: blockRangeProps, required: ["from", "to"], additionalProperties: false }, annotations: blockReadAnnotations },
  { name: "preview_agenda_block", title: "Revisar bloqueo y citas afectadas", description: "Antes de bloquear, valida fechas, horas y alcance. El motivo es opcional. Muestra cantidad de citas o eventos afectados sin cancelarlos y devuelve previewToken. Informa si Google solo se comprobó por copia importada. No escribe.", inputSchema: { type: "object", properties: agendaBlockProps, required: blockRequired, additionalProperties: false }, annotations: blockReadAnnotations },
  { name: "create_agenda_block", title: "Bloquear agenda", description: "Usa exactamente los datos normalizados de preview_agenda_block, su previewToken y boxName. Informa antes si hay citas afectadas y que ninguna se cancela ni se mueve. Pide autorización expresa; si cambió la agenda, vuelve a revisar y confirmar. No crea eventos Google.", inputSchema: { type: "object", properties: { ...agendaBlockProps, boxName: { type: "string" }, previewToken: { type: "string" }, confirmed: { type: "boolean" } }, required: [...blockRequired, "boxName", "previewToken", "confirmed"], additionalProperties: false }, annotations: blockWriteAnnotations },
  { name: "remove_agenda_block", title: "Desbloquear agenda", description: "Primero lista bloqueos. Selecciona el ID y revisión exactos; copia fecha, horas, motivo, nombre del box, repetición y término del bloqueo listado. Para una sola fecha recurrente usa removeScope=occurrence y occurrenceDay. Retirar toda la serie requiere removeScope=series y autorización expresa. No permite liberar solo parte de las horas de una ocurrencia. No cambia citas ni Google.", inputSchema: { type: "object", properties: { blockId: { type: "integer" }, revision: { type: "string" }, removeScope: { type: "string", enum: ["single", "series", "occurrence"] }, occurrenceDay: { type: "string", description: "Fecha exacta AAAA-MM-DD a liberar dentro de la serie, solo para occurrence" }, day: agendaBlockProps.day, start: agendaBlockProps.start, end: agendaBlockProps.end, reason: { type: "string", description: "Copia el motivo original listado, incluso si es Bloqueado." }, repeat: agendaBlockProps.repeat, until: agendaBlockProps.until, boxName: { type: "string" }, confirmed: { type: "boolean" } }, required: ["blockId", "revision", "removeScope", "day", "start", "end", "reason", "repeat", "boxName", "confirmed"], additionalProperties: false }, annotations: blockWriteAnnotations },
];

const tools = [
  agendaReadTool,
  agendaConfirmationsTool,
  agendaAvailabilityTool,
  ...agendaBlockTools,
  agendaCancelTool,
  agendaMoveTool,
  agendaStatusTool,
  ...evolutionReadTools,
  budgetTreatmentsTool,
  { name: "find_evolutions_by_date", title: "Buscar evoluciones por fecha de atención", description: "Busca por fecha clínica en Chile. Opcionalmente limita a la ficha identificada por nombre o RUT. Usa afterId para continuar.", inputSchema: { type:"object", properties:{clinicalDate:{type:"string"},patientId:{type:"integer"},afterId:{type:"integer"}}, required:["clinicalDate"], additionalProperties:false }, annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false} },
  {
    name: "find_patient",
    title: "Buscar paciente",
    description: "Busca una ficha de Gestión Dental por RUT o nombre. Prefiere el RUT cuando esté disponible. Para fichas antiguas con nombres incompletos, compara los componentes dictados y prioriza la ficha con más componentes coincidentes; si hay empate, pide fecha de nacimiento o RUT. Si no hay coincidencia aquí, busca también en Google Drive antes de decir que es un paciente nuevo.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "RUT completo o nombre del paciente" } }, required: ["query"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_patient_record",
    title: "Abrir ficha clínica",
    description: "Lee la ficha de un paciente ya identificado. Úsala solo después de confirmar una coincidencia por RUT o de aclarar cuál paciente es. Devuelve datos básicos y hasta 10 evoluciones recientes; para verlas todas usa list_patient_evolutions.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID entregado por find_patient" } }, required: ["patientId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_patient_payments",
    title: "Revisar pagos registrados",
    description: "Consulta de solo lectura los abonos ya registrados en una ficha identificada. Informa fecha, monto, medio, concepto y total recibido, con paginación. No crea cobros, no genera ni envía enlaces, no registra, edita ni anula pagos y no modifica cuotas o planes.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID de ficha devuelto por find_patient" }, limit: { type: "integer", description: "Máximo de registros (1–30; por defecto 20)" }, offset: { type: "integer", description: "Continuación desde nextOffset" } }, required: ["patientId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_dental_chart",
    title: "Leer odontograma y periodontograma",
    description: "Lee el odontograma y hasta diez exámenes periodontales de una ficha identificada, limitados al propietario autenticado. Úsala para comprobar cambios guardados.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID de la ficha identificada" } }, required: ["patientId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_patient_images",
    title: "Listar imágenes de la ficha",
    description: "Lista radiografías, tomografías e imágenes de una ficha con displayType, pieza, nombre e imageId. Para abrir una en SpeakDent usa open_patient_record con tab imagenes e imageId. Si hay más páginas, sigue nextOffset. No confundas fecha de guardado con fecha de recepción.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID de ficha devuelto por find_patient" }, kind: { type: "string", description: "Filtro opcional por tipo exacto" }, limit: { type: "integer", description: "Máximo de resultados (1–30; por defecto 20)" }, offset: { type: "integer", description: "Continuación desde nextOffset" } }, required: ["patientId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_patient_image",
    title: "Ver imagen de la ficha",
    description: "Devuelve como imagen visible un archivo que ya está asociado a la ficha. Llama primero a list_patient_images y usa el ID exacto. No devuelve una URL como sustituto de la imagen.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer" }, imageId: { type: "integer", description: "ID exacto devuelto por list_patient_images" }, preview: { type: "boolean", description: "Usar miniatura si existe; por defecto true. false solicita el original" } }, required: ["patientId", "imageId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_received_imaging",
    title: "Buscar imagenología recibida",
    description: "Busca archivos que están en «Imagenología recibida» y todavía no se han asociado a una ficha. Puede buscar por nombre del paciente extraído del documento, RUT, archivo, examen o centro; devuelve la fecha y hora real de recepción en SpeakDent, que no es la fecha del informe. Los datos extraídos son sugerencias y no confirman una asignación clínica. Sin query, lista los archivos recientes de la cuenta autenticada.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Nombre, RUT, nombre de archivo, examen o centro; opcional" }, limit: { type: "integer", description: "Máximo de resultados (1–30; por defecto 20)" }, offset: { type: "integer", minimum: 0, description: "Continuación desde nextOffset" } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_received_medical",
    title: "Buscar exámenes y pases recibidos",
    description: "Busca archivos pendientes en la sección «Exámenes y pases», incluidas las fotos de dispositivos médicos (docKind dispositivo). Busca por paciente sugerido, RUT, nombre de archivo, examen o centro y devuelve el imageId exacto para abrirlo en pantalla con open_received_file. Los datos extraídos son sugerencias; el archivo no queda asignado hasta que el profesional lo haga.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Paciente, RUT, archivo, examen o centro; opcional" }, limit: { type: "integer", description: "Resultados por página (1–30; por defecto 20)" }, offset: { type: "integer", minimum: 0, description: "Continuación desde nextOffset" } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_received_imaging_file",
    title: "Abrir archivo de imagenología recibida",
    description: "Abre un archivo de la bandeja encontrado con list_received_imaging. Devuelve la imagen como contenido visual o adjunta el PDF. Incluye la recepción real en SpeakDent. El archivo continúa pendiente de asociar a una ficha.",
    inputSchema: { type: "object", properties: { imageId: { type: "integer", description: "ID exacto devuelto por list_received_imaging" } }, required: ["imageId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  { ...periodontalExamTool, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  {
    name: "create_patient",
    title: "Crear ficha de paciente",
    description: "Crea una ficha en la base de Gestión Dental después de buscar primero en la app y Google Drive y solo tras la confirmación expresa del clínico. Al registrar pacientes nuevos, pide el nombre, los dos apellidos y la fecha de nacimiento; solo son obligatorios el nombre y un apellido: lo demás se advierte como pendiente y no bloquea. No inventes ni infieras nombres ni fechas. Si Drive ya tiene una carpeta de esa persona, vincúlala en vez de crear otra. Si el nombre ya existe y no hay RUT, aclara si es otra persona antes de usar confirmDifferentPatient=true.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "Nombre completo" }, birthDate: { type: "string", description: "Fecha de nacimiento AAAA-MM-DD" }, rut: { type: "string", description: "RUT chileno, número de pasaporte o de documento de identidad extranjero (DNI, cédula, DPI), si se conoce" }, documentType: { type: "string", enum: ["rut", "pasaporte", "extranjero"], description: "rut (por defecto) para RUN/RUT chileno; pasaporte para un pasaporte; extranjero para otro documento de otro país" }, documentCountry: { type: "string", description: "País que emitió el pasaporte o documento extranjero, si se conoce" }, phone: { type: "string", description: "Teléfono, si se conoce" }, email: { type: "string", description: "Correo electrónico, si se conoce" }, reason: { type: "string", description: "Motivo de consulta, si se conoce" }, driveFolderId: { type: "string", description: "ID de la carpeta de Google Drive, si existe" }, driveSearchChecked: { type: "boolean", description: "true solo después de buscar y resolver si existe una ficha coincidente en Google Drive" }, confirmed: { type: "boolean", description: "true solo después de que el clínico confirme guardar" }, confirmDifferentPatient: { type: "boolean", description: "true solo después de aclarar que es otra persona con el mismo nombre" } }, required: ["name", "driveSearchChecked", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "update_patient_contact",
    title: "Actualizar contacto del paciente",
    description: "Actualiza únicamente campos confirmados de contacto. Envía el nombre dictado con todos los componentes que el clínico conozca y el ID verificado; una ficha antigua puede tener menos nombres. El servidor prioriza la coincidencia de más componentes y solicita RUT o fecha de nacimiento si hay empate. Los campos omitidos se conservan. Guarda solo después de la orden expresa del clínico y relee la ficha para verificar el cambio.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID de la ficha encontrada" }, fullName: { type: "string", description: "Nombre registrado o nombre dictado con todos los componentes conocidos; la ficha puede tener menos componentes" }, identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si hace falta" }, identityRut: { type: "string", description: "RUT vigente para distinguir homónimos, si hace falta" }, rut: { type: "string", description: "RUN / RUT chileno o documento de identidad extranjero que se desea guardar; omitir para conservarlo" }, documentType: { type: "string", enum: ["rut", "pasaporte", "extranjero"], description: "rut (por defecto), pasaporte o extranjero (otro documento de otro país)" }, documentCountry: { type: "string", description: "País que emitió el pasaporte o documento extranjero, si se conoce" }, phone: { type: "string", description: "Teléfono confirmado; omitir para conservarlo" }, email: { type: "string", description: "Correo confirmado; omitir para conservarlo" }, confirmed: { type: "boolean", description: "true solo después de la orden expresa del clínico" } }, required: ["patientId", "fullName", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "append_clinical_evolution",
    title: "Agregar evolución clínica",
    description: "Agrega una evolución a una ficha existente. Pide al clínico los cuatro nombres cuando pueda proporcionarlos, muestra siempre el nombre tal como figura en la ficha y busca la mejor coincidencia por componentes, permitiendo que la ficha registrada tenga menos nombres. Si hay empate o la coincidencia es débil, pide RUT o fecha de nacimiento y no escribas mientras no se resuelva. La fecha clínica predeterminada es hoy en Chile; usa otra fecha solo si el clínico la indica. Guarda únicamente después de que el clínico confirme. Si la evolución ya se actualizó en Google Drive, incluye sourceDocumentId; si todavía no, informa que el respaldo queda pendiente y usa Drive para añadirla como nueva sección fechada del documento existente, sin reemplazar el historial. Después de que Drive confirme, usa link_drive_backup.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID de la ficha encontrada" }, fullName: { type: "string", description: "Nombre registrado o nombre dictado con todos los componentes conocidos; la ficha puede tener menos componentes" }, identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si hace falta" }, identityRut: { type: "string", description: "RUT para distinguir homónimos, si hace falta" }, clinicalDate: { type: "string", description: "Fecha de atención AAAA-MM-DD; omitir para hoy en Chile" }, title: { type: "string", description: "Título breve; opcional" }, body: { type: "string", description: "Evolución clínica redactada y revisada" }, sourceDocumentId: { type: "string", description: "ID del documento de Drive actualizado, si ya se hizo el respaldo" }, requestId: { type: "string", description: "Clave idempotente opcional para evitar duplicar la misma solicitud" }, confirmed: { type: "boolean", description: "true solo después de que el clínico confirme guardar" } }, required: ["patientId", "fullName", "body", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "evolve_patient_by_name",
    title: "Registrar evolución por nombre",
    description: "Cuando el clínico pide registrar una evolución, solicita los cuatro nombres cuando los conozca, pero permite que la ficha existente tenga un nombre incompleto. Selecciona la mejor coincidencia por componentes dictados, muestra el nombre registrado y usa fecha de nacimiento o RUT para resolver empates; nunca completes nombres por inferencia. La orden explícita del clínico autoriza el guardado; no pidas una segunda confirmación. No crees una ficha si no hay coincidencia. Conserva la nomenclatura dental y no infieras hallazgos. La fecha predeterminada es hoy en Chile. Devuelve la evolución releída; informa si el respaldo en Drive queda pendiente.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "Nombre completo del paciente" }, rut: { type: "string", description: "RUT completo para distinguir homónimos, si se conoce" }, birthDate: { type: "string", description: "Fecha de nacimiento AAAA-MM-DD para distinguir homónimos, si se conoce" }, clinicalDate: { type: "string", description: "Fecha de atención AAAA-MM-DD; omitir para hoy en Chile" }, title: { type: "string", description: "Título breve; opcional" }, body: { type: "string", description: "Evolución clínica sin datos inventados" }, requestId: { type: "string", description: "Clave idempotente opcional para reintentos de la misma solicitud" } }, required: ["name", "body"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "set_tooth_status",
    title: "Actualizar estado general de una pieza",
    description: "Actualiza el estado general de una pieza del odontograma de una ficha ya identificada. Envía todos los componentes del nombre que el clínico conozca junto con el ID; permite coincidencia con nombres registrados incompletos y solicita RUT o fecha de nacimiento ante empate. La interfaz muestra FDI con punto (1.2, 1.3, 2.1); el almacenamiento usa el entero compacto (1.2 se guarda como 12). En esta aplicación, una referencia dictada como 'pieza 12' sin etiqueta FDI usa numeración nacional chilena y corresponde a FDI 2.4; no la interpretes como FDI 1.2. Modifica solo la pieza indicada y conserva las superficies y demás datos del odontograma, salvo con «Sin erupcionar» o «Exfoliado», que quitan las caras, la corona, las lesiones y la causa de pérdida de esa pieza (el estado anterior queda en el historial). Usa esos dos estados para el recambio dentario («Exfoliado» solo en temporales): «Ausente» cuenta como pieza perdida en COP-D / ceo-d. Una lesión no se registra en una pieza ausente, sin erupcionar, exfoliada, con implante o con exodoncia indicada: se devuelve el motivo. Llama solo después de que el clínico haya confirmado explícitamente el registro.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID de la ficha clínica ya identificada" }, fullName: { type: "string", description: "Nombre registrado o nombre dictado con todos los componentes conocidos; la ficha puede tener menos componentes" }, identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si hace falta" }, identityRut: { type: "string", description: "RUT para distinguir homónimos, si hace falta" }, toothFDI: { type: "integer", description: "Código FDI compacto para almacenamiento (por ejemplo, entero 12 representa FDI 1.2); no es numeración nacional chilena" }, status: { type: "string", enum: [...ALL_TOOTH_STATUSES] }, remove: { type: "boolean", description: "true para QUITAR ese estado o lesión de la pieza (deshacer un hallazgo) en vez de ponerlo" }, crownMaterial: { type: "string", enum: ["Zirconio", "Disilicato", "Metal cerámica", "PMMA", "Resina", "Otro"], description: "Material de la corona, con status Corona, Implante o Implante con pilar" }, crownShade: { type: "string", description: "Color de la corona (p. ej. A2), si lo dijo" }, missingReason: { type: "string", enum: ["caries", "other", "unknown"], description: "Causa de la ausencia para COP-D, con status Ausente, Indicación de exodoncia, Implante o Implante con pilar" }, confirmed: { type: "boolean", description: "true solo tras confirmación expresa del clínico" } }, required: ["patientId", "fullName", "toothFDI", "status", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "set_tooth_surface",
    title: "Actualizar hallazgo por superficie dental",
    description: "Registra un hallazgo en una sola cara de una pieza identificada y relee el odontograma. La pieza usa FDI compacto; P representa palatina o lingual según la arcada y O representa oclusal o incisal según la pieza. La caries se registra por profundidad; no se infieren datos omitidos. Requiere autorización expresa del clínico.",
    inputSchema: { type: "object", properties: {
      patientId: { type: "integer", description: "ID de la ficha identificada" },
      fullName: { type: "string", description: "Nombre registrado o dictado completo" },
      identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si hace falta" },
      identityRut: { type: "string", description: "RUT para distinguir homónimos, si hace falta" },
      toothFDI: { type: "integer", description: "FDI compacto: por ejemplo, 36 corresponde a FDI 3.6" },
      surface: { type: "string", enum: ["V", "P", "M", "D", "O"] },
      finding: { type: "object", properties: {
        condition: { type: "string", enum: ["not_examined", "sound", "caries", "restored", "sealant", "other_restoration"] },
        depth: { type: ["string", "null"], enum: ["esmalte", "dentina_superficial", "dentina_profunda", "pulpar", null] },
        restorationStage: { type: "string", enum: ["provisional", "definitive"] },
        restorationMaterial: { type: "string", enum: ["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"] },
      }, required: ["condition"], additionalProperties: false },
      confirmed: { type: "boolean", description: "true solo tras autorización expresa del clínico" },
    }, required: ["patientId", "fullName", "toothFDI", "surface", "finding", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "link_drive_backup",
    title: "Vincular respaldo de Drive",
    description: "Registra en la ficha que Google Drive confirmó una carpeta o documento. Envía el nombre tal como está registrado o el nombre dictado con sus componentes conocidos; el servidor permite fichas incompletas y exige RUT o fecha de nacimiento si hay empate. Llama solo después de que una acción de Drive haya tenido éxito y el clínico haya autorizado el respaldo. No uses un ID supuesto.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer" }, fullName: { type: "string", description: "Nombre registrado o nombre dictado con todos los componentes conocidos; la ficha puede tener menos componentes" }, identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si hace falta" }, identityRut: { type: "string", description: "RUT para distinguir homónimos, si hace falta" }, evolutionId: { type: "integer", description: "ID devuelto al guardar la evolución, si corresponde" }, sourceDocumentId: { type: "string", description: "ID exacto del Google Doc confirmado" }, driveFolderId: { type: "string", description: "ID exacto de la carpeta del paciente, si corresponde" }, confirmed: { type: "boolean", description: "true solo tras autorización del clínico y confirmación de éxito de Drive" } }, required: ["patientId", "fullName", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_drive_backup_queue",
    title: "Listar respaldos pendientes",
    description: "Lista por páginas las fichas que cambiaron desde su último respaldo verificado en Drive. Usa nextAfterPatientId para recorrer todas las páginas. Los adjuntos de imágenes/PDF no están incluidos en el documento de respaldo.",
    inputSchema: { type: "object", properties: { afterPatientId: { type: "integer", description: "Cursor de la página anterior; omitir en la primera" } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_drive_backup_snapshot",
    title: "Leer copia para Drive",
    description: "Obtiene el texto exacto y el SHA-256 de la ficha identificada. Copia documentText íntegro a un documento de respaldo privado en la carpeta del paciente; no mezcles fichas ni sustituyas documentos clínicos preexistentes. La copia incluye metadatos, pero no los binarios de imágenes/PDF.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer" } }, required: ["patientId"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "confirm_drive_snapshot",
    title: "Confirmar copia en Drive",
    description: "Marca una ficha respaldada solo después de escribir y releer el documento privado en Drive y comprobar que su texto coincide íntegramente con documentText de get_drive_backup_snapshot. Verifica también la identidad/carpeta y usa el mismo digest; si la ficha cambió entretanto, la acción rechaza el acuse y hay que copiar la versión nueva. Nunca confirmes basándote solo en una carpeta o en la respuesta de escritura.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer" }, fullName: { type: "string", description: "Nombre registrado o nombre dictado con todos los componentes conocidos; la ficha puede tener menos componentes" }, identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si hace falta" }, identityRut: { type: "string", description: "RUT para distinguir homónimos, si hace falta" }, documentId: { type: "string", description: "ID real del documento comprobado" }, digest: { type: "string", description: "SHA-256 de la copia obtenida de la ficha" }, folderId: { type: "string", description: "ID de la carpeta comprobada, si corresponde" }, confirmed: { type: "boolean", description: "true solo tras comparar la lectura del documento con la copia exacta" } }, required: ["patientId", "fullName", "documentId", "digest", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "import_drive_records",
    title: "Importar fichas revisadas desde Drive",
    description: "Importa datos básicos de pacientes y evoluciones revisados en Google Drive. No importa odontogramas, periodontogramas, citas, presupuestos ni archivos de imágenes. Primero llama con confirmed=false para validar el lote y ver qué pacientes y evoluciones son nuevos o ya existen; no guarda nada en esa etapa. Después muestra el resumen al clínico y llama con confirmed=true solo si autorizó expresamente la importación. No inventes datos ni diagnósticos, conserva el texto clínico original, usa el ID real de cada carpeta y documento de Drive, y no unas pacientes por nombre. Si el resumen detecta otro registro con el mismo nombre, aclara si son personas distintas y marca confirmedDifferentPatient=true en esa ficha solo después de confirmarlo. El original de Drive no se modifica.",
    inputSchema: {
      type: "object",
      properties: {
        confirmed: { type: "boolean", description: "false para validar y mostrar la vista previa; true solo después de autorización expresa del clínico" },
        records: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Nombre tal como aparece en el documento" },
              birthDate: { type: "string", description: "Fecha AAAA-MM-DD o cadena vacía si no está consignada" },
              reason: { type: "string", description: "Motivo de consulta original; cadena vacía si no está consignado" },
              history: { type: "string", description: "Antecedentes originales; cadena vacía si no están consignados" },
              allergies: { type: "string", description: "Alergias originales; cadena vacía si no están consignadas" },
              driveFolderId: { type: "string", description: "ID exacto de la carpeta de Drive de este paciente" },
              confirmedDifferentPatient: { type: "boolean", description: "true solo si se aclaró que una coincidencia de nombre es otra persona" },
              notes: {
                type: "array",
                minItems: 1,
                maxItems: 30,
                items: {
                  type: "object",
                  properties: {
                    clinicalDate: { type: "string", description: "Fecha clínica AAAA-MM-DD; cadena vacía si no está consignada en el documento. No usar la fecha de importación como fecha de atención." },
                    title: { type: "string" },
                    body: { type: "string", description: "Texto clínico revisado, sin añadir inferencias" },
                    sourceDocumentId: { type: "string", description: "ID exacto del documento de Drive" },
                  },
                  required: ["clinicalDate", "title", "body", "sourceDocumentId"],
                  additionalProperties: false,
                },
              },
            },
            required: ["name", "birthDate", "reason", "history", "allergies", "driveFolderId", "notes"],
            additionalProperties: false,
          },
        },
      },
      required: ["confirmed", "records"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "import_google_calendar_events",
    title: "Importar eventos de Google Calendar",
    description: "Importa o actualiza eventos profesionales confirmados desde Google Calendar en la agenda privada. Requiere la confirmación del profesional. Usa calendarId e ID exactos de Google; conserva el enlace de origen. Repetir la importación actualiza eventos reprogramados sin duplicarlos. No crea fichas de pacientes.",
    inputSchema: { type: "object", properties: {
      calendarId: { type: "string", description: "ID del calendario de origen devuelto por Google Calendar" },
      confirmed: { type: "boolean", description: "true después de que el profesional haya pedido importar su agenda" },
      events: { type: "array", minItems: 1, maxItems: 250, items: { type: "object", properties: {
        eventId: { type: "string" }, title: { type: "string" }, startAt: { type: "string", description: "Fecha/hora ISO 8601 con zona u offset" }, endAt: { type: "string", description: "Fecha/hora ISO 8601 con zona u offset" },
        sourceTimeZone: { type: "string" }, htmlLink: { type: "string" }, status: { type: "string", enum: ["confirmed", "tentative", "cancelled"] }, allDay: { type: "boolean" }, updatedAt: { type: "string" }
      }, required: ["eventId", "title", "startAt", "endAt"], additionalProperties: false } }
    }, required: ["calendarId", "confirmed", "events"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_app_appointments",
    title: "Buscar citas internas",
    description: "Lista SOLO las citas nativas de SpeakDent de un día en hora de Chile, con ID, paciente, motivo, hora, duración y estado. Úsala para obtener el ID antes de mover o cancelar una cita. No ve los eventos de Google Calendar: para saber si una cita existe usa list_agenda.",
    inputSchema: { type: "object", properties: { day: { type: "string", description: "Fecha AAAA-MM-DD en Chile" }, patientId: { type: "integer", description: "Filtro opcional por ID de ficha" } }, required: ["day"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "move_app_appointment",
    title: "Mover cita interna",
    description: "Mueve una cita nativa de SpeakDent a una fecha y hora futuras (y, si lo dice, a otro box o profesional), tras identificar paciente y cita y recibir orden expresa del profesional. Un cruce o Google sin comprobar devuelve needsOverlapConfirmation con el aviso; con su sí repite con acceptOverlap=true. Relee la cita guardada. Devuelve el estado comprobado de sincronización con Google Calendar; si queda pendiente, se reintenta automáticamente.",
    inputSchema: { type: "object", properties: { appointmentId: { type: "integer" }, patientId: { type: "integer" }, fullName: { type: "string" }, identityRut: { type: "string" }, identityBirthDate: { type: "string" }, day: { type: "string", description: "Nueva fecha AAAA-MM-DD" }, time: { type: "string", description: "Nueva hora HH:MM" }, minutes: { type: "integer", description: "Duración opcional, 10 a 240 minutos en pasos de 5" }, box: { type: "string", description: "Nuevo box dicho, opcional" }, professional: { type: "string", description: "Nuevo profesional dicho, opcional" }, acceptOverlap: { type: "boolean", description: "true solo tras avisar el cruce y oír su sí" }, confirmed: { type: "boolean", description: "true solo tras orden expresa del profesional" } }, required: ["appointmentId", "patientId", "fullName", "day", "time", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "cancel_app_appointment",
    title: "Cancelar cita interna",
    description: "Cancela una cita nativa de SpeakDent tras verificar ID, paciente y orden expresa. Conserva el historial y elimina su evento enlazado de Google Calendar; si Google falla, informa el estado pendiente y reintenta automáticamente. Solo citas con ficha; para eventos de Google o citas de pacientes aún sin ficha usa cancel_agenda_event.",
    inputSchema: { type: "object", properties: { appointmentId: { type: "integer" }, patientId: { type: "integer" }, fullName: { type: "string" }, identityRut: { type: "string" }, identityBirthDate: { type: "string" }, confirmed: { type: "boolean", description: "true solo tras orden expresa del profesional" } }, required: ["appointmentId", "patientId", "fullName", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_appointment_availability",
    title: "Consultar disponibilidad de agenda",
    description: "Consulta las citas y bloqueos de una fecha en la agenda de SpeakDent (hora de Chile). Si se indica una hora y duración, comprueba además el tramo solicitado. La disponibilidad corresponde a la agenda registrada y sus eventos de Google ya sincronizados; confirma el horario antes de crear la cita.",
    inputSchema: { type: "object", properties: { day: { type: "string", description: "Fecha AAAA-MM-DD en Chile" }, time: { type: "string", description: "Hora HH:MM, opcional" }, minutes: { type: "integer", description: "Duración en minutos, opcional (por defecto 30)" } }, required: ["day"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "create_appointment",
    title: "Crear cita en SpeakDent",
    description: "Agenda una cita en SpeakDent en hora de Chile, como la Agenda: a un paciente con ficha (patientId de find_patient; ante homónimos aclara RUT o fecha de nacimiento) o a un paciente nuevo sin ficha (newPatient=true con su nombre y, si lo dijo, phone: crea una ficha mínima). Box y profesional opcionales, por su nombre dicho. Un cruce con otra cita o bloqueo, o Google sin comprobar, no es un veto: devuelve needsOverlapConfirmation con el aviso; con el sí del profesional repite con acceptOverlap=true (sobrecupo). Solo se rechaza si el mismo paciente ya tiene otra cita cruzada. La orden expresa del profesional autoriza crearla. Devuelve el ID de la cita releída y el estado real de sincronización con Google Calendar.",
    inputSchema: { type: "object", properties: { patientId: { type: "integer", description: "ID confirmado por find_patient; omítelo con newPatient=true" }, newPatient: { type: "boolean", description: "true si el paciente aún no tiene ficha: se crea una ficha mínima con fullName y phone" }, phone: { type: "string", description: "Teléfono del paciente nuevo, si lo dijo" }, differentPerson: { type: "boolean", description: "true solo si el profesional aclaró que es otra persona con el mismo nombre que una ficha existente" }, fullName: { type: "string", description: "Nombre registrado o dictado del paciente" }, identityRut: { type: "string", description: "RUT para distinguir homónimos, si corresponde" }, identityBirthDate: { type: "string", description: "Fecha de nacimiento AAAA-MM-DD para distinguir homónimos" }, day: { type: "string", description: "Fecha AAAA-MM-DD en Chile" }, time: { type: "string", description: "Hora HH:MM en Chile" }, minutes: { type: "integer", description: "Duración de 10 a 240 minutos, en pasos de 5 (módulo estándar 10)" }, reason: { type: "string", description: "Motivo de la cita" }, box: { type: "string", description: "Box dicho por el profesional («box 2»), opcional" }, rememberBox: { type: "boolean", description: "true si el profesional dice que ese box es su predeterminado o el de siempre («el predeterminado es el 1»): queda guardado para sus próximas citas" }, professional: { type: "string", description: "Profesional dicho («doctora Pérez»), opcional" }, acceptOverlap: { type: "boolean", description: "true solo después de avisar el cruce (needsOverlapConfirmation) y oír su sí: queda como sobrecupo" }, confirmed: { type: "boolean", description: "true solo tras la orden expresa del profesional" } }, required: ["fullName", "day", "time", "minutes", "reason", "confirmed"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },];

function rpcResponse(id: JsonRpcId, result: unknown) {
  return Response.json({ jsonrpc: "2.0", id, result }, { headers: { "Cache-Control": "no-store" } });
}

function rpcError(id: JsonRpcId, code: number, message: string) {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } }, { headers: { "Cache-Control": "no-store" } });
}

function toolResult(value: unknown, isError = false) {
  if (value && typeof value === "object" && "mcpContent" in value) {
    const result = value as { mcpContent: Array<Record<string, unknown>>; structuredContent?: unknown };
    return { content: result.mcpContent, ...(result.structuredContent ? { structuredContent: result.structuredContent } : {}), ...(isError ? { isError: true } : {}) };
  }
  const content = [{ type: "text", text: JSON.stringify(value) }];
  return { content, structuredContent: value, ...(isError ? { isError: true } : {}) };
}

const safeArgs = (value: unknown): JsonRecord | null => value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : null;

/** RUT dictado por voz → 12.345.678-5 cuando calza; cualquier otro texto queda igual. */
function spokenRutText(value: string): string {
  if (!value.trim()) return value;
  const rut = spokenRut(value);
  return rut?.status === "ok" ? rut.rut : value;
}
const documentArg = (value: unknown, type: unknown) => {
  const raw = typeof value === "string" ? value.trim().slice(0, 120) : "";
  return type === "extranjero" || type === "pasaporte" ? raw : spokenRutText(raw);
};

async function findPatient(ownerId: string, queryInput: unknown, mobileClinical = false) {
  // La fecha solo filtra la búsqueda explícita de Manos libres. Nunca se toma de la pantalla.
  const birth = mobileClinical && typeof queryInput === "string" ? /\s*\|\s*(\d{4}-\d{2}-\d{2})\s*$/.exec(queryInput) : null;
  if (birth && typeof queryInput === "string") queryInput = queryInput.slice(0,birth.index);
  // Un RUT dictado («8.111.466 raya 8», en palabras, «… guion ka») se busca ya convertido.
  const query = spokenRutText(string(queryInput, 120));
  const rawQuery = string(queryInput, 120);
  const parsedRut = spokenRut(rawQuery);
  const explicitRut = /\b(?:r\.?\s*u\.?\s*[tn]\.?|root)\b/iu.test(rawQuery);
  if ((explicitRut || parsedRut.status !== "unclear" || /^[0-9kK. ,;\-]+$/.test(rawQuery)) && parsedRut.status !== "ok") return { foundInApp: false, invalidQuery: "RUT", needsMoreSpecificQuery: true, message: "Indica el RUT completo, con guion y dígito verificador. No se realizó una búsqueda por nombre ni se corrigieron cifras." };
  if (query.length < 3) return { foundInApp: false, needsMoreSpecificQuery: true, message: "Indica el RUT o al menos tres caracteres del nombre." };
  const db = getDb();
  const rutLike = /[0-9]/.test(query) && /^[0-9kK.\-\s]+$/.test(query);
  let matches;
  let patientCount: number | undefined;
  let didYouMean: { id: number; name: string }[] = [];
  if (rutLike) {
    const rut = cleanRut(query);
    if (rut.length < 7) return { foundInApp: false, needsMoreSpecificQuery: true, message: "Indica el RUT completo para buscar con precisión." };
    if (!validRut(rut)) return { foundInApp: false, invalidQuery: "RUT", message: "El RUT no valida. Confírmalo antes de buscar en Drive o crear una ficha." };
    matches = await db.select(patientFields).from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.rut, rut))).limit(10);
  } else if (passportLike(query)) {
    // Pasaporte o documento extranjero («pasaporte AB123456»): se busca exacto, limpio de espacios y guiones.
    matches = await db.select(patientFields).from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.rut, cleanForeignDocument(stripDocumentWords(query))))).limit(10);
  } else {
    const term = query.replace(/[%_\\]/g, " ").replace(/\s+/g, " ").trim();
    if (term.length < 3) return { foundInApp: false, needsMoreSpecificQuery: true, message: "Indica un nombre más completo." };
    const namedPatients = await db.select(patientFields).from(patients).where(birth
      ? and(eq(patients.ownerId, ownerId),eq(patients.birthDate,birth[1])) : eq(patients.ownerId, ownerId)).limit(10000);
    const normalizedTerm = normalizePatientName(term);
    const bestMatches = bestStoredNameMatches(term, namedPatients);
    matches = (bestMatches.length ? bestMatches : namedPatients.filter(patient => normalizePatientName(patient.name).includes(normalizedTerm))).slice(0, 10);
    if (mobileClinical) matches = mobileNameMatches(term, namedPatients, matches).slice(0, 10);
    patientCount = namedPatients.length;
    if (!matches.length) {
      // Un solo nombre o apellido, nombres del medio omitidos, tildes o mal oído: búsqueda tolerante.
      const fuzzy = fuzzyPatientMatches(term, namedPatients);
      matches = fuzzy.matches;
      didYouMean = fuzzy.partial.map(patient => ({ id: patient.id, name: patient.name }));
    }
  }
  if (!matches.length) return { foundInApp: false, matchCount: 0, matches: [], patientsSearched: patientCount, didYouMean, nextStep: didYouMean.length ? "No hay una coincidencia exacta, pero hay nombres parecidos en didYouMean: pregunta cuál es antes de decir que no existe. También prueba solo con el apellido o con el RUT." : "Prueba con solo el apellido o con el RUT. Si tampoco aparece, busca el nombre o RUT en Google Drive antes de crear una ficha nueva." };
  const single = matches.length === 1 ? matches[0] : undefined;
  // Con el nombre basta si hay una sola ficha que lo lleva; la pregunta de guardado dice el nombre registrado.
  const mobileIdentified = !mobileClinical || !single ? undefined :
    rutLike && !birth ? "rut" :
    birth && (saysPatientName(query, single.name) || storedNameMatchScore(query, single.name)) ? "birth" :
    !birth && (passportLike(query) || saysPatientName(query, single.name)) ? "name" : undefined;
  if (mobileClinical && !mobileIdentified) return {
    foundInApp: true, matchCount: matches.length, needsClarification: true,
    matches: matches.map(({ name }) => ({ name })), ...mobilePatientQuestion(matches),
  };
  const ids = matches.map(patient => patient.id);
  const history = await db.select({ patientId: evolutions.patientId, clinicalDate: evolutions.clinicalDate }).from(evolutions).where(and(eq(evolutions.ownerId, ownerId), inArray(evolutions.patientId, ids), ne(evolutions.status, "anulada"))).orderBy(desc(evolutions.clinicalDate));
  const historyByPatient = new Map<number, { count: number; latestDate: string | null }>();
  for (const entry of history) {
    const current = historyByPatient.get(entry.patientId) ?? { count: 0, latestDate: null };
    current.count++;
    current.latestDate ??= entry.clinicalDate;
    historyByPatient.set(entry.patientId, current);
  }
  return {
    foundInApp: true,
    patientsSearched: patientCount,
    ...(mobileIdentified ? {mobileIdentified} : {}),
    matchCount: matches.length,
    needsClarification: matches.length > 1,
    matches: matches.map(patient => ({ ...patient, rut: patient.rut || "", evolutionCount: historyByPatient.get(patient.id)?.count ?? 0, latestEvolutionDate: historyByPatient.get(patient.id)?.latestDate ?? null })),
  };
}


async function listPatientImages(ownerId: string, args: JsonRecord) {
  const patientId = Number(args.patientId);
  const limit = args.limit === undefined ? 20 : Number(args.limit);
  const offset = args.offset === undefined ? 0 : Number(args.offset);
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { found: false, error: "Ficha inválida." };
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 30) return { found: false, error: "El límite debe estar entre 1 y 30." };
  if (!Number.isSafeInteger(offset) || offset < 0) return { found: false, error: "La página de imágenes es inválida." };
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { found: false, error: "No encontré esa ficha." };
  const kind = string(args.kind, 80);
  const where = kind
    ? and(eq(clinicalImages.patientId, patientId), eq(clinicalImages.ownerId, ownerId), notLike(clinicalImages.kind, "Comprobante de pago%"), eq(clinicalImages.kind, kind))
    : and(eq(clinicalImages.patientId, patientId), eq(clinicalImages.ownerId, ownerId), notLike(clinicalImages.kind, "Comprobante de pago%"));
  const rows = await db.select({ id: clinicalImages.id, name: clinicalImages.name, kind: clinicalImages.kind, tooth: clinicalImages.tooth, note: clinicalImages.note, size: clinicalImages.size, contentType: clinicalImages.contentType, addedAt: clinicalImages.addedAt })
    .from(clinicalImages).where(where).orderBy(desc(clinicalImages.addedAt), desc(clinicalImages.id)).limit(limit + 1).offset(offset);
  const page = rows.slice(0, limit);
  return { found: true, patientId, patient: patient.name, count: page.length, nextOffset: rows.length > limit ? offset + limit : null, images: page.map(image => ({ ...image, displayType: image.kind === "Radiografía" ? `Radiografía ${radiographLeaf(`${image.note} ${image.name}`)}` : image.kind === "Captura CBCT" ? `Tomografía ${cutLeaf(image.note)}` : image.kind, addedAt: new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(image.addedAt)), toothFDI: image.tooth ? `${String(image.tooth).slice(0, 1)}.${String(image.tooth).slice(1)}` : null, canViewInline: image.contentType.startsWith("image/"), imageId: image.id })) };
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  return btoa(binary);
}

function chileReceivedAt(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }).format(date);
}

function normalizeInboxSearch(value: unknown) {
  return (typeof value==="string"?value:"").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-CL").replace(/[^a-z0-9]+/g, " ").trim();
}

async function listReceivedImaging(ownerId: string, args: JsonRecord, medical = false) {
  const query = normalizeInboxSearch(string(args.query,180));
  const limit = args.limit === undefined ? 20 : Number(args.limit);
  const offset = args.offset === undefined ? 0 : Number(args.offset);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 30) return { found: false, error: "El límite debe estar entre 1 y 30." };
  if (!Number.isSafeInteger(offset) || offset < 0) return { found: false, error: "La página es inválida." };
  const { env } = await import("cloudflare:workers");
  if (!env.DB) return { found: false, error: "La bandeja no está disponible." };
  const cutoff = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const category = medical ? `doc_kind IN ${MEDICAL_KINDS_SQL}` : `doc_kind NOT IN ${MEDICAL_KINDS_SQL}`;
  const rows = await env.DB.prepare(`SELECT id, name, content_type, size, subject, received_at, read_status, doc_kind, patient_name, center, radiologist, report_date, exam_date, exam, patient_rut, summary FROM report_inbox WHERE owner_id = ? AND received_at >= ? AND ${category} ORDER BY received_at DESC, id DESC LIMIT ? OFFSET ?`)
    .bind(ownerId, cutoff, limit, offset).all<{ id: number; name: string; content_type: string; size: number; subject: string; received_at: string; read_status: string; doc_kind: string; patient_name: string; center: string; radiologist: string; report_date: string; exam_date: string; exam: string; patient_rut: string; summary: string }>();
  const terms = query.split(/\s+/).filter(Boolean);
  const matched = rows.results.filter(row => {
    const haystack = normalizeInboxSearch([row.patient_name, row.patient_rut, row.name, row.subject, row.exam, row.center, row.radiologist, row.summary].join(" "));
    return !terms.length || terms.every(term => haystack.includes(term));
  });
  const page = matched;
  return {
    found: true,
    query: string(args.query, 180) || null,
    count: page.length,
    scannedCount: rows.results.length,
    // Offseta los archivos revisados, no solo los que coincidieron: así una búsqueda
    // puede recorrer páginas donde algunos documentos no cumplen todos los términos.
    nextOffset: rows.results.length === limit ? offset + rows.results.length : null,
    items: page.map(row => ({
      imageId: row.id, name: row.name, contentType: row.content_type, size: row.size, subject: row.subject,
      receivedAt: row.received_at, receivedOn: chileReceivedAt(row.received_at), readStatus: row.read_status,
      docKind: row.doc_kind, displayType: isMedicalKind(row.doc_kind) ? MEDICAL_LABEL[row.doc_kind] : row.doc_kind === "tomografia" ? "Tomografía" : row.doc_kind === "radiografia" ? "Radiografía" : "Informe", patientName: row.patient_name || "", patientRut: row.patient_rut || "",
      center: row.center || "", radiologist: row.radiologist || "", reportDate: row.report_date || "",
      examDate: row.exam_date || "", exam: row.exam || "", summary: row.summary || "",
      assignedToPatient: false, note: "Archivo pendiente de asociar a una ficha; los datos extraídos son sugerencias."
    }))
  };
}

async function getPatientImage(ownerId: string, args: JsonRecord) {
  const patientId = Number(args.patientId), imageId = Number(args.imageId);
  if (!Number.isSafeInteger(patientId) || patientId <= 0 || !Number.isSafeInteger(imageId) || imageId <= 0) return { found: false, error: "Ficha o imagen inválida." };
  const { env } = await import("cloudflare:workers");
  const { thumbKey } = await import("@/lib/image-keys");
  if (!env.BUCKET) return { found: false, error: "El almacenamiento de imágenes no está disponible." };
  const db = getDb();
  const [image] = await db.select().from(clinicalImages).where(and(eq(clinicalImages.id, imageId), eq(clinicalImages.patientId, patientId), eq(clinicalImages.ownerId, ownerId))).limit(1);
  if (!image || image.kind.startsWith("Comprobante de pago")) return { found: false, error: "La imagen no está asociada a esa ficha o no tienes acceso." };
  const usePreview = args.preview !== false && image.contentType.startsWith("image/");
  const previewObject = usePreview ? await env.BUCKET.get(thumbKey(image.objectKey)) : null;
  const object = previewObject ?? await env.BUCKET.get(image.objectKey);
  if (!object) return { found: false, error: "El archivo no está disponible en el almacenamiento." };
  if (object.size > 8 * 1024 * 1024) return { found: false, tooLarge: true, imageId, size: object.size, message: "El archivo supera el límite de visualización directa por MCP. Usa la ficha de SpeakDent para abrir el original." };
  const data = bytesToBase64(new Uint8Array(await object.arrayBuffer()));
  const mimeType = previewObject ? "image/jpeg" : image.contentType;
  const metadata = { imageId, patientId, name: image.name, kind: image.kind, note: image.note, toothFDI: image.tooth ? `${String(image.tooth).slice(0, 1)}.${String(image.tooth).slice(1)}` : null, addedAt: image.addedAt, contentType: mimeType, size: object.size };
  const attachment = mimeType.startsWith("image/")
    ? { type: "image", data, mimeType }
    : { type: "resource", resource: { uri: `speakdent://patient/${patientId}/image/${imageId}`, mimeType, blob: data, _meta: { name: image.name } } };
  return { mcpContent: [{ type: "text", text: JSON.stringify(metadata) }, attachment], structuredContent: metadata };
}

async function getReceivedImagingFile(ownerId: string, args: JsonRecord) {
  const imageId = Number(args.imageId);
  if (!Number.isSafeInteger(imageId) || imageId <= 0) return { found: false, error: "Archivo inválido." };
  const { env } = await import("cloudflare:workers");
  if (!env.DB || !env.BUCKET) return { found: false, error: "La bandeja no está disponible." };
  const row = await env.DB.prepare(`SELECT id, name, content_type, size, subject, object_key, received_at, read_status, doc_kind, patient_name, patient_rut FROM report_inbox WHERE id = ? AND owner_id = ? AND doc_kind NOT IN ${MEDICAL_KINDS_SQL}`)
    .bind(imageId, ownerId).first<{ id: number; name: string; content_type: string; size: number; subject: string; object_key: string; received_at: string; read_status: string; doc_kind: string; patient_name: string; patient_rut: string }>();
  if (!row) return { found: false, error: "El archivo no está en la bandeja de imagenología de tu cuenta." };
  const object = await env.BUCKET.get(row.object_key);
  if (!object) return { found: false, error: "El archivo ya no está disponible." };
  if (object.size > 8 * 1024 * 1024) return { found: false, tooLarge: true, imageId, size: object.size, message: "El archivo supera el límite de visualización directa por MCP. Ábrelo desde «Imagenología recibida» en SpeakDent." };
  const data = bytesToBase64(new Uint8Array(await object.arrayBuffer()));
  const metadata = { imageId, name: row.name, contentType: row.content_type, size: object.size, receivedAt: row.received_at, receivedOn: chileReceivedAt(row.received_at), docKind: row.doc_kind, patientName: row.patient_name || "", patientRut: row.patient_rut || "", assignedToPatient: false };
  const attachment = row.content_type.startsWith("image/")
    ? { type: "image", data, mimeType: row.content_type }
    : { type: "resource", resource: { uri: `speakdent://inbox/${imageId}`, mimeType: row.content_type, blob: data, _meta: { name: row.name } } };
  return { mcpContent: [{ type: "text", text: JSON.stringify(metadata) }, attachment], structuredContent: metadata };
}

async function getPatientRecord(ownerId: string, patientIdInput: unknown) {
  const patientId = Number(patientIdInput);
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { found: false, error: "El ID de paciente no es válido." };
  const db = getDb();
  const [patient] = await db.select(patientFields).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { found: false, error: "No encontré esa ficha en Gestión Dental." };
  const history = await db.select({ id: evolutions.id, clinicalDate: evolutions.clinicalDate, recordedAt: evolutions.recordedAt, title: evolutions.title, body: evolutions.body, sourceDocumentId: evolutions.sourceDocumentId, backupStatus: evolutions.backupStatus }).from(evolutions).where(and(eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId), ne(evolutions.status, "anulada"))).orderBy(desc(evolutions.clinicalDate), desc(evolutions.recordedAt)).limit(10);
  return { found: true, patient: { ...patient, rut: patient.rut || "" }, evolutions: history.map(row => ({ ...row, body: cleanStoredNoteBody(row.body) })) };
}

async function listPatientPayments(ownerId: string, input: JsonRecord) {
  const patientId = input.patientId;
  const limit = input.limit === undefined ? 20 : input.limit;
  const offset = input.offset === undefined ? 0 : input.offset;
  if (typeof patientId !== "number" || !Number.isSafeInteger(patientId) || patientId <= 0) return { found: false, error: "El ID de paciente no es válido." };
  if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > 30) return { found: false, error: "El límite debe estar entre 1 y 30." };
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) return { found: false, error: "La página solicitada no es válida." };

  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { found: false, error: "No encontré esa ficha en Gestión Dental." };

  const scope = and(eq(payments.ownerId, ownerId), eq(payments.patientId, patientId));
  const [summary] = await db.select({ paymentCount: count(), receivedTotal: sum(payments.amount) })
    .from(payments).where(scope);
  const rows = await db.select({
    id: payments.id,
    paidOn: payments.paidOn,
    amount: payments.amount,
    method: payments.method,
    concept: payments.concept,
  }).from(payments).where(scope)
    .orderBy(desc(payments.paidOn), desc(payments.id)).limit(limit + 1).offset(offset);

  return {
    found: true,
    readOnly: true,
    patient,
    paymentCount: Number(summary?.paymentCount ?? 0),
    receivedTotal: Number(summary?.receivedTotal ?? 0),
    payments: rows.slice(0, limit),
    nextOffset: rows.length > limit ? offset + limit : null,
  };
}

async function createPatient(ownerId: string, args: JsonRecord) {
  if (args.confirmed !== true) return { created: false, needsConfirmation: true, message: "Confirma verbalmente con el clínico antes de crear la ficha." };
  if (args.driveSearchChecked !== true) return { created: false, needsDriveCheck: true, message: "Busca primero el nombre o RUT en Google Drive y confirma si hay una ficha existente para vincularla." };
  const name = string(args.name, 180), birthDate = string(args.birthDate, 10), rutRaw = documentArg(args.rut, args.documentType), documentType = asDocumentType(args.documentType), phone = string(args.phone, 24), email = emailFromInput(string(args.email, 254)), reason = string(args.reason, 240) || "Evaluación", driveFolderId = string(args.driveFolderId, 200);
  const tooLongFields = [typeof args.name === "string" && args.name.trim().length > 180 ? "Nombre completo" : "", typeof args.birthDate === "string" && args.birthDate.trim().length > 10 ? "Fecha de nacimiento" : "", typeof args.rut === "string" && rutRaw.length > 30 ? "RUT o documento" : "", typeof args.phone === "string" && args.phone.trim().length > 24 ? "Teléfono" : "", typeof args.email === "string" && args.email.trim().length > 254 ? "Correo electrónico" : "", typeof args.reason === "string" && args.reason.trim().length > 240 ? "Motivo de consulta" : "", typeof args.driveFolderId === "string" && args.driveFolderId.trim().length > 200 ? "Carpeta de Drive" : ""].filter(Boolean);
  if (tooLongFields.length) return { created: false, invalidFields: tooLongFields, message: "Uno de los datos excede el largo permitido." };
  const missingFields = hasMinimumPatientName(name) ? [] : ["nombre y un apellido"];
  if (missingFields.length) return { created: false, missingFields, nextQuestion: `Pregunta por ${missingFields[0].toLowerCase()}.` };
  if (birthDate && (!validDate(birthDate) || dateIsFuture(birthDate) || Number(birthDate.slice(0, 4)) < Number(dateInChile().slice(0, 4)) - 125)) return { created: false, invalidFields: ["Fecha de nacimiento"], message: "Revisa la fecha antes de guardar." };
  if (rutRaw && (documentType === "rut" && spokenRut(rutRaw).status !== "ok" || !isValidDocument(rutRaw, documentType))) return { created: false, invalidFields: ["RUT"], message: "El documento de identidad no es válido. Un RUT chileno debe tener dígito verificador; un pasaporte o documento extranjero, de 4 a 20 letras o números (usa documentType pasaporte o extranjero). El RUT o dígito verificador no es válido." };
  if (!validPhone(phone)) return { created: false, invalidFields: ["Teléfono"], message: "Revisa el teléfono antes de guardar." };
  if (!validEmail(email)) return { created: false, invalidFields: ["Correo electrónico"], message: "Revisa el correo electrónico antes de guardar." };
  if (driveFolderId && !driveIdPattern.test(driveFolderId)) return { created: false, invalidFields: ["Carpeta de Drive"], message: "El ID de carpeta no tiene un formato válido." };
  const db = getDb(), rut = rutRaw ? storedDocument(rutRaw, documentType) : null;
  if (rut) {
    const [existing] = await db.select({ id: patients.id, name: patients.name, birthDate: patients.birthDate, rut: patients.rut }).from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.rut, rut))).limit(1);
    if (existing) return { created: false, duplicate: true, existingPatient: existing, message: "Ya existe una ficha con ese RUT. Ábrela y agrega la evolución si corresponde." };
  }
  const existingNames = await db.select({ id: patients.id, name: patients.name, birthDate: patients.birthDate, rut: patients.rut }).from(patients).where(eq(patients.ownerId, ownerId)).limit(10000);
  const exactNames = existingNames.filter(candidate => normalizePatientName(candidate.name) === normalizePatientName(name));
  const sameName = exactNames;
  if (sameName.length && !rut && args.confirmDifferentPatient !== true) return { created: false, needsClarification: true, possibleDuplicates: sameName, message: "Ya hay una ficha con el mismo nombre. Confirma si se trata de otra persona antes de crear." };
  const timestamp = now();
  const [patient] = await db.insert(patients).values({ ownerId, name, birthDate, rut, phone, email, reason, status: "Evaluación", allergies: "Sin registrar", history: "Sin registrar", driveFolderId: driveFolderId || null, createdAt: timestamp, updatedAt: timestamp }).returning({ id: patients.id, name: patients.name, birthDate: patients.birthDate, rut: patients.rut, phone: patients.phone, email: patients.email, reason: patients.reason, status: patients.status, driveFolderId: patients.driveFolderId });
  if (rut && documentType !== "rut") await rememberDocumentKind(ownerId, patient.id, documentType, string(args.documentCountry, 60) || undefined);
  return { created: true, patient: { ...patient, rut: patient.rut || "", documentType: rut ? documentType : "" }, pendingFields: pendingPatientData(name, birthDate), nextStep: "Si corresponde, crea o vincula el respaldo de Drive. Después agrega la evolución de esta atención." };
}

async function updatePatientContact(ownerId: string, args: JsonRecord) {
  if (args.confirmed !== true) return { saved: false, needsConfirmation: true, message: "Confirma la actualización de contacto antes de guardarla." };
  const patientId = Number(args.patientId);
  const hasRut = Object.prototype.hasOwnProperty.call(args, "rut");
  const hasPhone = Object.prototype.hasOwnProperty.call(args, "phone");
  const hasEmail = Object.prototype.hasOwnProperty.call(args, "email");
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { saved: false, missingFields: ["Paciente"] };
  if (!hasRut && !hasPhone && !hasEmail) return { saved: false, missingFields: ["RUN / RUT, teléfono o correo electrónico"] };
  if (hasRut && (typeof args.rut !== "string" || args.rut.trim().length > 120)) return { saved: false, invalidFields: ["RUN / RUT"] };
  if (hasPhone && (typeof args.phone !== "string" || args.phone.trim().length > 24)) return { saved: false, invalidFields: ["Teléfono"] };
  if (hasEmail && (typeof args.email !== "string" || args.email.trim().length > 254)) return { saved: false, invalidFields: ["Correo electrónico"] };
  const rutRaw = hasRut ? documentArg(args.rut, args.documentType) : undefined;
  const documentType = asDocumentType(args.documentType);
  const phone = hasPhone ? string(args.phone, 24) : undefined;
  const email = hasEmail ? emailFromInput(string(args.email, 254)) : undefined;
  if (rutRaw && (documentType === "rut" && spokenRut(rutRaw).status !== "ok" || !isValidDocument(rutRaw, documentType))) return { saved: false, invalidFields: ["RUN / RUT"], message: "Revisa el documento de identidad: RUT con dígito verificador o, con documentType pasaporte o extranjero, de 4 a 20 letras o números. Revisa el RUN / RUT y su dígito verificador." };
  const rut = rutRaw ? storedDocument(rutRaw, documentType) : null;
  if (phone !== undefined && !validPhone(phone)) return { saved: false, invalidFields: ["Teléfono"], message: "Revisa el teléfono antes de guardar." };
  if (email !== undefined && !validEmail(email)) return { saved: false, invalidFields: ["Correo electrónico"], message: "Revisa el correo electrónico antes de guardar." };

  const db = getDb();
  const [existing] = await db.select({ id: patients.id, name: patients.name, rut: patients.rut, phone: patients.phone, email: patients.email })
    .from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!existing) return { saved: false, error: "No encontré esa ficha en Gestión Dental." };
  const identityError = await verifyWriteIdentity(ownerId, patientId, existing.name, args, db);
  if (identityError) return { saved: false, ...identityError, patient: { id: existing.id, name: existing.name } };
  if (rut) {
    const [duplicate] = await db.select({ id: patients.id, name: patients.name }).from(patients)
      .where(and(eq(patients.ownerId, ownerId), eq(patients.rut, rut), ne(patients.id, patientId))).limit(1);
    if (duplicate) return { saved: false, duplicateRut: true, existingPatient: duplicate, message: "Ya existe otra ficha con ese RUN / RUT." };
  }
  const changes: Record<string, unknown> = { updatedAt: now() };
  if (hasRut) changes.rut = rut;
  if (phone !== undefined) changes.phone = phone;
  if (email !== undefined) changes.email = email;
  await db.update(patients).set(changes).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
  const [verified] = await db.select({ id: patients.id, name: patients.name, rut: patients.rut, phone: patients.phone, email: patients.email })
    .from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!verified || (hasRut && verified.rut !== rut) || (phone !== undefined && verified.phone !== phone) || (email !== undefined && verified.email !== email)) {
    return { saved: false, verificationFailed: true, patient: { id: existing.id, name: existing.name }, message: "No pude confirmar el contacto al releer la ficha." };
  }
  if (hasRut) await rememberDocumentKind(ownerId, patientId, rut && documentType !== "rut" ? documentType : "", string(args.documentCountry, 60) || undefined);
  return { saved: true, verified: true, patient: { ...verified, ...(hasRut ? { documentType: rut ? documentType : "" } : {}) }, updatedFields: [hasRut ? "rut" : "", phone !== undefined ? "phone" : "", email !== undefined ? "email" : ""].filter(Boolean) };
}

async function appendEvolution(ownerId: string, args: JsonRecord) {
  if (args.confirmed !== true) return { saved: false, needsConfirmation: true, message: "Confirma verbalmente con el clínico antes de guardar la evolución." };
  const patientId = Number(args.patientId), body = string(args.body, 30000), clinicalDateInput = string(args.clinicalDate, 10), clinicalDate = clinicalDateInput || dateInChile(), title = string(args.title, 180) || "Evolución clínica", sourceDocumentId = string(args.sourceDocumentId, 200), requestIdInput = string(args.requestId, 80);
  const tooLongFields = [typeof args.body === "string" && args.body.trim().length > 30000 ? "Registro clínico" : "", typeof args.title === "string" && args.title.trim().length > 180 ? "Título" : ""].filter(Boolean);
  if (tooLongFields.length) return { saved: false, invalidFields: tooLongFields, message: "Uno de los datos excede el largo permitido." };
  const missingFields = [!Number.isSafeInteger(patientId) || patientId <= 0 ? "Paciente" : "", !body ? "Registro clínico" : ""].filter(Boolean);
  if (missingFields.length) return { saved: false, missingFields, nextQuestion: `Completa ${missingFields[0].toLowerCase()}.` };
  if (!validDate(clinicalDate) || dateIsFuture(clinicalDate)) return { saved: false, invalidFields: ["Fecha de atención"], message: "La fecha de atención no es válida o es futura." };
  if (sourceDocumentId && !driveIdPattern.test(sourceDocumentId)) return { saved: false, invalidFields: ["Documento de Drive"], message: "El ID del documento de Drive no tiene un formato válido." };
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { saved: false, error: "No encontré esa ficha. Busca al paciente antes de guardar." };
  const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, args, db);
  if (identityError) return { saved: false, ...identityError, patient };
  const requestId = requestIdInput ? `mcp:${requestIdInput}` : `mcp:${patientId}:${clinicalDate}:${await noteDigest(body)}`;
  const [existing] = await db.select({ id: evolutions.id, patientId: evolutions.patientId, clinicalDate: evolutions.clinicalDate, title: evolutions.title, sourceDocumentId: evolutions.sourceDocumentId, backupStatus: evolutions.backupStatus }).from(evolutions).where(and(eq(evolutions.ownerId, ownerId), eq(evolutions.requestId, requestId))).limit(1);
  if (existing) {
    if (existing.patientId === patientId && !sourceDocumentId) {
      const [stored] = await db.select({body:evolutions.body,title:evolutions.title,clinicalDate:evolutions.clinicalDate}).from(evolutions).where(and(eq(evolutions.id,existing.id),eq(evolutions.ownerId,ownerId))).limit(1);
      if (!stored || stored.body !== body || stored.title !== title || stored.clinicalDate !== clinicalDate) return {saved:false,error:"La versión anterior de esta solicitud ya está registrada. Revisa la evolución guardada en la ficha."};
    }
    if (existing.patientId !== patientId) return { saved: false, error: "Esta solicitud ya está asociada a otra ficha." };
    const savedEvolution = sourceDocumentId ? await db.update(evolutions).set({ sourceDocumentId, backupStatus: "source_in_drive" }).where(and(eq(evolutions.id, existing.id), eq(evolutions.ownerId, ownerId))).returning({ id: evolutions.id, patientId: evolutions.patientId, clinicalDate: evolutions.clinicalDate, title: evolutions.title, sourceDocumentId: evolutions.sourceDocumentId, backupStatus: evolutions.backupStatus }) : [existing];
    const note = savedEvolution[0];
    return { saved: true, alreadySaved: true, patient, evolution: note, backupPending: note.backupStatus === "not_configured" };
  }
  const timestamp = now();
  const [note] = await db.insert(evolutions).values({ ownerId, patientId, clinicalDate, recordedAt: timestamp, title, body, sourceDocumentId: sourceDocumentId || null, requestId, backupStatus: sourceDocumentId ? "source_in_drive" : "not_configured" }).returning({ id: evolutions.id, patientId: evolutions.patientId, clinicalDate: evolutions.clinicalDate, title: evolutions.title, sourceDocumentId: evolutions.sourceDocumentId, backupStatus: evolutions.backupStatus });
  let chart;
  try { chart = await syncInstalledImplants(ownerId, patientId, body, timestamp); }
  catch { chart = { updatedTeeth: [], warning: "La evolución se guardó, pero no se verificó la actualización del odontograma." }; }
  return { saved: true, alreadySaved: false, patient, evolution: note, chart, backupPending: note.backupStatus === "not_configured" };
}

async function evolvePatientByName(ownerId: string, args: JsonRecord) {
  const name = string(args.name, 180), rutInput = spokenRutText(string(args.rut, 120)).slice(0, 20), birthDate = string(args.birthDate, 10);
  if (typeof args.name !== "string" || args.name.trim().length > 180 || name.length < 3) return { saved: false, invalidFields: ["Nombre completo"] };
  if (normalizePatientName(name).split(/\s+/).filter(Boolean).length < 2) return { saved: false, needsIdentityCompletion: true, message: "Indica al menos dos componentes del nombre; si conoces nombre y apellidos completos, inclúyelos." };
  if (rutInput && (!/^[0-9kK.\-]+$/.test(rutInput) || !validRut(rutInput) || rutInput.length > 20)) return { saved: false, invalidFields: ["RUT"] };
  if (birthDate && (!validDate(birthDate) || (typeof args.birthDate === "string" && args.birthDate.trim().length > 10))) return { saved: false, invalidFields: ["Fecha de nacimiento"] };
  const db = getDb();
  const candidates: { id: number; name: string; rut: string | null; birthDate: string }[] = [];
  let lastId = 0;
  // Page by the primary key so an owner with many fichas cannot silently miss a homonym.
  while (true) {
    const page = await db.select({ id: patients.id, name: patients.name, rut: patients.rut, birthDate: patients.birthDate })
      .from(patients).where(and(eq(patients.ownerId, ownerId), gt(patients.id, lastId))).orderBy(patients.id).limit(500);
    candidates.push(...page);
    if (page.length < 500) break;
    lastId = page[page.length - 1].id;
  }
  const compatibleNames = candidates.filter(patient => storedNameMatchScore(name, patient.name) > 0);
  const identifiedNames = compatibleNames.filter(patient => (!rutInput || patient.rut === cleanRut(rutInput)) && (!birthDate || patient.birthDate === birthDate));
  const matches = bestStoredNameMatches(name, (rutInput || birthDate) ? identifiedNames : compatibleNames);
  if (!matches.length) return { saved: false, found: false, message: "No hay una ficha con esa identidad. Revisa el nombre o identificador; no se creó una ficha." };
  if (matches.length > 1) return { saved: false, needsClarification: true, matches: matches.map(({ id, name, birthDate, rut }) => ({ id, name, birthDate, rut: rut || "" })), message: "Hay más de una ficha coincidente. Indica RUT o fecha de nacimiento antes de guardar." };
  const result = await appendEvolution(ownerId, { ...args, fullName: name, identityRut: rutInput, identityBirthDate: birthDate, patientId: matches[0].id, confirmed: true });
  if (!("evolution" in result) || !result.saved || !result.evolution) return result;
  const [verified] = await db.select({ id: evolutions.id, patientId: evolutions.patientId, clinicalDate: evolutions.clinicalDate, recordedAt: evolutions.recordedAt, title: evolutions.title, body: evolutions.body, backupStatus: evolutions.backupStatus })
    .from(evolutions).where(and(eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, matches[0].id), eq(evolutions.id, result.evolution.id))).limit(1);
  if (!verified || verified.body !== string(args.body, 30000) || verified.title !== (string(args.title, 180) || "Evolución clínica") || verified.clinicalDate !== (string(args.clinicalDate, 10) || dateInChile())) {
    return { saved: false, verificationFailed: true, patient: matches[0], evolutionId: result.evolution.id, message: "La evolución no coincide con la solicitud al releerla; inspecciona la ficha antes de reintentar." };
  }
  return { ...result, verified: true, evolution: verified };
}

async function setToothStatus(ownerId: string, args: JsonRecord) {
  if (args.confirmed !== true) return { saved: false, needsConfirmation: true, message: "Confirma verbalmente con el clínico antes de modificar el odontograma." };
  const patientId = Number(args.patientId), tooth = Number(args.toothFDI), status = string(args.status, 48);
  const statuses = ALL_TOOTH_STATUSES;
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { saved: false, missingFields: ["Paciente"] };
  if (!Number.isSafeInteger(tooth) || !isFdiTooth(tooth) || !statuses.includes(status)) return { saved: false, invalidFields: ["Pieza o estado general"] };
  if (!statusAllowedForTooth(status, tooth)) return { saved: false, invalidFields: ["Pieza o estado general"], error: EXFOLIATED_PERMANENT_ERROR };
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { saved: false, error: "No encontré esa ficha. Busca al paciente antes de guardar." };
  const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, args, db);
  if (identityError) return { saved: false, ...identityError, patient };
  // Corona y su material, causa de la ausencia y quitar un estado (14-dic-2026): antes solo por clics en la pantalla.
  const crownMaterial = string(args.crownMaterial, 40), missingReason = string(args.missingReason, 10);
  if (crownMaterial && !["Zirconio", "Disilicato", "Metal cerámica", "PMMA", "Resina", "Otro"].includes(crownMaterial)) return { saved: false, invalidFields: ["Material de la corona"] };
  if (missingReason && !["caries", "other", "unknown"].includes(missingReason)) return { saved: false, invalidFields: ["Causa de la ausencia"] };
  return persistMcpToothStatus(ownerId, patientId, tooth, status, { remove: args.remove === true, crownMaterial: crownMaterial || undefined, crownShade: string(args.crownShade, 20) || undefined, missingReason: (missingReason || undefined) as "caries" | "other" | "unknown" | undefined }, args.expectedChartVersion);
}

async function setToothSurface(ownerId: string, args: JsonRecord) {
  if (args.confirmed !== true) return { saved: false, needsConfirmation: true, message: "Confirma el hallazgo antes de modificar el odontograma." };
  const patientId = Number(args.patientId), tooth = Number(args.toothFDI), surface = string(args.surface, 2);
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { saved: false, missingFields: ["Paciente"] };
  const finding = safeArgs(args.finding);
  if (!Number.isSafeInteger(tooth) || !isFdiTooth(tooth) || !["V", "P", "M", "D", "O"].includes(surface) || !finding || Object.keys(finding).some(key => !["condition", "depth", "restorationStage", "restorationMaterial"].includes(key))) return { saved: false, invalidFields: ["Pieza, superficie o hallazgo"] };
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { saved: false, error: "No encontré esa ficha. Busca al paciente antes de guardar." };
  const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, args, db);
  if (identityError) return { saved: false, ...identityError, patient };
  return persistMcpToothSurface(ownerId, patientId, tooth, surface, args.finding, args.expectedChartVersion);
}

async function linkDriveBackup(ownerId: string, args: JsonRecord) {
  if (args.confirmed !== true) return { linked: false, needsConfirmation: true, message: "Confirma la actualización del respaldo después de verificar el resultado de Drive." };
  const patientId = Number(args.patientId), evolutionId = args.evolutionId === undefined ? null : Number(args.evolutionId), sourceDocumentId = string(args.sourceDocumentId, 200), driveFolderId = string(args.driveFolderId, 200);
  if (!Number.isSafeInteger(patientId) || patientId <= 0) return { linked: false, missingFields: ["Paciente"] };
  if (!sourceDocumentId && !driveFolderId) return { linked: false, missingFields: ["ID del documento o carpeta de Drive"] };
  if (sourceDocumentId && !driveIdPattern.test(sourceDocumentId)) return { linked: false, invalidFields: ["Documento de Drive"] };
  if (driveFolderId && !driveIdPattern.test(driveFolderId)) return { linked: false, invalidFields: ["Carpeta de Drive"] };
  const db = getDb();
  const [patient] = await db.select({ id: patients.id, name: patients.name, driveFolderId: patients.driveFolderId }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { linked: false, error: "No encontré esa ficha." };
  const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, args, db);
  if (identityError) return { linked: false, ...identityError };
  let linkedEvolutionId: number | null = null;
  if (sourceDocumentId) {
    if (!Number.isSafeInteger(evolutionId) || !evolutionId || !driveIdPattern.test(sourceDocumentId)) return { linked: false, missingFields: ["ID de evolución"] };
    const [existingNote] = await db.select({ id: evolutions.id }).from(evolutions).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).limit(1);
    if (!existingNote) return { linked: false, error: "No encontré esa evolución dentro de la ficha indicada." };
    const [note] = await db.update(evolutions).set({ sourceDocumentId, backupStatus: "source_in_drive" }).where(and(eq(evolutions.id, evolutionId), eq(evolutions.patientId, patientId), eq(evolutions.ownerId, ownerId))).returning({ id: evolutions.id });
    linkedEvolutionId = note.id;
  }
  if (driveFolderId) await db.update(patients).set({ driveFolderId, updatedAt: now() }).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
  return { linked: true, patientId, evolutionId: linkedEvolutionId, driveFolderId: driveFolderId || patient.driveFolderId, sourceDocumentId: sourceDocumentId || null };
}

async function noteDigest(body: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(hash)).map(value => value.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

async function appointmentAvailability(ownerId: string, day: string, time?: string, minutes = 30) {
  const [appointments, rawBlocks] = await Promise.all([loadBoxAppointments(ownerId, day, day), listBlocks(ownerId, day, day)]);
  const blocks = blocksOn(rawBlocks, day);
  const start = time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null;
  const overlaps = (from: string, duration: number) => {
    const other = Number(from.slice(0, 2)) * 60 + Number(from.slice(3));
    return start !== null && start < other + duration && other < start + minutes;
  };
  const busy = appointments.filter(item => item.status !== "cancelada" && item.status !== "reagendada");
  const conflicts = busy.filter(item => overlaps(item.start, item.minutes));
  const blocked = blocks.filter(item => overlaps(item.start, Number(item.end.slice(0, 2)) * 60 + Number(item.end.slice(3)) - Number(item.start.slice(0, 2)) * 60 - Number(item.start.slice(3))));
  return { appointments, availability: { day, time: time ?? null, minutes: time ? minutes : null, available: start === null ? null : conflicts.length === 0 && blocked.length === 0, busy: busy.map(item => ({ start: item.start, minutes: item.minutes, source: item.source, boxId: item.boxId })), blocks: blocks.map(item => ({ start: item.start, end: item.end, boxId: item.boxId })), conflicts: conflicts.length, blocked: blocked.length } };
}

type Place = { boxId: number | null; box: string | null; professionalId: number | null; professional: string | null };
/** Box y profesional dichos por voz («box dos», «con la doctora Pérez»). Sin decirlos, la cita queda como antes: sin box ni profesional. */
async function placeFor(ownerId: string, input: JsonRecord): Promise<Place | { error: string; options?: string[] }> {
  const place: Place = { boxId: null, box: null, professionalId: null, professional: null };
  const boxSaid = string(input.box, 60), proSaid = string(input.professional, 80);
  if (!boxSaid && !proSaid) return place;
  const { pickByName } = await import("@/lib/agenda-voice-pick");
  if (boxSaid) {
    const { listBoxes } = await import("@/app/box-db");
    const picked = pickByName((await listBoxes(ownerId)).filter(item => item.enabled), boxSaid);
    if (!picked.item) return { error: `No encontré ${picked.ambiguous ? "un único box" : "el box"} «${boxSaid}». Pregunta cuál.`, options: picked.options };
    place.boxId = picked.item.id; place.box = picked.item.name;
  }
  if (proSaid) {
    const { database } = await import("@/app/professionals-db");
    const list = (await (await database()).prepare("SELECT id, name FROM professionals WHERE owner_id = ? AND active = 1 ORDER BY is_owner DESC, name").bind(ownerId).all<{ id: number; name: string }>()).results;
    const picked = pickByName(list, proSaid);
    if (!picked.item) return { error: `No encontré ${picked.ambiguous ? "un único profesional" : "al profesional"} «${proSaid}». Pregunta cuál.`, options: picked.options };
    place.professionalId = picked.item.id; place.professional = picked.item.name;
  }
  return place;
}

/** Lo que Niza dice antes de un sobrecupo: con qué se cruza, o que Google no se pudo comprobar. Es un aviso: con su «sí», acceptOverlap=true. */
function overlapMessage(availability: { conflicts?: number; blocked?: number }, googleUnchecked: boolean): string {
  const parts = [
    availability.conflicts ? `se cruza con ${availability.conflicts === 1 ? "otra cita" : availability.conflicts + " citas"}` : "",
    availability.blocked ? `cae en ${availability.blocked === 1 ? "un bloqueo" : availability.blocked + " bloqueos"} de la agenda` : "",
    googleUnchecked ? "no pude comprobar Google Calendar en este momento" : "",
  ].filter(Boolean);
  return `Aviso, no veto: ${parts.join(", ")}. Díselo en una frase y pregunta «¿la agendo igual?»; con su sí repite la misma llamada con acceptOverlap=true.`;
}

/** La cita que se mueve no cuenta como cruce consigo misma (sigue en su hora anterior hasta guardarse). */
function overlapsSelf(current: { time: string; minutes: number | null }, time: string, minutes: number): boolean {
  const toMin = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const a = toMin(current.time), b = toMin(time);
  return a < b + minutes && b < a + (current.minutes ?? 30);
}


async function internalAppointmentAction(ownerId: string, name: string, input: JsonRecord) {
  if (name === "list_app_appointments") {
    const day = string(input.day, 10), patientId = input.patientId === undefined ? null : Number(input.patientId);
    if (!validDate(day) || (patientId !== null && (!Number.isSafeInteger(patientId) || patientId <= 0))) return { error: "Fecha o paciente inválido." };
    const rows = await loadBoxAppointments(ownerId, day, day);
    return { day, appointments: rows.filter(row => row.source === "app" && (patientId === null || row.patientId === patientId)).map(row => ({ appointmentId: row.id, patientId: row.patientId, patientName: row.patientName, day: row.day, time: row.start, minutes: row.minutes, reason: row.reason, status: row.status, boxId: row.boxId, professional: row.professional })) };
  }
  const appointmentId = Number(input.appointmentId), patientId = Number(input.patientId);
  if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0 || !Number.isSafeInteger(patientId) || patientId <= 0) return { changed: false, error: "Cita o ficha inválida." };
  const database = calendarDatabase();
  if (!database) return { changed: false, error: "La agenda no está disponible." };
  const current = await database.prepare("SELECT a.id, a.patient_id, a.day, a.time, a.minutes, a.reason, COALESCE(aa.status, 'agendada') AS status FROM appointments a LEFT JOIN appointment_attendance aa ON aa.owner_id = a.owner_id AND aa.source = 'app' AND aa.ref_id = a.id WHERE a.owner_id = ? AND a.id = ?").bind(ownerId, appointmentId).first<{ id: number; patient_id: number | null; day: string; time: string; minutes: number | null; reason: string; status: string }>();
  if (!current || current.patient_id !== patientId) return { changed: false, error: "La cita no corresponde a esa ficha o no existe." };
  const db = getDb();
  const [patient] = await db.select({ name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
  if (!patient) return { changed: false, error: "Ficha no encontrada." };
  const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, input, db);
  if (identityError) return { changed: false, ...identityError };
  if (input.confirmed !== true) return { changed: false, needsConfirmation: true, appointment: { id: current.id, patient: patient.name, day: current.day, time: current.time, status: current.status } };
  if (current.status === "cancelada" || current.status === "reagendada") return { changed: false, error: "La cita ya no está activa." };
  const deferred = input.deferGoogleSync === true;
  const retain = deferred ? await (await import("@/app/after-response")).afterResponse() : undefined;
  if (name === "move_app_appointment") {
    const day = string(input.day, 10), time = string(input.time, 5), minutes = input.minutes === undefined ? current.minutes ?? 30 : Number(input.minutes);
    if (!validDate(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isSafeInteger(minutes) || !isAppointmentMinutes(minutes) || Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes > 1440 || !isFutureChileAppointment(day, time)) return { changed: false, error: "Indica una fecha y hora futuras y duración válida." };
    // Por voz se mueve sobre la agenda local, igual que al agendar: Google se actualiza después de verificar.
    const refreshed = deferred || await syncAppEventsFromGoogle(ownerId, { onDemand: true }).then(results => results.every(result => result.ok && result.detail === "al día")).catch(() => false);
    // Cruce o Google sin comprobar: aviso, no veto (14-dic-2026). Con su «sí», acceptOverlap=true lo deja como sobrecupo.
    const acceptOverlap = input.acceptOverlap === true;
    const place = await placeFor(ownerId, input);
    if ("error" in place) return { changed: false, ...place };
    const { availability } = await appointmentAvailability(ownerId, day, time, minutes);
    const others = (availability.conflicts ?? 0) - (current.day === day && overlapsSelf(current, time, minutes) ? 1 : 0);
    const crossing = others > 0 || (availability.blocked ?? 0) > 0 || !refreshed;
    if (crossing && !acceptOverlap) return { changed: false, needsOverlapConfirmation: true, message: overlapMessage({ conflicts: Math.max(0, others), blocked: availability.blocked }, !refreshed) };
    const result = await updateBoxAppointment(ownerId, appointmentId, { day, time, minutes, ...(place.boxId !== null ? { boxId: place.boxId } : {}), ...(place.professionalId !== null ? { professionalId: place.professionalId } : {}) }, { allowOverlap: acceptOverlap, ...(retain ? { retain } : {}) });
    if (!result.ok) return { changed: false, error: result.error };
    const saved = await database.prepare("SELECT id, patient_id, day, time, minutes, reason FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, appointmentId).first();
    const googleSync = await appointmentGoogleSyncState(ownerId, appointmentId);
    const load = saved ? dayLoad(await loadBoxAppointments(ownerId, day, day).catch(() => []), { time, minutes, excludeKey: `app:${appointmentId}` }) : null;
    return { changed: Boolean(saved), appointment: saved ?? null, googleSync, ...(deferred ? { googleCheck: "imported_only" } : {}), ...(load ? { dayLoad: load } : {}) };
  }
  const cancelled = await setBoxStatus(ownerId, "app", appointmentId, "cancelada");
  const state = await database.prepare("SELECT status FROM appointment_attendance WHERE owner_id = ? AND source = 'app' AND ref_id = ?").bind(ownerId, appointmentId).first<{ status: string }>();
  const googleSync = cancelled && state?.status === "cancelada" ? await cancelLinkedAppointmentInGoogle(ownerId, appointmentId, ...(retain ? [retain] : [])).catch(() => "error" as const) : "sin-conexion";
  return { cancelled: cancelled && state?.status === "cancelada", appointmentId, patientId, status: state?.status ?? null, googleSync };
}

async function callTool(ownerId: string, name: unknown, args: unknown) {
  const input = safeArgs(args);
  if (!input) throw new Error("Los argumentos de la herramienta deben ser un objeto.");
  if (name === "find_evolutions_by_date") {
    const date = input.clinicalDate;
    const after = input.afterId ?? 0;
    if (typeof date !== "string" || !validDate(date) || typeof after !== "number" || !Number.isSafeInteger(after) || after < 0) return { error: "Fecha o página inválida." };
    const id = input.patientId;
    if (id !== undefined && (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1)) return {error:"Ficha inválida."};
    const rows = await getDb().select({evolutionId:evolutions.id,patientId:patients.id,name:patients.name,clinicalDate:evolutions.clinicalDate,title:evolutions.title,body:evolutions.body})
      .from(evolutions).innerJoin(patients,eq(patients.id,evolutions.patientId))
      .where(and(eq(evolutions.ownerId,ownerId),eq(patients.ownerId,ownerId),eq(evolutions.clinicalDate,date),ne(evolutions.status,"anulada"),gt(evolutions.id,after),typeof id === "number" ? eq(patients.id,id) : undefined))
      .orderBy(evolutions.id).limit(11);
    return {evolutions:rows.slice(0,10).map(row => ({ ...row, body: cleanStoredNoteBody(row.body) })),nextAfterId:rows.length > 10 ? rows[9].evolutionId : null};
  }
  if (name === "find_patient") {
    // Una pestaña anterior a la unificación puede seguir en plena conversación.
    const legacy = input.androidClinical === true && input.mobileClinical !== true;
    const found = await findPatient(ownerId, input.query, input.mobileClinical === true || legacy);
    if (legacy && "mobileIdentified" in found) {
      const { mobileIdentified, ...result } = found;
      return { ...result, androidIdentified: mobileIdentified };
    }
    return found;
  }
  if (name === "list_agenda") return listAgenda(ownerId, input);
  if (name === "agenda_confirmations") return listAgendaConfirmations(ownerId, input);
  if (name === "search_agenda_availability") return searchAgendaAvailability(ownerId, input);
  if (name === "list_agenda_blocks" || name === "preview_agenda_block" || name === "create_agenda_block" || name === "remove_agenda_block") {
    const handlers = await import("@/app/mcp-agenda-blocks");
    if (name === "list_agenda_blocks") return handlers.listAgendaBlocks(ownerId, input);
    if (name === "preview_agenda_block") return handlers.previewAgendaBlock(ownerId, input);
    const {waitUntil}=await import("cloudflare:workers");
    if (name === "create_agenda_block") return handlers.createAgendaBlock(ownerId, input, waitUntil);
    return handlers.removeAgendaBlock(ownerId, input, waitUntil);
  }
  if (name === "get_patient_record") return getPatientRecord(ownerId, input.patientId);
  if (name === "list_patient_payments") return listPatientPayments(ownerId, input);
  if (name === "list_budget_treatments") return listBudgetTreatments(ownerId, input);
  if (name === "list_patient_evolutions") return listPatientEvolutions(ownerId, input);
  if (name === "get_evolution") return getEvolution(ownerId, input);
  if (name === "get_dental_chart") return readDentalChart(ownerId, input.patientId);
  if (name === "list_patient_images") return listPatientImages(ownerId, input);
  if (name === "get_patient_image") return getPatientImage(ownerId, input);
  if (name === "list_received_imaging") return listReceivedImaging(ownerId, input);
  if (name === "list_received_medical") return listReceivedImaging(ownerId, input, true);
  if (name === "get_received_imaging_file") return getReceivedImagingFile(ownerId, input);
  if (name === "list_app_appointments" || name === "move_app_appointment" || name === "cancel_app_appointment") return internalAppointmentAction(ownerId, name, input);
  if (name === "cancel_agenda_event" || name === "move_agenda_event") {
    const retain = input.deferGoogleSync === true ? await (await import("@/app/after-response")).afterResponse() : undefined;
    return name === "cancel_agenda_event" ? cancelAgendaEvent(ownerId, input, retain) : moveAgendaEvent(ownerId, input, retain);
  }
  if (name === "set_appointment_status") return setAppointmentStatus(ownerId, input);
  if (name === "get_appointment_availability" || name === "create_appointment") {
    const day = string(input.day, 10), time = string(input.time, 5);
    const minutes = input.minutes === undefined && name === "get_appointment_availability" ? 30 : Number(input.minutes);
    if (!validDate(day) || (name === "create_appointment" || time) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isInteger(minutes) || !isAppointmentMinutes(minutes) || (time && Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes > 1440)) return { error: "Indica fecha, hora y duración válidas en Chile (10 a 240 minutos, en pasos de 5)." };
    // Con la hora de ahora en Chile, para que Niza corrija el año o la mañana/tarde en vez de repetir la consulta
    // (registro del 9-dic-2026). Consultar un día de hoy cuya hora ya pasó no es error: se muestra el resto del día.
    let pastTimeNote = "";
    if (time && !isFutureChileAppointment(day, time)) {
      const now = chileDateTime();
      const hint = `Ahora en Chile es ${now.day} a las ${now.time}: revisa el año, el día y si dijo de mañana o de tarde, y pregunta si hay duda.`;
      if (name === "create_appointment" || day !== now.day) return { error: "La fecha y la hora deben ser futuras. " + hint };
      pastTimeNote = `Las ${time} de hoy ya pasaron (ahora son las ${now.time}): te muestro la agenda del resto del día.`;
    }
    // Niza reserva sobre la agenda local del día, incluidos los eventos importados. No hace llamadas a Google.
    const deferredGoogle = name === "create_appointment" && input.deferGoogleSync === true;
    const calendarRefresh = deferredGoogle ? "deferred" as const : await syncAppEventsFromGoogle(ownerId, { onDemand: name === "get_appointment_availability" })
      .then(results => results.every(result => result.ok && result.detail === "al día") ? "completed" as const : "failed" as const)
      .catch(() => "failed" as const);
    const snapshot = await appointmentAvailability(ownerId, day, (pastTimeNote ? "" : time) || undefined, minutes);
    const availability = { ...snapshot.availability, calendarRefresh, ...(pastTimeNote ? { note: pastTimeNote } : {}) };
    const slotLoad = time && !pastTimeNote ? dayLoad(snapshot.appointments, { time, minutes }) : null;
    if (name === "get_appointment_availability") return slotLoad ? { ...availability, dayLoad: slotLoad } : availability;
    if (input.confirmed !== true) return { created: false, needsConfirmation: true, availability, ...(slotLoad ? { dayLoad: slotLoad } : {}) };
    // Agenda completa por voz (14-dic-2026, Luis): como en la Agenda, se puede agendar a un paciente nuevo (ficha mínima con nombre
    // y teléfono), elegir box y profesional, y un cruce es un aviso, no un veto: con su «sí» queda como sobrecupo.
    const acceptOverlap = input.acceptOverlap === true;
    const reason = string(input.reason, 500), fullName = string(input.fullName, 180);
    const isNew = input.newPatient === true && input.patientId === undefined;
    let patientId = Number(input.patientId);
    if (!reason || !fullName || (!isNew && (!Number.isSafeInteger(patientId) || patientId <= 0))) return { created: false, error: isNew || input.patientId !== undefined ? "Confirma paciente y motivo de la cita." : "Falta la ficha: búscala con find_patient; si no tiene ficha, usa newPatient=true con su nombre." };
    const database = calendarDatabase();
    if (!database) return { created: false, error: "La agenda no está disponible." };
    let patientName = fullName, phone = "";
    if (isNew) {
      if (fullName.length < 3) return { created: false, error: "Dime el nombre del paciente nuevo." };
      phone = string(input.phone, 30);
      const same = (await database.prepare("SELECT id, name FROM patients WHERE owner_id = ? AND lower(trim(name)) = lower(?) LIMIT 5").bind(ownerId, fullName).all<{ id: number; name: string }>().catch(() => ({ results: [] as { id: number; name: string }[] }))).results;
      if (same.length && input.differentPerson !== true) return { created: false, existingPatients: same.map(row => ({ patientId: row.id, name: row.name })), message: "Ya hay una ficha con ese nombre. Pregunta si es esa persona (agenda con su patientId) o si es otra (repite con differentPerson=true)." };
    } else {
      const db = getDb();
      const [patient] = await db.select({ name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
      if (!patient) return { created: false, error: "No se encontró la ficha indicada." };
      const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, input, db);
      if (identityError) return { created: false, ...identityError };
      patientName = patient.name;
    }
    const place = await placeFor(ownerId, input);
    if ("error" in place) return { created: false, ...place };
    const crossing = availability.available === false || calendarRefresh === "failed";
    if (crossing && !acceptOverlap) return { created: false, needsOverlapConfirmation: true, availability, ...(slotLoad ? { dayLoad: slotLoad } : {}), message: overlapMessage(availability, calendarRefresh === "failed") };
    const conflict = await validateAppointmentBooking(ownerId, { patientId: isNew ? null : patientId, day, time, minutes, reason, boxId: place.boxId, professionalId: place.professionalId, ...(acceptOverlap ? { allowOverlap: true } : {}) });
    if (conflict) return { created: false, error: conflict, availability };
    await ensureTwoWay();
    if (isNew) {
      const stamp = now();
      const row = await database.prepare("INSERT INTO patients (owner_id, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id").bind(ownerId, fullName, phone, stamp, stamp).first<{ id: number }>();
      if (!row) return { created: false, error: "No se pudo crear la ficha del paciente nuevo." };
      patientId = row.id;
    }
    const start = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    // Una inserción condicional evita duplicar una hora si dos solicitudes llegan juntas. Con sobrecupo solo se descarta
    // un cruce del mismo paciente (Codex, PR 912): otro paciente sí puede quedar a la misma hora.
    const columns = "owner_id, patient_id, day, time, minutes, reason, created_at, box_id, professional, professional_id";
    const values = [ownerId, patientId, day, time, minutes, reason, now(), place.boxId, place.professional, place.professionalId];
    const samePatientOnly = acceptOverlap ? " AND a.patient_id = ?" : "";
    const blockGuard = agendaBlockWriteGuard(ownerId, { day, time, minutes, boxId: place.boxId, professionalId: place.professionalId });
    const saved = await database.prepare(`INSERT INTO appointments (${columns}) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM appointments a LEFT JOIN appointment_attendance aa ON aa.owner_id = a.owner_id AND aa.source = 'app' AND aa.ref_id = a.id WHERE a.owner_id = ? AND a.day = ?${samePatientOnly} AND COALESCE(aa.status, '') NOT IN ('cancelada', 'reagendada') AND (CAST(substr(a.time, 1, 2) AS INTEGER) * 60 + CAST(substr(a.time, 4, 2) AS INTEGER)) < ? AND (CAST(substr(a.time, 1, 2) AS INTEGER) * 60 + CAST(substr(a.time, 4, 2) AS INTEGER) + COALESCE(a.minutes, 30)) > ?) AND ${blockGuard.sql} RETURNING id`)
      .bind(...values, ownerId, day, ...(acceptOverlap ? [patientId] : []), start + minutes, start, ...blockGuard.params).first<{ id: number }>();
    if (!saved) return { created: false, error: "El horario se ocupó o bloqueó mientras se creaba la cita. Revisa la agenda.", ...(isNew ? { patientId, newPatientCreated: true } : {}) };
    // La cola es persistente: se confirma su escritura en D1, no la respuesta de Google.
    const calendar = deferredGoogle
      ? await queueAppointmentForGoogle(ownerId, saved.id).catch(() => "queue-error" as const)
      : await pushAppointmentToGoogle(ownerId, { id: saved.id, day, time, minutes, reason, ...(place.professional ? { professional: place.professional } : {}), ...(place.box ? { box: place.box } : {}) }, patientName, patientId).catch(() => "error" as const);
    const persisted = await database.prepare("SELECT id, patient_id, day, time, minutes, reason, box_id, professional_id FROM appointments WHERE owner_id = ? AND id = ?").bind(ownerId, saved.id).first<{ id: number; patient_id: number; day: string; time: string; minutes: number; reason: string; box_id: number | null; professional_id: number | null }>();
    const bookingVerified = !!persisted && persisted.id === saved.id && persisted.patient_id === patientId && persisted.day === day && persisted.time === time && persisted.minutes === minutes && persisted.reason === reason && persisted.box_id === place.boxId && persisted.professional_id === place.professionalId;
    // Aviso (no veto): cuántos pacientes hay antes y después de la franja en que quedó la cita.
    // La carga de otros pacientes es orientativa, del mismo snapshot previo a guardar. La cita sí se relee de forma independiente.
    const load = persisted ? slotLoad : null;
    return { created: Boolean(persisted), appointment: persisted ?? null, calendar, syncedToGoogle: calendar === "ok", ...(deferredGoogle ? { saved: true, verified: bookingVerified, verifiedBy: bookingVerified ? "booking_readback" : undefined, verificationFailed: !bookingVerified, googleCheck: "imported_only", googleSync: calendar === "pending" ? "pending" : calendar, ...(calendar === "queue-error" ? { googleWarning: "Cita guardada en SpeakDent; no se pudo registrar la sincronización pendiente. Revisa Google Calendar sin repetir la cita." } : {}) } : {}), ...(place.box ? { box: place.box } : {}), ...(place.professional ? { professional: place.professional } : {}), ...(acceptOverlap && crossing ? { overbooked: true } : {}), ...(isNew ? { newPatientCreated: true, patientId, pending: "Ficha mínima con nombre" + (phone ? " y teléfono" : "") + ": completa RUT y demás datos en «Editar datos»." } : {}), ...(load ? { dayLoad: load } : {}) };
  }
  if (name === "save_periodontal_exam") return savePeriodontalExam(ownerId, input, verifyWriteIdentity);
  if (name === "create_patient") return createPatient(ownerId, input);
  if (name === "update_patient_contact") return updatePatientContact(ownerId, input);
  if (name === "append_clinical_evolution") return appendEvolution(ownerId, input);
  if (name === "evolve_patient_by_name") return evolvePatientByName(ownerId, input);
  if (name === "set_tooth_status") return setToothStatus(ownerId, input);
  if (name === "set_tooth_surface") return setToothSurface(ownerId, input);
  if (name === "link_drive_backup") return linkDriveBackup(ownerId, input);
  if (name === "list_drive_backup_queue") {
    const cursor = input.afterPatientId === undefined ? 0 : Number(input.afterPatientId);
    if (!Number.isSafeInteger(cursor) || cursor < 0) return { error: "Cursor inválido." };
    const queue = await listDriveBackupQueue(ownerId, cursor);
    // El detalle técnico de una falla no se entrega por MCP.
    return { ...queue, failed: queue.failed?.map(({ patientId, message }) => ({ patientId, message })) };
  }
  if (name === "get_drive_backup_snapshot") {
    const patientId = Number(input.patientId);
    if (!Number.isSafeInteger(patientId) || patientId <= 0) return { found: false, error: "Ficha inválida." };
    return await getDriveSnapshot(ownerId, patientId) ?? { found: false };
  }
  if (name === "confirm_drive_snapshot") {
    const patientId = Number(input.patientId), documentId = string(input.documentId, 200), digest = string(input.digest, 64), folderId = string(input.folderId, 200);
    if (input.confirmed !== true) return { saved: false, needsVerification: true };
    if (!Number.isSafeInteger(patientId) || patientId <= 0 || !driveIdPattern.test(documentId) || !/^[a-f0-9]{64}$/.test(digest) || (folderId && !driveIdPattern.test(folderId))) return { saved: false, invalidFields: ["Ficha, documento, huella o carpeta"] };
    const db = getDb();
    const [patient] = await db.select({ name: patients.name }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId))).limit(1);
    if (!patient) return { saved: false, identityMismatch: true, message: "No se encontró la ficha indicada." };
    const identityError = await verifyWriteIdentity(ownerId, patientId, patient.name, input, db);
    if (identityError) return { saved: false, ...identityError };
    return confirmExternalSnapshot(ownerId, patientId, documentId, digest, folderId || null);
  }
  if (name === "import_google_calendar_events") {
    if (input.confirmed !== true) return { imported: false, needsConfirmation: true };
    const calendarId = string(input.calendarId, 512), rawEvents = input.events;
    if (!calendarId || !Array.isArray(rawEvents) || rawEvents.length < 1 || rawEvents.length > 250) return { imported: false, invalidFields: ["Calendario o eventos"] };
    const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
    const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
    const prepared: Array<{ eventId: string; title: string; startAt: string; endAt: string; sourceTimeZone: string; htmlLink: string | null; status: string; allDay: boolean; sourceUpdatedAt: string | null }> = [];
    const ids = new Set<string>();
    for (const raw of rawEvents) {
      const event = safeArgs(raw); if (!event) return { imported: false, invalidFields: ["Evento"] };
      const eventId = string(event.eventId, 512), title = string(event.title, 500), startRaw = string(event.startAt, 64), endRaw = string(event.endAt, 64), sourceTimeZone = string(event.sourceTimeZone, 100) || "America/Santiago", htmlLink = string(event.htmlLink, 2000), status = event.status === undefined ? "confirmed" : string(event.status, 20), allDay = event.allDay === true, updatedAt = string(event.updatedAt, 64);
      const validBoundaries = allDay ? dayPattern.test(startRaw) && dayPattern.test(endRaw) : timestampPattern.test(startRaw) && timestampPattern.test(endRaw);
      const startDate = allDay && dayPattern.test(startRaw) ? new Date(`${startRaw}T12:00:00.000Z`) : new Date(startRaw), endDate = allDay && dayPattern.test(endRaw) ? new Date(`${endRaw}T12:00:00.000Z`) : new Date(endRaw);
      let validGoogleLink = true; if (htmlLink) { try { const link = new URL(htmlLink); validGoogleLink = link.protocol === "https:" && ["calendar.google.com", "www.google.com"].includes(link.hostname); } catch { validGoogleLink = false; } }
      if (!eventId || ids.has(eventId) || !title || !validBoundaries || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate >= endDate || !["confirmed", "tentative", "cancelled"].includes(status) || (htmlLink && !validGoogleLink) || (updatedAt && !timestampPattern.test(updatedAt))) return { imported: false, invalidFields: ["ID, título, estado, fechas o enlace de Google Calendar"] };
      ids.add(eventId);
      prepared.push({ eventId, title, startAt: startDate.toISOString(), endAt: endDate.toISOString(), sourceTimeZone, htmlLink: htmlLink || null, status, allDay, sourceUpdatedAt: updatedAt ? new Date(updatedAt).toISOString() : null });
    }
    const db = getDb(), importedAt = now(); let added = 0, updated = 0, unchanged = 0;
    for (const event of prepared) {
      const [existing] = await db.select({ id: calendarEvents.id, title: calendarEvents.title, startAt: calendarEvents.startAt, endAt: calendarEvents.endAt, sourceTimeZone: calendarEvents.sourceTimeZone, htmlLink: calendarEvents.htmlLink, status: calendarEvents.status, allDay: calendarEvents.allDay, sourceUpdatedAt: calendarEvents.sourceUpdatedAt }).from(calendarEvents).where(and(eq(calendarEvents.ownerId, ownerId), eq(calendarEvents.calendarId, calendarId), eq(calendarEvents.googleEventId, event.eventId))).limit(1);
      await db.insert(calendarEvents).values({ ownerId, calendarId, googleEventId: event.eventId, title: event.title, startAt: event.startAt, endAt: event.endAt, sourceTimeZone: event.sourceTimeZone, htmlLink: event.htmlLink, status: event.status, allDay: event.allDay, importedAt, sourceUpdatedAt: event.sourceUpdatedAt }).onConflictDoUpdate({ target: [calendarEvents.ownerId, calendarEvents.calendarId, calendarEvents.googleEventId], set: { title: event.title, startAt: event.startAt, endAt: event.endAt, sourceTimeZone: event.sourceTimeZone, htmlLink: event.htmlLink, status: event.status, allDay: event.allDay, importedAt, sourceUpdatedAt: event.sourceUpdatedAt } });
      if (!existing) added++; else if (existing.title !== event.title || existing.startAt !== event.startAt || existing.endAt !== event.endAt || existing.sourceTimeZone !== event.sourceTimeZone || existing.htmlLink !== event.htmlLink || existing.status !== event.status || existing.allDay !== event.allDay || existing.sourceUpdatedAt !== event.sourceUpdatedAt) updated++; else unchanged++;
    }
    const persisted = await db.select({ googleEventId: calendarEvents.googleEventId, title: calendarEvents.title, startAt: calendarEvents.startAt, endAt: calendarEvents.endAt, status: calendarEvents.status }).from(calendarEvents).where(and(eq(calendarEvents.ownerId, ownerId), eq(calendarEvents.calendarId, calendarId), inArray(calendarEvents.googleEventId, prepared.map(event => event.eventId))));
    if (persisted.length !== prepared.length || prepared.some(event => !persisted.some(row => row.googleEventId === event.eventId && row.title === event.title && row.startAt === event.startAt && row.endAt === event.endAt && row.status === event.status))) return { imported: false, verificationFailed: true, message: "No se pudieron releer todos los eventos importados." };
    return { imported: true, verified: true, added, updated, unchanged, total: prepared.length };
  }  if (name === "import_drive_records") return runDriveRecordImport(ownerId, input.records, input.confirmed === true);
  throw new Error("Herramienta no reconocida.");
}

export async function POST(request: Request) {
  let body: JsonRecord;
  try {
    const raw = await request.text();
    if (raw.length > 350_000) return rpcError(null, -32600, "La solicitud excede el tamaño permitido.");
    const parsed: unknown = JSON.parse(raw);
    const record = safeArgs(parsed);
    if (!record) return rpcError(null, -32600, "La solicitud JSON-RPC no es válida.");
    body = record;
  } catch {
    return rpcError(null, -32700, "No se pudo leer el JSON enviado.");
  }
  const id = (typeof body.id === "string" || typeof body.id === "number" || body.id === null) ? body.id as JsonRpcId : null;
  if (body.jsonrpc !== "2.0" || typeof body.method !== "string") return rpcError(id, -32600, "Solicitud JSON-RPC no válida.");
  if (body.method === "initialize") {
    const params = safeArgs(body.params);
    if ((typeof body.id !== "string" && typeof body.id !== "number") || !params || typeof params.protocolVersion !== "string" || !params.protocolVersion) {
      return rpcError(id, -32600, "Solicitud de inicialización MCP no válida.");
    }
    const supported = ["2025-06-18", "2025-03-26"];
    const protocolVersion = supported.includes(params.protocolVersion) ? params.protocolVersion : supported[0];
    return rpcResponse(id, { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "gestion-dental", version: "1.0.0" } });
  }
  if (body.method === "notifications/initialized") {
    if (Object.prototype.hasOwnProperty.call(body, "id")) return rpcError(id, -32600, "La notificación MCP no debe incluir id.");
    return new Response(null, { status: 202 });
  }
  if (body.method === "server/discover") return rpcResponse(id, { supportedVersions: ["2026-07-28"], capabilities: { tools: {} } });
  if (body.method === "tools/list") return rpcResponse(id, { tools });
  if (body.method !== "tools/call") return rpcError(id, -32601, "Método JSON-RPC no reconocido.");
  const idHeader = request.headers.get("oai-authenticated-user-id");
  if (!idHeader) return rpcError(id, -32001, "La solicitud no incluye una identidad autenticada de ChatGPT.");
  const params = safeArgs(body.params);
  if (!params || typeof params.name !== "string") return rpcError(id, -32602, "Falta el nombre de la herramienta.");
  try {
    const result = await callTool(idHeader, params.name, params.arguments);
    return rpcResponse(id, toolResult(result));
  } catch (e) {
    const message = e instanceof ClinicalImportError ? e.message : "No se pudo completar la operación. Revisa la conexión y vuelve a intentar.";
    return rpcResponse(id, toolResult({ success: false, error: message }, true));
  }
}
