// Navegación por voz de GPT-Live: funciones que se ejecutan en el navegador, sin leer ni cambiar datos.
// La aplicación solo cambia de pantalla; los datos que se muestran siguen sujetos a los permisos de siempre.
export const LIVE_SECTIONS = ["Inicio", "Resumen", "Dashboard", "Pacientes", "Agenda", "Controles", "Presupuestos", "Caja", "Pagos", "Imagenología recibida", "Exámenes y pases", "Aranceles", "Configuración", "Documentación", "Inventario"] as const;
export const LIVE_PATIENT_TABS = ["evoluciones", "historial", "odontograma", "periodontograma", "imagenes", "cadcam", "productos", "endodoncia", "implantologia", "ortodoncia", "presupuestos", "pagos", "aranceles"] as const;
export const liveNavigationNames = new Set(["open_section", "open_patient_record", "open_agenda_date", "shift_agenda"]);

export type LiveNavigation = { kind: "section"; section: string } | { kind: "patient"; patientId: number; tab: string; evolutionIds?: number[]; expandAll?: boolean; imageId?: number } | { kind: "agenda"; day: string; view: "day" | "week" } | { kind: "agenda_shift"; direction: "next" | "previous"; unit: "day" | "week" };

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
  if (name === "open_patient_record") {
    const patientId = Number(value.patientId);
    const tab = value.tab === undefined || value.tab === null || value.tab === "" ? "evoluciones" : value.tab;
    if (!Number.isSafeInteger(patientId) || patientId <= 0 || typeof tab !== "string" || !(LIVE_PATIENT_TABS as readonly string[]).includes(tab)) return null;
    const ids = Array.isArray(value.evolutionIds) ? value.evolutionIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 30) : [];
    const expandAll = value.expandAll === true;
    const imageId = value.imageId === undefined ? undefined : Number(value.imageId);
    if (imageId !== undefined && (!Number.isSafeInteger(imageId) || imageId <= 0 || tab !== "imagenes")) return null;
    if (imageId !== undefined && (ids.length || expandAll)) return null;
    if (Array.isArray(value.evolutionIds) && ids.length !== value.evolutionIds.length && !ids.length) return null;
    // Pedir evoluciones concretas o desplegarlas todas lleva a la pestaña Evoluciones.
    const target: LiveNavigation = { kind: "patient", patientId, tab: ids.length || expandAll ? "evoluciones" : tab };
    if (ids.length) target.evolutionIds = ids;
    if (expandAll) target.expandAll = true;
    if (imageId !== undefined) target.imageId = imageId;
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
    description: "Abre la ficha del paciente. Para abrir una radiografía o tomografía específica en el visor consulta list_patient_images y pasa el imageId exacto con tab imagenes. Si hay varias y no indicó cuál, primero enumera sus tipos y pregunta cuál abrir; no elijas por tu cuenta. Para evoluciones usa evolutionIds o expandAll.",
    parameters: { type: "object", properties: { patientId: { type: "integer", minimum: 1, description: "ID de la ficha devuelto por find_patient" }, tab: { type: "string", enum: [...LIVE_PATIENT_TABS], description: "Pestaña de la ficha; evoluciones si no se indica" }, evolutionIds: { type: "array", items: { type: "integer", minimum: 1 }, maxItems: 30, description: "Evoluciones que se mostrarán desplegadas" }, expandAll: { type: "boolean", description: "Desplegar todas las evoluciones" }, imageId: { type: "integer", minimum: 1, description: "ID exacto devuelto por list_patient_images, solo con tab imagenes" } }, required: ["patientId"], additionalProperties: false },
  },
];
