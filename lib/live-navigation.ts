import { relativeDay, spokenDate } from "./spoken-datetime.ts";
import { santiagoToday } from "./biomedical-products.ts";
import { chileToFdiTooth, isFdiTooth } from "./tooth-numbering.ts";
import { untaggedTooth } from "./dental-numbering-preference.ts";
import { PATIENT_TAB_GUIDE, PATIENT_TAB_IDS, SECTION_GUIDE, SECTION_IDS, SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS, resolvePatientTab, resolveSection } from "./speakdent-map.ts";

// Navegación por voz de GPT-Live: funciones que se ejecutan en el navegador, sin leer ni cambiar datos.
// La aplicación solo cambia de pantalla; los datos que se muestran siguen sujetos a los permisos de siempre.
// Los destinos salen del mapa de pantallas (lib/speakdent-map.ts): Niza no puede pedir uno que no esté allí.
export const LIVE_SECTIONS = SECTION_IDS;
export const LIVE_PATIENT_TABS = PATIENT_TAB_IDS;
export const liveNavigationNames = new Set(["open_section", "open_patient_record", "open_agenda_date", "shift_agenda", "open_received_file"]);

export type LiveNavigation = { kind: "section"; section: string; search?: string } | { kind: "patient"; patientId: number; tab: string; evolutionIds?: number[]; expandAll?: boolean; imageId?: number; tooth?: number } | { kind: "agenda"; day: string; view: "day" | "week" } | { kind: "agenda_shift"; direction: "next" | "previous"; unit: "day" | "week" } | { kind: "received_file"; imageId: number; mode: "medico" | "imagen" };

/** Un número suelto sigue la nomenclatura de Configuración; FDI explícito admite punto o coma (2.6). */
export function parseLiveTooth(value: unknown, numbering?: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const token = String(value).trim();
  const match = token.match(/^([1-8])[.,]([1-8])$/) ?? (numbering === "fdi" ? token.match(/^([1-8])([1-8])$/) : null);
  if (match) {
    const tooth = Number(match[1]) * 10 + Number(match[2]);
    return isFdiTooth(tooth) ? tooth : null;
  }
  if (numbering === "chile") return chileToFdiTooth(token);
  return numbering === undefined ? untaggedTooth(token) : null;
}

type RecordArgs = Record<string,unknown>;

// Solo el resultado inequívoco de la búsqueda actual. Nunca usar la ficha que quedó en pantalla.
export function uniqueRecordId(data:unknown) {
  const v=data as RecordArgs | null;
  if(v?.foundInApp!==true || v.matchCount!==1 || v.needsClarification!==false || v.error ||
    !Array.isArray(v.matches) || v.matches.length!==1)return;
  const id=v.matches[0]?.id;
  return typeof id==="number" && Number.isSafeInteger(id) && id>0 ? id : undefined;
}
export function recordArguments(input:RecordArgs,identified?:number):RecordArgs {
  const args={...input};
  for(const key of ["imageId","tooth","evolutionIds","tab"])
    if(args[key]===null || typeof args[key]==="string" && !args[key].trim())delete args[key];
  if(typeof args.tab==="string" && /^ficha(?: cl[ií]nica)?$/i.test(args.tab.trim()))delete args.tab;
  if(identified && (args.patientId===undefined || args.patientId===null || args.patientId==="") &&
     Object.keys(args).every(k=>["patientId","tab","expandAll"].includes(k)))args.patientId=identified;
  return args;
}
export function recordProblem(args:RecordArgs) {
  const id=args.patientId;
  if(id===undefined||id===null||id==="")return "record_missing";
  if(!["string","number"].includes(typeof id)||!/^\d+$/.test(String(id).trim())||!Number.isSafeInteger(Number(id))||Number(id)<=0)return "record_id";
  if(args.tab!==undefined&&!resolvePatientTab(args.tab))return "record_tab";
  if(args.imageId!==undefined)return "record_image";
  if(args.tooth!==undefined)return "record_tooth";
  return "record_notes";
}

