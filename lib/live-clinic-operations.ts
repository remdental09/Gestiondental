import {sharedReads} from "./niza-background.ts";
import { inventoryItemInput, inventoryMovementInput } from "./clinic-inventory.ts";
import { isCallList } from "./call-lists.ts";
import { checkClinic } from "./clinic-profile.ts";
import { checkProfile } from "./clinician-profile.ts";
import { nizaAccessMap } from "./niza-access-map.ts";
import { DOC_KINDS } from "./report-reading.ts";
import { CLINICAL_IMAGE_KINDS } from "./clinical-image-metadata.ts";
import { PRODUCT_IMAGE_KIND, cleanTooth } from "./biomedical-products.ts";
import { registerDevice } from "./device-register.ts";
import { VOICE_CONFIRM_TTL_MS } from "./live-voice-confirm.ts";
import type { Observe, ExtraStage } from "./niza-operation-voice.ts";
import { asksForDutyEmail, configuredIsAssistant, teamRecipient, type RecipientMember } from "./agenda-recipient.ts";
import { isValidEmail } from "./appointment-mail.ts";
import { emailFromInput, readEmailAloud } from "./spoken-email.ts";
import { checkNewItems, MAX_CUSTOM_PER_OWNER, normalizeName, PRESTACION_SPECIALTIES, specialtyLabel } from "./custom-prestaciones.ts";
import { normalizePrice } from "./aranceles.ts";
import { validTariffKey, validTariffUnit } from "./arancel-smart.ts";
import { normalizePaymentProviderUrl } from "./payment-link.ts";

type Data = Record<string, unknown>;
type Method = "POST" | "PUT" | "PATCH" | "DELETE";
type Review = { id: string; operation: Operation; fields: Data; question: string; snapshot: string; expires: number; requestId: string; editing?: boolean };
const obj = (v: unknown): Data => v && typeof v === "object" && !Array.isArray(v) ? v as Data : {};
const rows = (v: unknown): Data[] => Array.isArray(v) ? v.map(obj) : [];
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const id = (v: unknown) => (typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v))) && Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0;
const canonical = (v: unknown): string => Array.isArray(v) ? "[" + v.map(canonical).join(",") + "]" :
  v && typeof v === "object" ? "{" + Object.keys(obj(v)).sort().map(k => JSON.stringify(k) + ":" + canonical(obj(v)[k])).join(",") + "}" : JSON.stringify(v) ?? "null";
function fail(message: string): never { throw new Error(message); }
const definitions = {
  patient_delete: ["pacientes", "Eliminar definitivamente la ficha completa y sus archivos. Solo titular o administrador", ["patientId"]],
  contact_mark: ["contactos", "Marcar o desmarcar un contacto ya realizado", ["patientId", "list", "contacted"]],
  professional_create: ["profesionales", "Crear profesional de agenda", ["name", "specialty", "rut", "color", "email", "defaultBoxId"]],
  professional_update: ["profesionales", "Modificar profesional de agenda", ["id", "name", "specialty", "rut", "color", "email", "active", "defaultBoxId"]],
  professional_delete: ["profesionales", "Eliminar profesional de agenda", ["id"]],
  mail_settings: ["correo_agenda", "Modificar avisos de citas. Activarlos puede enviar avisos pendientes de inmediato", ["enabled", "sendHour", "message"]],
  control_create: ["controles", "Crear control y cita", ["patientId", "dueOn", "time", "reason", "note", "minutes", "box"]],
  control_update: ["controles", "Modificar control", ["id", "dueOn", "time", "reason", "note", "status"]],
  control_delete: ["controles", "Eliminar control y su cita vinculada", ["id"]],
  cash_open: ["caja", "Abrir caja", ["amount", "note"]],
  cash_movement: ["caja", "Registrar movimiento de caja", ["kind", "amount", "reason"]],
  cash_void: ["caja", "Anular movimiento de caja", ["movementId"]],
  cash_close: ["caja", "Cerrar caja", ["counted", "leftFund", "note"]],
  tariff_price: ["aranceles", "Cambiar precio del catálogo", ["code", "price"]],
  tariff_catalog: ["aranceles", "Cambiar nombre o visibilidad del catálogo", ["code", "name", "hidden"]],
  tariff_preference: ["aranceles", "Cambiar favorito o unidad de cobro", ["tariffKey", "favorite", "unit"]],
  tariff_custom_create: ["aranceles", "Crear prestación propia", ["specialty", "items", "name", "price", "currentName"]],
  tariff_custom_update: ["aranceles", "Modificar prestación propia", ["id", "currentName", "specialty", "name", "price"]],
  tariff_custom_delete: ["aranceles", "Eliminar prestación propia", ["id"]],
  inbox_classify: ["bandeja", "Cambiar tipo de documento recibido", ["id", "docKind"]],
  inbox_discard: ["bandeja", "Descartar archivo recibido", ["id"]],
  inbox_assign: ["bandeja", "Asignar archivo recibido a una ficha", ["id", "patientId", "kind", "note", "tooth"]],
  inventory_item: ["inventario", "Crear material de inventario", ["name", "detail", "category", "quantity", "unit", "minimum", "location", "expiration"]],
  inventory_movement: ["inventario", "Registrar entrada o consumo", ["itemId", "type", "quantity", "location"]],
  numbering_update: ["numeracion", "Cambiar nomenclatura dental", ["numbering"]],
  clinic_update: ["clinica", "Modificar perfil de la clínica", ["clinicName", "address", "city", "email", "phone", "phone2", "openTime", "closeTime"]],
  box_create: ["boxes", "Crear box", ["name", "kind", "color"]],
  box_update: ["boxes", "Modificar box", ["id", "name", "kind", "color", "enabled"]],
  schedule_save: ["horarios", "Crear o modificar horario por box", ["id", "boxId", "professionalId", "weekdays", "start", "end", "validFrom", "validTo", "blockMinutes"]],
  schedule_delete: ["horarios", "Quitar horario por box", ["id"]],
  digest_update: ["resumen_agenda", "Configurar envío de agenda", ["enabled", "toEmail", "sendHour", "abbreviate"]],
  digest_send: ["resumen_agenda", "Enviar ahora la agenda actualizada (hoy y 6 días) por correo. recipient = a quién, como lo dijo: «mi asistente», «recepción» o un nombre del equipo; SpeakDent busca su correo. toEmail solo si dictó un correo", ["recipient", "toEmail"]],
  payment_link: ["enlaces_pago", "Guardar o quitar enlace de cobro personal", ["provider", "paymentUrl"]],
  profile_update: ["perfil", "Modificar perfil propio", ["firstName", "lastName", "rut", "documentType", "specialty", "extraTitles", "clinicName", "country", "title"]],
  team_invite: ["equipo", "Invitar integrante y enviar invitación si hay correo conectado", ["email", "role"]],
  team_resend: ["equipo", "Reenviar invitación", ["email"]],
  team_role: ["equipo", "Cambiar rol de integrante", ["email", "role"]],
  team_revoke: ["equipo", "Revocar acceso o invitación", ["email"]],
} as const;
type Operation = keyof typeof definitions;
type Area = typeof definitions[Operation][0] | "dashboard" | "conexiones";
const paths: Record<Area, string> = { controles: "/api/controles", caja: "/api/caja", aranceles: "/api/aranceles", bandeja: "/api/inbox", inventario: "/api/inventario", perfil: "/api/profile", equipo: "/api/equipo", dashboard: "/api/dashboard",
  numeracion: "/api/dental-numbering", clinica: "/api/clinica", boxes: "/api/box", horarios: "/api/agenda-box",
  resumen_agenda: "/api/agenda-digest", enlaces_pago: "/api/payment-link", conexiones: "/api/drive/status",
  pacientes: "/api/niza/patient-reference", contactos: "/api/llamar", profesionales: "/api/profesionales", correo_agenda: "/api/appointment-mail" };
