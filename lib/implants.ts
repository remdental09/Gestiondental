/**
 * Implantología: una ficha por implante (pieza, etapa e historial, medidas, conexión, etiqueta e imágenes). Puro (sin DOM ni base de datos).
 * Principios: escribir lo mínimo, la app propone desde la etiqueta o el odontograma y el profesional confirma.
 * Un dato no informado queda vacío; no se deducen medidas, marcas, conexiones ni estados clínicos.
 */
import { cleanTooth, isDay } from "./biomedical-products.ts";
import { pieceSummary, type Piece } from "./implant-pieces.ts";

/** Todas las etapas en su orden. `retired`: ya no se ofrece, pero lo que se marcó se conserva (no se convierte en otra etapa). */
const ALL_PHASES = [
  { id: "evaluacion", label: "Evaluación" },
  { id: "plan", label: "Plan" },
  { id: "cirugia", label: "Cirugía" },
  { id: "cicatrizacion", label: "Cicatrización y controles" },
  { id: "osteointegracion", label: "Osteointegración", retired: true },
  { id: "conexion", label: "Conexión de implante" },
  { id: "rehabilitacion", label: "Rehabilitación" },
  { id: "mantencion", label: "Mantención" },
] as const;
/** "" = sin registrar. */
export type ImplantPhase = typeof ALL_PHASES[number]["id"] | "";
/** Etapas que se ofrecen, más las retiradas que este implante ya tenga marcadas. */
export const stageOptions = (marked: readonly string[] = []) => ALL_PHASES.filter(item => !("retired" in item) || marked.includes(item.id));
export const phaseLabel = (id: string) => ALL_PHASES.find(item => item.id === id)?.label ?? "Sin etapa registrada";

export type RecordedPhase = Exclude<ImplantPhase, "">;
export const isPhase = (value: unknown): value is RecordedPhase => ALL_PHASES.some(item => item.id === value);

export const PHASE_DESCRIPTIONS: Partial<Record<RecordedPhase, string>> = {
  evaluacion: "Registra hallazgos y antecedentes pertinentes para este implante.",
  plan: "Define por separado el momento de instalación, el protocolo de carga y la restauración prevista. Los datos de cirugía se registran después como datos reales.",
  cirugia: "Instalación y datos confirmados del implante colocado. Las medidas y la trazabilidad existentes se conservan aquí.",
  cicatrizacion: "Usa esta etapa para controles repetidos durante la cicatrización. Cada evolución puede llevar su propia fecha.",
  osteointegracion: "Etapa histórica conservada tal como fue registrada.",
  conexion: "Registro de la conexión clínica y/o colocación del cicatrizador. El tipo de conexión protésica del implante es un dato aparte.",
  rehabilitacion: "Restauración o carga protésica. El protocolo previsto se define en Plan.",
  mantencion: "Controles posteriores. Registra cada visita como una nueva evolución con su fecha.",
};

export const PLACEMENT_TIMINGS = ["inmediata", "temprana", "diferida", "por_definir"] as const;
export const LOADING_PROTOCOLS = ["inmediata_funcional", "inmediata_no_funcional", "temprana", "convencional", "por_definir"] as const;
export const RESTORATION_TYPES = ["corona_unitaria", "puente_fijo", "arcada_completa_fija", "sobredentadura", "por_definir"] as const;
export type ImplantTreatmentPlan = {
  placementTiming: typeof PLACEMENT_TIMINGS[number] | "";
  loadingProtocol: typeof LOADING_PROTOCOLS[number] | "";
  restorationType: typeof RESTORATION_TYPES[number] | "";
  plannedBrand: string;
  plannedSystem: string;
  plannedDiameter: number | null;
  plannedLength: number | null;
  alternative: string;
};
export const emptyImplantTreatmentPlan = (): ImplantTreatmentPlan => ({
  placementTiming: "", loadingProtocol: "", restorationType: "", plannedBrand: "", plannedSystem: "",
  plannedDiameter: null, plannedLength: null, alternative: "",
});

export function cleanImplantTreatmentPlan(input: unknown): { plan: ImplantTreatmentPlan } | { error: string } {
  const data = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  for (const [key, values, label] of [
    ["placementTiming", PLACEMENT_TIMINGS, "momento de instalación"],
    ["loadingProtocol", LOADING_PROTOCOLS, "protocolo de carga"],
    ["restorationType", RESTORATION_TYPES, "restauración prevista"],
  ] as const) if (data[key] !== undefined && data[key] !== "" && !values.includes(data[key] as never)) return { error: `Revisa el campo ${label}.` };
  const plannedDiameter = measure(data.plannedDiameter, 1.5, 8, 2);
  if (plannedDiameter === undefined) return { error: "Revisa el diámetro planificado (1,5 a 8 mm)." };
  const plannedLength = measure(data.plannedLength, 3, 60, 1);
  if (plannedLength === undefined) return { error: "Revisa el largo planificado (3 a 60 mm)." };
  return { plan: {
    placementTiming: PLACEMENT_TIMINGS.includes(data.placementTiming as typeof PLACEMENT_TIMINGS[number]) ? data.placementTiming as ImplantTreatmentPlan["placementTiming"] : "",
    loadingProtocol: LOADING_PROTOCOLS.includes(data.loadingProtocol as typeof LOADING_PROTOCOLS[number]) ? data.loadingProtocol as ImplantTreatmentPlan["loadingProtocol"] : "",
    restorationType: RESTORATION_TYPES.includes(data.restorationType as typeof RESTORATION_TYPES[number]) ? data.restorationType as ImplantTreatmentPlan["restorationType"] : "",
    plannedBrand: text(data.plannedBrand, 80), plannedSystem: text(data.plannedSystem, 80), plannedDiameter, plannedLength,
    alternative: text(data.alternative, 500),
  } };
}