/** Valida los argumentos que propone el modelo; devuelve null si no corresponden a una pantalla conocida. */
export function parseLiveNavigation(name: string, args: unknown, today: string = santiagoToday()): LiveNavigation | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const value = args as Record<string, unknown>;
  if (name === "open_section") {
    const section = resolveSection(value.section);
    return section ? { kind: "section", section } : null;
  }
  if (name === "open_agenda_date") {
    if (typeof value.day !== "string") return null;
    // El modelo puede pasar lo que dijo el profesional («mañana», «el martes», «15 de enero»): se traduce aquí, en hora de Chile.
    const day = /^\d{4}-\d{2}-\d{2}$/.test(value.day) ? value.day : spokenDate(value.day, today) ?? relativeDay(value.day, today);
    if (!day) return null;
    const date = new Date(day + "T12:00:00Z");
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
    const view = value.view === undefined || value.view === null || value.view === "" ? "day" : value.view;
    return view === "day" || view === "week" ? { kind: "agenda", day, view } : null;
  }
  if (name === "shift_agenda") {
    return (value.direction === "next" || value.direction === "previous") && (value.unit === "day" || value.unit === "week") ? { kind: "agenda_shift", direction: value.direction, unit: value.unit } : null;
  }
  if (name === "open_received_file") {
    const imageId = Number(value.imageId), mode = value.mode;
    return Number.isSafeInteger(imageId) && imageId > 0 && (mode === "medico" || mode === "imagen") ? { kind: "received_file", imageId, mode } : null;
  }
  if (name === "open_patient_record") {
    const raw=value.patientId;
    if(typeof raw!=="number" && !(typeof raw==="string" && /^\d+$/.test(raw.trim())))return null;
    const patientId = Number(value.patientId);
    const tab = value.tab === undefined || value.tab === null || value.tab === "" ? "evoluciones" : resolvePatientTab(value.tab);
    if (!Number.isSafeInteger(patientId) || patientId <= 0 || !tab) return null;
    const ids = Array.isArray(value.evolutionIds) ? value.evolutionIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 30) : [];
    const expandAll = value.expandAll === true;
    const imageId = value.imageId === undefined ? undefined : Number(value.imageId);
    if (imageId !== undefined && (!Number.isSafeInteger(imageId) || imageId <= 0 || tab !== "imagenes")) return null;
    if (imageId !== undefined && (ids.length || expandAll)) return null;
    const tooth = value.tooth === undefined ? undefined : parseLiveTooth(value.tooth, value.numbering);
    if (value.tooth !== undefined && (tooth === null || !["odontograma", "periodontograma"].includes(tab))) return null;
    if (tooth !== undefined && (imageId !== undefined || ids.length || expandAll)) return null;
    if (Array.isArray(value.evolutionIds) && ids.length !== value.evolutionIds.length && !ids.length) return null;
    // Pedir evoluciones concretas o desplegarlas todas lleva a la pestaña Evoluciones.
    const target: LiveNavigation = { kind: "patient", patientId, tab: ids.length || expandAll ? "evoluciones" : tab };
    if (ids.length) target.evolutionIds = ids;
    if (expandAll) target.expandAll = true;
    if (imageId !== undefined) target.imageId = imageId;
    if (tooth !== undefined && tooth !== null) target.tooth = tooth;
    return target;
  }
  return null;
}

/**
 * Cuando parseLiveNavigation rechaza un destino, explica por qué y entrega la lista válida del mapa,
 * para que Niza se corrija sola en el siguiente intento en vez de inventar otra ruta.
 */
export function liveNavigationProblem(name: string, args: unknown): { message: string; validDestinations?: string[] } {
  const value = args && typeof args === "object" && !Array.isArray(args) ? args as Record<string, unknown> : {};
  const sections = SPEAKDENT_SECTIONS.map(item => item.id);
  const tabs = SPEAKDENT_PATIENT_TABS.map(item => `${item.id} (${item.label})`);
  if (name === "open_section") {
    if (resolvePatientTab(value.section)) return { message: `«${String(value.section).slice(0, 40)}» es una pestaña de la ficha, no una sección: identifica al paciente con find_patient y usa open_patient_record con tab.`, validDestinations: tabs };
    return { message: `«${String(value.section ?? "").slice(0, 40)}» no es una sección de SpeakDent. Elige una de la lista.`, validDestinations: sections };
  }
  if (name === "open_patient_record") {
    const patientId = Number(value.patientId);
    if (!Number.isSafeInteger(patientId) || patientId <= 0) return { message: "Falta el ID de la ficha: búscala primero con find_patient." };
    if (value.tab !== undefined && value.tab !== null && value.tab !== "" && !resolvePatientTab(value.tab)) {
      if (resolveSection(value.tab)) return { message: `«${String(value.tab).slice(0, 40)}» es una sección del menú: usa open_section.`, validDestinations: sections };
      return { message: `«${String(value.tab).slice(0, 40)}» no es una pestaña de la ficha. Elige una de la lista.`, validDestinations: tabs };
    }
    if (value.imageId !== undefined) return { message: "imageId va solo con tab imagenes y sin evoluciones ni pieza; usa el ID exacto de list_patient_images." };
    if (value.tooth !== undefined) return { message: "tooth va solo con tab odontograma o periodontograma: la pieza tal como la dijo (14, 2.6). Si no queda claro, pregunta si es FDI o chilena." };
    return { message: "Los IDs de evoluciones no son válidos; consúltalos con list_patient_evolutions." };
  }
  if (name === "open_agenda_date") return { message: "Indica day como AAAA-MM-DD, o como lo dijo el profesional («mañana», «el martes», «15 de enero»), y view day o week." };
  if (name === "shift_agenda") return { message: "Indica direction next o previous y unit day o week." };
  if (name === "open_received_file") return { message: "Indica el imageId exacto de list_received_imaging o list_received_medical y mode imagen o medico." };
  return { message: "Esa pantalla no existe en SpeakDent." };
}

