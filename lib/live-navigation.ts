// Navegación por voz de GPT-Live: funciones que se ejecutan en el navegador, sin leer ni cambiar datos.
// La aplicación solo cambia de pantalla; los datos que se muestran siguen sujetos a los permisos de siempre.
export const LIVE_SECTIONS = ["Inicio", "Resumen", "Dashboard", "Pacientes", "Agenda", "Controles", "Presupuestos", "Caja", "Pagos", "Imagenología recibida", "Exámenes y pases", "Aranceles", "Configuración", "Documentación", "Inventario"] as const;
export const LIVE_PATIENT_TABS = ["evoluciones", "historial", "odontograma", "periodontograma", "imagenes", "cadcam", "productos", "endodoncia", "implantologia", "ortodoncia", "presupuestos", "pagos", "aranceles"] as const;
export const liveNavigationNames = new Set(["open_section", "open_patient_record"]);

export type LiveNavigation = { kind: "section"; section: string } | { kind: "patient"; patientId: number; tab: string };

/** Valida los argumentos que propone el modelo; devuelve null si no corresponden a una pantalla conocida. */
export function parseLiveNavigation(name: string, args: unknown): LiveNavigation | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const value = args as Record<string, unknown>;
  if (name === "open_section") {
    return typeof value.section === "string" && (LIVE_SECTIONS as readonly string[]).includes(value.section) ? { kind: "section", section: value.section } : null;
  }
  if (name === "open_patient_record") {
    const patientId = Number(value.patientId);
    const tab = value.tab === undefined || value.tab === null || value.tab === "" ? "evoluciones" : value.tab;
    if (!Number.isSafeInteger(patientId) || patientId <= 0 || typeof tab !== "string" || !(LIVE_PATIENT_TABS as readonly string[]).includes(tab)) return null;
    return { kind: "patient", patientId, tab };
  }
  return null;
}

export const liveNavigationFunctions = [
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
    description: "Abre en pantalla la ficha clínica de un paciente, en la pestaña pedida (evoluciones, historial, odontograma, periodontograma, imagenes, presupuestos, pagos, etc.). Identifica antes al paciente con find_patient y usa su patientId. Úsala cuando el profesional pida ver o mostrar algo de una ficha.",
    parameters: { type: "object", properties: { patientId: { type: "integer", minimum: 1, description: "ID de la ficha devuelto por find_patient" }, tab: { type: "string", enum: [...LIVE_PATIENT_TABS], description: "Pestaña de la ficha; evoluciones si no se indica" } }, required: ["patientId"], additionalProperties: false },
  },
];