export function parseImplantTreatmentPlan(raw: unknown): ImplantTreatmentPlan {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
    const result = cleanImplantTreatmentPlan(parsed);
    return "plan" in result ? result.plan : emptyImplantTreatmentPlan();
  } catch { return emptyImplantTreatmentPlan(); }
}

export function implantTreatmentPlanHasData(plan: ImplantTreatmentPlan): boolean {
  return Boolean(plan.placementTiming || plan.loadingProtocol || plan.restorationType || plan.plannedBrand || plan.plannedSystem
    || plan.plannedDiameter !== null || plan.plannedLength !== null || plan.alternative);
}

export const PERI_IMPLANT_SITES = ["mv", "v", "dv", "ml", "l", "dl"] as const;
export type PeriImplantSite = typeof PERI_IMPLANT_SITES[number];
export type PeriImplantSiteReading = { probingDepth: number | null; mucosalMargin: number | null; bleeding: boolean | null; suppuration: boolean | null };
export type PeriImplantMeasurements = { sites: Record<PeriImplantSite, PeriImplantSiteReading>; keratinizedWidth: number | null; plaque: boolean | null };
export type PeriImplantAssessmentRecord = PeriImplantMeasurements & { id: number; implantId: number | null; tooth: string; date: string; note: string; createdAt: string };

const emptyPeriImplantMeasurements = (): PeriImplantMeasurements => ({
  sites: Object.fromEntries(PERI_IMPLANT_SITES.map(site => [site, { probingDepth: null, mucosalMargin: null, bleeding: null, suppuration: null }])) as Record<PeriImplantSite, PeriImplantSiteReading>,
  keratinizedWidth: null, plaque: null,
});
function signedMeasure(value: unknown, min: number, max: number): number | null | undefined {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  const raw = typeof value === "number" ? value : typeof value === "string" && /^\s*-?\d+(?:[.,]\d+)?\s*$/.test(value) ? Number(value.trim().replace(",", ".")) : NaN;
  if (!Number.isFinite(raw) || raw < min || raw > max) return undefined;
  return Math.round(raw * 10) / 10;
}
function cleanBoolean(value: unknown): boolean | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (value === true || value === "si") return true;
  if (value === false || value === "no") return false;
  return undefined;
}

/** Mediciones estructuradas; no calcula diagnóstico ni interpreta los hallazgos. */
export function cleanPeriImplantAssessment(input: unknown, today: string): { date: string; measurements: PeriImplantMeasurements; note: string } | { error: string } {
  const data = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const date = typeof data.date === "string" ? data.date.trim() : "";
  if (date && (!isDay(date) || date > today)) return { error: "Revisa la fecha del control periimplantario." };
  const rawSites = data.sites && typeof data.sites === "object" && !Array.isArray(data.sites) ? data.sites as Record<string, unknown> : {};
  const measurements = emptyPeriImplantMeasurements();
  for (const site of PERI_IMPLANT_SITES) {
    const raw = rawSites[site] && typeof rawSites[site] === "object" ? rawSites[site] as Record<string, unknown> : {};
    const probingDepth = measure(raw.probingDepth, 0, 15, 1);
    const mucosalMargin = signedMeasure(raw.mucosalMargin, -10, 10);
    const bleeding = cleanBoolean(raw.bleeding), suppuration = cleanBoolean(raw.suppuration);
    if (probingDepth === undefined) return { error: `Revisa el sondaje del sitio ${site.toUpperCase()} (0 a 15 mm).` };
    if (mucosalMargin === undefined) return { error: `Revisa el margen mucoso del sitio ${site.toUpperCase()} (-10 a 10 mm).` };
    if (bleeding === undefined || suppuration === undefined) return { error: `Revisa los datos de sangrado o supuración del sitio ${site.toUpperCase()}.` };
    measurements.sites[site] = { probingDepth, mucosalMargin, bleeding, suppuration };
  }
  const keratinizedWidth = measure(data.keratinizedWidth, 0, 20, 1);
  const plaque = cleanBoolean(data.plaque);
  if (keratinizedWidth === undefined) return { error: "Revisa el ancho de mucosa queratinizada (0 a 20 mm)." };
  if (plaque === undefined) return { error: "Revisa el registro de placa." };
  const note = cleanStageNote(data.note);
  const hasData = keratinizedWidth !== null || plaque !== null || note || Object.values(measurements.sites).some(site => Object.values(site).some(value => value !== null));
  if (!hasData) return { error: "Registra al menos una medición u observación antes de guardar." };
  return { date, measurements: { ...measurements, keratinizedWidth, plaque }, note };
}