const operations = Object.keys(definitions) as Operation[];
// Mantén las operaciones visibles en el mismo registro que valida los cambios.
export function clinicCapabilities(screen?: unknown) {
  const map = nizaAccessMap(screen);
  function expand<T extends {operations?:string[]}>(entry:T) {
    if (!entry.operations) return entry;
    const areas = entry.operations;
    return {...entry, operations:[...new Set([...areas,...operations.filter(op => areas.includes(definitions[op][0]))])]};
  }
  if (map.sections && map.patientTabs) return {...map, sections:map.sections.map(expand), patientTabs:map.patientTabs.map(expand)};
  return "screen" in map ? expand(map) : map;
}
/** Agregan o corrigen un registro que se relee y se puede volver a cambiar. Precios, caja, permisos, envíos y eliminaciones preguntan. */
const ADDS: ReadonlySet<string> = new Set(["control_create", "control_update", "inbox_classify", "inbox_assign", "inventory_item", "inventory_movement", "box_create", "box_update",
  // 31-dic-2026, Luis: ajustes que una persona guarda de una vez. Se releen y se pueden volver a cambiar.
  "profile_update", "clinic_update", "professional_create", "professional_update", "schedule_save", "tariff_catalog"]);
export function canExecuteDirectly(op: string, fields: Data) {
  const only = (...keys:string[]) => Object.keys(fields).every(k => keys.includes(k));
  return (op === "tariff_preference" && only("tariffKey","favorite") && !!text(fields.tariffKey) && typeof fields.favorite === "boolean")
    || (op === "numbering_update" && only("numbering") && ["chile","fdi"].includes(text(fields.numbering)))
    || (ADDS.has(op) && validOp(op) && only(...definitions[op][2]))
    || (op === "contact_mark" && only("patientId","list","contacted") && !!id(fields.patientId) && isCallList(fields.list) && typeof fields.contacted === "boolean");
}
const validOp = (v: unknown): v is Operation => typeof v === "string" && Object.hasOwn(definitions, v);
const validArea = (v: unknown): v is Area => typeof v === "string" && Object.hasOwn(paths, v);
const allowedFields = (op: Operation, fields: Data) => Object.fromEntries(definitions[op][2].filter(k => fields[k] !== undefined).map(k => [k, fields[k]]));
/** Una corrección conserva los datos omitidos, nunca traslada una propuesta a otro registro. */
function revisedFields(op: Operation, patch: Data, base?: Review): Data {
  const input = allowedFields(op, patch);
  if (Object.keys(input).length !== Object.keys(patch).length) fail("Hay campos desconocidos para esta operación.");
  if (!base) return structuredClone(input);
  if (!Object.keys(input).length) fail("Indica qué cambia de la propuesta.");
  const target = ["id", "patientId", "list", "itemId", "movementId", "code", "tariffKey", "provider"];
  if (op.startsWith("team_")) target.push("email");
  for (const key of target) {
    if (input[key] !== undefined && canonical(input[key]) !== canonical(base.fields[key])) fail("El destino cambió. Prepara una operación nueva.");
  }
  // Un nuevo destinatario se resuelve de cero, sin el correo de la pregunta anterior.
  if (op === "digest_send") return input;
  return structuredClone({ ...base.fields, ...input });
}

const customPath = "/api/aranceles/custom";
const customKey = (name: unknown) => text(name).replace(/\s+/g, " ").toLowerCase();
function customList(data: Data) {
  if (!Array.isArray(data.items)) fail("No se pudo comprobar la lista de prestaciones propias.");
  const items = rows(data.items);
  if (items.some(x => !id(x.id) || !text(x.name) || !text(x.specialty) || !(x.price === null || typeof x.price === "number"))
    || new Set(items.map(x => id(x.id))).size !== items.length) fail("La lista de prestaciones propias está incompleta.");
  return items;
}
function tariffPrice(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "number" && !(typeof value === "string" && /^\$?\s*(?:\d+|\d{1,3}(?:[. ]\d{3})+)$/.test(value.trim()))) fail("Indica el precio en pesos enteros o null para quitarlo.");
  return normalizePrice(value) ?? fail("El precio debe ser un entero en pesos mayor que cero y dentro del límite del arancel.");
}
function customSpecialty(value: unknown) {
  const fold = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[-\s]+/g, " ").trim();
  const key = fold(text(value));
  return PRESTACION_SPECIALTIES.find(s => [s.key, s.label].some(label => fold(label) === key))?.key
    ?? fail("Indica una especialidad del arancel, por ejemplo " + PRESTACION_SPECIALTIES.map(s => s.key).join(", ") + ".");
}
function customProposal(f: Data, patch: Data) {
  let items = rows(f.items);
  if (patch.name !== undefined || patch.price !== undefined) {
    if (patch.items !== undefined) fail("Indica la lista completa o los cambios de una sola prestación.");
    if (!items.length && f.currentName === undefined) items = [{}];
    const matches = f.currentName === undefined ? items : items.filter(item => customKey(item.name) === customKey(f.currentName));
    if (matches.length !== 1) fail("Indica el nombre actual exacto de la variante por corregir.");
    items = items.map(item => item === matches[0] ? { ...item, ...allowedFields("tariff_custom_update", { name: f.name, price: f.price }) } : item);
  } else if (patch.currentName !== undefined) fail("Indica qué cambia de la prestación.");
  if (items.some(item => Object.keys(item).some(k => k !== "name" && k !== "price"))) fail("Cada variante admite solo nombre y precio.");
  const checked = checkNewItems({ specialty: customSpecialty(f.specialty), items: items.map(item => ({
    name: item.name, price: item.price === undefined ? null : tariffPrice(item.price),
  })) });
  if (!checked.ok) fail(checked.error);
  if (items.length !== checked.items.length) fail("Hay nombres repetidos en la propuesta. Distingue las variantes.");
  return { specialty: checked.specialty, items: checked.items };
}
function customTarget(f: Data, items: Data[]) {
  const specialty = f.specialty === undefined ? undefined : customSpecialty(f.specialty);
  if (f.id === undefined && !text(f.currentName)) fail("Identifica la prestación por ID o por su nombre actual.");
  const matches = items.filter(x => (f.id === undefined || x.id === id(f.id))
    && (specialty === undefined || x.specialty === specialty)
    && (f.currentName === undefined || customKey(x.name) === customKey(f.currentName)));
  if (matches.length !== 1) fail(matches.length ? "Hay varias prestaciones con ese nombre. Indica especialidad o ID." : "No se encontró esa prestación en el arancel propio.");
  return matches[0];
}
function customSnapshot(op: Operation, f: Data, items: Data[]) {
  // Otra prestación editada en paralelo no invalida el registro que se acaba de revisar.
  if (op !== "tariff_custom_create") return canonical(customTarget(f, items));
  const names = new Set(rows(f.items).map(x => customKey(x.name)));
  return canonical(items.filter(x => x.specialty === f.specialty && names.has(customKey(x.name))));
}
const tariffAmount = (amount: unknown) => amount === null ? "sin precio" : Number(amount).toLocaleString("es-CL") + " pesos";
function customQuestion(op: Operation, fields: Data, items: Data[]) {
  if (op === "tariff_custom_create") {
    const proposed = rows(fields.items);
    for (const item of proposed) {
      const duplicate = items.find(x => x.specialty === fields.specialty && customKey(x.name) === customKey(item.name));
      if (duplicate) fail("Ya existe «" + text(item.name) + "» en esa especialidad. Para modificarla usa tariff_custom_update con ID " + id(duplicate.id) + ".");
    }
    if (items.length + proposed.length > MAX_CUSTOM_PER_OWNER) fail("El lote supera el máximo de prestaciones propias.");
    const specialty = specialtyLabel(text(fields.specialty));
    const question = "¿Creo en " + specialty + " " + proposed.map(x => "«" + text(x.name) + "» " + tariffAmount(x.price)).join(", ") + "?";
    if (question.length <= 380) return question;
    // El canal de voz recorta a 400 caracteres. La revisión mantiene la lista íntegra y su orden.
    const withoutPrice = proposed.filter(item => item.price === null).length;
    const sum = proposed.reduce((total, item) => total + Number(item.price), 0);
    return "¿Creo las " + proposed.length + " prestaciones propuestas de " + specialty + " con " + withoutPrice + " sin precio y una suma de " + tariffAmount(sum) + " en los valores indicados?";
  }
  const target = customTarget(fields, items);
  const label = "«" + text(target.name) + "» de " + specialtyLabel(text(target.specialty));
  if (op === "tariff_custom_delete") return "¿Elimino " + label + " del arancel propio?";
  if (fields.name !== undefined && items.some(x => x.id !== target.id && x.specialty === target.specialty && customKey(x.name) === customKey(fields.name))) fail("Ya hay otra prestación con ese nombre en la especialidad.");
  return "¿Actualizo " + label + (fields.name !== undefined ? " a «" + text(fields.name) + "»" : "")
    + (fields.price !== undefined ? " y la dejo " + (fields.price === null ? "" : "en ") + tariffAmount(fields.price) : "") + "?";
}
export const clinicOperationsTool = {
  type: "function" as const, name: "manage_clinic_operations", strict: false,
  description: "Consulta o gestiona controles, caja, aranceles, bandeja, inventario, perfil y equipo. Consulta con list y area. Para una lectura de otro motor usa read con readTool y readArgs. Con la orden usa execute, sin preguntar: favoritos, nomenclatura, contacto, controles, bandeja, inventario, boxes, perfil, clínica, profesionales, horarios y tariff_catalog. Lo demás: prepare con operation y fields, y apply con reviewId solo tras confirmar. Dashboard es de lectura. Los permisos de la cuenta se mantienen. Operaciones disponibles: " +
    operations.map(op => op + " (" + definitions[op][1] + "; " + definitions[op][2].join(", ") + ")").join(". "),
  parameters: { type: "object", additionalProperties: false, required: ["action"], properties: {
    action: { type: "string", enum: ["list", "execute", "prepare", "apply", "capabilities","read"] },
    readTool:{type:"string",enum:[...sharedReads]},
    readArgs:{type:"object",additionalProperties:true,description:"Argumentos de la consulta. Usa patientId exacto para una ficha, nunca el paciente de fondo. Para consultas sin argumentos usa {}."},
    area: { type: "string", enum: Object.keys(paths) },
    operation: { type: "string", enum: operations },
    fields: { type: "object", additionalProperties: true, description: "Solo campos indicados. Fechas AAAA-MM-DD, horas HH:mm. Para asignar bandeja indica kind y paciente identificado. Prestación propia: specialty y name con price en pesos o null, o items completos [{name,price}]. Para corregir una sola variante indica currentName y los cambios. Para actualizar usa id o currentName exacto y specialty si hay homónimos." },
    screen: { type: "string", description: "Pantalla o pestaña opcional. Usa Ficha: pagos o Ficha: presupuestos para distinguir la ficha del menú." },
    offset: { type: "integer", minimum: 0, description: "Página de 40 registros en controles, aranceles propios, bandeja, contactos o inventario." },
    patientId: { type: "integer", minimum: 1, description: "Ficha identificada para consultar el área pacientes." },
    reviewId: { type: "string", description: "Con prepare corrige la revisión de esa misma operación indicando solo los campos modificados. Con apply confirma exactamente la última revisión, sin cambios." }, month: { type: "integer", minimum: 1, maximum: 12 }, year: { type: "integer", minimum: 2000, maximum: 2100 }, professional: { type: "string" },
  } },
};
export const clinicOperationsNames = new Set([clinicOperationsTool.name]);

