import { chileToFdiTooth, isFdiTooth } from "@/lib/tooth-numbering";

// Navegación por voz de GPT-Live: funciones que se ejecutan en el navegador, sin leer ni cambiar datos.
// La aplicación solo cambia de pantalla; los datos que se muestran siguen sujetos a los permisos de siempre.
export const LIVE_SECTIONS = ["Inicio", "Resumen", "Dashboard", "Pacientes", "Agenda", "Controles", "Presupuestos", "Caja", "Pagos", "Imagenología recibida", "Exámenes y pases", "Aranceles", "Configuración", "Documentación", "Inventario"] as const;
export const LIVE_PATIENT_TABS = ["evoluciones", "historial", "odontograma", "periodontograma", "imagenes", "cadcam", "productos", "endodoncia", "implantologia", "ortodoncia", "presupuestos", "pagos", "aranceles"] as const;
export const liveNavigationNames = new Set(["open_section", "open_patient_record", "open_agenda_date", "shift_agenda", "open_received_file"]);

export type LiveNavigation = { kind: "section"; section: string } | { kind: "patient"; patientId: number; tab: string; evolutionIds?: number[]; expandAll?: boolean; imageId?: number; tooth?: number } | { kind: "agenda"; day: string; view: "day" | "week" } | { kind: "agenda_shift"; direction: "next" | "previous"; unit: "day" | "week" } | { kind: "received_file"; imageId: number; mode: "medico" | "imagen" };

/** Los números sueltos siguen la numeración chilena; FDI explícito admite punto o coma (2.6). */
export function parseLiveTooth(value: unknown, numbering?: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const token = String(value).trim();
  if (numbering === "fdi" || /^[1-8][.,][1-8]$/.test(token)) {
    const match = token.match(/^([1-8])[.,]([1-8])$/);
    if (!match) return null;
    const tooth = Number(match[1]) * 10 + Number(match[2]);
    return isFdiTooth(tooth) ? tooth : null;
  }
  if (numbering !== undefined && numbering !== "chile") return null;
  return chileToFdiTooth(token);
}

/** Valida los argumentos que propone el modelo; devuelve null si no corresponden a una pantalla conocida. */
export function parseLiveNavigation(name: string, args: unknown): LiveNavigation | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const value = args as Record<string, unknown>;
  if (name === "open_section") {
    return typeof value.section === "string" && (LIVE_SECTIONS as readonly string[]).includes(value.section) ? { kind: "section", section: value.section } : null;
  }
  if (name === "open_agenda_date") {
    if (typeof value.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.day)) return null;
    const date = new Date(value.day + "T12:00:00Z");
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value.day) return null;
    return value.view === "day" || value.view === "week" ? { kind: "agenda", day: value.day, view: value.view } : null;
  }
  if (name === "shift_agenda") {
    return (value.direction === "next" || value.direction === "previous") && (value.unit === "day" || value.unit === "week") ? { kind: "agenda_shift", direction: value.direction, unit: value.unit } : null;
  }
  if (name === "open_received_file") {
    const imageId = Number(value.imageId), mode = value.mode;
    return Number.isSafeInteger(imageId) && imageId > 0 && (mode === "medico" || mode === "imagen") ? { kind: "received_file", imageId, mode } : null;
  }
  if (name === "open_patient_record") {
    const patientId = Number(value.patientId);
    const tab = value.tab === undefined || value.tab === null || value.tab === "" ? "evoluciones" : value.tab;
    if (!Number.isSafeInteger(patientId) || patientId <= 0 || typeof tab !== "string" || !(LIVE_PATIENT_TABS as readonly string[]).includes(tab)) return null;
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

export const liveNavigationFunctions = [
  {
    type: "function" as const, name: "open_agenda_date", strict: false,
    description: "Abre la agenda de SpeakDent en un día o una semana concretos, incluida una cita de sábado o domingo. Si el profesional dice una fecha, usa esta función para mostrarla en pantalla, además de consultar list_agenda para responder sobre citas.",
    parameters: { type: "object", properties: { day: { type: "string", description: "Fecha solicitada AAAA-MM-DD, hora de Chile" }, view: { type: "string", enum: ["day", "week"], description: "day para Día por box; week para Semana" } }, required: ["day", "view"], additionalProperties: false },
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
    description: "Muestra en la pantalla de SpeakDent una sección de la aplicación (por ejemplo Agenda, Pacientes o Presupuestos). Úsala cuando el profesional pida ver, abrir o ir a una sección.",
    parameters: { type: "object", properties: { section: { type: "string", enum: [...LIVE_SECTIONS], description: "Sección que se mostrará" } }, required: ["section"], additionalProperties: false },
  },
  {
    type: "function" as const,
    name: "open_patient_record",
    strict: false,
    description: "Abre la ficha. Para una radiografía o tomografía, usa list_patient_images y imageId exacto con tab imagenes; si hay varias opciones, pregunta cuál abrir. Para enfocar una pieza usa tab odontograma o periodontograma y tooth. Los números sueltos se interpretan como numeración chilena (p. ej. 14); FDI se dicta con punto (p. ej. 2.6). Solo selecciona y muestra; no cambia datos. Para evoluciones usa evolutionIds o expandAll.",
    parameters: { type: "object", properties: { patientId: { type: "integer", minimum: 1, description: "ID de la ficha devuelto por find_patient" }, tab: { type: "string", enum: [...LIVE_PATIENT_TABS], description: "Pestaña de la ficha; evoluciones si no se indica" }, evolutionIds: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 30, description: "Evoluciones que se mostrarán desplegadas" }, expandAll: { type: "boolean", description: "Desplegar todas las evoluciones" }, imageId: { type: "integer", minimum: 1, description: "ID exacto devuelto por list_patient_images, solo con tab imagenes" }, tooth: { type: "string", description: "Número chileno (14) o FDI explícito (2.6)" }, numbering: { type: "string", enum: ["chile", "fdi"], description: "Sistema para número sin punto; por defecto Chile" } }, required: ["patientId"], additionalProperties: false },
  },
];