export function parsePeriImplantSites(raw: unknown): PeriImplantMeasurements {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
    const parsed = cleanPeriImplantAssessment({ sites: value, date: "" }, "9999-12-31");
    return "measurements" in parsed ? parsed.measurements : emptyPeriImplantMeasurements();
  } catch { return emptyPeriImplantMeasurements(); }
}

/** Evolución legible con las mediciones tal como fueron ingresadas; no añade conclusiones clínicas. */
export function periImplantAssessmentEntry(input: { tooth: string; measurements: PeriImplantMeasurements; note: string }): { title: string; body: string } {
  const sites = PERI_IMPLANT_SITES.flatMap(site => {
    const value = input.measurements.sites[site];
    const details = [value.probingDepth !== null ? `sondaje ${mm(value.probingDepth)} mm` : "",
      value.mucosalMargin !== null ? `margen mucoso ${mm(value.mucosalMargin)} mm` : "",
      value.bleeding !== null ? `sangrado: ${value.bleeding ? "sí" : "no"}` : "",
      value.suppuration !== null ? `supuración: ${value.suppuration ? "sí" : "no"}` : ""].filter(Boolean);
    return details.length ? [`${site.toUpperCase()}: ${details.join("; ")}`] : [];
  });
  const body = ["Control periimplantario", ...sites,
    input.measurements.keratinizedWidth !== null ? `Ancho de mucosa queratinizada: ${mm(input.measurements.keratinizedWidth)} mm` : "",
    input.measurements.plaque !== null ? `Placa visible: ${input.measurements.plaque ? "sí" : "no"}` : "",
    input.note ? `Observaciones: ${input.note}` : ""].filter(Boolean).join("\n");
  return { title: `Implantología · pieza ${cleanTooth(input.tooth) || input.tooth} · Control periimplantario`, body };
}

/** Aide à vérifier la séquence sans empêcher les protocoles en un temps ni la saisie rétrospective. */
export function stageSequenceWarning(phase: string, marks: Partial<Record<RecordedPhase, string>>, plan: ImplantTreatmentPlan = emptyImplantTreatmentPlan()): string {
  if (["cicatrizacion", "conexion", "rehabilitacion", "mantencion"].includes(phase) && marks.cirugia === undefined)
    return "No hay una cirugía/instalación registrada. Si ocurrió, puedes anotarla después; el flujo no bloquea los casos retrospectivos.";
  if (phase === "rehabilitacion" && (plan.loadingProtocol === "temprana" || plan.loadingProtocol === "convencional") && marks.conexion === undefined)
    return "El plan indica carga temprana o convencional y no aparece registrado el descubrimiento/cicatrizador. Revisa si corresponde anotarlo antes de la rehabilitación.";
  return "";
}

export const IMPLANT_CONNECTIONS = [
  { id: "hexagono-externo", label: "Hexágono externo", text: "Conexión hexágono externo" },
  { id: "hexagono-interno", label: "Hexágono interno", text: "Conexión hexágono interno" },
  { id: "conica", label: "Cónica (cono Morse)", text: "Conexión cónica" },
  { id: "otra", label: "Otra", text: "Otra conexión" },
] as const;
/** "" = sin registrar. */
export type ImplantConnection = typeof IMPLANT_CONNECTIONS[number]["id"] | "";
/** Frase para el recuadro y el respaldo («Conexión cónica»); vacía si no está registrada. */
export const connectionText = (id: string) => IMPLANT_CONNECTIONS.find(item => item.id === id)?.text ?? "";

export type KnownConnection = { brand: string; system: string; connection: string };
const same = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
/**
 * La conexión que el profesional ya confirmó para la misma marca y sistema (la lista viene de la más reciente a la más antigua).
 * Es solo una propuesta: no se escribe sin que la toque. Sin marca no se propone nada.
 */
export function suggestConnection(known: KnownConnection[], brand: string, system: string): ImplantConnection {
  if (!same(brand)) return "";
  const found = known.find(item => connectionText(item.connection) && same(item.brand) === same(brand) && same(item.system) === same(system));
  return (found?.connection ?? "") as ImplantConnection;
}