type Fetcher = typeof fetch;
/** Conserva el estado HTTP: un rechazo 4xx significa que el servidor no hizo nada. */
class RequestError extends Error {
  status: number;
  method: string;
  constructor(message: string, status: number, method: string) { super(message); this.status = status; this.method = method; }
}
const digestSnapshot = (digest: Data) => canonical({ mailConnected: digest.mailConnected, from: digest.from, toEmail: digest.toEmail });
export class NizaClinicOperations {
  private reviews = new Map<Area, Review>();
  private preparing = new Set<Area>();
  private pending(reviewId: unknown) {
    return typeof reviewId === "string" ? [...this.reviews.values()].find(r => r.id === reviewId) : undefined;
  }
  private busy = false;
  private uncertain = new Set<Area>();
  private fetcher: Fetcher;
  private uuid: () => string;
  constructor(fetcher: Fetcher = fetch, uuid: () => string = () => crypto.randomUUID()) {
    this.fetcher = fetcher; this.uuid = uuid;
  }
  private async request(path: string, method = "GET", body?: unknown): Promise<Data> {
    const response = await this.fetcher(path, { method, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(25000),
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
    const data = obj(await response.json().catch(() => null));
    if (!response.ok) throw new RequestError(text(data.error) || "SpeakDent no pudo completar la consulta.", response.status, method);
    return data;
  }
  private async read(area: Area, args: Data = {}): Promise<Data> {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    if (area === "pacientes") return { patient: await this.patientReference(args.patientId) };
    const data = await this.request(paths[area] + (area === "horarios" ? "?from=" + today + "&to=" + today : area === "dashboard" ? "?" + new URLSearchParams({
      ...(id(args.year) ? { anio: String(args.year) } : {}), ...(id(args.month) ? { mes: String(args.month) } : {}),
      ...(text(args.professional) ? { profesional: text(args.professional) } : {})
    }) : ""));
    if (area === "profesionales") return { professionals: rows(data.professionals).map(p => ({
      id: p.id, name: p.name, specialty: p.specialty, color: p.color, active: p.active, isOwner: p.isOwner, email: p.email, defaultBoxId: p.defaultBoxId ?? null,
    })) };
    if (area === "contactos") return { today: data.today, lists: Object.fromEntries(
      Object.entries(obj(data.lists)).map(([key, list]) => [key, rows(list).map(p => ({
        patientId: p.patientId, name: p.name, contactedOn: p.contactedOn,
      }))])) };
    if (area === "horarios") return { schedules: data.schedules, boxes: data.boxes, professionals: rows(data.professionals).map(p => ({
      id: p.id, name: p.name, specialty: p.specialty, color: p.color, active: p.active, isOwner: p.isOwner,
    })) };
    if (area === "clinica") {
      const clinic = { ...obj(data.clinic) }; delete clinic.logo;
      return { clinic };
    }
    if (area === "perfil") {
      const p = obj(data.profile);
      return { profile: Object.fromEntries(["firstName", "lastName", "specialty", "extraTitles", "clinicName", "country", "title"].filter(k => p[k] !== undefined).map(k => [k, p[k]])) };
    }
    if (area === "equipo") {
      const space = obj(data.space), team = obj(data.team);
      return { space: { name: space.name, role: space.role, manage: space.manage }, team: { titular: team.titular,
        members: rows(team.members).map(m => ({ name: m.name, role: m.role, roleLabel: m.roleLabel, status: m.status, ...(space.manage ? { email: m.email } : {}) })) } };
    }
    if (area === "bandeja") return { items: rows(data.items).map(x => ({ id: x.id, name: x.name, docKind: x.docKind, receivedOn: x.receivedOn, patientName: x.patientName, exam: x.exam })) };
    return data;
  }
  private async snapshot(op: Operation, fields: Data): Promise<string> {
    const base = await this.areaSnapshot(op, fields);
    if (op === "patient_delete" || op === "contact_mark") {
      return canonical([await this.patientReference(fields.patientId), base]);
    }
    if (op === "control_create" || op === "inbox_assign") {
      const patient = await this.patientReference(fields.patientId);
      return canonical([base, patient]);
    }
    return base;
  }
  private async patientReference(value: unknown): Promise<Data> {
    const patientId = id(value);
    if (!patientId) fail("Identifica al paciente antes de continuar.");
    const patient = obj((await this.request("/api/niza/patient-reference?patientId=" + patientId)).patient);
    if (patient.id !== patientId || !text(patient.name)) fail("No se pudo verificar la ficha.");
    return patient;
  }
  private async areaSnapshot(op: Operation, fields: Data): Promise<string> {
    // Los precios y el equipo pertenecen al espacio de la sesión. El perfil se lee completo solo dentro del navegador para conservar el documento.
    if (op === "profile_update") return canonical(obj((await this.request("/api/profile")).profile));
    if (op === "professional_update" || op === "professional_delete") {
      const professional = rows((await this.request(paths.profesionales)).professionals).find(p => p.id === id(fields.id));
      if (!professional) fail("Profesional no encontrado.");
      return canonical(professional);
    }
    const area = definitions[op][0];
    if (area === "pacientes") {
      const team = await this.read("equipo");
      if (!obj(team.space).manage) fail("Solo el titular o administrador puede eliminar pacientes.");
      return canonical(obj(team.space));
    }
    const data = await this.read(area);
    // Enviar la agenda depende solo de quién envía y quién recibe: un envío automático entre la pregunta y el «sí» no la invalida.
    if (op === "digest_send") {
      const digest = obj(data.digest);
      return digestSnapshot(digest);
    }
    if (area === "controles") return canonical(fields.id ? rows(data.controls).find(x => x.id === id(fields.id)) ?? null : rows(data.controls).filter(x => x.patientId === id(fields.patientId)));
    if (area === "bandeja") return canonical(rows(data.items).find(x => x.id === id(fields.id)) ?? null);
    if (area === "contactos") return canonical(rows(obj(data.lists)[text(fields.list)]).find(p => p.patientId === id(fields.patientId)) ?? null);
    if (area === "correo_agenda") {
      const sender = obj(data.sender);
      return canonical({ connected: sender.connected, enabled: sender.enabled, sendHour: sender.sendHour, message: sender.message });
    }
    if (area === "inventario") return canonical(rows(data.items).find(x => x.id === id(fields.itemId)) ?? null);
    if (area === "aranceles") return canonical([data, await this.request(customPath)]);
    if (area === "caja") return canonical(data.detail ?? { lastFund: data.lastFund });
    return canonical(data);
  }
  private validate(op: Operation, f: Data) {
    const needId = ["professional_update", "professional_delete", "control_update", "control_delete", "tariff_custom_update", "tariff_custom_delete", "inbox_classify", "inbox_discard", "inbox_assign", "box_update", "schedule_delete"].includes(op);
    if (needId && !id(f.id)) fail("Falta el ID exacto obtenido al consultar.");
    if (op === "patient_delete" && !id(f.patientId)) fail("Identifica la ficha que se eliminará definitivamente.");
    if (op === "contact_mark" && (!id(f.patientId) || !isCallList(f.list) || typeof f.contacted !== "boolean")) fail("Indica paciente, lista y si fue contactado.");
    if (op === "professional_create" && !text(f.name)) fail("Indica el nombre del profesional.");
    if (op === "professional_update" && !["name", "specialty", "rut", "color", "email", "active", "defaultBoxId"].some(k => f[k] !== undefined)) fail("Indica qué cambia del profesional.");
    if (op === "mail_settings" && !["enabled", "sendHour", "message"].some(k => f[k] !== undefined)) fail("Indica qué ajuste cambia.");
    if (op === "control_create" && (!id(f.patientId) || !text(f.dueOn) || !text(f.time) || !text(f.reason))) fail("Indica paciente, fecha, hora y motivo del control.");
    if (op === "control_update" && !["dueOn", "time", "reason", "note", "status"].some(k => f[k] !== undefined)) fail("Indica qué cambia.");
    if (op === "numbering_update" && !["chile", "fdi"].includes(text(f.numbering))) fail("Elige chile o fdi.");
    if (op === "box_create" && !text(f.name)) fail("Indica el nombre del box.");
    if (op === "schedule_save" && (!id(f.boxId) || !Array.isArray(f.weekdays) || !text(f.start) || !text(f.end) || !id(f.blockMinutes))) fail("Indica box, profesional, días, horas y duración.");
    if (op === "payment_link" && (!["mercadopago", "transbank"].includes(text(f.provider)) || typeof f.paymentUrl !== "string")) fail("Indica proveedor y enlace.");
    if (op === "cash_open" && (typeof f.amount !== "number" || f.amount < 0)) fail("Indica el fondo inicial contado.");
    if (op === "cash_movement" && (!["gasto", "ingreso"].includes(text(f.kind)) || typeof f.amount !== "number" || f.amount <= 0 || !text(f.reason))) fail("Indica tipo, monto y motivo.");
    if (op === "cash_void" && !id(f.movementId)) fail("Indica el movimiento.");
    if (op === "cash_close" && (typeof f.counted !== "number" || typeof f.leftFund !== "number" || f.counted < 0 || f.leftFund < 0)) fail("Indica el efectivo contado y el fondo que queda.");
    if (["tariff_price", "tariff_catalog"].includes(op) && !text(f.code)) fail("Indica el código del catálogo.");
    if (op === "tariff_price") f.price = tariffPrice(f.price);
    if (op === "tariff_catalog" && ((f.name === undefined) === (f.hidden === undefined))) fail("Cambia el nombre o la visibilidad en cada operación.");
    if (op === "tariff_catalog" && f.hidden !== undefined && typeof f.hidden !== "boolean") fail("Indica si se oculta o se muestra.");
    if ((op === "tariff_catalog" || op === "tariff_custom_update") && f.name !== undefined && !(op === "tariff_catalog" && f.name === null)) {
      f.name = normalizeName(f.name) ?? fail("El nombre debe tener entre 3 y 120 letras.");
    }
    if (op === "tariff_custom_update") {
      if (f.name === undefined && f.price === undefined) fail("Indica el nuevo nombre o precio de la prestación.");
      if (f.price !== undefined) f.price = tariffPrice(f.price);
    }
    if (op === "tariff_preference" && (!validTariffKey(f.tariffKey) || (f.favorite === undefined && f.unit === undefined)
      || (f.favorite !== undefined && typeof f.favorite !== "boolean") || (f.unit !== undefined && f.unit !== null && !validTariffUnit(f.unit)))) fail("Revisa la prestación, favorito y unidad.");
    if (op === "inbox_classify" && !(DOC_KINDS as readonly unknown[]).includes(f.docKind)) fail("Tipo de documento inválido.");
    if (op === "inbox_assign" && (!id(f.patientId) || !(CLINICAL_IMAGE_KINDS as readonly unknown[]).includes(f.kind))) fail("Identifica al paciente y el tipo de archivo clínico.");
    if (op === "inbox_assign" && f.kind === PRODUCT_IMAGE_KIND && f.tooth !== undefined && f.tooth !== null && !cleanTooth(String(f.tooth))) fail("Indica la pieza en FDI.");
    if (op === "inventory_item" && !inventoryItemInput(f)) fail("Revisa los datos del material.");
    if (op === "inventory_movement" && !inventoryMovementInput(f)) fail("Revisa el material, cantidad, tipo y ubicación.");
    if (op.startsWith("team_") && !text(f.email)) fail("Indica el correo del integrante.");
    if (["team_invite", "team_role"].includes(op) && !text(f.role)) fail("Indica el rol.");
    if (op !== "digest_send" && !Object.keys(f).length) fail("Faltan los datos del cambio.");
  }
  /** Solo identifica la revisión. Nunca prepara, renueva ni autoriza. Si Live
   * devuelve los campos en otra representación, cotejar la propuesta completa
   * sin rellenar un parche con valores anteriores ni volver a consultar. */
  matchesProposal = (args: Data, reviewId: string, sameOrigin = false): boolean => {
    const r = this.pending(reviewId);
    if (!r || r.editing || r.expires <= Date.now() || this.preparing.has(definitions[r.operation][0]) ||
      Object.keys(args).some(k => !["action","operation","reviewId","fields","confirmationId"].includes(k))) return false;
    const apply = args.action === "apply";
    if (apply ? args.reviewId !== r.id || args.operation !== undefined && args.operation !== r.operation
      : args.action !== "prepare" || args.operation !== r.operation || args.reviewId !== undefined && args.reviewId !== r.id) return false;
    if (apply && (args.fields === undefined || canonical(args.fields) === "{}")) return true;
    if (!apply && sameOrigin) return true;
    const fields = obj(args.fields);
    if (!Object.keys(fields).length) return false;
    if (canonical(fields) === canonical(r.fields)) return true;
    if (r.operation !== "tariff_custom_create" && r.operation !== "tariff_custom_update") return false;
    try {
      let full = revisedFields(r.operation, fields);
      if (r.operation === "tariff_custom_create") full = customProposal(full, fields);
      else if (full.price !== undefined) full.price = tariffPrice(full.price);
      return canonical(full) === canonical(r.fields);
    } catch { return false; }
  };
  /** Los valores de una revisión se conservan en la sesión. No aceptar argumentos nuevos con el sí. */
  confirmationArgs(args: Data): Data {
    if (args.action !== "apply" || typeof args.reviewId !== "string" || !this.matchesProposal(args, args.reviewId)) return args;
    const { operation, fields, ...rest } = args;
    return rest;
  }
  /** Enviar la agenda no toca la pantalla: un formulario abierto (la cita recién agendada) no la detiene. */
  leavesScreenAlone(args: Data): boolean {
    return args.action === "prepare" ? args.operation === "digest_send"
      : args.action === "apply" && this.pending(args.reviewId)?.operation === "digest_send";
  }
  /** Qué registro toca, para no pisar el mismo formulario si está abierto. null: revisa toda la pantalla, porque borrar una ficha
   * o cambiar la nomenclatura afecta lo que se está escribiendo en cualquier formulario. */
  touches(args: Data): string[] | null {
    const op = args.action === "apply" ? this.pending(args.reviewId)?.operation : args.operation;
    return !validOp(op) ? [] : op === "patient_delete" || op === "numbering_update" ? null : [definitions[op][0]];
  }
  /** Destinatario de la agenda: correo dictado, persona del equipo, quien ya la recibe o la única asistente. */
  private async digestRecipient(fields: Data, digest: Data): Promise<{ email: string; label: string; checkDuty?: boolean }> {
    if (digest.mailConnected === false) fail("Falta conectar el correo de envío de la clínica (Configuración, «Correo para confirmar citas»). No se envió nada.");
    const dictated = text(fields.toEmail) || (/@|\barroba\b/i.test(text(fields.recipient)) ? text(fields.recipient) : "");
    if (dictated) {
      const email = emailFromInput(dictated).trim();
      if (!isValidEmail(email)) fail("Ese correo no es válido. Pide que lo repita.");
      return { email, label: readEmailAloud(email) };
    }
    const configured = text(digest.toEmail);
    if (asksForDutyEmail(text(fields.recipient))) {
      if (!isValidEmail(configured)) fail("Falta un correo válido del técnico de turno en Agenda de la semana por correo.");
      return { email: configured, label: readEmailAloud(configured) };
    }
    if (!text(fields.recipient) && configured) return { email: configured, label: readEmailAloud(configured) };
    const members = rows(obj((await this.request(paths.equipo)).team).members).map((m): RecipientMember => ({ name: text(m.name), email: text(m.email), role: text(m.role), status: text(m.status) }));
    const found = teamRecipient(text(fields.recipient) || "asistente", members);
    if (found.ok) return found;
    // La asistente aún no acepta la invitación, pero su correo ya está guardado como quien recibe la agenda.
    if (found.reason === "nadie" && found.asksAssistant && configuredIsAssistant(configured, members)) return { email: configured, label: readEmailAloud(configured) };
    // Si se nombró al técnico y al turno juntos, no atribuir la dirección guardada a esa persona.
    const duty = /\b(?:personal\s+t[eé]cnico|t[eé]cnic[oa]\s+de\s+turno|asistente\s+de\s+turno)\b/i.test(text(fields.recipient));
    if (duty && found.reason === "nadie" && isValidEmail(configured) && configuredIsAssistant(configured, members)) {
      return {email: configured, label: readEmailAloud(configured), checkDuty: true};
    }
    return fail(found.error);
  }
  async run(args: Data, current: () => boolean, approved = false, observe?: Observe): Promise<Data> {
    let phase: ExtraStage = "authorization";
    let preparing: Area | undefined;
    const agenda = this.leavesScreenAlone(args);
    if (!current()) return { error: "La sesión cambió." };
    if (agenda) observe?.(args.action === "prepare" ? "agenda_prepare" : "agenda_apply", "ok");
    if (this.busy && args.action !== "list" && args.action !== "capabilities") return { error: "Hay una operación en curso." };
    try {
      if (args.action === "capabilities") return clinicCapabilities(args.screen);
      if (args.action === "list") {
        if (!validArea(args.area)) return { areas: Object.keys(paths), error: "Elige un área." };
        const data = await this.read(args.area, args);
        if (args.area === "aranceles") data.items = customList(await this.request(customPath));
        if (!current()) fail("La sesión cambió.");
        if (!this.busy) this.uncertain.delete(args.area);
        if (["controles", "aranceles", "bandeja", "inventario"].includes(args.area)) {
          const offset = Number.isSafeInteger(args.offset) && Number(args.offset) >= 0 ? Number(args.offset) : 0;
          const key = args.area === "controles" ? "controls" : "items";
          const list = rows(data[key]);
          return { area: args.area, data: { ...data, [key]: list.slice(offset, offset + 40),
            total: list.length, nextOffset: offset + 40 < list.length ? offset + 40 : null } };
        }
        if (args.area === "contactos") {
          const offset = Number.isSafeInteger(args.offset) && Number(args.offset) >= 0 ? Number(args.offset) : 0;
          const lists = Object.fromEntries(Object.entries(obj(data.lists)).map(([key, value]) => {
            const list = rows(value);
            return [key, { items: list.slice(offset, offset + 40), total: list.length, nextOffset: offset + 40 < list.length ? offset + 40 : null }];
          }));
          return { area: args.area, data: { ...data, lists } };
        }
        return { area: args.area, data };
      }
      if (args.action === "prepare" || args.action === "execute") {
        if (!validOp(args.operation)) fail("Operación desconocida.");
        const op = args.operation, area = definitions[op][0];
        if (this.preparing.has(area)) fail("Ya se está preparando una propuesta para esta área.");
        const base = this.pending(args.reviewId);
        if (args.reviewId !== undefined && (args.action !== "prepare" || !base || base.operation !== op || base.expires < Date.now())) fail("Esa revisión ya no corresponde. Prepara una propuesta nueva.");
        this.preparing.add(area);
        preparing = area;
        // Desde la primera corrección ni una respuesta tardía ni una propuesta inválida pueden aplicar la versión anterior.
        if (base) base.editing = true;
        const patch = obj(args.fields);
        let fields = revisedFields(op, patch, base);
        if (args.action === "execute" && !canExecuteDirectly(op, patch)) {
          fail("Esta acción requiere revisión. Usa prepare una vez y espera la respuesta del profesional.");
        }
        if (op === "tariff_custom_create") fields = customProposal(fields, patch);
        const custom = op.startsWith("tariff_custom_") ? customList(await this.request(customPath)) : null;
        if (custom && op === "tariff_custom_update") {
          fields.id = customTarget(fields, custom).id;
          delete fields.currentName;
          delete fields.specialty;
        }
        this.validate(op, fields);
        // El correo resuelto queda en la revisión, no en lo que se devuelve al modelo.
        phase = "agenda_config";
        const digest = op === "digest_send" ? obj((await this.read("resumen_agenda")).digest) : null;
        phase = digest?.mailConnected === false ? "sender" : "recipient";
        const recipient = digest ? await this.digestRecipient(fields, digest) : null;
        const snapshot = custom ? customSnapshot(op, fields, custom) : digest ? digestSnapshot(digest) : await this.snapshot(op, fields);
        if (!current()) fail("La sesión cambió.");
        const visible = structuredClone(fields); if (op === "profile_update" || op.startsWith("professional_")) delete visible.rut;
        let context = "";
        if (op === "patient_delete" || op === "contact_mark" || op === "control_create" || op === "inbox_assign") {
          const patient = await this.patientReference(fields.patientId);
          context = " para " + text(patient.name);
          if (op === "patient_delete") context += ". Se borrarán permanentemente la ficha, citas, documentos e imágenes";
          if (op === "contact_mark") {
            const lists = obj((await this.read("contactos")).lists);
            if (!rows(lists[text(fields.list)]).some(p => p.patientId === id(fields.patientId))) fail("El paciente ya no está en esa lista.");
          }
          if (op === "inbox_assign") {
            const file = rows((await this.read("bandeja")).items).find(x => x.id === id(fields.id));
            if (!file) fail("Archivo no encontrado.");
            context += " desde el archivo " + text(file.name);
          }
        } else if (op === "professional_update" || op === "professional_delete") {
          const professional = rows((await this.read("profesionales")).professionals).find(p => p.id === id(fields.id));
          if (!professional) fail("Profesional no encontrado.");
          context = " de " + text(professional.name);
        } else if (op === "inbox_classify" || op === "inbox_discard") {
          const item = rows((await this.read("bandeja")).items).find(x => x.id === id(fields.id));
          if (!item) fail("Archivo no encontrado.");
          context = " del archivo " + text(item.name);
        } else if (op === "control_update" || op === "control_delete") {
          const item = rows((await this.read("controles")).controls).find(x => x.id === id(fields.id));
          if (!item) fail("Control no encontrado.");
          context = " de " + text(item.patientName) + " del " + text(item.dueOn);
        }
        if (!current()) fail("La sesión cambió.");
        const question = custom ? customQuestion(op, fields, custom)
          : recipient?.checkDuty ? "No pude verificar el nombre. ¿Envío la agenda al correo de turno " + recipient.label + "?" : recipient ? "¿Envío la agenda actualizada a " + recipient.label + "?"
          : definitions[op][1] + context + " con estos datos " + JSON.stringify(visible) + ". ¿Confirmas?";
        const review = { id: this.uuid(), operation: op, fields: recipient ? { toEmail: recipient.email } : fields, question, snapshot, expires: Date.now() + VOICE_CONFIRM_TTL_MS, requestId: this.uuid() };
        if (this.busy) fail("Hay una operación en curso.");
        this.reviews.set(area, review);
        this.preparing.delete(area);
        preparing = undefined;
        // Solo preferencias y marcas reversibles. El mismo flujo comprueba el estado antes y después.
        if (args.action === "execute") return this.run({ action:"apply", reviewId:review.id }, current, true, observe);
        return { reviewId: review.id, question, fields: visible };
      }
      if (args.action !== "apply") fail("Acción desconocida.");
      const r = this.pending(args.reviewId);
      if (!r || r.id !== args.reviewId || r.expires < Date.now()) fail("Prepara una revisión nueva.");
      const op = r.operation, f = r.fields, area = definitions[op][0];
      if (r.editing || this.preparing.has(area)) fail("La propuesta se está corrigiendo. Confirma solo la nueva revisión.");
      const checked = this.confirmationArgs(args);
      if (Object.keys(checked).some(key => key !== "action" && key !== "reviewId")) fail("La confirmación no coincide. Corrige con prepare y el reviewId antes de confirmar.");
      if (!approved) return { reviewId: r.id, question: r.question };
      phase = "agenda_config";
      const custom = op.startsWith("tariff_custom_") ? customList(await this.request(customPath)) : null;
      const latest = custom ? customSnapshot(op, f, custom) : await this.snapshot(op, f);
      phase = "agenda_changed";
      if (latest !== r.snapshot) fail(agenda ? "Cambió la configuración del correo. Vuelve a confirmar el envío." : "Los datos cambiaron. Prepara una revisión nueva.");
      phase = "authorization";
      if (!current()) fail("La sesión cambió.");
      phase = "agenda_previous";
      // Un cambio dudoso en otra área no detiene el envío de la agenda.
      if (this.busy || r.editing || this.preparing.has(area) || this.reviews.get(area) !== r || r.expires < Date.now()) fail("La operación ya se procesó o cambió.");
      if (this.uncertain.has(area)) fail("Hay un cambio sin verificar. Revisa el registro antes de repetir.");
      this.reviews.delete(area); this.busy = true; this.uncertain.add(definitions[op][0]);
      try {
        const receipt = await this.write(op, f, r.requestId, current, custom);
        this.uncertain.delete(definitions[op][0]);
        return { verified: true, ...receipt };
      } catch (error) {
        if (custom && error instanceof RequestError && error.method !== "GET" && [400, 401, 403, 404, 409].includes(error.status)) {
          this.uncertain.delete(area);
          // El rechazo anterior a la escritura conserva los datos para corregirlos y exige una nueva confirmación.
          r.editing = true;
          this.reviews.set(area, r);
          return { saved: false, error: error.message, revisionToEdit: r.id };
        }
        if (op === "digest_send" && error instanceof RequestError && error.status < 500) {
          observe?.(error.status === 403 ? "agenda_permission" : "agenda_rejected", "http_4xx");
          this.uncertain.delete("resumen_agenda");
          return { sent: false, error: error.message + " No se envió la agenda." };
        }
        if (agenda) observe?.("provider", error instanceof RequestError ? "http_5xx" : error instanceof Error && error.name === "TimeoutError" ? "timeout" : "uncertain");
        return { uncertain: true, error: (error instanceof Error ? error.message : "No se pudo verificar el cambio.") + " Revisa el registro antes de repetir." };
      } finally { this.busy = false; }
    } catch (error) {
      if (agenda) observe?.(phase, error instanceof RequestError ? (error.status >= 500 ? "http_5xx" : "http_4xx") : "failed");
      return { error: error instanceof Error ? error.message : "No se pudo completar la operación." };
    } finally { if (preparing) this.preparing.delete(preparing); }
  }
  private async write(op: Operation, f: Data, requestId: string, current: () => boolean, custom: Data[] | null): Promise<Data> {
    const read = (area: Area) => this.read(area);
    const post = (path: string, body: unknown, method: Method = "POST") => {
      if (!current()) fail("La sesión cambió antes de escribir.");
      return this.request(path, method, body);
    };
    const expect = (actual: Data, expected: Data) => {
      if (Object.entries(expected).some(([k, v]) => canonical(actual[k] ?? null) !== canonical(v ?? null))) fail("La relectura no coincide con el cambio.");
    };
    if (op === "patient_delete") {
      const patient = await this.patientReference(f.patientId);
      const result = await post("/api/pacientes/eliminar", { patientId: patient.id, confirmName: patient.name });
      if (result.ok !== true) fail("No se confirmó la eliminación.");
      const check = await this.fetcher("/api/niza/patient-reference?patientId=" + patient.id, { credentials: "same-origin", cache: "no-store" });
      if (check.status !== 404) fail("No se pudo comprobar la eliminación de la ficha.");
      return { message: "Ficha eliminada y ausencia verificada.", ...(result.warning ? { warning: result.warning } : {}) };
    }
    if (op === "contact_mark") {
      const before = await read("contactos");
      const list = rows(obj(before.lists)[text(f.list)]);
      const entry = list.find(p => p.patientId === f.patientId);
      if (!entry) fail("El paciente ya no está en esa lista.");
      if (Boolean(entry.contactedOn) === f.contacted) return { message: "El contacto ya tenía ese estado." };
      await post(paths.contactos, f);
      const after = rows(obj((await read("contactos")).lists)[text(f.list)]).find(p => p.patientId === f.patientId);
      if (!after || Boolean(after.contactedOn) !== f.contacted) fail("No se verificó el contacto.");
      return { message: "Estado de contacto verificado. No se envió ningún mensaje." };
    }
    if (op.startsWith("professional_")) {
      const before = rows((await read("profesionales")).professionals);
      if (op !== "professional_create" && !before.some(p => p.id === id(f.id))) fail("Profesional no encontrado.");
      await post(paths.profesionales, { ...f, action: op === "professional_create" ? "crear" : op === "professional_update" ? "guardar" : "borrar" });
      // La lectura completa permanece en el navegador para comprobar el RUT sin enviarlo al modelo.
      const after = rows((await this.request(paths.profesionales)).professionals);
      if (op === "professional_delete") {
        if (after.some(p => p.id === id(f.id))) fail("El profesional sigue registrado.");
      } else {
        const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
        const found = op === "professional_create"
          ? after.find(p => p.name === clean(f.name, 80) && !before.some(b => b.id === p.id))
          : after.find(p => p.id === id(f.id));
        if (!found) fail("No se verificó el profesional.");
        const expected: Data = {};
        if (f.name !== undefined) expected.name = clean(f.name, 80);
        if (f.specialty !== undefined) expected.specialty = clean(f.specialty, 80);
        if (f.rut !== undefined) expected.rut = clean(f.rut, 14).toUpperCase().replace(/\s/g, "");
        if (f.email !== undefined) expected.email = clean(f.email, 120).toLowerCase();
        if (f.color !== undefined) expected.color = f.color;
        if (f.active !== undefined && op === "professional_update") expected.active = f.active;
        if (f.defaultBoxId !== undefined) expected.defaultBoxId = f.defaultBoxId === null || f.defaultBoxId === "" ? null : Number(f.defaultBoxId);
        expect(found, expected);
      }
      return { message: "Profesional de agenda verificado." };
    }
    if (op === "mail_settings") {
      await post(paths.correo_agenda, f, "PUT");
      expect(obj((await read("correo_agenda")).sender), f);
      return { message: "Configuración de avisos verificada." };
    }
    if (op.startsWith("control_")) {
      const before = await read("controles");
      const existing = rows(before.controls).find(x => x.id === id(f.id));
      if (op !== "control_create" && !existing) fail("Control no encontrado.");
      const method = op === "control_create" ? "POST" : op === "control_update" ? "PATCH" : "DELETE";
      const result = await post(paths.controles, f, method);
      const target = op === "control_create" ? id(obj(result.control).id) : id(f.id);
      if (!target) fail("No se recibió el identificador del control.");
      const after = rows((await read("controles")).controls).find(x => x.id === target);
      if (op === "control_delete") { if (after) fail("El control sigue registrado."); }
      else {
        if (!after) fail("No se encontró el control guardado.");
        const expected = Object.fromEntries(Object.entries(f).filter(([k]) => ["patientId", "dueOn", "reason", "note", "status"].includes(k)));
        expect(after, expected);
        if (f.time !== undefined && after.appointmentTime !== f.time) fail("No se verificó la hora del control.");
        if (op === "control_create" && !id(after.appointmentId)) fail("El control existe, pero su cita vinculada requiere revisión.");
      }
      return { id: target, message: "Control verificado en SpeakDent.", ...(result.calendar ? { calendar: result.calendar } : {}) };
    }
    if (op.startsWith("cash_")) {
      const data = await read("caja"), detail = obj(data.detail), session = obj(detail.session), summary = obj(detail.summary);
      let body: Data;
      if (op === "cash_open") {
        if (session.id) fail("La caja ya está abierta.");
        body = { action: "abrir", amount: f.amount, note: f.note };
      } else {
        if (!id(session.id)) fail("No hay caja abierta.");
        if (op === "cash_movement") body = { action: "movimiento", sessionId: session.id, kind: f.kind, amount: f.amount, reason: f.reason, requestId };
        else if (op === "cash_void") {
          if (!rows(detail.movements).some(m => m.id === id(f.movementId) && !m.voidedAt)) fail("Movimiento activo no encontrado.");
          body = { action: "anular", movementId: f.movementId };
        } else body = { action: "cerrar", sessionId: session.id, counted: f.counted, leftFund: f.leftFund, note: f.note, expected: summary.expectedCash };
      }
      await post(paths.caja, body);
      const fresh = await read("caja"), d = obj(fresh.detail), s = obj(d.session);
      if (op === "cash_open" && (!s.id || obj(d.summary).openingAmount !== f.amount)) fail("No se verificó la apertura.");
      if (op === "cash_movement" && !rows(d.movements).some(m => m.kind === f.kind && m.amount === f.amount && m.reason === f.reason && !m.voidedAt && !rows(detail.movements).some(old => old.id === m.id))) fail("No se verificó el movimiento.");
      if (op === "cash_void" && !rows(d.movements).some(m => m.id === id(f.movementId) && m.voidedAt)) fail("No se verificó la anulación.");
      if (op === "cash_close") {
        const closed = obj((await this.request(paths.caja + "?id=" + session.id)).detail);
        if (!obj(closed.session).closedAt || obj(closed.session).countedCash !== f.counted || obj(closed.session).leftFund !== f.leftFund) fail("No se verificó el cierre.");
      }
      return { message: "Caja verificada en SpeakDent." };
    }
    if (op.startsWith("tariff_")) {
      const path = custom ? customPath : paths.aranceles;
      let method: Method = "POST";
      if (op === "tariff_price" || op === "tariff_custom_update") method = "PUT";
      if (op === "tariff_custom_delete") method = "DELETE";
      const body = !custom ? f : op === "tariff_custom_create" ? { ...f, requireAll: true } : { ...f, expected: customTarget(f, custom) };
      const result = await post(path, body, method);
      const after = await this.request(path);
      if (custom) {
        const items = customList(after);
        if (op === "tariff_custom_create") {
          const proposed = rows(f.items), receipt = customList(result);
          if (result.created !== proposed.length || result.skipped !== 0) fail("No se confirmó el lote completo de prestaciones.");
          const ids = proposed.map(item => {
            const match = (x: Data) => x.specialty === f.specialty && customKey(x.name) === customKey(item.name);
            const found = items.filter(match), saved = receipt.filter(match);
            if (found.length !== 1 || saved.length !== 1 || found[0].id !== saved[0].id || custom.some(x => x.id === found[0].id)) fail("No se verificó una única prestación nueva.");
            expect(found[0], item);
            expect(saved[0], item);
            return found[0].id;
          });
          if (result.ids !== undefined && (!Array.isArray(result.ids) || result.ids.length !== ids.length || new Set(result.ids).size !== ids.length || result.ids.some(value => !ids.includes(value)))) fail("Los ID de creación no coinciden con la relectura.");
          return { created: ids.length, ids, message: "Prestaciones creadas y verificadas en el arancel propio." };
        }
        if (result.ok !== true) fail("No se recibió el comprobante del cambio de arancel.");
        const target = customTarget(f, custom), item = items.find(x => x.id === target.id);
        if (op === "tariff_custom_delete") {
          if (item) fail("La prestación sigue registrada.");
        } else {
          if (!item) fail("Prestación no encontrada.");
          expect(item, { ...target, ...f });
        }
        return { id: target.id, message: "Cambio verificado en el arancel propio." };
      } else if (op === "tariff_price") {
        if (!after.prices || result.code !== f.code || result.price !== f.price || (obj(after.prices)[text(f.code)] ?? null) !== f.price) fail("No se verificó el precio.");
      } else if (op === "tariff_preference") {
        const pref = obj(obj(after.preferences)[text(f.tariffKey)]);
        if (result.tariffKey !== f.tariffKey || !Object.keys(pref).length) fail("No se verificó la preferencia.");
        expect(pref, Object.fromEntries(Object.entries(f).filter(([k]) => k !== "tariffKey")));
      } else {
        if (result.code !== f.code) fail("El comprobante corresponde a otra prestación.");
        if (f.name !== undefined && (!after.names || (obj(after.names)[text(f.code)] ?? null) !== f.name)) fail("No se verificó el nombre.");
        if (f.hidden !== undefined) {
          const hidden = after.hidden;
          if (!Array.isArray(hidden) || hidden.includes(f.code) !== f.hidden) fail("No se verificó la visibilidad.");
        }
      }
      return { message: "Arancel verificado en SpeakDent.", ...(result.created !== undefined ? { created: result.created } : {}) };
    }
    if (op === "inventory_item" || op === "inventory_movement") {
      const result = await post(paths.inventario, { ...f, action: op === "inventory_item" ? "item" : "movement", requestId });
      const after = await read("inventario");
      const target = id(obj(op === "inventory_item" ? result.item : result.movement).id);
      const records = rows(op === "inventory_item" ? after.items : after.movements).filter(x => x.id === target);
      if (!target || records.length !== 1) fail("No se verificó el registro de inventario.");
      if (op === "inventory_item") expect(records[0], inventoryItemInput(f)!);
      else {
        const move = inventoryMovementInput(f)!;
        expect(records[0], { itemId: move.itemId, quantity: move.quantity, type: move.type });
        if (records[0].location !== undefined) expect(records[0], { location: move.location });
      }
      return { id: target, message: "Inventario verificado en SpeakDent." };
    }
    if (op === "numbering_update") {
      await post(paths.numeracion, f, "PUT");
      if ((await read("numeracion")).numbering !== f.numbering) fail("No se verificó la nomenclatura.");
      return { message: "Nomenclatura verificada.", numbering: f.numbering };
    }
    if (op === "clinic_update") {
      const before = obj((await this.request(paths.clinica)).clinic);
      const checked = checkClinic({ ...before, ...f });
      if (!checked.ok) fail(checked.error);
      await post(paths.clinica, checked.clinic);
      const after = obj((await read("clinica")).clinic);
      for (const key of Object.keys(f)) {
        if (canonical(after[key]) !== canonical(obj(checked.clinic)[key])) fail("No se verificó el perfil de la clínica.");
      }
      return { message: "Perfil de la clínica verificado." };
    }
    if (op === "box_create" || op === "box_update") {
      const before = rows((await read("boxes")).boxes);
      if (op === "box_update" && !before.some(b => b.id === id(f.id))) fail("Box no encontrado.");
      await post(paths.boxes, { ...f, action: op === "box_create" ? "crear" : "guardar" });
      const after = rows((await read("boxes")).boxes);
      const found = op === "box_create" ? after.find(b => b.name === f.name && !before.some(a => a.id === b.id)) : after.find(b => b.id === id(f.id));
      if (!found) fail("No se verificó el box.");
      expect(found, Object.fromEntries(Object.entries(f).filter(([k]) => k !== "id")));
      return { message: "Box verificado.", id: found.id };
    }
    if (op === "schedule_save" || op === "schedule_delete") {
      const before = rows((await read("horarios")).schedules);
      if (f.id !== undefined && !before.some(s => s.id === id(f.id))) fail("Horario no encontrado.");
      await post(paths.horarios, { ...f, action: op === "schedule_save" ? "horario" : "borrarHorario" });
      const after = rows((await read("horarios")).schedules);
      if (op === "schedule_delete") {
        if (after.some(s => s.id === id(f.id))) fail("El horario sigue registrado.");
      } else {
        const found = f.id ? after.find(s => s.id === id(f.id)) : after.find(s => !before.some(b => b.id === s.id) && s.boxId === f.boxId && s.start === f.start && s.end === f.end);
        if (!found) fail("No se verificó el horario.");
        const expected: Data = { boxId: id(f.boxId), start: f.start, end: f.end, blockMinutes: id(f.blockMinutes),
          weekdays: [...new Set((f.weekdays as number[]).map(Number))].sort(), validFrom: text(f.validFrom) || null, validTo: text(f.validTo) || null };
        if (f.professionalId !== undefined) expected.professionalId = id(f.professionalId) || null;
        expect(found, expected);
      }
      return { message: "Horario verificado." };
    }
    if (op === "digest_update") {
      await post(paths.resumen_agenda, f, "PUT");
      expect(obj((await read("resumen_agenda")).digest), f);
      return { message: "Configuración de agenda verificada." };
    }
    if (op === "digest_send") {
      const result = await post(paths.resumen_agenda, { accion: "enviar", toEmail: f.toEmail });
      if (result.ok !== true) fail("No se pudo verificar el envío.");
      return { sent: true, message: "Gmail aceptó el correo con la agenda actualizada." };
    }
    if (op === "payment_link") {
      const receipt = await post(paths.enlaces_pago, f, "PUT");
      const after = await read("enlaces_pago");
      const key = f.provider === "transbank" ? "transbankUrl" : "mercadoPagoUrl";
      const expected = text(f.paymentUrl) ? normalizePaymentProviderUrl(f.paymentUrl, f.provider === "transbank" ? "transbank" : "mercadopago") : "";
      if (expected === null || receipt[key] !== expected || after[key] !== expected) fail("No se verificó el enlace.");
      return { message: "Enlace de cobro verificado." };
    }
    if (op === "profile_update") {
      const before = obj((await this.request(paths.perfil)).profile);
      if (!Object.keys(before).length) fail("Completa primero el perfil profesional.");
      const checked = checkProfile({ ...before, ...f });
      if (!checked.ok) fail(checked.error);
      await post(paths.perfil, { ...checked.profile, ...(f.documentType ? { documentType: f.documentType } : {}) });
      const after = obj((await this.request(paths.perfil)).profile);
      for (const key of Object.keys(f)) {
        if (key !== "documentType" && canonical(after[key]) !== canonical(obj(checked.profile)[key])) fail("No se verificó el perfil.");
      }
      return { message: "Perfil verificado en SpeakDent." };
    }
    if (op.startsWith("team_")) {
      const data = await read("equipo");
      if (!obj(data.space).manage) fail("Solo un administrador puede gestionar el equipo.");
      const action = ({ team_invite: "invitar", team_resend: "reenviar", team_role: "rol", team_revoke: "revocar" } as Record<string, string>)[op];
      const result = await post(paths.equipo, { ...f, action });
      const after = await read("equipo"), member = rows(obj(after.team).members).find(m => text(m.email).toLowerCase() === text(f.email).toLowerCase());
      if (op === "team_invite" || op === "team_resend") { if (!member || member.status !== "invitada") fail("No se verificó la invitación."); }
      if ((op === "team_role" || op === "team_invite") && member?.role !== f.role) fail("No se verificó el rol.");
      if (op === "team_revoke" && member && !["revocada", "revocado", "inactiva"].includes(text(member.status))) fail("No se verificó la revocación.");
      const mail = obj(result.mail);
      return { message: "Equipo verificado en SpeakDent.", ...(result.mail ? { mailSent: mail.sent === true, mailReason: mail.reason } : {}) };
    }
    if (op.startsWith("inbox_")) {
      const item = rows((await read("bandeja")).items).find(x => x.id === id(f.id));
      if (!item) fail("Archivo no encontrado.");
      const path = paths.bandeja + "/" + id(f.id);
      if (op === "inbox_classify") {
        await post(path, { docKind: f.docKind }, "PATCH");
        const after = rows((await read("bandeja")).items).find(x => x.id === id(f.id));
        if (after?.docKind !== f.docKind) fail("No se verificó la clasificación.");
      } else if (op === "inbox_discard") {
        await post(path, {}, "DELETE");
        if (rows((await read("bandeja")).items).some(x => x.id === id(f.id))) fail("El archivo sigue en la bandeja.");
      } else {
        const file = await this.fetcher(path, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(25000) });
        if (!file.ok) fail("No se pudo leer el archivo.");
        const blob = await file.blob(), device = f.kind === PRODUCT_IMAGE_KIND;
        if (device && !blob.type.startsWith("image/")) fail("Un dispositivo médico se registra con una foto de su etiqueta.");
        const form = new FormData();
        form.set("file", blob, text(item.name) || "documento");
        form.set("name", text(item.name)); form.set("patientId", String(f.patientId)); form.set("kind", text(f.kind)); form.set("note", text(f.note));
        if (f.tooth !== undefined && f.tooth !== null) form.set("tooth", device ? cleanTooth(String(f.tooth)).replace(".", "") : String(f.tooth));
        if (!current()) fail("La sesión cambió antes de asignar el archivo.");
        const saved = await this.fetcher("/api/images", { method: "POST", credentials: "same-origin", body: form, signal: AbortSignal.timeout(25000) });
        const receipt = obj(await saved.json().catch(() => null)), image = obj(receipt.image);
        if (!saved.ok || !id(image.id) || image.patientId !== f.patientId) fail(text(receipt.error) || "No se verificó la asociación.");
        const check = await this.fetcher("/api/images/" + id(image.id), { credentials: "same-origin", cache: "no-store" });
        if (!check.ok) fail("El archivo fue enviado a la ficha, pero falta verificarlo. Se conserva en la bandeja.");
        let productId = 0;
        if (device) {
          // Igual que en pantalla: la foto entra sola a «Productos» de la ficha y queda por revisar, sin fecha de colocación inventada.
          try {
            const { product } = await registerDevice(this.fetcher, { patientId: Number(f.patientId), imageId: Number(image.id), tooth: String(f.tooth ?? ""), placedOn: "", note: text(f.note), hint: { model: text(item.exam) } });
            productId = product.id;
          } catch (reason) {
            await this.fetcher("/api/images/" + id(image.id), { method: "DELETE", credentials: "same-origin" }).catch(() => undefined);
            throw reason;
          }
        }
        // Solo se retira de la bandeja después de comprobar que existe en la ficha.
        await post(path, {}, "DELETE");
        if (rows((await read("bandeja")).items).some(x => x.id === id(f.id))) fail("El archivo sigue en la bandeja.");
        if (device) return { imageId: image.id, productId, message: "Dispositivo médico añadido a «Productos» de la ficha. Falta que el profesional lo compare con la foto." };
        return { imageId: image.id, message: "Archivo asociado y verificado en la ficha." };
      }
      return { message: "Bandeja verificada en SpeakDent." };
    }
    return fail("Operación desconocida.");
  }
}

export const CLINIC_OPERATIONS_INSTRUCTION = " Usa manage_clinic_operations para contactos, profesionales, correo de agenda, controles, caja, cambios de aranceles, bandeja de imagenología y exámenes, inventario, perfil, equipo, clínica, boxes, horarios, nomenclatura, resumen de agenda y enlaces de pago. Enviar la agenda por correo a la asistente o a otra persona del equipo: el profesional lo autoriza al pedirlo; usa prepare con operation=digest_send y recipient tal como lo dijo, sin pedir su correo, sin abrir pantallas ni usar send_appointment_email (ese correo es para el paciente). Consulta conexiones para conocer su estado. Para saber qué herramientas tiene una pantalla usa action=capabilities y screen, u omite screen para ver el mapa completo. Para estadísticas consulta dashboard. Usa list si falta identificar registros. Agregar o corregir controles, bandeja, inventario y boxes se hace con execute y la orden. Para lo demás usa prepare y lee la pregunta. Con un sí claro repite apply con reviewId y confirmationId recibido. La eliminación completa de una ficha es irreversible y solo está disponible al titular o administrador. Úsala únicamente por orden expresa y confirma el nombre exacto. Nunca inventes valores, destinatarios ni identidades. Para asignar un archivo verifica el paciente y su tipo. Una foto de dispositivo médico (docKind dispositivo) se asigna con kind=Producto biomédico, la pieza si la dicen y las indicaciones en note: entra sola a «Productos» de la ficha, por revisar. Ante uncertain relee el área antes de decidir si corresponde repetir. Respeta los permisos del espacio. ";