export const liveNavigationFunctions = [
  {
    type: "function" as const, name: "open_agenda_date", strict: false,
    description: "Abre la agenda de SpeakDent en un día o una semana concretos, incluida una cita de sábado o domingo. Si el profesional dice una fecha, usa esta función para mostrarla en pantalla, además de consultar list_agenda para responder sobre citas.",
    parameters: { type: "object", properties: { day: { type: "string", description: "Fecha solicitada AAAA-MM-DD (hora de Chile). Si el profesional dijo «hoy», «mañana», «el martes» o «15 de enero», pásalo tal cual y la app lo traduce" }, view: { type: "string", enum: ["day", "week"], description: "day para Día por box (por defecto); week para Semana" } }, required: ["day"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "shift_agenda", strict: false,
    description: "Desplaza la agenda visible al día siguiente/anterior o a la semana siguiente/anterior. Respeta la vista elegida por el profesional y cambia la pantalla; después usa list_agenda para leer las citas si pregunta qué hay.",
    parameters: { type: "object", properties: { direction: { type: "string", enum: ["next", "previous"] }, unit: { type: "string", enum: ["day", "week"] } }, required: ["direction", "unit"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "open_received_file", strict: false,
    description: "Abre en pantalla un archivo pendiente de asignar que ya encontraste con list_received_imaging o list_received_medical. Pasa el imageId exacto y la bandeja: imagen para Imagenología recibida; medico para Exámenes y pases. No asigna ni modifica el archivo.",
    parameters: { type: "object", properties: { imageId: { type: "integer", minimum: 1 }, mode: { type: "string", enum: ["imagen", "medico"] } }, required: ["imageId", "mode"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "open_section",
    strict: false,
    description: "Muestra en la pantalla de SpeakDent una sección del menú (por ejemplo Agenda, Pacientes o Presupuestos). Solo existen las de la lista; las pestañas de una ficha van con open_patient_record. Devuelve la pantalla en que quedó (state).",
    parameters: { type: "object", properties: { section: { type: "string", enum: [...LIVE_SECTIONS], description: "Sección que se mostrará. " + SECTION_GUIDE } }, required: ["section"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "open_patient_record",
    strict: false,
    description: "Abre la ficha. En manos libres, internalAccess=true confirma acceso interno para consultar por patientId sin mostrar la ficha. Para una radiografía o tomografía, usa list_patient_images y imageId exacto con tab imagenes; si hay varias opciones, pregunta cuál abrir. Para enfocar una pieza usa tab odontograma o periodontograma y tooth. Un número suelto (14) se interpreta con la nomenclatura configurada por el profesional; con punto (2.6) es FDI. Solo selecciona y muestra; no cambia datos. Para evoluciones usa evolutionIds o expandAll. Devuelve la pantalla en que quedó (state).",
    parameters: { type: "object", properties: { patientId: { type: "integer", minimum: 1, description: "ID de la ficha devuelto por find_patient" }, tab: { type: "string", enum: [...LIVE_PATIENT_TABS], description: "Pestaña de la ficha; evoluciones si no se indica. " + PATIENT_TAB_GUIDE }, evolutionIds: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 30, description: "Evoluciones que se mostrarán desplegadas" }, expandAll: { type: "boolean", description: "Desplegar todas las evoluciones" }, imageId: { type: "integer", minimum: 1, description: "ID exacto devuelto por list_patient_images, solo con tab imagenes" }, tooth: { type: "string", description: "Pieza tal como la dijo, sin convertir (14, 2.6)" }, numbering: { type: "string", enum: ["chile", "fdi"], description: "Solo si nombró el sistema; si no, rige el configurado" } }, required: ["patientId"], additionalProperties: false },
  },
];

// Misma semana de lunes a domingo que la agenda visible. No depende de la zona del teléfono.
export function internalAgendaRange(args:unknown,today=santiagoToday()){
  const target=parseLiveNavigation("open_agenda_date",args,today);
  if(target?.kind!=="agenda")return null;
  if(target.view==="day")return {from:target.day,to:target.day};
  const day=new Date(target.day+"T12:00:00Z");
  day.setUTCDate(day.getUTCDate()-(day.getUTCDay()+6)%7);
  const from=day.toISOString().slice(0,10);
  day.setUTCDate(day.getUTCDate()+6);
  return {from,to:day.toISOString().slice(0,10)};
}