export const IMPLANT_VIEWS = ["Panorámica", "Transversal", "Axial", "Vista 3D", "Radiografía", "Foto clínica"] as const;
export type ImplantView = typeof IMPLANT_VIEWS[number];
export const imageKindForView = (view: ImplantView) => view === "Radiografía" ? "Radiografía" as const : view === "Foto clínica" ? "Foto clínica" as const : "Captura CBCT" as const;
/** Lo que no es un corte de tomografía no se pasa por el recorte de ventanas del visor. */
export const isCutView = (view: ImplantView) => view !== "Radiografía" && view !== "Foto clínica";
export const MAX_IMPLANT_IMAGES = 40;
export const MAX_IMPLANTS_PER_PATIENT = 80;

export const COMMON_DIAMETERS = [3, 3.3, 3.5, 3.75, 4, 4.1, 4.3, 4.5, 4.8, 5, 6];
export const COMMON_LENGTHS = [6, 8, 8.5, 10, 11.5, 12, 13, 14, 16];

/** Arcadas como se ven en pantalla (FDI compacto). */
export const UPPER_ARCH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER_ARCH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export type ImplantFields = {
  tooth: string; phase: ImplantPhase; brand: string; system: string; connection: ImplantConnection;
  diameter: number | null; length: number | null; placedOn: string; torque: number | null; isq: number | null;
  productId: number | null; note: string; treatmentPlan: ImplantTreatmentPlan;
};
/** `stage`: la fase donde se agregó; sin él, la imagen es del implante en general. */
export type ImplantImage = { imageId: number; view: ImplantView; stage?: RecordedPhase };
/** Paso por una etapa. `date` AAAA-MM-DD, o vacío si no se sabe cuándo fue. */
export type PhaseEntry = { phase: RecordedPhase; date: string };
export const MAX_PHASE_HISTORY = 40;
/** `history` guarda las etapas marcadas y su fecha; la actual (`phase`) es la más avanzada. */
export type Implant = ImplantFields & { id: number; images: ImplantImage[]; history: PhaseEntry[]; stageNotes: StageNotes };
/** Nota escrita en cada fase. */
export type StageNotes = Partial<Record<RecordedPhase, string>>;
/** Límite de lo que se escribe de una sola vez en el cuadro de «agregar» (cada entrada queda como una evolución propia). */
export const MAX_STAGE_NOTE = 1000;
/**
 * Límite del acumulado interno de la fase (todo lo agregado alguna vez, para diferenciar lo nuevo y para el
 * respaldo si la fase no tiene evoluciones propias). Ya no es un campo editable de una vez: cortarlo en
 * MAX_STAGE_NOTE bloquearía agregar algo nuevo apenas la suma se acercara a eso.
 */
export const MAX_STAGE_NOTE_TOTAL = 20000;

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Pieza permanente FDI con punto («3.6»); los implantes no se registran en piezas temporales. */
export function implantTooth(value: unknown): string {
  const tooth = cleanTooth(value);
  return /^[1-4]\./.test(tooth) ? tooth : "";
}

/** Acepta coma decimal. null = no informado; undefined = fuera de rango o ilegible (se avisa, no se descarta en silencio). */
function measure(value: unknown, min: number, max: number, decimals: number): number | null | undefined {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  const raw = typeof value === "number" ? value : typeof value === "string" && /^\s*\d+(?:[.,]\d+)?\s*$/.test(value) ? Number(value.trim().replace(",", ".")) : NaN;
  if (!Number.isFinite(raw) || raw < min || raw > max) return undefined;
  const factor = 10 ** decimals;
  return Math.round(raw * factor) / factor;
}

export function cleanImplantFields(input: Record<string, unknown>, today: string): { fields: ImplantFields } | { error: string } {
  const tooth = implantTooth(input.tooth);
  if (!tooth) return { error: "Elige la pieza del implante." };
  const diameter = measure(input.diameter, 1.5, 8, 2);
  if (diameter === undefined) return { error: "Revisa el diámetro (1,5 a 8 mm)." };
  const length = measure(input.length, 3, 60, 1);
  if (length === undefined) return { error: "Revisa el largo (3 a 60 mm)." };
  const torque = measure(input.torque, 0, 150, 0);
  if (torque === undefined) return { error: "Revisa el torque (0 a 150 Ncm)." };
  const isq = measure(input.isq, 1, 100, 0);
  if (isq === undefined) return { error: "Revisa el ISQ (1 a 100)." };
  const placed = typeof input.placedOn === "string" ? input.placedOn.trim() : "";
  if (placed && (!isDay(placed) || placed > today)) return { error: "La fecha de instalación no puede ser futura." };
  const productId = Number(input.productId);
  const treatmentPlan = cleanImplantTreatmentPlan(input.treatmentPlan);
  if ("error" in treatmentPlan) return treatmentPlan;
  return {
    fields: {
      tooth, phase: isPhase(input.phase) ? input.phase : "",
      brand: text(input.brand, 80), system: text(input.system, 80),
      connection: IMPLANT_CONNECTIONS.some(item => item.id === input.connection) ? input.connection as ImplantConnection : "", diameter, length, placedOn: placed, torque, isq,
      productId: Number.isSafeInteger(productId) && productId > 0 ? productId : null, note: text(input.note, 600), treatmentPlan: treatmentPlan.plan,
    },
  };
}

export function cleanImplantImage(input: unknown): ImplantImage | null {
  if (!input || typeof input !== "object") return null;
  const { imageId, view, stage } = input as { imageId?: unknown; view?: unknown; stage?: unknown };
  const id = Number(imageId);
  if (!Number.isSafeInteger(id) || id < 1 || !IMPLANT_VIEWS.includes(view as ImplantView)) return null;
  return { imageId: id, view: view as ImplantView, ...(isPhase(stage) ? { stage } : {}) };
}

/** Lee la lista guardada; lo dañado o repetido se omite. */
export function parseImplantImages(raw: string): ImplantImage[] {
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    const seen = new Set<number>();
    return list.flatMap(item => { const image = cleanImplantImage(item); if (!image || seen.has(image.imageId)) return []; seen.add(image.imageId); return [image]; }).slice(0, MAX_IMPLANT_IMAGES);
  } catch { return []; }
}

/** Nota de varias líneas: se conservan los saltos; el resto de los caracteres de control se quita. */
export const cleanStageNote = (value: unknown): string =>
  typeof value === "string" ? value.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().slice(0, MAX_STAGE_NOTE_TOTAL) : "";

/** Lee las notas guardadas; lo dañado o de una fase desconocida se omite. */
export function parseStageNotes(raw: unknown): StageNotes {
  try {
    const data = JSON.parse(String(raw)) as Record<string, unknown> | null;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(ALL_PHASES.flatMap(item => { const note = cleanStageNote(data[item.id]); return note ? [[item.id, note]] : []; }));
  } catch { return {}; }
}

/** Escribe, corrige o borra (vacía) la nota de una fase. `was` es la que mostraba la pantalla: si cambió en otro lado, no se pisa. */
export function setStageNote(raw: unknown, change: unknown): { notes: StageNotes } | { error: string; stale?: boolean } {
  const { phase, was, note } = (change ?? {}) as { phase?: unknown; was?: unknown; note?: unknown };
  if (!isPhase(phase) || typeof note !== "string") return { error: "Nota no válida." };
  if (note.trim().length > MAX_STAGE_NOTE_TOTAL) return { error: `La fase ya acumuló demasiado: no se puede agregar más.` };
  const notes = parseStageNotes(raw);
  if ((notes[phase] ?? "") !== cleanStageNote(was)) return { error: "La nota de esta fase cambió en otro lado. Revísala y guarda otra vez.", stale: true };
  const next = cleanStageNote(note);
  if (next) notes[phase] = next; else delete notes[phase];
  return { notes };
}

const historyDay = (value: unknown, today?: string): value is string => value === "" || (typeof value === "string" && isDay(value) && (!today || value <= today));

/** Lee el historial guardado; lo dañado se omite. */
export function parseHistory(raw: unknown): PhaseEntry[] {
  try {
    const list = JSON.parse(String(raw)) as unknown;
    if (!Array.isArray(list)) return [];
    return list.flatMap(item => {
      const { phase, date } = (item ?? {}) as { phase?: unknown; date?: unknown };
      return isPhase(phase) && historyDay(date) ? [{ phase, date }] : [];
    }).slice(-MAX_PHASE_HISTORY);
  } catch { return []; }
}

type Staged = { phase: string; placedOn: string };
/**
 * Historial después de guardar la ficha. Una etapa que llega por aquí (ficha nueva) queda sin fecha porque nadie la informó;
 * la cirugía usa la fecha de instalación si está. Las fechas de etapa se anotan con `setStage`.
 * La etapa que un implante ya tenía antes de existir el historial se conserva sin inventarle fecha.
 * La entrada de cirugía que repetía la fecha de instalación la sigue cuando esta se corrige.
 */
export function recordPhase(history: PhaseEntry[], before: Staged, after: Staged): PhaseEntry[] {
  let list = before.placedOn === after.placedOn ? history
    : history.map(entry => entry.phase === "cirugia" && entry.date === before.placedOn ? { ...entry, date: after.placedOn } : entry);
  if (!isPhase(after.phase) || after.phase === before.phase) return list;
  if (!list.length && isPhase(before.phase)) list = [{ phase: before.phase, date: before.phase === "cirugia" ? after.placedOn : "" }];
  if (list.at(-1)?.phase === after.phase) return list;
  return [...list, { phase: after.phase, date: after.phase === "cirugia" ? after.placedOn : "" }].slice(-MAX_PHASE_HISTORY);
}

const EDITABLE = ["tooth", "phase", "brand", "system", "connection", "diameter", "length", "placedOn", "torque", "isq", "productId", "note", "treatmentPlan"] as const;
/**
 * Corrección de una ficha que pudo quedar atrás: `base` es lo que la pantalla tenía antes de escribir. Lo que no se tocó conserva lo
 * guardado; si la etapa o la conexión cambiaron a la vez aquí y en otro lado, no se guarda y se avisa.
 * Una pantalla antigua no envía `base` (ni conexión): se guarda lo que manda y la conexión se conserva.
 */
export function mergeImplantEdit(current: Record<string, unknown>, body: Record<string, unknown>): { input: Record<string, unknown> } | { error: string } {
  const base = body.base && typeof body.base === "object" ? body.base as Record<string, unknown> : null;
  const input: Record<string, unknown> = { ...body };
  if (base) {
    const samePlan = (a: unknown, b: unknown) => {
      const left = cleanImplantTreatmentPlan(a), right = cleanImplantTreatmentPlan(b);
      return "plan" in left && "plan" in right ? JSON.stringify(left.plan) === JSON.stringify(right.plan) : JSON.stringify(a) === JSON.stringify(b);
    };
    for (const field of ["phase", "connection", "treatmentPlan"] as const) {
      const currentValue = field === "treatmentPlan" ? parseImplantTreatmentPlan(current.treatmentPlan) : current[field];
      const same = field === "treatmentPlan" ? samePlan : (a: unknown, b: unknown) => a === b;
      if (!same(body[field], base[field]) && !same(currentValue, base[field]) && !same(currentValue, body[field]))
        return { error: `${field === "phase" ? "La etapa" : field === "connection" ? "La conexión" : "El plan"} de este implante cambió mientras la ficha estaba abierta. Revísalo y guarda otra vez.` };
    }
    for (const field of EDITABLE) {
      const same = field === "treatmentPlan" ? samePlan : (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      if (same(body[field], base[field])) input[field] = field === "treatmentPlan" ? parseImplantTreatmentPlan(current.treatmentPlan) : current[field];
    }
  }
  if (input.connection === undefined) input.connection = current.connection;
  if (input.treatmentPlan === undefined) input.treatmentPlan = parseImplantTreatmentPlan(current.treatmentPlan);
  return { input };
}

/** Etapas marcadas de un implante con su fecha ("" = sin fecha). La fecha de la cirugía es la de instalación. */
export function stageMarks(history: PhaseEntry[], phase: string, placedOn: string): Partial<Record<RecordedPhase, string>> {
  const marks: Partial<Record<RecordedPhase, string>> = {};
  for (const entry of history) marks[entry.phase] = entry.date;
  if (isPhase(phase)) marks[phase] ??= "";
  if (marks.cirugia === "" && placedOn) marks.cirugia = placedOn;
  return marks;
}

/** Fase que debe abrir el implantograma: la más avanzada marcada o Evaluación si aún no hay ninguna. */
export function currentImplantStage(item: { history: PhaseEntry[]; phase: string; placedOn: string }): RecordedPhase {
  const marks = stageMarks(item.history, item.phase, item.placedOn);
  return stageOptions(Object.keys(marks)).filter(stage => marks[stage.id] !== undefined).at(-1)?.id ?? (item.placedOn ? "cirugia" : "evaluacion");
}

/** `was` es lo que mostraba la pantalla para esa etapa: su fecha, "" si estaba sin fecha o null si no estaba marcada. */
export type StageChange = { phase: RecordedPhase; was: string | null } & ({ date: string } | { remove: true });

/**
 * Marca una etapa con su fecha (en cualquier orden), corrige la fecha o quita la marca. La etapa actual es la más avanzada marcada.
 * Si la etapa cambió en otro lado desde que se vio, no se toca nada.
 */
export function setStage(history: PhaseEntry[], current: Staged, change: unknown, today: string): { history: PhaseEntry[]; phase: RecordedPhase | ""; placedOn: string } | { error: string; stale?: boolean } {
  const { phase, was, date, remove } = (change ?? {}) as { phase?: unknown; was?: unknown; date?: unknown; remove?: unknown };
  if (!isPhase(phase)) return { error: "Etapa no válida." };
  const marks = stageMarks(history, current.phase, current.placedOn);
  if (was !== (marks[phase] ?? null)) return { error: "Esa etapa cambió. Revísala e intenta otra vez.", stale: true };
  let placedOn = current.placedOn;
  if (remove === true) {
    if (marks[phase] === undefined) return { error: "Esa etapa no estaba marcada." };
    delete marks[phase];
    if (phase === "cirugia") placedOn = "";
  } else {
    if (!historyDay(date, today)) return { error: "La fecha de la etapa no puede ser futura." };
    marks[phase] = date;
    if (phase === "cirugia") placedOn = date;
  }
  const list = ALL_PHASES.flatMap(item => { const day = marks[item.id]; return day === undefined ? [] : [{ phase: item.id, date: day }]; });
  return { history: list, phase: list.at(-1)?.phase ?? "", placedOn };
}

/**
 * La ficha del implante dice que ya está en boca (cirugía o una etapa posterior, o fecha de instalación) pero el odontograma
 * aún no lo muestra: se propone marcarlo, con la fecha de instalación si se conoce. Nunca se marca solo.
 */
export function implantNotInChart(item: { tooth: string; history: PhaseEntry[]; phase: string; placedOn: string }, teeth: Record<number, string>): { tooth: number; date: string } | null {
  const tooth = Number(item.tooth.replace(/\D/g, ""));
  if (!tooth || ["Implante", "Implante con pilar"].includes(teeth[tooth] ?? "")) return null;
  const marks = stageMarks(item.history, item.phase, item.placedOn);
  const placed = Boolean(item.placedOn) || (["cirugia", "cicatrizacion", "osteointegracion", "conexion", "rehabilitacion", "mantencion"] as const).some(phase => marks[phase] !== undefined);
  return placed ? { tooth, date: marks.cirugia || item.placedOn } : null;
}

/** Lo que deja de figurar en el estado actual de la pieza al pasar a implante o ausente (queda en su historial). */
export function chartLosses(chart: { teeth: Record<number, string>; surfaces?: Record<number, object>; crowns?: Record<number, { material?: string; foundation?: string }>; extras?: Record<number, string[]>; missingReason?: Record<number, string> } | undefined, tooth: number): string[] {
  if (!chart) return [];
  const status = chart.teeth[tooth], crown = chart.crowns?.[tooth], faces = Object.keys(chart.surfaces?.[tooth] ?? {}), extras = chart.extras?.[tooth] ?? [];
  return [
    status && status !== "Sin hallazgos" ? `el estado «${status}»` : "",
    crown ? `la corona${crown.material ? ` de ${crown.material}` : ""}${crown.foundation === "implant" ? " sobre implante" : ""}` : "",
    faces.length ? `lo anotado en las caras ${faces.join(", ")}` : "",
    extras.length ? extras.join(", ") : "",
  ].filter(Boolean);
}

/** El hito se fecha en la instalación solo si no es anterior a otro cambio de la pieza ni a 5 años; si no, la fecha va en el detalle. */
export function implantMarkDate(chart: { history?: Array<{ tooth: number; clinicalDate?: string; recordedAt: string }> } | undefined, tooth: number, date: string, today: string): { clinicalDate?: string; historyDetail?: string } {
  if (!date) return {};
  const later = (chart?.history ?? []).some(event => event.tooth === tooth && (event.clinicalDate || event.recordedAt.slice(0, 10)) > date);
  if (!later && Number(date.slice(0, 4)) >= Number(today.slice(0, 4)) - 5) return { clinicalDate: date };
  return { historyDetail: `Instalado el ${date.split("-").reverse().join("-")}` };
}

export const mm = (value: number | null) => value === null ? "" : String(value).replace(".", ",");

/** «4,1 × 10 mm», o solo la medida registrada. */
export function implantSize(item: Pick<ImplantFields, "diameter" | "length">): string {
  return item.diameter !== null && item.length !== null ? `${mm(item.diameter)} × ${mm(item.length)} mm`
    : item.diameter !== null ? `Ø ${mm(item.diameter)} mm` : item.length !== null ? `largo ${mm(item.length)} mm` : "";
}

/** «Straumann BLT · 4,1 × 10 mm»: solo lo registrado. */
export function implantSummary(item: Pick<ImplantFields, "brand" | "system" | "diameter" | "length">): string {
  return [[item.brand, item.system].filter(Boolean).join(" "), implantSize(item)].filter(Boolean).join(" · ");
}

/** Orden de los implantes como se ven en el implantograma (arcada superior y luego inferior). */
export function archOrder<T extends { id: number; tooth: string }>(list: T[]): T[] {
  const arch = [...UPPER_ARCH, ...LOWER_ARCH].map(code => `${Math.floor(code / 10)}.${code % 10}`);
  return [...list].sort((a, b) => arch.indexOf(a.tooth) - arch.indexOf(b.tooth) || a.id - b.id);
}

/** Datos de un implante tal como salen en el respaldo y las descargas (sin las imágenes que ya se borraron). */
export type StoredImplant = Omit<ImplantFields, "phase" | "connection" | "treatmentPlan"> & { phase: string; connection: string; treatmentPlan?: string | null; history: string; id: number; images: string; stageNotes?: string | null; createdByName: string; createdAt: string; updatedAt: string };
export function backupImplant(r: StoredImplant, available?: Set<number>) {
  const treatmentPlan = parseImplantTreatmentPlan(r.treatmentPlan ?? "{}");
  return {
    id: r.id, tooth: r.tooth, phase: r.phase, history: parseHistory(r.history), brand: r.brand, system: r.system, connection: r.connection ?? "", diameter: r.diameter, length: r.length, placedOn: r.placedOn,
    torque: r.torque, isq: r.isq, productId: r.productId, note: r.note,
    images: parseImplantImages(r.images).filter(image => !available || available.has(image.imageId)),
    // Solo si hay alguna: el respaldo de un implante sin notas por fase queda igual que antes.
    ...(Object.keys(parseStageNotes(r.stageNotes ?? "")).length ? { stageNotes: parseStageNotes(r.stageNotes ?? "") } : {}),
    ...(implantTreatmentPlanHasData(treatmentPlan) ? { treatmentPlan } : {}),
    createdByName: r.createdByName, createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

export type ImplantLabel = { id: number; tooth: string; brand: string; reference: string; lot: string; serial: string; placedOn: string; model?: string; diameter?: string; length?: string };

/** Medidas de la etiqueta que sirven para la ficha del implante: solo un número simple dentro de rango. */
export function labelMeasures(label: Pick<ImplantLabel, "diameter" | "length"> | undefined): { diameter: number | null; length: number | null } {
  return { diameter: measure(label?.diameter, 1.5, 8, 2) ?? null, length: measure(label?.length, 3, 60, 1) ?? null };
}
export type ImplantSuggestion = { tooth: string; source: "etiqueta" | "odontograma"; draft: Partial<ImplantFields> };

/**
 * Fichas que se pueden crear con un toque: etiquetas de implante aún sin ficha y piezas marcadas como implante en el odontograma.
 * Son propuestas: nada se guarda hasta que el profesional confirma.
 */
export function implantSuggestions(input: {
  implants: Pick<Implant, "tooth" | "productId">[];
  labels: ImplantLabel[];
  teeth: Record<number, string>;
  crowns?: Record<number, { foundation?: string }>;
}): ImplantSuggestion[] {
  const covered = new Set(input.implants.map(item => item.tooth));
  const used = new Set(input.implants.map(item => item.productId).filter(Boolean));
  const out: ImplantSuggestion[] = [];
  for (const label of input.labels) {
    const tooth = implantTooth(label.tooth);
    if (!tooth || covered.has(tooth) || used.has(label.id)) continue;
    covered.add(tooth);
    const { diameter, length } = labelMeasures(label);
    out.push({ tooth, source: "etiqueta", draft: { tooth, brand: label.brand, placedOn: label.placedOn, productId: label.id, phase: "cirugia", ...(diameter !== null ? { diameter } : {}), ...(length !== null ? { length } : {}) } });
  }
  const chart = new Set<number>();
  for (const [key, status] of Object.entries(input.teeth)) if (/^Implante/.test(status)) chart.add(Number(key));
  for (const [key, crown] of Object.entries(input.crowns ?? {})) if (crown?.foundation === "implant") chart.add(Number(key));
  for (const code of [...chart].sort((a, b) => a - b)) {
    const tooth = implantTooth(String(code));
    if (!tooth || covered.has(tooth)) continue;
    covered.add(tooth);
    out.push({ tooth, source: "odontograma", draft: { tooth } });
  }
  return out;
}

/**
 * Lo agregado al escribir o dictar en la nota de una fase: lo que sigue a lo que ya tenía, para compilarlo en la
 * evolución general sin repetir lo ya agregado antes. Si la nota no creció a partir de la anterior (se corrigió
 * o se acortó en vez de sumarse), se compila completa: no hay forma segura de saber qué parte es nueva.
 */
export function addedStageNote(previous: string, next: string): string {
  const before = previous.trim(), after = next.trim();
  if (!after) return "";
  if (!before) return after;
  return after.startsWith(before) ? after.slice(before.length).trim() : after;
}

/**
 * Lo trabajado en una fase (marca/medidas, conexión, piezas y lo nuevo de la nota), compilado para sumarlo a la
 * evolución general del paciente: así, trabajando en implantología, queda igual a la vista en evolución, y un
 * colega de otra especialidad ve que el implantólogo trabajó. `null` si no hay nada nuevo que agregar.
 */
export function stageEvolutionEntry(input: {
  tooth: string; phaseId: string;
  implant: Pick<ImplantFields, "brand" | "system" | "diameter" | "length">;
  connection: ImplantConnection;
  pieces: readonly Pick<Piece, "kind" | "category">[];
  addedNote: string;
}): { title: string; body: string } | null {
  const addedNote = input.addedNote.trim();
  if (!addedNote) return null;
  const summary = implantSummary(input.implant);
  const connection = connectionText(input.connection);
  const pieces = pieceSummary(input.pieces);
  const body = [summary && `Implante: ${summary}`, connection, pieces && `Piezas: ${pieces}`, addedNote].filter(Boolean).join("\n");
  // «pieza <FDI con punto>» (no solo el número) para que el riel de evolución reconozca la pieza, igual que una evolución dictada.
  // `cleanTooth` normaliza a FDI con punto aunque el dato guardado fuera, por alguna razón, el código compacto (12, 13…).
  const tooth = cleanTooth(input.tooth) || input.tooth;
  return { title: `Implantología · pieza ${tooth} · ${phaseLabel(input.phaseId)}`, body };
}
