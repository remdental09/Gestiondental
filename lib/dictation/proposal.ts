import { expressionGuidance, type ExpressionGuide } from "./expression.ts";
import { reconcileRestoration } from "./restoration-review.ts";
import { isPmmaCrown, isProvisionalCrown } from "../../app/crown-evidence.ts";
import { normalizeShades } from "./shade.ts";
import { clinicalDiagnosisText, withoutIcdCodes } from "../clinical-procedure-text.ts";
import { asksKnownAbbreviation, expandClinicShorthand } from "./clinic-shorthand.ts";
import { applyPersonalGlossary, type LearnedPair } from "./personal-glossary.ts";
import { dentalDictionaryHints } from "./dental-lexicon.ts";
import { ALL_TOOTH_STATUSES, APICAL_STATUSES, ENDO_STATUSES, FRACTURE_STATUSES, hasNoSurfaces, isLesionStatus } from "../tooth-status.ts";
import { calmClarifications, type Sensitivity } from "./sensitivity.ts";
import { applyClinicalRegister } from "./clinical-register.ts";
import { applyAiReview, clinicalCoherence, parseReview, parseReviewExtras, REVIEW_PROMPT, reviewPayload } from "./clinical-review.ts";
import { isDeducedSuggestion, type Learned } from "./learning.ts";
import { applyClinicalItems, ITEMS_PROMPT, ITEMS_SCHEMA, parseAiItems, patientPrompt, polishNote, type ClinicalItem, type PatientContext } from "./clinical-items.ts";
import { ACTS_PROMPT, ACTS_SCHEMA, addFacesFromActs, applyActsToOdontogram, parseActs, type ClinicalAct } from "./clinical-acts.ts";
import { buildMinsalClinicalContext } from "./minsal-knowledge.ts";
import { isPriorEndoSentence, priorEndoYear } from "./prior-endo.ts";
import { buildEndoPerioContext } from "./endoperio-knowledge.ts";
import { identityNormalizationPrompt, normalizeIdentityNumbers } from "./identity-numbers.ts";
import { CLINICAL_WRITING_PROMPT, TOOTH_NUMBERING_PROMPT, procedureCovered, deduplicateProcedureSentences, withoutRepeatedSentences } from "./clinical-writing.ts";
/**
 * Propuesta estructurada de un dictado clínico.
 * La validación es pura: sirve para la salida de Workers AI y para el
 * estructurador local que se usa cuando el binding no está disponible.
 * No persiste datos ni incluye identidad de pacientes.
 */

/**
 * Llama 3.1 8B (fp8) redacta la nota y extrae los hallazgos; si falla, Llama 3.3 70B y luego Mistral Small.
 * Un dictado típico gasta ~110-130 Neurons (cuota gratuita: 10 000 al día) y tarda 12-20 s.
 * Si falla o no responde a tiempo se prueba el respaldo; si ambos fallan, quedan las reglas locales.
 */
import {
  applyLexicon,
  applySelfCorrections,
  depthFrom,
  describeDate,
  fold,
  isAppointmentText,
  collapseRepeatedPhrases,
  lexiconDoubts,
  isNumberWord,
  numberSignature,
  isFuturePayment,
  isPaymentText,
  paymentAmountDetails,
  paymentMethodFrom,
  reconcileCorrection,
  spokenAmounts,
  numberRuns,
  stripDictationFrame,
  resolveSpokenDate,
  resolveSpokenTime,
  santiagoToday,
  type PaymentMethod,
  type TranscriptCorrection,
} from "./spoken.ts";

export type { PaymentMethod, TranscriptCorrection } from "./spoken.ts";
export { PAYMENT_METHOD_LABEL, PAYMENT_METHODS } from "./spoken.ts";
import { CARIES_DEPTH_LABEL, CARIES_DEPTH_QUESTION, cariesDepthFrom, isCariesDepth, type CariesDepth } from "../caries.ts";
import { ICD11, ICD11_CATALOG, cariesIcd11, diagnosisMatches, icd11Label, nearestDiagnosis, type SuggestedMapping } from "../icd11.ts";
import { classifyEvolution, type EvolutionKind } from "./evolution-type.ts";
import { candidatePrestaciones, matchPrestacion, prestacionByCode, prestacionLabel } from "../prestaciones-catalog.ts";
import { implantSurgeryLines, SURGERY_TOPIC, surgeryQuestions } from "./surgery-template.ts";
import { endodonticQuestions, procedureLinesOf, suggestPrestaciones, type PrestacionItem } from "./prestaciones.ts";
import { buildSpecialtyContext } from "../knowledge/index.ts";
import { canalsLeftOpen, doneTodayText, endoDoneWithoutStage, ENDO_ACT, fillingDone, gutaperchaDone, noteSentences, PROVISIONAL } from "./done-today.ts";
export { CARIES_DEPTHS, CARIES_DEPTH_LABEL, CARIES_DEPTH_SHORT, cariesDetail } from "../caries.ts";
export { cariesIcd11, icd11Label } from "../icd11.ts";

/** Primario de Workers AI. Reemplaza al Llama 3.1 8B (fp8), que Cloudflare retiró el 20-nov-2026. */
export const WORKERS_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
/** Si el primero falla, no responde a tiempo o devuelve JSON inválido, se prueba el siguiente. */
export const WORKERS_AI_FALLBACKS = ["@cf/mistralai/mistral-small-3.1-24b-instruct"] as const;
/** El cupo diario es de la cuenta: si se agotó con un modelo, los demás también fallan. */
export function isQuotaError(message: string): boolean {
  return /\b4006\b|daily free allocation/i.test(message);
}

export const TOOTH_STATUSES = [
  "Sin hallazgos",
  "Implante",
  "Implante con pilar",
  "Corona",
  "Ausente",
  "Sin erupcionar",
  "Indicación de exodoncia",
  "Resto radicular con endodoncia",
  // Lesiones apicales y fracturas: se registran cuando el profesional dicta el diagnóstico o hallazgo con su nombre.
  ...ENDO_STATUSES,
  ...APICAL_STATUSES,
  ...FRACTURE_STATUSES,
] as const;

export const CROWN_MATERIALS = ["Zirconio", "Disilicato", "Metal cerámica", "PMMA", "Resina", "Otro"] as const;
export const ODONTOGRAM_SURFACES = ["V", "P", "M", "D", "O"] as const;
export const PERIO_SITES = ["MV", "V", "DV", "ML", "L", "DL"] as const;

export type ToothStatus = (typeof TOOTH_STATUSES)[number];
export type CrownMaterial = (typeof CROWN_MATERIALS)[number];
export type OdontogramSurface = (typeof ODONTOGRAM_SURFACES)[number];
export type PerioSite = (typeof PERIO_SITES)[number];
export type ToothNumbering = "FDI" | "chilena" | "universal";
export type RestorationMaterial = "Resina compuesta" | "Vidrio ionómero" | "Amalgama" | "Cavit" | "IRM" | "Eugenato" | "Otro";

export type SurfaceFinding = {
  condition: "not_examined" | "sound" | "caries" | "restored" | "sealant" | "other_restoration";
  /** Profundidad de la caries (opcional): esmalte, dentina superficial, dentina profunda o compromiso pulpar. */
  depth?: CariesDepth | null;
  /** Registros anteriores con ICDAS; ya no se pide. */
  icdas?: 1 | 2 | 3 | 4 | 5 | 6 | null;
  activity?: "active" | "inactive" | "uncertain" | null;
  restorationStage?: "provisional" | "definitive" | null;
  restorationMaterial?: RestorationMaterial | null;
};

/** Diagnóstico con código CIE-11 verificado (OMS, MMS 2026-01). */
/**
 * Etiqueta de diagnóstico de una evolución. `code` es CIE-11 (o "" para conceptos sin código verificado);
 * la pieza (`tooth`, FDI almacenado como 24) y los hallazgos (`findings`) se guardan aparte del código.
 * `suggested`: equivalencia propuesta (términos AAE, caries con compromiso pulpar) que el profesional debe confirmar.
 */
export type DiagnosisPrompt = { id: string; tooth?: number; procedure: string; question: string; options: Array<{ code: string; title: string }> };

export type DiagnosisItem = {
  id: string;
  tooth?: number;
  code: string;
  title: string;
  label: string;
  evidence: string;
  findings?: string;
  origin?: "reglas" | "ia" | "ia+reglas" | "manual";
  suggested?: SuggestedMapping;
  term?: string;
};

export type OdontogramChange = {
  id: string;
  tooth: number;
  numbering: ToothNumbering;
  numberingLabel: string;
  sourceText: string;
  kind: "status" | "surface" | "crown";
  /** Cara que queda debajo de la corona cementada hoy: no se dibuja, el diagnóstico se conserva. */
  underCrown?: boolean;
  /** Corona definitiva cementada hoy: al guardarla salen del dibujo las caras anteriores (quedan en el historial). */
  coversFaces?: boolean;
  status?: ToothStatus;
  surface?: OdontogramSurface;
  finding?: SurfaceFinding;
  material?: CrownMaterial;
  shade?: string | null;
  missingReason?: "caries" | "other" | "unknown";
  /** implant: la corona va sobre un implante y no reemplaza ese estado. */
  foundation?: "tooth" | "implant";
  /** Cita literal del dictado que respalda el cambio. */
  evidence?: string;
  origin?: ItemOrigin;
  /** La IA y las reglas no coinciden para esta pieza: queda rechazado por defecto. */
  conflict?: boolean;
  /** Aviso del tipo de evolución (p. ej. «es un control»): queda sin marcar por defecto. */
  advisory?: string;
  /** Resultado del modelo clínico: «incoherente» (no tiene sentido clínico) o «reemplaza» (cambia lo ya registrado). */
  coherence?: "incoherente" | "reemplaza";
  /** Efecto informativo sobre lo registrado (la lesión se suma o reemplaza la etapa apical anterior); no bloquea. */
  effect?: string;
  /** Caries dictada y restaurada en la misma sesión: la superficie queda restaurada y la caries sigue como diagnóstico. */
  treatedCaries?: SurfaceFinding;
};

export type ItemOrigin = "ia" | "reglas" | "ia+reglas";
export type FichaField = "allergies" | "history" | "medications";
export type FichaChange = { id: string; field: FichaField; text: string; evidence: string; origin: ItemOrigin };
/** `code`: código del catálogo de prestaciones elegido por el modelo entre los candidatos (ya validado); sin él no se asocia. */
export type ProcedureItem = { id: string; text: string; evidence: string; verified: boolean; code?: string };

export type BudgetChange = {
  id: string;
  title: string;
  label: string;
  /** Código del catálogo de prestaciones cuando el texto coincide con una sola prestación. */
  catalogCode?: string;
  amount: number;
  /** «Fase 1», «Fase 2»…: la fase del plan en que se dictó la prestación. */
  phase?: string;
  /** «A», «B»…: la opción de plan en que se dictó. La primera es el plan principal; las demás, alternativas. */
  option?: string;
  sourceText: string;
  evidence?: string;
  origin?: ItemOrigin;
};

export type PerioStub = {
  id: string;
  tooth: number;
  numberingLabel: string;
  site: PerioSite;
  siteLabel: string;
  depth: number;
  sourceText: string;
  persisted: false;
  bleeding?: boolean;
  suppuration?: boolean;
  evidence?: string;
  origin?: ItemOrigin;
};

/** Sondaje dictado al que le falta el sitio o los milímetros: se completa en la revisión o con una aclaración. */
export type PerioPending = {
  id: string;
  tooth: number;
  numberingLabel: string;
  site: PerioSite | null;
  depth: number | null;
  bleeding: boolean;
  suppuration: boolean;
  evidence: string;
  origin: ItemOrigin;
};

export type MobilityChange = { id: string; tooth: number; numberingLabel: string; grade: "0" | "I" | "II" | "III"; evidence: string; origin: ItemOrigin; /** Ausente = movilidad; «furcacion» = lesión de furca (grado I–III). */ kind?: "furcacion" };
/** Recesión gingival dictada: milímetros desde la línea amelocementaria en un sitio (se guarda como margen negativo). */
export type RecessionChange = { id: string; tooth: number; numberingLabel: string; site: PerioSite; mm: number; evidence: string; origin: ItemOrigin };
/** Clasificación periodontal AAP-EFP 2017 dictada de forma explícita (nunca inferida). */
export type PerioClassificationChange = { id: string; stage?: "I" | "II" | "III" | "IV"; grade?: "A" | "B" | "C"; extent?: "localized" | "generalized"; evidence: string; origin: ItemOrigin };

/** Pago o abono recibido hoy, según el dictado. */
export type PaymentChange = {
  id: string;
  amount: number;
  method: PaymentMethod | null;
  concept: string;
  evidence: string;
  origin: ItemOrigin;
  /** Base y porcentaje cuando el pago se calculó desde una fracción explícita del presupuesto. */
  baseAmount?: number;
  percentage?: number;
  /** ID de una prestación presupuestaria dictada en el mismo flujo. */
  budgetRef?: string;
};

/** La pieza ya viene con endodoncia hecha antes de esta atención: se propone para el endograma («Previamente tratado»). */
export type PriorEndoChange = {
  id: string;
  tooth: number;
  numberingLabel: string;
  /** Año aproximado si se dijo («del 2018», «hace 5 años»); "" si no. */
  year: string;
  evidence: string;
  origin: ItemOrigin;
};
/** Próxima cita dictada. day en YYYY-MM-DD y time en HH:MM, ambos en hora de Chile. */
export type AppointmentChange = {
  id: string;
  day: string | null;
  time: string | null;
  reason: string;
  /** Cómo se dijo la fecha («el jueves»), para revisarla. */
  said: string;
  evidence: string;
  origin: ItemOrigin;
  note?: string;
  timeDoubt?: string;
};

export type DictationProposal = {
  evolution: { title: string; body: string } | null;
  odontogram: OdontogramChange[];
  budget: BudgetChange[];
  perio: PerioStub[];
  clarifications: string[];
  /** Hallazgos que no se aplican hasta completarlos en la revisión (las caries ya no quedan aquí: la profundidad es opcional). */
  incomplete?: OdontogramChange[];
  /** Diagnósticos con código CIE-11 (caries por profundidad y diagnósticos dictados con código verificado). */
  diagnoses?: DiagnosisItem[];
  /** Alergias, antecedentes y medicamentos propuestos para la ficha. */
  ficha?: FichaChange[];
  /** Procedimientos realizados según el dictado, con su cita. */
  procedures?: ProcedureItem[];
  /** Prestaciones del arancel sugeridas desde lo realizado hoy (sin dinero); el profesional las acepta o quita. */
  prestaciones?: PrestacionItem[];
  /** Actos clínicos comprendidos por la IA (qué se hizo, material colocado/retirado, intención): mandan sobre las reglas de palabras. */
  acts?: ClinicalAct[];
  /** Diagnóstico que falta y no se puede deducir: pregunta con opciones del catálogo CIE-11 para tocar. */
  diagnosisPrompts?: DiagnosisPrompt[];
  /** Transcripción literal; se guarda completa al final de la evolución. */
  transcript?: string;
  /** Texto corregido (diccionario + IA validada) y cada cambio hecho sobre lo dictado. */
  corrected?: { text: string; corrections: TranscriptCorrection[] };
  perioPending?: PerioPending[];
  mobility?: MobilityChange[];
  perioClassification?: PerioClassificationChange;
  recession?: RecessionChange[];
  payments?: PaymentChange[];
  appointments?: AppointmentChange[];
  /** Endodoncias que la pieza ya tenía (no son un procedimiento de hoy). */
  priorEndo?: PriorEndoChange[];
  /** Tipo de evolución (control, obturación, higiene…): define el título y si se espera tocar el odontograma. */
  evolutionKind?: EvolutionKind;
  /** Nombre oído en el saludo («quiero evolucionar la ficha de …»), para compararlo con la ficha abierta. */
  spokenName?: string;
  /** Lo que el tipo de evolución dejó fuera del odontograma («ya figura como implante»). */
  policyNotes?: string[];
  /** Lista clínica estructurada (diagnóstico · plan · realizado por pieza): fuente del odontograma, arancel y CIE-11. */
  items?: ClinicalItem[];
  /** Diferencias entre la nota y la lista clínica, y ajustes hechos por la lista: se muestran en el resumen. */
  itemWarnings?: string[];
};

export type ChartSurface = {
  condition: SurfaceFinding["condition"];
  depth?: SurfaceFinding["depth"];
  icdas?: SurfaceFinding["icdas"];
  activity?: SurfaceFinding["activity"];
  restorationStage?: SurfaceFinding["restorationStage"];
  restorationMaterial?: SurfaceFinding["restorationMaterial"];
};

export type ChartSnapshot = {
  teeth: Record<number, string>;
  surfaces: Record<number, Partial<Record<OdontogramSurface, ChartSurface>>>;
  missingReason?: Record<number, "caries" | "other" | "unknown">;
  crowns?: Record<number, { material: string; shade?: string | null; foundation?: "tooth" | "implant" }>;
  extras?: Record<number, string[]>;
};

export type StructureInput = {
  expressionHints?: ExpressionGuide[];
  transcript: string;
  chart: { tooth: number; status: string; foundation?: "tooth" | "implant"; extras?: string[] }[];
  /** Sexo y edad (sin identidad) para la concordancia de la nota. */
  patient?: PatientContext;
  /** Texto ya guardado de la atención que se está rectificando: el dictado nuevo SE SUMA a ella (sesiones de varias horas). */
  sessionContext?: string;
};

export type ClinicalModel = {
  readonly id: string;
  readonly model: string;
  complete(input: StructureInput): Promise<unknown>;
  /** Segunda opinión clínica (opcional): recibe el prompt y el resumen de la propuesta y devuelve JSON con observaciones. */
  review?(system: string, payload: string): Promise<unknown>;
};

export type StructureOutcome = {
  engine: string;
  model: string | null;
  notice: string | null;
  proposal: DictationProposal;
  /** Si la IA falló: motivo legible para mostrarlo con «Reintentar». */
  aiError?: string;
  /** Milisegundos que tardó el paso de IA, si se llamó. */
  aiMs?: number;
  /** La IA respondió por un respaldo (OpenAI): nota discreta, no es advertencia. */
  aiNote?: string;
};

type ChartActionMetadata = { sourceEvolutionId?: number; sourceActionId?: string; historyTitle?: string; historyDetail?: string };

export type ChartAction =
  | ({ action: "setToothStatus"; patientId: number; tooth: number; status: string; clearSurfaces?: boolean } & ChartActionMetadata)
  | ({ action: "setToothMissingReason"; patientId: number; tooth: number; reason: "caries" | "other" | "unknown" } & ChartActionMetadata)
  | ({ action: "setCrownDetails"; patientId: number; tooth: number; material: string; shade: string; foundation?: "tooth" | "implant" } & ChartActionMetadata)
  | ({ action: "setToothSurface"; patientId: number; tooth: number; surface: OdontogramSurface; finding: SurfaceFinding; underCrown?: boolean } & ChartActionMetadata);

const LOCAL_NOTICE = "Workers AI no está enlazado en este entorno. La propuesta salió del estructurador local, sin costo por dictado, y no se guarda sola.";
const AI_NOTICE = "La IA redactó la nota y propuso los cambios. Cada pieza, cara, profundidad de caries y monto se contrastó con una cita literal del dictado y con las reglas locales; revisa y acepta antes de guardar.";
const AI_FAILED_NOTICE = "La IA no respondió y la propuesta salió solo de las reglas locales. Revisa con más cuidado";

export function formatFdi(tooth: number): string {
  return `${Math.floor(tooth / 10)}.${tooth % 10}`;
}

export function isValidFdi(tooth: number): boolean {
  if (!Number.isInteger(tooth)) return false;
  const quadrant = Math.floor(tooth / 10);
  const position = tooth % 10;
  if (quadrant >= 1 && quadrant <= 4) return position >= 1 && position <= 8;
  if (quadrant >= 5 && quadrant <= 8) return position >= 1 && position <= 5;
  return false;
}

/** Numeración nacional chilena permanente 1–32 → FDI compacto. */
export function chileToFdi(position: number): number | null {
  if (!Number.isInteger(position) || position < 1 || position > 32) return null;
  if (position <= 8) return 19 - position;
  if (position <= 16) return 12 + position;
  if (position <= 24) return 65 - position;
  return position + 6;
}

/** Numeración Universal estadounidense permanente 1–32 → FDI compacto. */
export function universalToFdi(position: number): number | null {
  if (!Number.isInteger(position) || position < 1 || position > 32) return null;
  if (position <= 8) return 19 - position;
  if (position <= 16) return 12 + position;
  if (position <= 24) return 55 - position;
  return position + 16;
}

const PRIMARY_LETTER: Record<string, number> = {
  A: 55, B: 54, C: 53, D: 52, E: 51, F: 61, G: 62, H: 63, I: 64, J: 65,
  K: 75, L: 74, M: 73, N: 72, O: 71, P: 81, Q: 82, R: 83, S: 84, T: 85,
};

export const SITE_LABEL: Record<PerioSite, string> = {
  MV: "Mesial vestibular",
  V: "Vestibular",
  DV: "Distal vestibular",
  ML: "Mesial lingual o palatino",
  L: "Lingual o palatino",
  DL: "Distal lingual o palatino",
};

function clip(value: string, max = 180): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Hallazgos clínicos que no son estados del odontograma: no aportan caras ni caries. */
const OTHER_FINDING = /(?<!\p{L})(?:fractur\p{L}*|fisur\p{L}*|c[uú]spides?|desgaste|abfracci\p{L}*|abrasi[oó]n|erosi[oó]n|atrici[oó]n|movilidad|tinci[oó]n|manchas?|absceso|f[ií]stula|dolor|sensibilidad)(?!\p{L})/iu;
const FINDING_CUE = /(?<!\p{L})(?:caries|obtura\p{L}*|restaura\p{L}*|resina|amalgama|sellante|san[oa]|ausente|implantes?|coronas?|exodoncia|extra[ií]d\p{L}*|resto\s+radicular|endodoncia|fractur\p{L}*|fisur\p{L}*|c[uú]spides?|icdas|esmalte|dentina|pulpar|penetrante|lesi[oó]n|movilidad|sondaje|dolor|sensibilidad|absceso|f[ií]stula|desgaste|abfracci\p{L}*|pulpitis|necrosis|periodontitis|activ[ao]|inactiv[ao]|oclus(?:al|o)|mesial|distal|vestibular|palatin[ao]|lingual|incisal|mod)(?!\p{L})/iu;
const TOOTH_START = /(?:^|\s)((?:(?:la|el)\s+)?(?:(?:pieza|diente)s?\s+(?:(?:fdi|iso|chilena|nacional|universal)\s+)?(?:\d|un[oa]?\b|dos\b|tres\b|cuatro\b|cinco\b|seis\b|siete\b|ocho\b|nueve\b|diez\b|once\b|doce\b|trece\b|catorce\b|quince\b|diec|veint|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|temporal|decidu|de\s+leche)|(?:fdi|iso)\s+(?:\d|un[oa]?\b|dos\b|tres\b|cuatro\b|cinco\b|seis\b|siete\b|ocho\b)))/giu;
const CLAUSE_START = /(?:^|\s)((?:(?:el|la)\s+)?(?:paciente\s+)?(?:refiere|relata|comenta|niega)(?!\p{L})|se\s+(?:le\s+)?(?:indica|planifica|realiz[oó]|instal[oó]|cement[oó]|observa|encuentra)(?!\p{L})|(?:el\s+)?motivo\s+de\s+(?:la\s+)?consulta(?!\p{L})|viene\s+(?:a|por|para)\s|nos\s+vemos(?!\p{L})|est[aá]\s+conectad[oa](?!\p{L})|fue\s+(?:una\s+)?t[eé]cnica(?!\p{L})|(?:sondaje|sondeo|movilidad)(?!\p{L})|(?:con\s+)?sangrado\s+al\s+(?:sondaje|sondeo)(?!\p{L})|(?:presupuesto|se\s+presupuesta)(?!\p{L})|(?:el\s+paciente\s+|la\s+paciente\s+)?(?:abon[oó]|pag[oó]|cancel[oó])(?!\p{L})|pr[oó]xim[oa]\s+(?:cita|control|sesi[oó]n|hora)(?!\p{L})|se\s+(?:cita|agenda|reagenda)(?!\p{L})|se\s+controla(?:r[aá])?\s+(?:en|el|para|dentro)(?!\p{L})|aclaraci[oó]n:)/giu;
const OPEN_ENDING = /(?:^|\s)(?:en|de|del|la|el|los|las|a|al|para|entre|sobre|por|un|una|que|o|con|desde|hasta|observa|observan|extrae|extrajo|restaura|restaur[oó]|obtura|obtur[oó]|presenta|presentan|indica|planifica|realiza|realiz[oó]|instal[oó]|cement[oó]|tiene|hay|evidencia|paciente)$/iu;
const TRAILING_CONNECTOR = /(?:[\s,;:]+(?:y|e|con|adem[aá]s|tambi[eé]n))+[\s,;:]*$|[\s,;:]+$/iu;

/** «punto», «punto aparte» y «coma» dictados como palabras. No toca FDI «tres punto seis» ni «punto de contacto». */
const DIGIT_WORDS: Record<string, string> = { uno: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8" };

function spokenPunctuation(text: string): string {
  const digit = (value: string) => DIGIT_WORDS[value.toLowerCase()] ?? value;
  return text
    // «1 punto 6» o «uno punto seis» es una pieza FDI, no un punto seguido.
    .replace(/(?<![\p{L}\d])([1-8]|uno|dos|tres|cuatro|cinco|seis|siete|ocho)\s+punto\s+([1-8]|uno|dos|tres|cuatro|cinco|seis|siete|ocho)(?![\p{L}\d])/giu, (_, left: string, right: string) => `${digit(left)}.${digit(right)}`)
    .replace(/\s+punto\s+(?:y\s+)?(?:aparte|seguido|final)(?!\p{L})\s*\.?/giu, ". ")
    .replace(/(?<!\d|(?<!\p{L})(?:uno|dos|tres|cuatro|cinco|seis|siete|ocho))\s+punto(?!\p{L})(?!\s+(?:de|del|\d|uno|dos|tres|cuatro|cinco|seis|siete|ocho)(?!\p{L}))/giu, ".")
    .replace(/\s+coma(?=\s)/giu, ",");
}

function stripEdge(value: string): string {
  return value.replace(TRAILING_CONNECTOR, "").replace(/^[\s,;:]+/, "").trim();
}

/** Corta antes de «pieza N» o de «refiere / se indica…» cuando lo anterior ya es una frase completa. */
function splitAtCues(piece: string): string[] {
  const points = new Map<number, "tooth" | "clause">();
  for (const match of piece.matchAll(TOOTH_START)) {
    const index = (match.index ?? 0) + match[0].length - match[1].length;
    if (index > 0) points.set(index, "tooth");
  }
  for (const match of piece.matchAll(CLAUSE_START)) {
    const index = (match.index ?? 0) + match[0].length - match[1].length;
    if (index > 0 && !points.has(index)) points.set(index, "clause");
  }
  const sorted = [...points.keys()].sort((a, b) => a - b);
  const out: string[] = [];
  let start = 0;
  sorted.forEach((index, position) => {
    const left = piece.slice(start, index);
    const core = stripEdge(left);
    if (!core) return;
    const nextIndex = sorted[position + 1] ?? piece.length;
    const right = piece.slice(index, nextIndex);
    const rawLeft = left.trim();
    const endsOpen = OPEN_ENDING.test(rawLeft) && !/(?:^|\s)(?:y|e)$/i.test(rawLeft);
    if (endsOpen) return;
    const kind = points.get(index);
    if (kind === "tooth" && !FINDING_CUE.test(right.replace(/^\S+\s+\S+/, ""))) return;
    // «Pieza 20 ocluso mesial y pieza 21 ocluso distal: se obturan»: el verbo final vale para ambas piezas.
    if (kind === "tooth" && collectRawSurfaces(core).length && !/(?<!\p{L})(?:caries|obtur\p{L}*|restaura\p{L}*|resina|composite|amalgama|sellante)(?!\p{L})/iu.test(core) && /(?<!\p{L})(?:obtur\p{L}*|restaura\p{L}*|resina|composite|amalgama)(?!\p{L})/iu.test(right)) return;
    const hasTooth = toothMentions(core).length > 0;
    const complete = hasTooth ? FINDING_CUE.test(core) : core.split(/\s+/).length >= 2;
    if (!complete) return;
    out.push(core);
    start = index;
  });
  out.push(stripEdge(piece.slice(start)));
  return out.filter(Boolean);
}

/** «extracción de la 2.4 más obturación en la 1.6»: cada procedimiento con su pieza es una frase, para no mezclar estados. */
const COMPROMISED_FACES = /(?<!\p{L})(?:(?:en\s+)?(?:las|sus)\s+(?:caras|superficies)\s+(?:comprometidas|afectadas|cariadas|con\s+caries|descritas|mencionadas|se[ñn]aladas)|(?:en\s+)?(?:las\s+)?mismas\s+(?:caras|superficies))(?!\p{L})/iu;
const WORKED_TEETH = /(?<!\p{L})(?:eliminaci[oó]n\s+de\s+(?:la\s+)?caries|remoci[oó]n\s+de\s+(?:la\s+)?caries|preparaci[oó]n\s+cavitaria|se\s+trabaja|anestesia|aislamiento)(?!\p{L})/iu;
const PROCEDURE_JOIN = /\s+(?:m[aá]s|adem[aá]s|y(?:\s+tambi[eé]n)?)\s+(?=(?:se\s+)?(?:obtur|restaur|endodonc|tratamiento\s+de\s+conductos|profilaxis|destartraje|raspado|sellante|blanqueamiento|tallado|retallado)\p{L}*[^.;]*?(?:\d\.\d|(?:pieza|diente)s?\s+\d))/iu;

const LEAD_ACT = /(?<!\p{L})(?:restauraci(?:[oó]n|ones)|obturaci(?:[oó]n|ones)|resinas?|composites?|amalgamas?|sellantes?|exodoncias?|extracci(?:[oó]n|ones))(?!\p{L})/iu;
/**
 * «Se realizan restauraciones de resina: pieza 1.6 en caras mesial y oclusal; pieza 1.5 en caras distal y oclusal»:
 * cada tramo tras el «:» lleva el acto del encabezado, así no queda una pieza con caras pero sin tratamiento.
 */
function distributeLeadIn(text: string): string {
  return text.replace(/([^.:;\n]+):\s*((?:[^.\n]|\.(?=\d))+;(?:[^.\n]|\.(?=\d))+)/gu, (whole, lead: string, rest: string) => {
    if (!LEAD_ACT.test(lead) || toothMentions(lead).length) return whole;
    const parts = rest.split(/\s*;\s*/).filter((part) => part.trim());
    if (parts.length < 2 || !parts.every((part) => toothMentions(part).some((m) => m.ok))) return whole;
    const head = lead.trim();
    return parts.map((part) => LEAD_ACT.test(part) ? part.trim() : `${head} en ${part.trim().replace(/^(?:en\s+)?/iu, "")}`).join("; ");
  });
}

/**
 * «Se realizan restauraciones de resina en la pieza 4.7, cara oclusal; en la pieza 4.5, caras M, O y V; y en la 3.5, caras D y O»:
 * el acto dicho al comienzo vale para cada tramo «en la pieza …» que sigue tras el punto y coma.
 */
function distributeActOverPieces(text: string): string {
  if (!text.includes(";")) return text;
  // Frase por frase (corte en «.» que no esté entre dígitos): lineal también en un dictado largo sin puntuación.
  return text.split(/(?<=(?<!\d)\.|\.(?!\d)|\n)/u).map((chunk) => {
    if (!chunk.includes(";")) return chunk;
    const parts = chunk.split(/\s*;\s*/);
    const first = parts[0]!;
    const at = /(?<!\p{L})en\s+(?:la|el|las|los)\s+(?:(?:piezas?|dientes?)\s+)?\d/iu.exec(first);
    if (!at || !LEAD_ACT.test(first.slice(0, at.index)) || isPlan(first)) return chunk;
    const tail = parts.slice(1);
    // Cada tramo debe ser solo la pieza y sus caras («y en la 3.5, caras distal y oclusal»); otro hallazgo no hereda el acto.
    const onlyFaces = (part: string) => PIECE_FACES_ONLY.test(part.replace(/,?\s+(?:utilizando|usando|con|mediante|seguid[oa])\s.*$/iu, "").replace(/[.\s]+$/u, ""));
    if (!tail.length || !tail.every(onlyFaces)) return chunk;
    const head = first.slice(0, at.index).trim();
    return [first, ...tail.map((part) => `${head} ${part.replace(/^(?:y|e)\s+/iu, "")}`)].join("; ");
  }).join("");
}

const FACE_WORD = String.raw`(?:oclusal|incisal|mesial|distal|vestibular|bucal|palatin[oa]|lingual|cervical|[MODVPLI]{1,5})`;
const PIECE_FACES_ONLY = new RegExp(String.raw`^(?:y\s+|e\s+)?en\s+(?:la|el|las|los)\s+(?:(?:piezas?|dientes?)\s+)?\d(?:\.\d)?,?\s+(?:(?:en\s+)?(?:la\s+|las\s+)?caras?\s+)?${FACE_WORD}(?:\s*(?:,|y|e)\s*${FACE_WORD})*$`, "iu");

function sentences(text: string): string[] {
  return distributeLeadIn(distributeActOverPieces(spokenPunctuation(text)))
    .split(/\n+|(?<=[.!?;])\s+/)
    .flatMap((part) => part.split(PROCEDURE_JOIN))
    .map((part) => part.trim())
    // «oclusal punto aparte.» deja un «.» suelto: no es una frase y cortaría la herencia de la pieza.
    .filter((part) => /[\p{L}\d]/u.test(part))
    .flatMap((part) => splitAtCues(part));
}

/** Solo las partes de la frase que no hablan de fractura, cúspide u otro hallazgo fuera de la leyenda. */
/**
 * «Obturé la 1.6 oclusal y la 2.5 mesial con resina, y en la 1.3 y la 2.3 lesiones cervicales»: el tramo de la frase que habla de
 * `tooth`. Un tramo que solo nombra la pieza («la 1.3») comparte lo que dice el siguiente («y la 2.3 lesiones…»). Devuelve null si la
 * frase no se puede separar por piezas (una sola pieza, o una lista con una sola descripción).
 */
export function toothClause(sentence: string, tooth: number): string | null {
  // «... pieza 20 y ocluso distal en la pieza 21»: la cara anterior al segundo número pertenece a la segunda pieza.
  const separated = sentence.replace(/\s+(?:y|,)\s+(?=(?:ocluso|oclusal|mesio|disto|vestibulo|linguo|palato)\s*-?\s*(?:oclusal|oclus[o]?|mesial|distal|vestibular|palatin[oa]|lingual)\s+(?:en|de)\s+(?:(?:la|el)\s+)?(?:pieza|diente)\s+\d{1,2}(?:\.\d)?)/giu, " ; ");
  // Consumir la mención completa evita partir «en la pieza 20» en «en», «la» y «pieza 20».
  const marker = new RegExp(String.raw`((?:(?:en|de)\s+)?(?:la|el|las|los)\s+(?:(?:pieza|piezas|diente|dientes)\s+)?(?:fdi\s+)?\d{1,2}(?:\.\d)?(?![\d.]?\d)|(?:(?:en|de)\s+)?(?:pieza|piezas|diente|dientes)\s+(?:fdi\s+)?\d{1,2}(?:\.\d)?(?![\d.]?\d))`, "iu");
  // «caries en las piezas 2.5, caras O y D, y 2.6, caras O y M»: un número FDI suelto también abre tramo, pero solo si
  // cada tramo trae sus propias caras (si no, «resina en 1.6 y 1.7 oclusal» comparte la cara).
  const bare = new RegExp(marker.source.slice(0, -1) + String.raw`|(?:(?:en|de)\s+)?(?<![\p{L}\d.,])[1-8]\.[1-8](?![\d.]?\d)(?!\s*(?:mm|cm|ml|%))|(?:(?:en|de)\s+)?(?:la|el)\s+(?:(?:pieza|diente)\s+)?(?:${SPOKEN_TOOTH_WORDS})(?!\p{L}))`, "iu");
  const splitBy = (chunk: string) => {
    const byBare = chunk.split(bare);
    if (byBare.length >= 5) {
      const pieces = [];
      for (let index = 1; index < byBare.length; index += 2) pieces.push(byBare[index + 1] ?? "");
      if (pieces.every((piece) => collectRawSurfaces(piece).length > 0)) return byBare;
    }
    return chunk.split(marker);
  };
  const raw = separated.split(/\s*;\s*/).flatMap(chunk => {
    const split = splitBy(chunk);
    if (split.length < 3) return [chunk];
    const parts: string[] = [];
    for (let index = 1; index < split.length; index += 2) parts.push(`${index === 1 ? split[0] : ""} ${split[index]} ${split[index + 1] ?? ""}`.trim());
    return parts;
  }).filter((part) => part.trim());
  const parts: string[] = [];
  let carry = "";
  for (const part of raw) {
    if (!toothMentions(part).some((m) => m.ok)) { carry = `${carry} ${part}`.trim(); continue; }
    parts.push(stripEdge(`${carry} ${part}`.replace(/\s+/g, " ")));
    carry = "";
  }
  if (carry && parts.length) parts[parts.length - 1] = `${parts[parts.length - 1]} ${carry}`.trim();
  if (parts.length < 2) return null;
  const hasDetail = (part: string) => collectRawSurfaces(part).length > 0 || FINDING_CUE.test(part) || /\b(?:lesion\p{L}*|cervical\p{L}*|ion[oó]mero|resina|amalgama|sellante)\b/iu.test(part);
  const own: string[] = [];
  parts.forEach((part, index) => {
    if (!toothMentions(part).some((m) => m.ok && m.tooth === tooth)) return;
    let text = part;
    // Un tramo sin descripción propia continúa con el siguiente («la 1.3 y la 2.3 lesiones cervicales»).
    for (let next = index + 1; !hasDetail(text) && next < parts.length; next += 1) text = `${text} ${parts[next]}`;
    own.push(text);
  });
  return own.length ? own.join(" ") : null;
}

/** «Tiene una recesión vestibular»: esa cara es de la encía. Si la recesión es lo que se obtura («resina en la recesión»), se conserva. */
const DESCRIBED_RECESSION = /(?<!(?<!\p{L})(?:en|obtura\p{L}*|restaura\p{L}*|cubre|sella)\s+(?:(?:la|una)\s+)?)(?<!\p{L})recesi[oó]n(?:es)?(?:\s+gingival(?:es)?)?(?:\s+(?:(?:por|en|de)\s+)?(?:(?:la\s+)?cara\s+)?(?:vestibular|bucal|lingual|palatin[ao]|mesial|distal))+/giu;

/** «Conducto palatino», «raíz mesial», «conducto mesiovestibular»: nombran la anatomía interna, no una cara de la corona. */
const CANAL_OR_ROOT_NAME = /(?<!\p{L})(?:conductos?|ra[ií]z|ra[ií]ces|perno|poste)\s+(?:de\s+fibra\s+)?(?:(?:en\s+(?:el|la)\s+)?(?:conducto\s+)?)?(?:mesio|disto)?(?:vestibular(?:es)?|palatin[oa]s?|lingual(?:es)?|mesial(?:es)?|distal(?:es)?|bucal(?:es)?)(?:\s*\d)?(?!\p{L})/giu;

function surfaceScope(raw: string): string {
  const sentence = raw.replace(DESCRIBED_RECESSION, "recesión").replace(CANAL_OR_ROOT_NAME, "conducto");
  // «fosas y fisuras» es la anatomía del sellante o de la caries oclusal, no una fisura dentaria.
  // En un sellante, las fosas y fisuras son la cara oclusal.
  const sealing = /\b(?:sellante|sellad\p{L}*)\b/iu.test(sentence);
  const anatomical = sentence.replace(/\b(?:fosas?\s+y\s+(?:fisuras?|surcos?)|surcos?\s+y\s+fisuras?|fosas?,?\s+surcos?\s+y\s+fisuras?)\b/giu, sealing ? "fosas oclusal" : "fosas");
  const parts = anatomical.split(/\s*[,;]\s*|\s+(?:y|e|con|m[aá]s)\s+/iu);
  // «resina de la 2.7 vestibular por abrasión cervical»: lo que va antes de la causa no relacionada conserva su cara.
  return parts.map((part) => (OTHER_FINDING.test(part) ? part.split(/\s+(?:por|debido\s+a|a\s+causa\s+de)\s+/iu)[0] : part)).filter((part) => !OTHER_FINDING.test(part)).join(" ");
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function ensurePeriod(value: string): string {
  const clean = value.trim();
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

function systemKind(token: string | undefined): "fdi" | "chile" | "universal" | null {
  if (!token) return null;
  const value = token.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[.\s]/g, "");
  if (value === "fdi" || value === "iso") return "fdi";
  if (value === "chilena" || value === "nacional") return "chile";
  if (value === "universal" || value === "estadounidense" || value === "eeuu" || value === "ada") return "universal";
  return null;
}

type Mention = { ok: true; tooth: number; numbering: ToothNumbering; numberingLabel: string } | { ok: false; reason: string };

function interpretTooth(raw: string, system: string | undefined): Mention {
  const kind = systemKind(system);
  const dotted = raw.includes(".");
  const compact = Number(raw.replace(".", ""));
  if (!Number.isInteger(compact)) return { ok: false, reason: `«${raw}» no es un número de pieza.` };
  if (dotted && (kind === "chile" || kind === "universal")) {
    return { ok: false, reason: `«${raw}» usa punto de FDI y también otro sistema. Aclara la pieza antes de marcarla.` };
  }
  if (dotted || kind === "fdi") {
    if (!isValidFdi(compact)) return { ok: false, reason: `«${system ? `${system} ` : ""}${raw}» no es una pieza FDI válida.` };
    return { ok: true, tooth: compact, numbering: "FDI", numberingLabel: `FDI ${formatFdi(compact)}` };
  }
  if (kind === "chile") {
    const tooth = chileToFdi(compact);
    if (!tooth) return { ok: false, reason: `«${raw}» está fuera de la numeración nacional chilena (1 a 32).` };
    return { ok: true, tooth, numbering: "chilena", numberingLabel: `nacional chilena ${compact} · FDI ${formatFdi(tooth)}` };
  }
  if (kind === "universal") {
    const tooth = universalToFdi(compact);
    if (!tooth) return { ok: false, reason: `«${raw}» está fuera de la numeración Universal (1 a 32).` };
    return { ok: true, tooth, numbering: "universal", numberingLabel: `Universal ${compact} · FDI ${formatFdi(tooth)}` };
  }
  // Sin etiqueta: «pieza 1» a «pieza 32» es numeración nacional chilena (30 = FDI 3.6), como dicta Luis.
  // Del 33 al 48 y del 51 al 85 solo existen en FDI. Con punto («2.6», «dos punto seis») siempre es FDI (arriba).
  const chile = chileToFdi(compact);
  if (chile) return { ok: true, tooth: chile, numbering: "chilena", numberingLabel: `nacional chilena ${compact} · FDI ${formatFdi(chile)}` };
  if (isValidFdi(compact)) return { ok: true, tooth: compact, numbering: "FDI", numberingLabel: `FDI ${formatFdi(compact)}` };
  return { ok: false, reason: invalidToothQuestion(raw) };
}

/** Pieza sin etiqueta que no existe en ningún sistema (p. ej. «pieza 39», «pieza 50»): se pregunta, sin valor por defecto. */
function invalidToothQuestion(raw: string, suggestion?: string): string {
  return `«pieza ${raw}» no es una pieza válida ni en numeración chilena (1–32) ni en FDI (33–48, 51–85). ¿Qué pieza?${suggestion ? ` Primera opción: ${suggestion}.` : ""}`;
}

/** Pieza que nombra «pieza N» sin etiqueta: chilena del 1 al 32, FDI del 33 al 48 y del 51 al 85. */
function bareToothNumber(value: number): number | null {
  return chileToFdi(value) ?? (isValidFdi(value) ? value : null);
}

const SPOKEN_DIGIT = "(?:un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho)";
// Como segundo dígito, «un/una» es casi siempre el artículo («pieza cuatro una caries»), no el 1: el dígito se dicta «uno».
const SPOKEN_DIGIT_SECOND = "(?:uno|dos|tres|cuatro|cinco|seis|siete|ocho)";
// Dientes temporales (FDI 51–55, 61–65, 71–75, 81–85) dictados en palabras.
const PRIMARY_TENS: Array<[string, number]> = [["cincuenta", 50], ["sesenta", 60], ["setenta", 70], ["ochenta", 80]];
const PRIMARY_UNITS: Array<[string, number]> = [["cinco", 5], ["cuatro", 4], ["tres", 3], ["dos", 2], ["uno", 1]];
const SPOKEN_CARDINALS: Array<[string, number]> = [
  ...PRIMARY_TENS.flatMap(([tens, base]) => PRIMARY_UNITS.map(([unit, value]) => [`${tens} y ${unit}`, base + value] as [string, number])),
  ["cuarenta y ocho", 48], ["cuarenta y siete", 47], ["cuarenta y seis", 46], ["cuarenta y cinco", 45], ["cuarenta y cuatro", 44], ["cuarenta y tres", 43], ["cuarenta y dos", 42], ["cuarenta y uno", 41], ["cuarenta", 40],
  ["treinta y ocho", 38], ["treinta y siete", 37], ["treinta y seis", 36], ["treinta y cinco", 35], ["treinta y cuatro", 34], ["treinta y tres", 33], ["treinta y dos", 32], ["treinta y uno", 31], ["treinta", 30],
  ["veintinueve", 29], ["veintiocho", 28], ["veintisiete", 27], ["veintiseis", 26], ["veinticinco", 25], ["veinticuatro", 24], ["veintitres", 23], ["veintidos", 22], ["veintiuno", 21], ["veinte", 20],
  ["diecinueve", 19], ["dieciocho", 18], ["diecisiete", 17], ["dieciseis", 16], ["quince", 15], ["catorce", 14], ["trece", 13], ["doce", 12], ["once", 11], ["diez", 10],
  ["nueve", 9], ["ocho", 8], ["siete", 7], ["seis", 6], ["cinco", 5], ["cuatro", 4], ["tres", 3], ["dos", 2], ["uno", 1], ["un", 1],
];
/** Números de pieza dichos en palabras («la catorce», «la veintiséis»), de lo más largo a lo más corto. */
const SPOKEN_TOOTH_WORDS = SPOKEN_CARDINALS.filter(([, value]) => value >= 11 && value <= 48).map(([phrase]) => phrase.replace(/[ií]/g, "[ií]").replace(/[eé]/g, "[eé]").replace(/ /g, "\\s+")).sort((a, b) => b.length - a.length).join("|");

function speechText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function spokenDigit(word: string): number {
  return { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8 }[word] ?? 0;
}

/**
 * El número de una lima endodóntica («instrumentación con limas rotatorias hasta la 25», «lima número 30») no es una pieza.
 * Solo se enmascara dentro de frases que hablan de limas o instrumentación.
 */
export function maskInstrumentSizes(sentence: string): string {
  if (!/(?<!\p{L})(?:limas?|instrument\p{L}*|conformaci[oó]n|ensanchad\p{L}*|rotatori\p{L}*|reciproc\p{L}*|conductometr\p{L}*)(?!\p{L})/iu.test(sentence)) return sentence;
  return sentence.replace(/(?<!\p{L})((?:hasta|lima|limas|instrumentad\p{L}*\s+(?:a|con|hasta))\s+(?:(?:la|el)\s+)?(?:(?:lima|limas)\s+)?(?:n[uú]mero\s+|n[º°.]\s*|#\s*)?)(\d{2,3})(?![\d.,]?\d)(?!\s*(?:a[nñ]os?|horas?|de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)))/giu, (whole, lead: string, digits: string) => `${lead}${" ".repeat(digits.length)}`);
}

export function toothMentions(rawSentence: string): Mention[] {
  const sentence = maskInstrumentSizes(rawSentence);
  const mentions: Mention[] = [];
  const numbered = /\b(?:pieza|diente)\s+(?:(fdi|iso|chilena|nacional|universal|estadounidense|ee\.?\s*uu\.?|ada)\s+)?(\d{1,2}(?:\.\d)?)\b(?:\s+(?:en\s+(?:nomenclatura|sistema)\s+(fdi|iso)\b|(fdi|iso)\b(?!\s+\d)))?|\b(fdi|iso|chilena|nacional|universal|estadounidense|ee\.?\s*uu\.?|ada)\s+(\d{1,2}(?:\.\d)?)\b/gi;
  for (const match of sentence.matchAll(numbered)) {
    mentions.push(interpretTooth(match[2] || match[6], match[1] || match[3] || match[4] || match[5]));
  }
  // «en la 3.6» sin etiqueta: la forma con punto es FDI (la corrección convierte «tres seis» en 3.6).
  // No se lee como pieza si es una medida («4.5 mm») o parte de otro número («50.000», «10.30»).
  const unlabeled = sentence.replace(numbered, (whole) => " ".repeat(whole.length));
  for (const match of unlabeled.matchAll(/(?<![\p{L}\d.,])(?<![x×]\s?)(?<!\b(?:color|colores|tono|tinte|matiz|vita|escala|dimensiones?|di[aá]metro|medidas?|ancho|largo|longitud|espesor)\s+(?:de\s+)?)([1-8])\.([1-8])(?![\d.,]?\d)(?!\s*(?:de\s+(?:ancho|largo|alto|altura|manga|di[aá]metro|longitud|espesor|torque)|por\s+\d|mm|mil[ií]metros?|cm|%|hrs?|horas?|h\b|[x×]\s*\d))/giu)) {
    mentions.push(interpretTooth(`${match[1]}.${match[2]}`, "fdi"));
  }
  // «las piezas 16 y 26», «dientes 1.6, 2.6 y 3.6»: la etiqueta se comparte con toda la lista.
  for (const list of sentence.matchAll(/\b(?:pieza|diente)s\s+(?:(fdi|iso|chilena|nacional|universal|estadounidense)\s+)?(\d{1,2}(?:\.\d)?(?:\s*(?:,|y|e)\s*\d{1,2}(?:\.\d)?)+)(?![\d.]?\d)/gi)) {
    for (const number of list[2].match(/\d{1,2}(?:\.\d)?/g) ?? []) mentions.push(interpretTooth(number, list[1]));
  }
  // «tercer molar inferior derecho 48», «muela 37»: el número que sigue al nombre del diente.
  for (const match of sentence.matchAll(/\b(?:molar(?:es)?|premolar(?:es)?|incisivo|canino|muela|cordal)(?:\s+(?:superior|inferior|derech[oa]|izquierd[oa]|central|lateral|primer|segundo|tercer)){0,4}\s+(\d{2}(?:\.\d)?)(?![\d.]?\d)(?!\s*(?:mm|mil[ií]metros?|cm|%|mg|mil))/giu)) {
    mentions.push(interpretTooth(match[1], undefined));
  }
  // «caries de la 37», «el 46»: solo números que no pueden ser un día del mes (FDI 33–48 y 51–85).
  for (const match of unlabeled.matchAll(/(?<![\d.,])\b(?:la|el)\s+(3[3-9]|4[0-8]|5[1-9]|6\d|7\d|8[0-5])(?![\d.,]?\d)(?!\s*(?:mm|mil[ií]metros?|cm|%|mg|mil|a[nñ]os?|de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)))/giu)) {
    mentions.push(interpretTooth(match[1], undefined));
  }
  // «la 12», «la 24» (numeración chilena 10–32, sin la palabra «pieza»): solo con «la», para no confundir con un día («el 12 de marzo»).
  for (const match of unlabeled.matchAll(/(?<![\d.,])\bla\s+(1\d|2\d|3[0-2])(?![\d.,]?\d)(?!\s*(?:mm|mil[ií]metros?|cm|%|mg|mil|a[nñ]os?|horas?|hrs?|de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)))/giu)) {
    mentions.push(interpretTooth(match[1], undefined));
  }
  const spoken = speechText(sentence);
  const consumed: Array<[number, number]> = [];
  const overlaps = (start: number, end: number) => consumed.some(([from, to]) => start < to && end > from);
  const pair = new RegExp(String.raw`\b(?:(?:pieza|diente)\s+)?(?:(?:fdi|iso)\s+)?${SPOKEN_DIGIT}\s+${SPOKEN_DIGIT_SECOND}\b`, "g");
  for (const match of spoken.matchAll(pair)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (overlaps(start, end)) continue;
    const words = match[0].match(new RegExp(SPOKEN_DIGIT, "g")) ?? [];
    const first = words[0];
    const second = words[1];
    if (!first || !second) continue;
    consumed.push([start, end]);
    mentions.push(interpretTooth(`${spokenDigit(first)}.${spokenDigit(second)}`, "fdi"));
  }
  for (const [phrase, value] of SPOKEN_CARDINALS) {
    // «la pieza un implante»: «un» seguido de una palabra es el artículo, no la pieza 1 («pieza uno» sí lo es).
    const article = phrase === "un" ? String.raw`(?!\s+[a-zñ])` : "";
    const labeled = new RegExp(String.raw`\b(pieza|diente|fdi|iso)\s+(?:(fdi|iso|chilena|nacional|universal|estadounidense)\s+)?${phrase}\b${article}`, "g");
    for (const match of spoken.matchAll(labeled)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (overlaps(start, end)) continue;
      consumed.push([start, end]);
      const cue = match[1];
      const system = match[2] || (cue === "fdi" || cue === "iso" ? "fdi" : undefined);
      mentions.push(interpretTooth(String(value), system));
    }
  }
  // «extracción de la once», «obturación de la veintiseis»: número de dos cifras en palabras con «la», sin «pieza».
  // No se lee si es un día del mes, una hora, una cantidad o una medida.
  for (const [phrase, value] of SPOKEN_CARDINALS) {
    if (value < 10) continue;
    const bare = new RegExp(String.raw`\bla\s+${phrase}\b(?!\s+(?:de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)|a[nñ]os?|horas?|minutos?|mil|por\s+ciento|milimetros?|mm|cm|veces|dias?|semanas?|meses))`, "g");
    for (const match of spoken.matchAll(bare)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (overlaps(start, end)) continue;
      consumed.push([start, end]);
      mentions.push(interpretTooth(String(value), undefined));
    }
  }
  const temporal = /\b(?:pieza|diente)\s+(?:temporal|decidua|deciduo|de\s+leche)\s+([a-t])\b/gi;
  for (const match of sentence.matchAll(temporal)) {
    const letter = match[1].toUpperCase();
    const tooth = PRIMARY_LETTER[letter];
    mentions.push(tooth
      ? { ok: true, tooth, numbering: "chilena", numberingLabel: `temporal chilena ${letter} · FDI ${formatFdi(tooth)}` }
      : { ok: false, reason: `La letra ${letter} no pertenece a la serie temporal chilena A–T.` });
  }
  return mentions;
}

const NEIGHBOUR_MARKER = /(?<!\p{L})(?:adyacentes?|vecin[oa]s?|contigu[oa]s?|colindantes?|junto\s+a|al\s+lado\s+de|pr[oó]xim[oa]s?\s+a)(?!\p{L})/iu;

/**
 * «La pieza 20 está adyacente al implante de la pieza 19»: lo que va después de «adyacente» describe a la OTRA pieza.
 * Devuelve solo el trozo de la frase que habla de `tooth`, para no atribuirle el implante (o la caries) del vecino.
 */
export function neighbourScoped(sentence: string, tooth: number): string {
  const marker = NEIGHBOUR_MARKER.exec(sentence);
  if (!marker) return sentence;
  const mentions = (text: string) => toothMentions(text).some((item) => item.ok && item.tooth === tooth);
  const before = sentence.slice(0, marker.index), after = sentence.slice(marker.index + marker[0].length);
  const inBefore = mentions(before), inAfter = mentions(after);
  if (inBefore === inAfter) return sentence;
  const side = inBefore ? before : after;
  // «… del implante de la 19 y la pieza 21 se observa sana»: cada «y la pieza …» es otra afirmación.
  const clauses = side.split(/(?<!\p{L})y\s+(?=(?:la|el)\s+(?:pieza|diente)(?!\p{L}))/iu);
  return clauses.find(mentions) ?? side;
}

const PERFORMED = /(?:^|\P{L})(?:se\s+(?:instal(?:[oó]|an)|coloc(?:[oó]|an)|cement[oó]|realiz[oó]|efectu[oó]|insert[oó])|cementad[oa])(?!\p{L})/iu;
const NEGATED_PERFORMED = /(?:^|\P{L})no\s+se\s+(?:instal[oó]|coloc[oó]|cement[oó]|realiz[oó]|efectu[oó]|insert[oó])(?!\p{L})/iu;

function isPatient(sentence: string): boolean {
  return /\b(?:refiere|relata|comenta|dice que|cuenta que|niega)\b/i.test(sentence)
    && !PERFORMED.test(sentence)
    && !/\bse\s+observa\b/i.test(sentence);
}

/** Verbo de una obturación hecha en esta sesión («se realiza resina», «se restauran», «obturé»). */
const RESTORED_TODAY = /(?:^|\P{L})(?:se\s+(?:le\s+|les\s+)?(?:realiz\p{L}*|hac(?:e|en)|hizo|hicieron|efect[uú]\p{L}*|obtur\p{L}*|restaur\p{L}*|coloc\p{L}*)|realizad[oa]s?|hoy|en\s+esta\s+sesi[oó]n|obtur[eé]|restaur[eé]|realic[eé]|hice)(?!\p{L})/iu;

const SEALANT_FACE_ADVISORY = "Cara no dictada: se propone el sellante en oclusal. Márcalo si fue en oclusal o cambia la cara.";

/** Pregunta por la cara de una obturación hecha hoy y dictada sin cara. */
export function missingRestorationFace(tooth: number, sentence: string): string {
  return `Cara no dictada: la obturación de FDI ${formatFdi(tooth)} quedó sin registrar en el odontograma. Dicta «Aclaración: ${formatFdi(tooth)} y la cara» o elígela al revisar: «${clip(sentence, 120)}».`;
}

function isPerformed(sentence: string): boolean {
  return PERFORMED.test(sentence) && !NEGATED_PERFORMED.test(sentence);
}

function isPlanStrict(sentence: string): boolean {
  return /\b(?:se\s+planifican?|planific(?:o|amos|ar[eé]|ar)|planteo|propongo|no\s+(?:hice|hicimos|hago)\s+nada|planificad[oa]|se\s+indica|a\s+futuro|presupuesto|cotizaci[oó]n|por\s+cotizar|implantes?\s+diferid[oa]s?)\b/i.test(sentence);
}

const PLAN_CUE = /(?:^|\P{L})(?:(?:para|en)\s+la\s+(?:pr[oó]xima|siguiente)\s+sesi[oó]n|plan\s+(?:de\s+tratamiento|opci[oó]n|alternativ\p{L}*)|(?:fase|etapa)\s+(?:\d+|uno|dos|tres|cuatro|cinco)|opci[oó]n\s+(?:[abc]|be|ce|\d|uno|dos|tres)|alternativa|a\s+decidir|se\s+eval[uú]a(?:r[aá])?|se\s+(?:propone|sugiere|recomienda|planea)|(?:estudi|evalu)(?:amos|ando)\s+(?:la\s+|el\s+)?(?:factibilidad|posibilidad)|factibilidad\s+de|se\s+est[aá]\s+planificando|(?:viene|llega|queda)\s+(?:para\s+)?en\s+(?:\d+|\p{L}+)\s+(?:semanas?|d[ií]as?|meses)|por\s+definir|(?:se\s+)?(?:toma|tom[oó])\s+(?:la\s+)?impresi[oó]n\s+(?:para|de)|(?:se\s+)?(?:env[ií]a|envi[oó])\s+(?:a\s+)?laboratorio)(?!\p{L})/iu;
const PLAN_HEADER = /(?:^|\P{L})plan\s+(?:de\s+tratamiento|opci[oó]n)(?!\p{L})/iu;

/** Lo que se planifica o se presupuesta no es lo que se hizo: «Plan de tratamiento», «Fase dos», «Opción B», «a decidir». */
function isPlan(sentence: string): boolean {
  return isPlanStrict(sentence) || PLAN_CUE.test(sentence) || /^\s*plan\s*:/iu.test(sentence);
}

/** Frases que siguen a un «Plan de tratamiento» sin que se diga que algo se hizo: siguen siendo plan. */
function inPlanContext(all: string[], index: number): boolean {
  if (index < 0 || PERFORMED_TODAY.test(all[index]) || EXTRACTION_DONE.test(all[index])) return false;
  for (let k = index - 1; k >= Math.max(0, index - 6); k -= 1) {
    if (isPerformed(all[k]) || PERFORMED_TODAY.test(all[k])) return false;
    if (PLAN_HEADER.test(all[k])) return true;
  }
  return false;
}

function planContextOfSegment(segment: string, transcript: string): boolean {
  const all = sentences(transcript);
  const target = normalizeEvidence(segment);
  const index = all.findIndex((line) => { const text = normalizeEvidence(line); return text.includes(target) || target.includes(text); });
  return inPlanContext(all, index);
}

function isNegatedFinding(sentence: string): boolean {
  return /(?:^|\P{L})no\s+(?:se\s+)?(?:observa|hay|presenta|instal[oó]|coloc[oó]|cement[oó]|realiz[oó])(?!\p{L})/iu.test(sentence);
}

function parseAmount(sentence: string): number | null {
  if (!/\b(?:pesos|clp)\b|\$/i.test(sentence)) return null;
  const match = sentence.match(/(?:\$\s*)?(\d{1,3}(?:\.\d{3})+|\d{4,9})(?=\s*(?:pesos|clp)\b)|\$\s*(\d{1,3}(?:\.\d{3})+|\d{4,9})/i);
  if (!match) return null;
  const amount = Number((match[1] || match[2]).replace(/\./g, ""));
  return Number.isSafeInteger(amount) && amount >= 1 && amount <= 1_000_000_000 ? amount : null;
}

const SPOKEN_AMOUNT = /\b(?:(?:un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|diecis[eé]is|diecisiete|dieciocho|diecinueve|veinte|veinti\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscient[oa]s|trescient[oa]s|cuatrocient[oa]s|quinient[oa]s|seiscient[oa]s|setecient[oa]s|ochocient[oa]s|novecient[oa]s|y)\s+)*(?:mil|mill[oó]n|millones)\b(?:\s+(?:y\s+)?(?:un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\b)*/giu;

function budgetLabel(sentence: string): string {
  const label = sentence
    .replace(/\b([1-8])\.([1-8])\b/g, "$1#$2")
    .replace(/(?:\$\s*)?(?:\d{1,3}(?:\.\d{3})+|\d{4,9})/g, " ")
    .replace(SPOKEN_AMOUNT, " ")
    .replace(/(?<!\p{L})(?:(?:un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|veinti\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscient[oa]s|trescient[oa]s|cuatrocient[oa]s|quinient[oa]s|seiscient[oa]s|setecient[oa]s|ochocient[oa]s|novecient[oa]s|y)\s+)*(?:lucas?|lukas?)(?!\p{L})/giu, " ")
    .replace(/\b(?:presupuesto|cotizaci[oó]n|honorarios?|pesos|clp|lucas?|fdi|iso|chilena|nacional|universal|cada\s+uno|cada\s+una)\b/gi, " ")
    .replace(/(?<!\p{L})plan\s+de\s+tratamiento(?!\p{L})/giu, " ")
    .replace(/(?<!\p{L})(?:fase|etapa)\s+(?:\d+|uno|dos|tres|cuatro|cinco)(?!\p{L})/giu, " ")
    .replace(/(?<!\p{L})opci[oó]n\s+(?:[abc]|be|ce|\d|uno|dos|tres)(?!\p{L})/giu, " ")
    .replace(/(?<!\p{L})(?:se\s+)?(?:planifica|plantea|propone|indica|realiza)(?:\s+hoy)?(?!\p{L})/giu, " ")
    .replace(/[.,;:()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:\s+(?:por|a|en|de|del|la|el|y))+$/i, "")
    .replace(/#/g, ".")
    .replace(/^(?:plan|de|del|la|el|un|una)\s+/i, "");
  const clean = clip(label, 180);
  if (clean.length < 3) return "Prestación dictada";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

type SurfaceVia = "oclusal" | "incisal" | "vestibular" | "palatina" | "lingual" | "mesial" | "distal";
type RawSurface = { code: OdontogramSurface; via: SurfaceVia };

const LETTER_GROUPS: Record<string, Array<[OdontogramSurface, SurfaceVia]>> = {
  mod: [["M", "mesial"], ["O", "oclusal"], ["D", "distal"]],
  dom: [["D", "distal"], ["O", "oclusal"], ["M", "mesial"]],
  mo: [["M", "mesial"], ["O", "oclusal"]],
  om: [["O", "oclusal"], ["M", "mesial"]],
  od: [["O", "oclusal"], ["D", "distal"]],
  do: [["D", "distal"], ["O", "oclusal"]],
  md: [["M", "mesial"], ["D", "distal"]],
  dm: [["D", "distal"], ["M", "mesial"]],
  vo: [["V", "vestibular"], ["O", "oclusal"]],
  ov: [["O", "oclusal"], ["V", "vestibular"]],
};

const FACE_PREFIX: Record<string, string> = { mesio: "mesial", disto: "distal", ocluso: "oclusal", inciso: "incisal", vestibulo: "vestibular", linguo: "lingual", palato: "palatina", cervico: "cervical" };

function collectRawSurfaces(sentence: string): RawSurface[] {
  // «inciso palatodistal», «mesioocluso distal»: cada prefijo es una cara.
  const spokenText = speechText(sentence);
  let text = spokenText;
  for (let i = 0; i < 3; i++) text = text.replace(/\b(mesio|disto|ocluso|inciso|vestibulo|linguo|palato)\s*-?\s*(?=(?:mesi|dist|oclus|incis|vestib|lingu|palat))/g, (_, prefix: string) => `${FACE_PREFIX[prefix]} `).replace(/(\p{L})(mesio|disto|ocluso|inciso|palato|linguo)(?=(?:mesi|dist|oclus|incis|vestib|lingu|palat))/gu, "$1 $2");
  const found: RawSurface[] = [];
  const add = (code: OdontogramSurface, via: SurfaceVia) => {
    if (!found.some((item) => item.code === code && item.via === via)) found.push({ code, via });
  };
  // Primero las compuestas tal como se dijeron, para conservar el orden dictado («mesio-oclusal» → M, O).
  for (const match of spokenText.matchAll(/\b(mesio|disto|ocluso|vestibulo|linguo|palato|cervico)\s*-?\s*(oclusal|oclual|incisal|distal|mesial|vestibular|bucal|labial|lingual|palatina|palatino)\b/g)) {
    const prefix = match[1];
    const rest = match[2];
    if (prefix === "mesio") add("M", "mesial");
    if (prefix === "disto") add("D", "distal");
    if (prefix === "ocluso") add("O", "oclusal");
    if (prefix === "vestibulo") add("V", "vestibular");
    if (prefix === "linguo") add("P", "lingual");
    if (prefix === "palato") add("P", "palatina");
    if (rest.startsWith("oclus")) add("O", "oclusal");
    if (rest === "incisal") add("O", "incisal");
    if (rest === "distal") add("D", "distal");
    if (rest === "mesial") add("M", "mesial");
    if (rest === "vestibular" || rest === "bucal" || rest === "labial") add("V", "vestibular");
    if (rest === "lingual") add("P", "lingual");
    if (rest.startsWith("palat")) add("P", "palatina");
  }
  for (const group of text.match(/\b(?:mod|dom|mo|om|od|do|md|dm|vo|ov)\b/g) ?? []) {
    for (const [code, via] of LETTER_GROUPS[group] ?? []) add(code, via);
  }
  for (const match of text.matchAll(/\bcaras?\s+([omdvpli]{1,3})\b/g)) {
    for (const letter of match[1]) {
      if (letter === "o") add("O", "oclusal");
      if (letter === "i") add("O", "incisal");
      if (letter === "m") add("M", "mesial");
      if (letter === "d") add("D", "distal");
      if (letter === "v") add("V", "vestibular");
      if (letter === "p") add("P", "palatina");
      if (letter === "l") add("P", "lingual");
    }
  }
  if (/\b(?:oclusal|oclual|ocluso)\b/.test(text)) add("O", "oclusal");
  if (/\bincisal\b/.test(text)) add("O", "incisal");
  if (/\b(?:vestibular|bucal|labial)\b/.test(text)) add("V", "vestibular");
  if (/\bpalatin[oa]\b/.test(text)) add("P", "palatina");
  if (/\blingual\b/.test(text)) add("P", "lingual");
  if (/\bmesial\b/.test(text)) add("M", "mesial");
  if (/\bdistal\b/.test(text)) add("D", "distal");
  return found;
}

/** Maps dictated faces onto V/P/M/D/O. A mismatch that has one clinical reading is kept and explained; an incisal face on a posterior is not guessed. */
export function resolveDictatedSurfaces(sentence: string, tooth: number): { surfaces: OdontogramSurface[]; notes: string[] } {
  const anterior = tooth % 10 <= 3;
  const upper = [1, 2, 5, 6].includes(Math.floor(tooth / 10));
  const label = `FDI ${formatFdi(tooth)}`;
  const surfaces: OdontogramSurface[] = [];
  const notes: string[] = [];
  const add = (code: OdontogramSurface) => { if (!surfaces.includes(code)) surfaces.push(code); };
  const note = (text: string) => { if (!notes.includes(text)) notes.push(text); };
  for (const item of collectRawSurfaces(sentence)) {
    if (item.via === "oclusal" && anterior) {
      add("O");
      note(`En ${label}, «oclusal» se registró como incisal.`);
      continue;
    }
    if (item.via === "incisal" && !anterior) {
      note(`En ${label}, «incisal» no corresponde a una pieza posterior y no se marcó.`);
      continue;
    }
    if (item.via === "palatina" && !upper) {
      add("P");
      note(`En ${label}, «palatina» se registró como lingual.`);
      continue;
    }
    if (item.via === "lingual" && upper) {
      add("P");
      note(`En ${label}, «lingual» se registró como palatina.`);
      continue;
    }
    add(item.code);
  }
  // Clasificación de Black sin caras nombradas: solo las clases con una lectura única. II, III y IV dependen de qué cara proximal
  // (mesial o distal) y no se adivinan; quedan en la nota.
  if (!surfaces.length) {
    const black = blackClassOf(sentence);
    if (black === "V") {
      add("V");
      note(`En ${label}, «clase V» se registró como cara vestibular (cervical); si fue lingual o palatina, corrígelo.`);
    } else if (black === "I" && !anterior) {
      add("O");
      note(`En ${label}, «clase I» se registró como cara oclusal; si fue una fosa vestibular o palatina, corrígelo.`);
    }
  }
  return { surfaces, notes };
}

/** «Restauración clase V / clase 5 / quinta clase»: solo reconoce I y V (sin confundir «clase II», «clase VI»). */
function blackClassOf(sentence: string): "I" | "V" | null {
  const match = sentence.match(/(?<!\p{L})(?:clase|cl\.)\s+(v|5|quinta|i|1|primera)(?![\p{L}\d])/iu) ?? sentence.match(/(?<!\p{L})(quinta|primera)\s+clase(?!\p{L})/iu);
  const value = match?.[1]?.toLowerCase();
  if (value === "v" || value === "5" || value === "quinta") return "V";
  if (value === "i" || value === "1" || value === "primera") return "I";
  return null;
}

function icdasFrom(sentence: string): number | null {
  const digit = sentence.match(/\bicdas\s*([1-6])\b/i);
  if (digit) return Number(digit[1]);
  const roman = sentence.match(/\bicdas\s*(IV|VI|III|II|V|I)\b/i);
  if (!roman) return null;
  return { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 }[roman[1].toUpperCase()] ?? null;
}

function activityFrom(sentence: string): SurfaceFinding["activity"] {
  if (/\binactiv(?:[ao]|ad[oa])s?\b/i.test(sentence)) return "inactive";
  if (/\binciert[ao]\b|\bdudos[ao]\b/i.test(sentence)) return "uncertain";
  if (/\bactiv[ao]\b/i.test(sentence)) return "active";
  return null;
}

function materialFrom(sentence: string): CrownMaterial | undefined {
  if (/\b(?:zirconio|circonio)\b/i.test(sentence)) return "Zirconio";
  if (/\bdisilicato\b/i.test(sentence)) return "Disilicato";
  if (/\bmetal\s*-?\s*porcelana\b|\bmetal[ -]?cer[aá]mica\b/i.test(sentence)) return "Metal cerámica";
  if (isPmmaCrown(sentence)) return "PMMA";
  if (/\bresina\b/i.test(sentence)) return "Resina";
  if (/\botro\s+material\b/i.test(sentence)) return "Otro";
  return undefined;
}

function shadeFrom(sentence: string): string | null {
  return sentence.match(/\b(?:color|shade)\s+([A-D][1-4](?:\.5)?)\b/i)?.[1]?.toUpperCase() ?? null;
}

function missingReasonFrom(sentence: string): OdontogramChange["missingReason"] | undefined {
  if (/\bpor\s+caries\b/i.test(sentence)) return "caries";
  if (/\bpor\s+extracci[oó]n\b|\botra\s+causa\b/i.test(sentence)) return "other";
  if (/\bcausa\s+(?:desconocida|no\s+precisada)\b/i.test(sentence)) return "unknown";
  return undefined;
}

function crownOnImplantSentence(sentence: string): boolean {
  return /\b(?:coronas?|pr[oó]tesis\s+fija)\b/i.test(sentence)
    && (/\b(?:sobre|encima\s+de|en)\s+(?:el\s+|la\s+|un\s+|los\s+)?implantes?\b/i.test(sentence)
      // «corona sobre TiBase / pilar … torque … chimenea»: un pilar atornillado solo existe sobre un implante.
      || /(?<!\p{L})(?:ti[\s-]?base|cierre\s+(?:de\s+(?:la\s+)?)?chimenea|chimenea)(?!\p{L})/iu.test(sentence)
      // «sobre el pilar»: en una prótesis fija el pilar es un diente natural; solo es implante con tornillo, torque o la palabra implante.
      || (/(?<!\p{L})(?:sobre|en)\s+(?:el\s+|un\s+)?pilar(?!\s+de\s+cicatrizaci)(?!\p{L})/iu.test(sentence) && /(?<!\p{L})(?:implantes?|atornill\p{L}*|torque|tornillo|ncm|newton)(?!\p{L})/iu.test(sentence) && !/(?<!\p{L})(?:puente|pr[oó]tesis\s+fija\s+plural|pfp|pieza\s+pilar)(?!\p{L})/iu.test(sentence)))
    && !(/\bprovisori[ao]\b/i.test(sentence) && !/\bdefinitiv[ao]\b/i.test(sentence));
}

/** «Obturación de conductos» / «tratamiento de conductos»: es endodoncia, no una obturación de superficie del odontograma. */
const ROOT_CANAL_FILLING = /(?<!\p{L})(?:obturaci\p{L}*\s+(?:de\s+)?(?:los\s+)?conductos?|obturaci\p{L}*\s+radicular)(?!\p{L})/iu;
const EXTRACTION_INDICATED = /(?<!\p{L})(?:indicaci[oó]n\s+de\s+exodoncia|indica(?:da)?\s+(?:la\s+)?exodoncia|exodoncia\s+indicada|para\s+exodoncia)(?!\p{L})/iu;

/** Exodoncia efectuada en la sesión (no planificada ni indicada): la pieza queda ausente. */
const EXTRACTION_DONE = /(?<!\p{L})(?<!(?<!\p{L})no\s)(?:se\s+(?:realiz(?:a|an|[oó]|aron)|hacen?|hizo|hicieron|efect[uú]an?|efectu(?:[oó]|aron)|practic(?:a|an|[oó]|aron))\s+(?:la\s+|las\s+|una\s+)?(?:exodoncias?|extracci(?:[oó]n|ones))|se\s+extra(?:e|jo|jeron)|exodoncia\s+(?:realizada|efectuada)|extracci[oó]n\s+(?:realizada|efectuada)|(?:exodoncia|extracci[oó]n)\s+(?:de\s+)?(?:la\s+|el\s+)?(?:pieza\s+)?\d[\d.]*\s*(?:incluid[oa]|retenid[oa]|impactad[oa])?[^.;]*?(?:osteotom|odontosecc|sutur|colgajo)\p{L}*)(?!\p{L})/iu;

/** Implante que se hará después («implante diferido», «se instalará», «en cuatro meses»): aún no figura en el odontograma. */
const IMPLANT_LATER = /(?<!\p{L})(?:diferid[oa]s?|a\s+futuro|m[aá]s\s+adelante|se\s+(?:instalar|colocar|planific|program|agendar)\p{L}*|planificad[oa]s?|programad[oa]s?|(?:en|dentro\s+de|a\s+los)\s+(?:\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)\s+(?:mes(?:es)?|semanas?))(?!\p{L})/iu;
/** Instalación hecha hoy: «se instala/coloca/inserta … implante». */
/** «finalmente no se instaló», «no se pudo colocar»: el implante no quedó. */
const IMPLANT_NOT_DONE = /(?<!\p{L})(?:no\s+se\s+(?:pudo\s+|logr[oó]\s+)?(?:instal|coloc|insert|reali)\p{L}*|finalmente\s+no|sin\s+(?:poder\s+)?(?:instalar|colocar)|se\s+(?:descart|suspend)\p{L}*)(?!\p{L})/iu;
const IMPLANT_INSTALLING = /(?<!\p{L})(?:instal|coloc|insert|pon[eé]|puso)\p{L}*/iu;

const EXTRACTION_ANY = /(?<!\p{L})(?:extracci(?:[oó]n|ones)|exodoncias?|extra[ií]d[oa]|se\s+extra(?:e|jo|jeron))(?!\p{L})/iu;

/** Piezas que reciben un implante hoy. */
function implantedToday(list: OdontogramChange[]): Set<number> {
  return new Set(list.filter((item) => item.kind === "status" && item.status === "Implante" && !IMPLANT_LATER.test(item.sourceText ?? "")).map((item) => item.tooth));
}

/**
 * Implante inmediato: la pieza se extrae y en la misma sesión recibe el implante. Es una secuencia, no dos propuestas
 * incompatibles: el estado final es Implante; la extracción queda en la nota y en las prestaciones.
 */
function withoutExtractionBeforeImplant(list: OdontogramChange[], implanted: Set<number>): OdontogramChange[] {
  if (!implanted.size) return list;
  return list.filter((item) => !(item.kind === "status" && item.status === "Ausente" && implanted.has(item.tooth) && EXTRACTION_ANY.test(item.sourceText ?? "")));
}

/**
 * Lesiones apicales y fracturas dictadas con su nombre. De lo más específico a lo más general. Una frase ambigua
 * («absceso apical» sin agudo/crónico, «fractura de la pieza» sin tipo) no se adivina: queda en la nota.
 */
const LESION_SPOKEN: Array<[ToothStatus, RegExp]> = [
  ["Fractura corono-radicular", /(?<!\p{L})fractura\s+corono[-\s]?radicular(?!\p{L})/iu],
  ["Fractura radicular horizontal", /(?<!\p{L})(?:fractura\s+radicular\s+horizontal|fractura\s+horizontal\s+(?:de\s+)?(?:la\s+)?ra[ií]z)(?!\p{L})/iu],
  ["Fractura radicular vertical", /(?<!\p{L})(?:fractura\s+radicular\s+vertical|fractura\s+vertical\s+(?:de\s+)?(?:la\s+)?ra[ií]z)(?!\p{L})/iu],
  ["Fractura coronaria con pulpa expuesta", /(?<!\p{L})(?:fractura\s+coronaria\s+complicada|fractura\s+(?:coronaria\s+)?con\s+(?:exposici[oó]n\s+pulpar|pulpa\s+expuesta))(?!\p{L})/iu],
  ["Fractura coronaria con dentina", /(?<!\p{L})fractura\s+coronaria\s+(?:no\s+complicada\s+)?(?:con|que\s+compromete)\s+(?:exposici[oó]n\s+de\s+|compromiso\s+de\s+)?dentina(?!\p{L})/iu],
  ["Fractura coronaria de esmalte", /(?<!\p{L})fractura\s+(?:coronaria\s+)?(?:no\s+complicada\s+)?(?:solo\s+)?(?:de|del|en)\s+(?:el\s+)?esmalte(?!\p{L})/iu],
  ["Fisura coronaria", /(?<!\p{L})(?:fisura\s+coronaria|fisura\s+(?:en|de)\s+(?:la\s+)?corona)(?!\p{L})/iu],
  ["Absceso apical agudo", /(?<!\p{L})absceso\s+(?:apical|periapical)\s+agudo(?!\p{L})/iu],
  ["Absceso apical crónico (fístula)", /(?<!\p{L})(?:absceso\s+(?:apical|periapical)\s+cr[oó]nico|f[ií]stula)(?!\p{L})/iu],
  ["Granuloma apical", /(?<!\p{L})granuloma(?:\s+(?:apical|periapical))?(?!\p{L})/iu],
  ["Quiste radicular", /(?<!\p{L})quiste\s+(?:radicular|periapical|apical)(?!\p{L})/iu],
  ["Osteítis condensante", /(?<!\p{L})oste[ií]tis\s+condensante(?!\p{L})/iu],
  ["Periodontitis apical", /(?<!\p{L})periodontitis\s+(?:apical|periapical)(?!\p{L})/iu],
];
/** Lo negado, descartado, sospechado o solo relatado no es un hallazgo confirmado por el profesional. */
const LESION_NOT_CONFIRMED = /(?<!\p{L})(?:sin|ning[uú]n[oa]?(?=[^,;:.]*$)|ni(?=\s*$)|no\s+(?:se\s+)?(?:presenta|observa|aprecia|hay|evidencia)|no\s+se\s+(?:detectan?|encuentran?|constatan?|registran?)(?=[^,;:.]*$)|descart\p{L}*|ausencia\s+de|riesgo\s+de|evitar|prevenir|prevenci[oó]n\s+de|posible|sospecha\s+de|probable|antecedentes?\s+de|historia\s+de|r\/o|descartar)(?!\p{L})/iu;

/** «fístula cerrada / resuelta»: el absceso crónico ya no drena; no se registra como hallazgo vigente. */
function healedFistula(status: ToothStatus, sentence: string, match: RegExpExecArray): boolean {
  return status === "Absceso apical crónico (fístula)" && /^\s*(?:(?!(?:no|sin|a[uú]n|todav[ií]a)\s)\p{L}+\s+)?(?:cerrad|resuelt|remitid|ausente|cicatrizad)\p{L}*/iu.test(sentence.slice(match.index + match[0].length));
}

export function lesionStatusFrom(sentence: string): ToothStatus | null {
  if (isPatient(sentence)) return null;
  for (const [status, pattern] of LESION_SPOKEN) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const before = sentence.slice(Math.max(0, match.index - 70), match.index);
    if (LESION_NOT_CONFIRMED.test(before) || isNegatedFinding(before + match[0]) || healedFistula(status, sentence, match)) return null;
    return status;
  }
  return null;
}

/** Todas las lesiones o fracturas de una frase («fisura coronaria y fractura de esmalte»), en el orden dictado. */
export function lesionStatusesFrom(sentence: string): ToothStatus[] {
  if (isPatient(sentence)) return [];
  const found: Array<[number, ToothStatus]> = [];
  for (const [status, pattern] of LESION_SPOKEN) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const before = sentence.slice(Math.max(0, match.index - 70), match.index);
    if (LESION_NOT_CONFIRMED.test(before) || isNegatedFinding(before + match[0])) continue;
    if (healedFistula(status, sentence, match)) continue;
    // Un patrón amplio («fractura») no cuenta si otro más específico ya cubre el mismo tramo.
    if (found.some(([at]) => Math.abs(at - match.index) < 4)) continue;
    found.push([match.index, status]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, status]) => status);
}

/** Endodoncia terminada: conductos obturados o tratamiento concluido (o ya hecho antes de la atención). */
const ENDO_FINISHED = /(?<!\p{L})(?:endodoncia\s+(?:terminada|finalizada|completa|completada|concluida)|(?:termin|finaliz|concluy|complet)\p{L}*\s+(?:la\s+|el\s+)?(?:endodoncia|tratamiento\s+de\s+(?:conductos?|canales))|obturaci[oó]n\s+(?:definitiva\s+)?(?:de\s+)?(?:los\s+)?(?:conductos?|canales)|obtur\p{L}*\s+(?:los\s+)?(?:conductos?|canales))(?!\p{L})/iu;
/** Endodoncia en proceso: la pieza quedó abierta o con medicación entre sesiones. */
const ENDO_OPEN = /(?<!\p{L})(?:endodoncia\s+(?:en\s+(?:proceso|curso)|iniciada|inicia\p{L}*)|trepanaci\p{L}*|apertura\s+cameral|(?<!(?<!\p{L})no\s)se\s+(?:realiza|efect[uú]a|inicia|contin[uú]a)\s+(?:el\s+|un\s+)?(?:tratamiento|terapia)\s+endod[oó]ntic[oa]|desobturaci[oó]n\s+(?:de\s+)?(?:los\s+)?(?:conductos?|canales)|acceso\s+endod[oó]ntico|(?:bio|necro)?pulpectom\p{L}*|conductometr\p{L}*|(?:instrumentaci[oó]n|preparaci[oó]n\s+qu[ií]mico[-\s]?mec[aá]nica)\s+(?:de\s+)?(?:los\s+)?(?:conductos?|canales)|(?:medicaci[oó]n|curaci[oó]n)\s+intraconducto|hidr[oó]xido\s+de\s+calcio\s+en\s+(?:los\s+)?(?:conductos?|canales)|pieza\s+abierta|dej\p{L}*\s+(?:la\s+pieza\s+)?abiert\p{L}*)(?!\p{L})/iu;

/** Estado endodóntico dictado en la frase. Terminada gana si se dicta todo el recorrido en una misma frase. */
export function endoStatusFrom(sentence: string): ToothStatus | null {
  if (isPatient(sentence)) return null;
  for (const [status, pattern] of [["Endodoncia terminada", ENDO_FINISHED], ["Endodoncia en proceso", ENDO_OPEN]] as const) {
    const match = pattern.exec(sentence);
    if (!match) continue;
    const before = sentence.slice(Math.max(0, match.index - 70), match.index);
    if (LESION_NOT_CONFIRMED.test(before) || isNegatedFinding(before + match[0])) continue;
    // Desobturar para un perno o poste es un paso protésico sobre una endodoncia ya hecha, no la reabre.
    if (status === "Endodoncia en proceso" && /desobtur/iu.test(match[0]) && /(?<!\p{L})(?:pernos?|postes?|espigos?|mu[ñn][oó]n\p{L}*|fibra\s+de\s+vidrio)(?!\p{L})/iu.test(sentence)) continue;
    return status;
  }
  if (gutaperchaDone(sentence)) return "Endodoncia terminada";
  return isPriorEndoSentence(sentence) ? "Endodoncia terminada" : null;
}

export const ENDO_STAGE_UNSAID = "No se dijo si la endodoncia quedó terminada. Márcalo solo si la pieza sigue en tratamiento.";
const ENDO_CANALS_PENDING = "La nota deja algo pendiente en los conductos. Márcala solo si la endodoncia quedó terminada.";

const mentionsTooth = (text: string) => toothMentions(text).length > 0;
/** Estados sobre los que no se ofrece una endodoncia sin etapa: se perderían o ya la incluyen. */
const KEEPS_ENDO = /^(?:Endodoncia|Corona|Implante|Ausente)/;

/** Tras unir IA y reglas: si cada una afirma una etapa distinta, quedan en conflicto para elegir. */
function oneEndoStageAfterMerge(list: OdontogramChange[], clarifications: string[]): void {
  const staged = (tooth: number, origin: "ia" | "reglas") => list.find((item) => item.tooth === tooth && /^Endodoncia (?:en proceso|terminada)$/.test(item.status ?? "") && !item.advisory && (origin === "reglas") === (item.origin === "reglas"));
  for (const tooth of new Set(list.map((item) => item.tooth))) {
    const ai = staged(tooth, "ia"), rules = staged(tooth, "reglas");
    if (!ai || !rules || ai.status === rules.status) continue;
    ai.conflict = true;
    rules.conflict = true;
    clarifications.push(`FDI ${formatFdi(tooth)}: la IA y las reglas no coinciden en la etapa de la endodoncia. Elige una antes de guardar.`);
  }
  for (let index = list.length - 1; index >= 0; index--) {
    const item = list[index];
    if (item.advisory === ENDO_STAGE_UNSAID && list.some((other) => other !== item && other.tooth === item.tooth && /^Endodoncia (?:en proceso|terminada)$/.test(other.status ?? ""))) list.splice(index, 1);
  }
}

/** Una pieza no queda a la vez «en proceso» y «terminada». */
function oneEndoStage(list: OdontogramChange[]): void {
  const of = (status: ToothStatus, firm: boolean) => new Set(list.filter((item) => item.status === status && (!firm || !item.advisory)).map((item) => item.tooth));
  const anyFinished = of("Endodoncia terminada", false);
  // Una endodoncia previa es antecedente: no anula la etapa que quedó hoy (retratamiento, medicación).
  const finished = new Set(list.filter((item) => item.status === "Endodoncia terminada" && !item.advisory && !isPriorEndoSentence(item.sourceText)).map((item) => item.tooth));
  const open = of("Endodoncia en proceso", true);
  for (let index = list.length - 1; index >= 0; index--) {
    const item = list[index];
    const drop = item.status === "Endodoncia en proceso"
      ? finished.has(item.tooth) || (item.advisory === ENDO_STAGE_UNSAID && (open.has(item.tooth) || anyFinished.has(item.tooth)))
      : item.status === "Endodoncia terminada" && item.advisory === ENDO_CANALS_PENDING && open.has(item.tooth);
    if (drop) list.splice(index, 1);
  }
}

function statusFrom(sentence: string): ToothStatus | null {
  if (EXTRACTION_DONE.test(sentence) && !/\b(?:planific|se\s+indic|se\s+plante)/i.test(sentence)) {
    // Extracción e instalación en la misma frase («extracción y se instala un implante en el alvéolo fresco»): queda el implante.
    const implantNow = /\bimplantes?\b/i.test(sentence) && IMPLANT_INSTALLING.test(sentence) && !IMPLANT_LATER.test(sentence) && !IMPLANT_NOT_DONE.test(sentence);
    return implantNow ? "Implante" : "Ausente";
  }
  if (/\bresto\s+radicular\b/i.test(sentence) && /\bendodoncia\b/i.test(sentence)) return "Resto radicular con endodoncia";
  if (EXTRACTION_INDICATED.test(sentence)) return "Indicación de exodoncia";
  if (crownOnImplantSentence(sentence)) return null;
  if (/\bimplantes?\b/i.test(sentence) && IMPLANT_NOT_DONE.test(sentence)) return null;
  if (/\bimplantes?\b/i.test(sentence) && !/\b(?:coronas?|pr[oó]tesis\s+fija)\b/i.test(sentence)) {
    if (/\b(?:control\p{L}*|seguimiento|revisi[oó]n|mantenimiento)(?!\p{L})/iu.test(sentence) && !isPerformed(sentence)) return null;
    if (/\b(?:planific|se\s+indic|program)\b/i.test(sentence) || IMPLANT_LATER.test(sentence)) return null;
    return "Implante";
  }
  if (/\b(?:coronas?|pr[oó]tesis\s+fija\s+definitiva)\b/i.test(sentence) && !/\bprovisori[ao]s?\b/i.test(sentence) && !isProvisionalCrown(sentence) && (crownPlacedToday(sentence) || !/\b(?:alargamiento|aumento|elongaci[oó]n)\s+(?:de\s+)?(?:la\s+)?corona|corona\s+cl[ií]nica|preparaci[oó]n\s+(?:para|de)\s+(?:la\s+)?corona|\bpara\s+(?:una\s+|la\s+|su\s+)?corona\b|\b(?:re)?tallad\w*\s+(?:de\s+)?(?:la\s+)?corona\b/i.test(sentence))) return "Corona";
  if (/\b(?:ausentes?|extra[ií]d[oa]s?|exodonciad[oa]s?)\b/i.test(sentence)) return "Ausente";
  if (/(?<!\p{L})ausencia\s+(?:de(?:l|\s+las?|\s+los)?\s+)?(?:piezas?\s+|dientes?\s+)?\d/iu.test(sentence)) return "Ausente";
  return endoStatusFrom(sentence) ?? lesionStatusFrom(sentence);
}

type FindingResult = { finding: SurfaceFinding; depthNote?: string } | { error: string; partial?: SurfaceFinding } | null;

/** Pregunta opcional (no bloquea) cuando la caries se dictó sin profundidad. Mismo formato para reglas e IA, así se deduplica. */
export function depthQuestion(heading: string, ambiguous: string | undefined, quote: string): string {
  return `${heading}: ${ambiguous ? `${ambiguous}; ` : ""}¿profundidad de la caries (${CARIES_DEPTH_QUESTION})? Opcional: «${clip(quote.trim().replace(/[.;,]+$/, ""))}».`;
}

/** Corona definitiva puesta hoy («…tallado para corona, escaneo y se cementa corona»). Ante cualquier duda, no. */
const CROWN_PLACED = /(?<!\p{L})(?:se\s+(?:cementa|instala|atornilla)n?|cementamos|instalamos|cement[eé]|instal[eé]|atornill[eé])\s+(?:de\s+inmediato\s+)?(?:(?:la|una|su)\s+)?(?:nueva\s+)?(?:corona|pr[oó]tesis\s+fija)(?!\p{L})/iu;
// Lista cerrada: con cualquier otra palabra (mañana, después, antigua, transitoria, parcial, control, detecta…) no se da por puesta.
const CROWN_WORDS = new Set(("se cementa cementan instala instalan atornilla atornillan cementamos instalamos cementé instalé corona prótesis protesis fija nueva definitiva de inmediato zirconio circonio disilicato litio metal cerámica ceramica porcelana resina ionómero ionomero vidrio cemento resinoso " +
  "cad cam cerec en la el una su pieza diente fdi color y e con para elimina eliminan eliminamos caries talla tallado tallamos escaneo escanea escaneamos misma sesión sesion").split(" "));
export function crownPlacedToday(sentence: string): boolean {
  const said = sentence.replace(/\bsin\s+(?:complicaciones|molestias|incidentes)\b/giu, " ").replace(/\b(?:en\s+la\s+)?misma\s+sesi[oó]n\b/giu, " ");
  return CROWN_PLACED.test(said) && !/(?<!\d)(?:19|20)\d\d(?!\d)/.test(said) && !/[?¿]/.test(said)
    && (said.toLowerCase().match(/\p{L}+/gu) ?? []).every((word) => word.length === 1 || CROWN_WORDS.has(word) || /^[ab]\d/.test(word));
}

/**
 * El odontograma muestra el resultado: lo dictado en las caras ANTES de cementar hoy la corona queda debajo de ella.
 * Se marca `underCrown` y no se dibuja; el diagnóstico se conserva. Si después se nombra una caries, no se toca nada.
 */
function markUnderCrown(items: OdontogramChange[], transcript: string): OdontogramChange[] {
  if (/(?<!\p{L})(?:posterg\p{L}*|pendientes?|plan|presupuesto|todav[ií]a\s+no|a[uú]n\s+no)(?!\p{L})/iu.test(transcript)) return items;
  const all = sentences(transcript);
  const at = (item: OdontogramChange) => {
    const own = normalizeEvidence(item.evidence || item.sourceText || "");
    return all.findIndex((sentence) => normalizeEvidence(sentence).includes(own) || own.includes(normalizeEvidence(sentence)));
  };
  const teethOf = (text: string) => new Set(toothMentions(text).flatMap((mention) => (mention.ok ? [mention.tooth] : [])));
  const crowned = new Map<number, number>();
  for (const item of items) {
    if (item.kind !== "crown" || item.foundation === "implant" || item.conflict || item.advisory) continue;
    const index = at(item);
    if (index < 0 || !crownPlacedToday(all[index]) || all.slice(index + 1).some((sentence) => /caries/iu.test(sentence))) continue;
    const named = teethOf(all[index]).size ? teethOf(all[index]) : teethOf(transcript);
    if (named.size === 1 && named.has(item.tooth)) crowned.set(item.tooth, index);
  }
  return items.map((item) => {
    const index = crowned.get(item.tooth);
    const under = item.kind === "surface" && index !== undefined && at(item) >= 0 && at(item) <= index;
    if (item.kind === "crown" && index !== undefined) return { ...item, coversFaces: true };
    return under ? { ...item, underCrown: true } : item;
  });
}

/** Restauración hecha en la sesión (no una obturación existente). */
const TREATED_RESTORATION = /(?<!\p{L})(?:(?:cambio|recambio|reemplazo|reposici[oó]n)\s+de\s+(?:la\s+|una\s+)?(?:amalgama|resina|obturaci\p{L}*|restauraci\p{L}*)|se\s+trat[aó]\s+(?:la\s+|una\s+)?caries|se\s+(?:re)?(?:realiz[aó]|hace|hizo|efect[uú]a|efectu[oó]|obtur[aó]|restaur[aó])|se\s+(?:reemplaz|recambi|repon)\w+|(?:obturad[oa]|restaurad[oa])\s+hoy|se\s+elimina\s+(?:la\s+)?caries|eliminaci[oó]n\s+de\s+(?:la\s+)?caries)(?!\p{L})/iu;

function restorationDetailsFrom(sentence: string): Pick<SurfaceFinding, "restorationStage" | "restorationMaterial"> {
  const restorationStage = /\bprovisori[oa]\b/iu.test(sentence)
    ? "provisional"
    : /\b(?:definitiv[oa]|permanent[ae])\b/iu.test(sentence) ? "definitive" : null;
  let restorationMaterial: RestorationMaterial | null = null;
  if (/\b(?:composite|resina\s+compuesta|resina)\b/iu.test(sentence)) restorationMaterial = "Resina compuesta";
  else if (/\b(?:vidrio\s+ion[oó]mero|ion[oó]mero\s+de\s+vidrio|\bgic\b)/iu.test(sentence)) restorationMaterial = "Vidrio ionómero";
  else if (/\bamalgama\b/iu.test(sentence)) restorationMaterial = "Amalgama";
  else if (/(?<!\p{L})(?:eugenat\p{L}*|[oó]xido\s+de\s+zinc(?:\s+eugenol)?|zinc[-\s]?eugenol|zoe)(?!\p{L})/iu.test(sentence)) restorationMaterial = "Eugenato";
  else if (/\bcavit\b/iu.test(sentence)) restorationMaterial = "Cavit";
  else if (/\birm\b/iu.test(sentence)) restorationMaterial = "IRM";
  else if (/\botro\s+material\b/iu.test(sentence)) restorationMaterial = "Otro";
  // Cavit, IRM y eugenato son materiales provisorios por naturaleza.
  return { restorationStage: restorationStage ?? (restorationMaterial === "Cavit" || restorationMaterial === "IRM" || restorationMaterial === "Eugenato" ? "provisional" : null), restorationMaterial };
}

function restoredFinding(sentence: string): SurfaceFinding {
  return { condition: "restored", depth: null, icdas: null, activity: null, ...restorationDetailsFrom(sentence) };
}

/** El cemento («cemento de resina», «ionómero de cementación») es lo que pega la restauración, no una obturación nueva. */
const LUTING_CEMENT = /\bcementos?\s+(?:(?:dual|autoadhesivo)\s+)?(?:(?:de|a\s+base\s+de)\s+)?(?:resina|resinos[oa]|(?:vidrio\s+)?ion[oó]mero(?:\s+de\s+vidrio)?)(?:\s+(?:compuesta|dual|autoadhesiv[oa]))?|\b(?:resina|ion[oó]mero)\s+(?:de|para)\s+cementaci[oó]n/giu;
const INLAY = /(?<!\p{L})(?:incrustaci\p{L}*|inlay|onlay)(?!\p{L})/iu;
const CEMENTING = /(?<!\p{L})(?:re)?cement(?:a|an|o|ó|é|amos|aron|ado|ada|ados|adas|aci[oó]n)(?!\p{L})/iu;
const FILLING_VERB = /(?<!\p{L})(?:obtur|restaur)(?:a|an|o|ó|é|amos|ado|ada)(?!\p{L})/iu;
/** Solo dentro de una cementación: «se obtura con cemento de ionómero» sigue siendo una obturación. */
const withoutCement = (sentence: string) => (CEMENTING.test(sentence) || INLAY.test(sentence)) && !FILLING_VERB.test(sentence) ? sentence.replace(LUTING_CEMENT, "cemento") : sentence;
/** Acto de cementar hecho hoy; no «cementada» como adjetivo, ni plan, antecedente o «sin cementación». */
const SEATED_ACT = /(?<!(?<!\p{L})no\s+)(?<!\p{L})(?:se\s+(?:re)?(?:cementa|cementan|cement[oó]|cementaron)|(?:re)?(?:cementamos|cementé)|se\s+(?:realiza|hace|hizo|efect[uú]a|efectu[oó]|realiz[oó])\s+(?:la\s+)?(?:re)?cementaci[oó]n|quedan?\s+(?:re)?cementad[ao]s?)(?!\p{L})|^\s*(?:re)?cementaci[oó]n(?!\p{L})/iu;
const NOT_TODAY = /(?<!\p{L})(?:pr[oó]xim[ao]\s+(?:sesi[oó]n|cita|control|visita)|provisoriamente|cementaci[oó]n\s+provisori[ao]|hace\s+(?:\d+|un|dos|tres|cuatro|cinco|varios)\s+(?:años?|mes(?:es)?|semanas?)|refiere|relata)(?!\p{L})/iu;
const NOT_SEATED = /(?<!\p{L})(?:desaloj\p{L}*|sin\s+cementa\p{L}*|(?:re)?cementar[aá]n?|(?:pendiente|lista)\s+(?:de\s+|para\s+)?(?:la\s+)?cementaci[oó]n)(?!\p{L})/iu;

/** Incrustación cementada hoy: la pieza queda con esa restauración indirecta. */
const inlaySeated = (sentence: string) => INLAY.test(sentence) && SEATED_ACT.test(sentence) && !NOT_TODAY.test(sentence);

/** Las caras de la incrustación son las dichas al nombrarla en ESA pieza. Con varias piezas en una frase o «la otra», no se adivina. */
function inlaySurfaces(all: string[], tooth: number): OdontogramSurface[] {
  const teethOf = (line: string) => [...new Set(toothMentions(line).flatMap((m) => (m.ok ? [m.tooth] : [])))];
  const single = new Set(all.flatMap(teethOf)).size === 1;
  const found: OdontogramSurface[] = [];
  let current: number | null = null;
  for (const line of all) {
    const teeth = teethOf(line);
    if (teeth.length) current = teeth.length === 1 ? teeth[0] : null;
    if (!INLAY.test(line) || /(?<!\p{L})otras?(?!\p{L})/iu.test(line) || teeth.length > 1 || !(single || current === tooth)) continue;
    for (const surface of resolveDictatedSurfaces(surfaceScope(line), tooth).surfaces) if (!found.includes(surface)) found.push(surface);
  }
  return found;
}

function findingFrom(raw: string): FindingResult {
  const sentence = withoutCement(raw);
  const deniesCaries = /\b(?:sin|no)\s+(?:se\s+observa\s+)?caries\b/i.test(sentence);
  const hasCaries = /\bcaries\b/i.test(sentence) && !deniesCaries;
  // «resina vestibular» o «amalgama oclusal» dictadas solas son una obturación existente.
  const restored = (FILLING_VERB.test(sentence) || /\b(?:obturaci[oó]n|obturad[oa]|restauraci[oó]n|restaurad[oa]|resina|amalgama|ion[oó]mero)\b/i.test(sentence)) && !NOT_A_RESTORATION.test(sentence);
  const sealant = /\bsellantes?\b/i.test(sentence);
  const other = /\botra\s+restauraci[oó]n\b/i.test(sentence);
  const sound = /\b(?:sana|sano|sin\s+lesi[oó]n)\b/i.test(sentence) || deniesCaries;
  // «Se realiza obturación … por caries de dentina»: la caries es el motivo; la cara queda obturada.
  // La pieza y la cara pueden ir antes: «Pieza 1.6 oclusal obturación con resina por caries de dentina».
  const nominalTreated = /^\s*(?:(?:pieza\s+)?(?:fdi\s+)?[1-8]\.?[1-8]?\s+)?(?:(?:oclus(?:al|o)|mesial|distal|vestibular|palatin[ao]|lingual|incisal)\s+)*(?:obturaci[oó]n|restauraci[oó]n)(?!\p{L})/iu.test(sentence) && /(?<!\p{L})(?:por|debido\s+a|a\s+causa\s+de)\s+(?:una\s+|la\s+)?caries/iu.test(sentence);
  // «Se cementa incrustación … con ionómero»: el material pega la incrustación; la pieza no queda obturada.
  if (!hasCaries && inlaySeated(sentence) && !FILLING_VERB.test(sentence)) return { finding: { condition: "other_restoration", depth: null, icdas: null, activity: null } };
  // «Se coloca vidrio ionómero para inactivar la caries»: la cara sigue con lesión de caries (inactivada), no queda obturada.
  if (hasCaries && /(?<!\p{L})inactiv(?:ar|a|ad[oa]s?|aci[oó]n|ando)(?!\p{L})/iu.test(sentence)) {
    const reading = cariesDepthFrom(sentence);
    // Lo colocado para inactivar es un material provisorio: queda consignado junto a la caries inactiva.
    const cover = restorationDetailsFrom(sentence);
    const finding: SurfaceFinding = {
      condition: "caries", depth: reading.depth, icdas: (icdasFrom(sentence) ?? null) as SurfaceFinding["icdas"], activity: "inactive",
      ...(cover.restorationMaterial && cover.restorationMaterial !== "Amalgama" ? { restorationStage: "provisional" as const, restorationMaterial: cover.restorationMaterial } : {}),
    };
    return reading.depth ? { finding } : { finding, depthNote: reading.ambiguous ?? "" };
  }
  if (hasCaries && restored && !sealant && !other && !sound && (TREATED_RESTORATION.test(sentence) || nominalTreated)) {
    return { finding: restoredFinding(sentence) };
  }
  // «Caries recurrente bajo la obturación antigua» (sin tratamiento aún): la lesión es la caries; la obturación solo la ubica.
  const recurrentOnRestoration = hasCaries && restored && !sealant && !other && !sound && /\b(?:recurrente|secundaria|bajo\s+(?:la\s+|una\s+|el\s+)?(?:obturaci[oó]n|restauraci[oó]n|resina|amalgama))\b/i.test(sentence);
  const kinds = [hasCaries, restored && !recurrentOnRestoration, sealant, other, sound].filter(Boolean).length;
  if (kinds > 1) return { error: `La frase mezcla hallazgos de superficie y no se eligió uno: «${clip(sentence)}».` };
  if (hasCaries) {
    // La caries se registra igual; la profundidad es opcional y, si falta, solo se pregunta.
    const reading = cariesDepthFrom(sentence);
    const finding: SurfaceFinding = { condition: "caries", depth: reading.depth, icdas: (icdasFrom(sentence) ?? null) as SurfaceFinding["icdas"], activity: activityFrom(sentence) };
    return reading.depth ? { finding } : { finding, depthNote: reading.ambiguous ?? "" };
  }
  if (restored) return { finding: restoredFinding(sentence) };
  if (sealant) return { finding: { condition: "sealant", depth: null, icdas: null, activity: null } };
  if (other) return { finding: { condition: "other_restoration", depth: null, icdas: null, activity: null } };
  if (sound) return { finding: { condition: "sound", depth: null, icdas: null, activity: null } };
  return null;
}

function perioSite(sentence: string): PerioSite | null {
  // Acepta «mesial vestibular», «mesio vestibular», «mesiovestibular», «disto-lingual», «palatal»…
  const text = sentence.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const mesial = /\bmesi(?:al\b|o\s*-?\s*(?=vestibul|buca|lingu|palat))/.test(text);
  const distal = /\bdist(?:al\b|o\s*-?\s*(?=vestibul|buca|lingu|palat))/.test(text);
  const vestibular = /(?:\b|mesio|disto)(?:vestibular|bucal)\b/.test(text);
  const lingual = /(?:\b|mesio|disto)(?:lingual|palatin[oa]|palatal)\b/.test(text);
  if (mesial && distal) return null;
  if (mesial && vestibular) return "MV";
  if (distal && vestibular) return "DV";
  if (mesial && lingual) return "ML";
  if (distal && lingual) return "DL";
  if (vestibular) return "V";
  if (lingual) return "L";
  return null;
}

const SURFACE_ORDER = ["M", "O", "D", "V", "P"];

function fdiToChile(tooth: number): number | null {
  for (let position = 1; position <= 32; position += 1) if (chileToFdi(position) === tooth) return position;
  return null;
}

function faceWord(tooth: number, surface: OdontogramSurface): string {
  const lower = [3, 4, 7, 8].includes(Math.floor(tooth / 10));
  if (surface === "P") return lower ? "lingual" : "palatina";
  if (surface === "O") return tooth % 10 <= 3 ? "incisal" : "oclusal";
  if (surface === "V") return "vestibular";
  if (surface === "M") return "mesial";
  return "distal";
}

export function facesLabel(tooth: number, surfaces: OdontogramSurface[]): string {
  const sorted = [...surfaces].sort((a, b) => SURFACE_ORDER.indexOf(a) - SURFACE_ORDER.indexOf(b));
  if (sorted.length === 1) return faceWord(tooth, sorted[0]);
  return sorted.map((surface) => surface === "O" && tooth % 10 <= 3 ? "I" : surface).join("-");
}

export function describeFinding(tooth: number, finding: SurfaceFinding, surfaces: OdontogramSurface[], root = false): string {
  const faces = facesLabel(tooth, surfaces);
  if (finding.condition === "caries") {
    const name = finding.depth && isCariesDepth(finding.depth) ? CARIES_DEPTH_LABEL[finding.depth].toLowerCase() : "caries (profundidad no consignada)";
    const legacy = !finding.depth && finding.icdas ? `, ICDAS ${finding.icdas}` : "";
    const activity = finding.activity === "active" ? ", activa" : finding.activity === "inactive"
      ? `, inactiva${finding.restorationMaterial ? ` (con ${finding.restorationMaterial.toLowerCase()}${finding.restorationStage === "provisional" ? ", provisorio" : ""})` : ""}` : "";
    return `${name} ${faces}${legacy}${activity} (${icd11Label(cariesIcd11(finding.depth, root))})`;
  }
  if (finding.condition === "restored") {
    const details = [
      finding.restorationStage === "provisional" ? "provisoria" : finding.restorationStage === "definitive" ? "definitiva" : "",
      finding.restorationMaterial ?? "",
    ].filter(Boolean);
    return "obturación " + faces + (details.length ? " (" + details.join(" · ") + ")" : "");
  }
  if (finding.condition === "sealant") return `sellante ${faces}`;
  if (finding.condition === "sound") return `sin lesión visible ${faces}`;
  return `otra restauración ${faces}`;
}

function describeStatus(item: OdontogramChange): string {
  if (item.status === "Corona" || item.kind === "crown") {
    const seat = item.foundation === "implant" ? " sobre implante" : "";
    return `corona${seat}${item.material ? ` de ${item.material}` : ""}${item.shade ? `, color ${item.shade}` : ""}`;
  }
  if (item.status === "Ausente" && /extracci/i.test(item.sourceText)) return "ausente por extracción";
  if (item.status === "Ausente" && item.missingReason === "caries") return "ausente por caries";
  if (item.status === "Ausente") return "ausente";
  if (item.status === "Implante") return "implante";
  if (item.status === "Implante con pilar") return "implante con pilar";
  if (item.status === "Indicación de exodoncia") return "indicación de exodoncia";
  if (item.status === "Resto radicular con endodoncia") return "resto radicular con endodoncia";
  if (item.status && isLesionStatus(item.status)) return item.status.charAt(0).toLowerCase() + item.status.slice(1);
  return item.status ?? "estado registrado";
}

function toothHeading(item: OdontogramChange): string {
  const chile = fdiToChile(item.tooth);
  const fdi = `FDI ${formatFdi(item.tooth)}`;
  return chile && item.tooth < 50 ? `${fdi} (Chile ${chile})` : item.numberingLabel || fdi;
}

function examLines(items: OdontogramChange[]): string[] {
  const teeth: number[] = [];
  for (const item of items) if (!teeth.includes(item.tooth)) teeth.push(item.tooth);
  return teeth.map((tooth) => {
    const group = items.filter((item) => item.tooth === tooth);
    const parts: string[] = [];
    const buckets = new Map<string, { finding: SurfaceFinding; surfaces: OdontogramSurface[]; root: boolean }>();
    for (const item of group) {
      if (item.kind !== "surface" || !item.surface || !item.finding) continue;
      const root = item.finding.condition === "caries" && isRootCaries(item.sourceText);
      const key = `${item.finding.condition}:${item.finding.depth ?? ""}:${item.finding.icdas ?? ""}:${item.finding.activity ?? ""}:${root ? "r" : ""}`;
      const bucket = buckets.get(key) ?? { finding: item.finding, surfaces: [], root };
      bucket.surfaces.push(item.surface);
      buckets.set(key, bucket);
    }
    for (const diagnosis of cariesDiagnoses(group.filter(item => item.treatedCaries && item.finding?.condition === "restored"))) {
      parts.push(`antes del tratamiento: ${diagnosis.findings}`);
    }
    for (const bucket of buckets.values()) parts.push(describeFinding(tooth, bucket.finding, bucket.surfaces, bucket.root));
    for (const item of group) if (item.kind !== "surface") parts.push(describeStatus(item));
    return `${toothHeading(group[0])}: ${parts.join(". ")}.`;
  });
}

export const EXAM_REGISTRY_HEADER = "Examen (odontograma)";
export const TRANSCRIPT_HEADER = "Transcripción completa";
const FICHA_HEADER: Record<FichaField, string> = { allergies: "Alergias", history: "Antecedentes", medications: "Medicamentos" };

function fichaFrom(sentence: string): FichaField | null {
  if (/(?<!\p{L})(?:se\s+indica|receta|prescrib\p{L}*|se\s+deja)(?!\p{L})/iu.test(sentence)) return null;
  // «Se toma CBCT / Rx / impresión» es un examen o registro de hoy, no un medicamento; «sesión de polinucleótidos 2 mg» es lo
  // aplicado en la consulta. Ninguno va a los antecedentes de la ficha.
  if (/(?<!\p{L})(?:se\s+toman?|sesi[oó]n|toma\s+(?:de\s+)?(?:rx|radiograf\p{L}*|cbct|cone\s+beam|scanner|esc[aá]ner|impresi[oó]n\p{L}*|fotos?|fotograf\p{L}*|muestras?|registros?|modelos?|pano\p{L}*|tele\p{L}*|un\s+vuelo))(?!\p{L})/iu.test(sentence)) return null;
  if (/(?<!\p{L})al[eé]rg\p{L}*/iu.test(sentence)) return "allergies";
  if (/(?<!\p{L})(?:medicamentos?|f[aá]rmacos?|toma(?!\s+de(?!\p{L}))|tomando|consume|en\s+tratamiento\s+con|losart[aá]n|metformina|aspirina|clopidogrel|anticoagulante\p{L}*|warfarina|acenocumarol|levotiroxina|enalapril|insulina|omeprazol|atorvastatina)(?!\p{L})|\d+\s*(?:mg|mcg)(?!\p{L})/iu.test(sentence)) return "medications";
  if (/(?<!\p{L})(?:antecedentes?|hipertens\p{L}*|diab[eé]t\p{L}*|cardi[oó]pat\p{L}*|asm[aá]tic\p{L}*|asma|embarazad\p{L}*|epilep\p{L}*|hipotiroid\p{L}*|hipertiroid\p{L}*|fumador\p{L}*|tabaquismo|bifosfonatos?|radioterapia|quimioterapia|vih|hepatitis|marcapasos|anticoagulad\p{L}*)(?!\p{L})/iu.test(sentence)) return "history";
  return null;
}

/** «alérgica a la penicilina toma losartán»: alergia y medicamento son dos datos de la ficha. */
const FICHA_CUT = /\s*[,;]?\s+(?=(?:y\s+)?(?:toma|tomando|consume|usa|en\s+tratamiento\s+con|al[eé]rgic\p{L}*|alergia|antecedentes?|hipertens\p{L}*|diab[eé]t\p{L}*)(?!\p{L}))/iu;

function fichaParts(sentence: string): Array<{ field: FichaField; text: string }> {
  const out: Array<{ field: FichaField; text: string }> = [];
  for (const raw of sentence.split(new RegExp(FICHA_CUT.source, "giu"))) {
    const text = raw.replace(/^y\s+/i, "").trim();
    if (!text) continue;
    const field = fichaFrom(text);
    const last = out.at(-1);
    if (!field || (last && last.field === field)) {
      if (last) last.text = `${last.text} ${text}`;
      else out.push({ field: fichaFrom(sentence) ?? "history", text });
    } else out.push({ field, text });
  }
  return out.length ? out : [{ field: fichaFrom(sentence) ?? "history", text: sentence }];
}

/** Motivo de la visita dicho por el profesional («viene a control por…», «motivo de consulta…»). */
const VISIT_REASON = /(?<!\p{L})(?:motivo\s+de\s+(?:la\s+)?consulta|viene\s+(?:a|por|para)|acude\s+(?:a|por|para)|consulta\s+por)(?!\p{L})/iu;
/** Estado observado sin cambio de odontograma («se encuentra en buen estado», «sin sangrado», «conectado con pilar»). */
const EXAM_STATE = /(?<!\p{L})(?:se\s+encuentra|buen\s+estado|sin\s+(?:hemorragia|sangrado|inflamaci[oó]n|supuraci[oó]n|dolor|movilidad)|conectad[oa]|cicatriz\p{L}*|cerr[oó]\s+bien|t[eé]cnica\s+flapless|flapless)(?!\p{L})/iu;

/** Lo hecho hoy dicho en presente («se realiza profilaxis», «se instala pilar», «se cambia arco»). */
const PERFORMED_TODAY = /(?<!\p{L})(?<!no\s)se\s+(?:realizan?|hacen?|efect[uú]an?|instalan?|colocan?|cementan?|atornillan?|cambian?|activa(?:n)?|ajustan?|pulen?|obturan?|restauran?|extraen?|retiran?|entregan?|toman?|administra)(?!\p{L})/iu;

/** Rehace la sección «Examen (odontograma)» con los cambios que quedaron propuestos. */
export function replaceExamSection(body: string, items: OdontogramChange[]): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const at = lines.findIndex((line) => line.trim() === EXAM_REGISTRY_HEADER);
  const registry = examLines(items);
  if (at >= 0) {
    let stop = at + 1;
    while (stop < lines.length && lines[stop].trim() !== "") stop += 1;
    lines.splice(at, stop - at + (stop < lines.length ? 1 : 0), ...(registry.length ? [EXAM_REGISTRY_HEADER, ...registry, ""] : []));
  } else if (registry.length) {
    lines.unshift(EXAM_REGISTRY_HEADER, ...registry, "");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function composeEvolution(transcript: string, odontogram: OdontogramChange[] = [], clarifications: string[] = [], ficha: FichaChange[] = []): { title: string; body: string } | null {
  const clean = transcript.trim();
  if (!clean) return null;
  const sources = new Set(odontogram.map((item) => clip(item.sourceText, 400)));
  const fichaBySource = new Map(ficha.map((item) => [clip(item.evidence, 400), item.field] as const));
  const relato: string[] = [];
  const fichaLines: Record<FichaField, string[]> = { allergies: [], history: [], medications: [] };
  const otrosExamen: string[] = [];
  const diagnostico: string[] = [];
  const procedimientos: string[] = [];
  const indicaciones: string[] = [];
  const plan: string[] = [];
  const presupuesto: string[] = [];
  const sondaje: string[] = [];
  const pagos: string[] = [];
  const citas: string[] = [];
  const aclaraciones: string[] = [];
  const resto: string[] = [];
  const unresolved: string[] = [];
  // Frases ya respondidas con «Aclaración: <frase>: <respuesta>» no quedan como pendientes.
  const answered = new Set(sentences(clean)
    .map((sentence) => sentence.match(/^aclaraci[oó]n:\s*(.+):[^:]*$/iu)?.[1])
    .filter((quote): quote is string => Boolean(quote))
    .map((quote) => normalizeEvidence(quote)));
  for (const sentence of sentences(clean)) {
    const line = ensurePeriod(capitalize(sentence));
    const key = clip(sentence, 400);
    if (answered.has(normalizeEvidence(sentence)) && sources.size && toothMentions(sentence).length > 0 && !OTHER_FINDING.test(sentence) && !/^aclaraci/iu.test(sentence)) continue;
    if (VISIT_REASON.test(sentence) && !isAppointmentText(sentence)) { relato.push(line); continue; }
    if (sources.has(key)) {
      if (OTHER_FINDING.test(sentence)) otrosExamen.push(line);
      else if (TREATED_RESTORATION.test(sentence) || isPerformed(sentence) || PERFORMED_TODAY.test(sentence)) procedimientos.push(line);
      continue;
    }
    const field = fichaBySource.get(key);
    if (/^aclaraci[oó]n:/iu.test(sentence)) aclaraciones.push(line);
    else if (field) fichaLines[field].push(line);
    else if (isPaymentText(sentence) && !isFuturePayment(sentence)) pagos.push(line);
    else if (isAppointmentText(sentence)) citas.push(line);
    else if (isPatient(sentence)) relato.push(line);
    else if (/\b(?:presupuesto|cotizaci[oó]n)\b/i.test(sentence)) presupuesto.push(line);
    else if (/\bse\s+(?:le\s+)?indica\b/i.test(sentence)) indicaciones.push(line);
    else if (PERFORMED_TODAY.test(sentence) && !isPlan(sentence)) procedimientos.push(line);
    else if (EXAM_STATE.test(sentence)) otrosExamen.push(line);
    else if (isPerformed(sentence)) procedimientos.push(line);
    else if (isPlan(sentence)) plan.push(line);
    else if (/(?<!\p{L})(?:sondaje|sondeo|movilidad)(?!\p{L})/iu.test(sentence)) sondaje.push(line);
    else if (isDiagnosisSentence(sentence)) diagnostico.push(line);
    else if (toothMentions(sentence).length > 0 && OTHER_FINDING.test(sentence)) otrosExamen.push(line);
    else if (toothMentions(sentence).length > 0) unresolved.push(line);
    else resto.push(line);
  }
  const lines: string[] = [];
  if (relato.length) lines.push("Motivo y relato", ...relato, "");
  for (const field of ["allergies", "history", "medications"] as const) {
    if (fichaLines[field].length) lines.push(FICHA_HEADER[field], ...fichaLines[field], "");
  }
  const exam = examLines(odontogram);
  if (exam.length) lines.push(EXAM_REGISTRY_HEADER, ...exam, "");
  if (otrosExamen.length) lines.push("Otros hallazgos del examen", ...otrosExamen, "");
  if (diagnostico.length) lines.push("Diagnóstico", ...diagnostico, "");
  if (procedimientos.length) lines.push("Procedimientos realizados", ...procedimientos, "");
  if (indicaciones.length) lines.push("Indicaciones", ...indicaciones, "");
  if (plan.length) lines.push("Plan de tratamiento", ...plan, "");
  if (presupuesto.length) lines.push("Presupuesto", ...presupuesto, "");
  if (sondaje.length) lines.push("Sondaje", ...sondaje, "");
  if (pagos.length) lines.push("Pagos", ...pagos, "");
  if (citas.length) lines.push("Próxima cita", ...citas, "");
  if (resto.length) lines.push("Otros dichos", ...resto, "");
  if (aclaraciones.length) lines.push("Aclaraciones del profesional", ...aclaraciones, "");
  const pending = [...new Set([...unresolved, ...clarifications.filter((item) => !ROUTING_QUESTION.test(item) && !DEPTH_QUESTION.test(item)).map((item) => item.trim()).filter(Boolean)])];
  if (pending.length) lines.push("Pendiente de aclarar", ...pending.map((item) => ensurePeriod(item)));
  const body = lines.join("\n").trim();
  return body ? { title: "Evolución dictada", body } : null;
}

function mergeFichaText(existing: string, additions: string[]): string {
  const base = existing.trim();
  const blank = !base || /^sin\s+registr\p{L}*\.?$/iu.test(base);
  const fresh = additions.map((item) => item.trim()).filter(Boolean)
    .filter((item) => blank || !normalizeEvidence(base).includes(normalizeEvidence(item)));
  if (!fresh.length) return blank ? base : base;
  return blank ? fresh.join(" ") : `${base}${/[.;]$/.test(base) ? "" : "."} ${fresh.join(" ")}`;
}

/** Valores nuevos de alergias y antecedentes de la ficha. Los medicamentos van dentro de antecedentes. Devuelve null si no hay cambios. */
export function planFichaUpdate(patient: { allergies?: string | null; history?: string | null }, accepted: FichaChange[]): { allergies: string; history: string } | null {
  if (!accepted.length) return null;
  const allergies = mergeFichaText(patient.allergies ?? "", accepted.filter((item) => item.field === "allergies").map((item) => item.text)).slice(0, 2000);
  const meds = accepted.filter((item) => item.field === "medications").map((item) => item.text);
  const history = mergeFichaText(patient.history ?? "", [
    ...accepted.filter((item) => item.field === "history").map((item) => item.text),
    ...(meds.length ? [`Medicamentos: ${meds.join(" ")}`] : []),
  ]).slice(0, 10000);
  if (allergies === (patient.allergies ?? "").trim() && history === (patient.history ?? "").trim()) return null;
  return { allergies: allergies || "Sin registrar", history };
}

/** Sección de la nota con los diagnósticos confirmados, en palabras y sin códigos CIE (Luis, dic-2026). Los códigos quedan en las etiquetas de diagnóstico. */
export const DIAGNOSES_HEADER = "Diagnósticos registrados";
/** Encabezado de las notas guardadas antes de dic-2026 («FDI 4.1: … (CIE-11 DA08.0)»): se sigue reconociendo. */
export const LEGACY_DIAGNOSES_HEADER = "Diagnósticos (CIE-11)";

const DIAGNOSIS_STEM = "(?:pulp|necros|absces|periodont|fractur|fisur|quiste|retracc|recesi|agrand|hiperplas|atrici|desgast|abras|erosi|abfracc|infracc|pericoron|rest|raiz)";
const DIAGNOSIS_DOUBT = new RegExp(`\\b(?:descart\\p{L}*|sospecha|probable|posible|diagnostico diferencial|d\\/d|no\\s+se\\s+confirma|sin\\s+confirmar|por\\s+confirmar|a\\s+descartar|sin\\s+(?:signos?\\s+de\\s+|evidencia\\s+de\\s+)?(?:\\p{L}+\\s+)?${DIAGNOSIS_STEM})`, "iu");

const DIAGNOSIS_CUE = /\b(?:diagnostic[oa]s?|diagnosticamos|dx|corresponde\s+a|se\s+trata\s+de|cuadro\s+de|compatible\s+con)\b/;

/** Frase que solo describe la pieza o sus tejidos (vital, sin movilidad, sana…): hallazgo de examen, no diagnóstico. */
const TOOTH_DESCRIPTION = /^\s*(?:(?:el|la|un|una)\s+)?(?:molar|premolar|incisivo|canino|pieza|diente|muela)\b(?:[^.]|\d\.\d)*?\b(?:vital(?:es)?|sin\s+movilidad|sana?|sano)\b(?:[^.]|\d\.\d)*\.?\s*$/iu;

function isDiagnosisSentence(sentence: string): boolean {
  if (isPatient(sentence) || isPlan(sentence) || isNegatedFinding(sentence)) return false;
  const plain = sentence.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return !DIAGNOSIS_DOUBT.test(plain) && diagnosisMatches(sentence).length > 0;
}

/** La duda clínica no se codifica; se convierte en una pregunta que vuelve al flujo de interpretación con IA. */
function uncertainDiagnosisQuestion(sentence: string): string | null {
  if (!DIAGNOSIS_DOUBT.test(fold(sentence))) return null;
  const matches = diagnosisMatches(sentence);
  if (!matches.length) return null;
  const terms = [...new Set(matches.map((item) => item.term || item.title))];
  const mentions = toothMentions(sentence).filter((item): item is Extract<Mention, { ok: true }> => item.ok);
  const location = mentions.length === 1 ? ` en FDI ${formatFdi(mentions[0].tooth)}` : "";
  return `Diagnóstico por confirmar: «${clip(sentence, 180)}». ¿El clínico confirma ${terms.join(" / ")}${location} como diagnóstico, o debe quedar solo como sospecha? Responde con la corrección; se volverá a interpretar con IA.`;
}

function diagnosisUncertaintyAnswered(sentence: string, transcript: string): boolean {
  const source = normalizeEvidence(sentence);
  return transcript.split(/\n+/).some((line) => {
    if (!/^\s*Aclaraci[oó]n\s*:/iu.test(line)) return false;
    const match = line.match(/^\s*Aclaraci[oó]n\s*:\s*(.+?):\s*(.+)$/iu);
    if (!match?.[2].trim()) return false;
    return source.includes(normalizeEvidence(match[1]));
  });
}

/**
 * Diagnósticos CIE-11 más probables según lo que se hizo, cuando el profesional no dictó el diagnóstico.
 * Todos verificados en el catálogo de la aplicación; se ofrecen como opciones, nunca se guardan solos.
 */
const LIKELY_DIAGNOSES: Record<"extraccion" | "endodoncia" | "restauracion" | "corona" | "higiene", { label: string; codes: string[] }> = {
  corona: { label: "corona", codes: ["DA08.0", "NA0D.02", "DA08.2", "DA09.71"] },
  extraccion: { label: "extracción", codes: ["DA08.0", "DA09.1", "DA0C.Z", "NA0D.06"] },
  endodoncia: { label: "endodoncia", codes: ["DA09.0", "DA09.1", "DA09.71", "DA09.62"] },
  restauracion: { label: "restauración", codes: ["DA08.0", "NA0D.02", "DA08.11", "DA08.12"] },
  higiene: { label: "higiene periodontal", codes: ["DA08.4", "DA0B.Z", "DA0C.Z"] },
};
const ENDO_DONE = /(?<!\p{L})(?:endodoncia|tratamiento\s+de\s+(?:conductos?|canales)|pulpectom\p{L}*|biopulpectom\p{L}*|necropulpectom\p{L}*|pulpotom\p{L}*|trepanaci\p{L}*|conductometr\p{L}*|obturaci[oó]n\s+de\s+conductos?)(?!\p{L})/iu;
const RESTORATION_DONE_RAW = /(?<!\p{L})(?:obturaci[oó]n|restauraci[oó]n|resina|composite|amalgama|ion[oó]mero|tapadura|empaste)(?!\p{L})/iu;
/** Obturación de conductos, retrógrada con MTA, ferulización con resina… no son restauraciones de superficie. */
const NOT_A_RESTORATION = /(?<!\p{L})(?:conductos?|recement\p{L}*|intraconducto|blanqueamiento\s+intracoronari\p{L}*|tope\s+cervical|gutapercha|retr[oó]grad\p{L}*|apicectom\p{L}*|ferul\p{L}*|f[eé]rula|alambre|mta)(?!\p{L})/iu;
const RESTORATION_DONE = { test: (text: string) => RESTORATION_DONE_RAW.test(text) && !NOT_A_RESTORATION.test(text) };
const HYGIENE_DONE = /(?<!\p{L})(?:destartraje|detartraje|tartrectom\p{L}*|raspado|alisado\s+radicular|pulido\s+radicular|profilaxis|instrumentaci[oó]n\s+subgingival)(?!\p{L})/iu;
/** La causa o el diagnóstico ya están dichos («por caries», «por fractura», «diagnóstico…»): no se pregunta. */
const CAUSE_SAID = /(?<!\p{L})(?:diagn[oó]stic\p{L}*|(?:por|debido\s+a|a\s+causa\s+de|motivo)\s+(?:de\s+)?(?:una?\s+|la\s+|el\s+)?(?:caries|fractura|enfermedad|periodont\p{L}*|gingivitis|movilidad|necrosis|pulpitis|absceso|reabsorci\p{L}*|trauma\p{L}*|ortodoncia|indicaci[oó]n|pericoronaritis|infecci[oó]n|quiste|lesi[oó]n|abrasi[oó]n|erosi[oó]n|desgaste))(?!\p{L})/iu;
/** Lo extraído era una raíz o resto radicular: se deduce «Raíz dental retenida». */
const ROOT_EXTRACTED = /(?<!\p{L})(?:ra[ií]z|ra[ií]ces|resto\s+radicular|restos\s+radiculares)(?!\p{L})/iu;
const MAX_DIAGNOSIS_PROMPTS = 3;

/**
 * Lo que el código completa cuando el profesional describió lo que hizo y no dictó el diagnóstico (no depende del modelo):
 * - si se puede deducir, una sugerencia por confirmar: raíz extraída → DA0A.3; implante en pieza ya ausente → DA0A.1;
 * - si no, una pregunta «es probable que hayas olvidado el diagnóstico» con hasta 4 opciones del CIE-11 según el procedimiento
 *   (extracción, endodoncia, restauración, higiene periodontal).
 * No actúa si ya hay diagnóstico para la pieza, si la causa se dictó, si el procedimiento solo está indicado
 * o si el cambio es de algo que ya figuraba (segunda fase, control). Nada se guarda sin que el profesional lo elija.
 */
export function deducedDiagnoses(odontogram: OdontogramChange[], diagnoses: DiagnosisItem[], transcript: string): { prompts: DiagnosisPrompt[]; suggested: DiagnosisItem[] } {
  const prompts: DiagnosisPrompt[] = [];
  const suggested: DiagnosisItem[] = [];
  const covered = new Set(diagnoses.filter((dx) => dx.tooth !== undefined && dx.code).map((dx) => dx.tooth));
  const all = sentences(transcript).filter((text) => !isPlan(text) && !EXTRACTION_INDICATED.test(text));
  const toothOf = (text: string) => toothMentions(text).filter((m) => m.ok).map((m) => (m as { tooth: number }).tooth);
  const named = new Set(all.flatMap(toothOf));
  const sentencesOf = (tooth: number) => (named.size === 1 ? all : all.filter((text) => toothOf(text).includes(tooth)));
  const option = (code: string) => ({ code, title: ICD11[code].title });
  const ask = (tooth: number | undefined, kind: keyof typeof LIKELY_DIAGNOSES) => {
    if (prompts.length >= MAX_DIAGNOSIS_PROMPTS) return;
    const where = tooth === undefined ? "" : ` de FDI ${formatFdi(tooth)}`;
    prompts.push({
      id: `dxq-${kind}-${tooth ?? "general"}`,
      ...(tooth === undefined ? {} : { tooth }),
      procedure: LIKELY_DIAGNOSES[kind].label,
      question: `Es probable que hayas olvidado el diagnóstico${where} (${LIKELY_DIAGNOSES[kind].label}): elige uno de los propuestos.`,
      options: LIKELY_DIAGNOSES[kind].codes.filter((code) => ICD11[code]).map(option),
    });
  };
  const suggest = (tooth: number, code: string, evidence: string) => {
    if (!ICD11[code]) return;
    const dx: DiagnosisItem = { id: `dx-deducido-${tooth}`, tooth, code, title: ICD11[code].title, label: "", evidence: clip(evidence, 400), findings: "", origin: "reglas", suggested: { from: "nota", term: clip(evidence, 120) } };
    dx.label = diagnosisLabel(dx);
    suggested.push(dx);
  };

  // Piezas tratadas hoy: cambios del odontograma (sin aviso) y piezas nombradas en frases de endodoncia o restauración.
  const teeth: number[] = [];
  const add = (tooth: number) => { if (!teeth.includes(tooth)) teeth.push(tooth); };
  for (const change of odontogram) if (!change.advisory) add(change.tooth);
  for (const text of all) if ((ENDO_DONE.test(text) && !isPriorEndoSentence(text)) || RESTORATION_DONE.test(text)) for (const tooth of toothOf(text)) add(tooth);
  const adviseOnly = new Set(odontogram.filter((change) => change.advisory && change.advisory !== ENDO_STAGE_UNSAID).map((change) => change.tooth));

  for (const tooth of teeth) {
    if (covered.has(tooth) || adviseOnly.has(tooth)) continue;
    const own = sentencesOf(tooth);
    // Si dijo la causa pero no quedó ningún diagnóstico registrado para la pieza (covered), igual se propone: nada queda sin diagnóstico.
    const statuses = odontogram.filter((change) => change.tooth === tooth && change.kind === "status" && !change.advisory).map((change) => change.status);
    const status = statuses.includes("Implante") ? "Implante" : statuses.includes("Ausente") ? "Ausente" : statuses[0];
    const extracted = (status === "Ausente" || status === "Implante") && own.some((text) => EXTRACTION_ANY.test(text));
    if (extracted) {
      const root = own.find((text) => EXTRACTION_ANY.test(text) && ROOT_EXTRACTED.test(text));
      if (root) suggest(tooth, "DA0A.3", root);
      else ask(tooth, "extraccion");
      continue;
    }
    if (status === "Implante") {
      suggest(tooth, "DA0A.1", own.find((text) => /\bimplantes?\b/i.test(text)) ?? "");
      continue;
    }
    if (own.some((text) => ENDO_DONE.test(text) && !isPriorEndoSentence(text))) { ask(tooth, "endodoncia"); continue; }
    // Corona hecha hoy sobre diente natural (no sobre implante): también se propone el diagnóstico que la justifica.
    const crownToday = odontogram.some((change) => change.tooth === tooth && change.status === "Corona" && !change.advisory && change.foundation !== "implant");
    if (crownToday) { ask(tooth, "corona"); continue; }
    const restored = odontogram.some((change) => change.tooth === tooth && change.kind === "surface" && change.finding?.condition === "restored" && !change.advisory);
    if (restored || own.some((text) => RESTORATION_DONE.test(text) && !/\b(?:corona|carilla|incrustaci)/i.test(text))) ask(tooth, "restauracion");
  }
  // Higiene periodontal: diagnóstico general (sin pieza) si no hay ninguno gingival o periodontal.
  const periodontalSaid = diagnoses.some((dx) => /^DA0[BC]/.test(dx.code)) || all.some((text) => CAUSE_SAID.test(text) && /gingiv|periodont/i.test(text));
  if (!periodontalSaid && all.some((text) => HYGIENE_DONE.test(text))) ask(undefined, "higiene");
  return { prompts, suggested };
}

/** Texto de la línea de un diagnóstico en la nota. */
export function diagnosisLabel(item: Pick<DiagnosisItem, "tooth" | "code" | "title" | "findings" | "suggested">): string {
  const where = item.tooth ? `FDI ${formatFdi(item.tooth)}${item.findings ? ` ${item.findings}` : ""}: ` : item.findings ? `${item.findings}: ` : "";
  const code = item.code ? `CIE-11 ${item.code}` : "sin código CIE-11";
  const suggested = item.suggested ? `, equivalencia sugerida de «${item.suggested.term}»` : "";
  return `${where}${item.title} (${code}${suggested})`;
}

/**
 * Diagnósticos dictados por el profesional (no relatos del paciente, ni negaciones, ni sospechas, ni planes),
 * con código CIE-11 verificado o como etiqueta sin código. Las caries van aparte, con su profundidad.
 */
export function textDiagnoses(text: string): DiagnosisItem[] {
  const out: DiagnosisItem[] = [];
  for (const sentence of sentences(text)) {
    if (!isDiagnosisSentence(sentence)) continue;
    const mention = toothMentions(sentence).find((item) => item.ok);
    const sentenceTooth = mention && mention.ok ? mention.tooth : undefined;
    // «pieza 1.1 subluxación pieza 2.1 fractura…»: cada pieza dictada lleva su propio diagnóstico.
    const clauses = sentence.split(/(?=\b(?:pieza|diente)\s)/iu).filter((clause) => clause.trim());
    const found = clauses.length > 1
      ? clauses.flatMap((clause) => {
          const own = toothMentions(clause).find((item) => item.ok);
          let tooth = own && own.ok ? own.tooth : undefined;
          if (tooth === undefined && diagnosisMatches(clause).length) {
            // «Fractura coronaria complicada de la | pieza 21…»: el corte deja la pieza en la cláusula siguiente.
            const index = clauses.indexOf(clause);
            const next = clauses[index + 1] ? toothMentions(clauses[index + 1]).find((item) => item.ok) : undefined;
            if (next && next.ok && /(?:\b(?:de|del|en|a|la|el)\s*)+$/iu.test(clause.trim())) tooth = next.tooth;
            else tooth = sentenceTooth;
          }
          return diagnosisMatches(clause).map((match) => ({ match, tooth }));
        })
      : (() => {
          const matches = diagnosisMatches(sentence);
          // Un solo diagnóstico para varias piezas de la misma frase («desgaste en 1.3 y 2.3»): uno por pieza.
          const teeth = [...new Set(toothMentions(sentence).filter((item) => item.ok).map((item) => (item as { tooth: number }).tooth))];
          if (matches.length === 1 && teeth.length > 1) return teeth.map((tooth) => ({ match: matches[0], tooth }));
          return matches.map((match) => ({ match, tooth: sentenceTooth }));
        })();
    for (const { match, tooth: mentioned } of found) {
      // La periodontitis y la gingivitis se dictan del paciente, no de la pieza que se nombre en la misma frase.
      const tooth = /^(?:periodontitis|gingivitis)(?!\p{L}*\s+(?:apical|periapical))/iu.test(match.title) ? undefined : mentioned;
      if (out.some((done) => done.code === match.code && done.title === match.title && done.tooth === tooth)) continue;
      const item: DiagnosisItem = { id: `dx-${out.length + 1}`, tooth, code: match.code, title: match.title, label: "", evidence: clip(sentence, 400), findings: "", origin: "reglas", term: match.term, ...(match.suggested ? { suggested: match.suggested } : {}) };
      item.label = diagnosisLabel(item);
      out.push(item);
    }
  }
  return out;
}

const ROOT_CARIES = /\b(?:caries\s+(?:de\s+(?:la\s+)?)?(?:radicular|raiz|cemento)|radicular|cementari[ao]|superficie\s+radicular)\b/;

/** Caries radicular (cemento): se dijo en la cita del hallazgo. */
export function isRootCaries(sourceText: string | undefined): boolean {
  return ROOT_CARIES.test(fold(sourceText ?? "")) && !/\bresto\s+radicular\b/.test(fold(sourceText ?? ""));
}

/**
 * Diagnóstico CIE-11 de cada caries propuesta, por pieza y profundidad. La caries con compromiso pulpar
 * propone además un diagnóstico pulpar (DA09.Z) como sugerencia a confirmar.
 */
export function cariesDiagnoses(items: OdontogramChange[]): DiagnosisItem[] {
  const groups = new Map<string, OdontogramChange[]>();
  for (const original of items) {
    if (original.kind !== "surface") continue;
    // Caries tratada en la misma sesión: la superficie queda restaurada, pero el diagnóstico se conserva.
    const item = original.finding?.condition === "caries" ? original : original.finding?.condition === "restored" && original.treatedCaries ? { ...original, finding: original.treatedCaries } : null;
    if (!item || item.finding?.condition !== "caries") continue;
    const key = `${item.tooth}:${item.finding.depth ?? ""}:${isRootCaries(item.sourceText) ? "r" : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const out: DiagnosisItem[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    const depth = first.finding?.depth ?? null;
    const root = isRootCaries(first.sourceText);
    const icd = cariesIcd11(depth, root);
    const name = (depth ? CARIES_DEPTH_LABEL[depth] : "Caries, profundidad no consignada") + (root && depth !== "pulpar" ? " (radicular)" : "");
    const faces = facesLabel(first.tooth, group.map((item) => item.surface).filter((face): face is OdontogramSurface => Boolean(face)));
    const findings = `${faces}: ${name.toLowerCase()}`;
    out.push({ id: `dxc-${out.length + 1}`, tooth: first.tooth, code: icd.code, title: icd.title, label: `FDI ${formatFdi(first.tooth)} ${faces}: ${name} (${icd11Label(icd)})`, evidence: clip(first.sourceText, 400), findings, origin: "reglas" });
    if (depth === "pulpar" && !out.some((item) => item.tooth === first.tooth && item.code === "DA09.Z")) {
      const pulp = ICD11["DA09.Z"];
      const item: DiagnosisItem = { id: `dxc-${out.length + 1}`, tooth: first.tooth, code: pulp.code, title: pulp.title, label: "", evidence: clip(first.sourceText, 400), findings: "caries con compromiso pulpar", origin: "reglas", suggested: { from: "caries-pulpar", term: "caries con compromiso pulpar" } };
      item.label = diagnosisLabel(item);
      out.push(item);
    }
  }
  return out;
}

/**
 * Junta los diagnósticos de caries, reglas e IA. Si ya se dictó un diagnóstico pulpar (DA09.x) para la pieza,
 * no se sugiere DA09.Z por la caries pulpar. Coincidencias IA/reglas quedan como «ia+reglas».
 */
export function mergeDiagnoses(caries: DiagnosisItem[], rules: DiagnosisItem[], ai: DiagnosisItem[] = []): DiagnosisItem[] {
  const out: DiagnosisItem[] = [];
  const same = (a: DiagnosisItem, b: DiagnosisItem) => a.code === b.code && (a.code ? true : fold(a.title) === fold(b.title)) && (a.tooth ?? 0) === (b.tooth ?? 0);
  for (const item of [...rules, ...ai]) {
    const prior = out.find((done) => same(done, item));
    if (prior) { if (prior.origin !== item.origin) prior.origin = "ia+reglas"; continue; }
    out.push({ ...item });
  }
  const pulpCoded = (tooth?: number) => out.some((item) => item.tooth === tooth && item.code.startsWith("DA09") && item.code !== "DA09.Z");
  const withCaries = caries.filter((item) => !(item.suggested?.from === "caries-pulpar" && pulpCoded(item.tooth)));
  return [...withCaries, ...out].map((item, index) => ({ ...item, id: `dx-${index + 1}` }));
}

/** Concepto elegido por la IA → código del catálogo: por las reglas o por título/sinónimo exacto. */
function diagnosisFromTerm(term: string): { code: string; title: string; suggested?: SuggestedMapping } | null {
  const matches = diagnosisMatches(term);
  if (matches.length) return matches[0];
  const target = fold(term).replace(/[.,;:]+$/, "").trim();
  if (target.length < 4) return null;
  for (const entry of ICD11_CATALOG) {
    if (entry.kind !== "stem" || !entry.isLeaf) continue;
    if ([entry.title, ...entry.synonyms].some((name) => fold(name) === target)) return { code: entry.code, title: ICD11[entry.code].title };
  }
  return null;
}

function withoutSection(lines: string[], header: string): string[] {
  const at = lines.findIndex((line) => line.trim() === header);
  if (at < 0) return lines;
  let stop = at + 1;
  while (stop < lines.length && lines[stop].trim() !== "") stop += 1;
  return [...lines.slice(0, at), ...lines.slice(stop + 1)];
}

/** Agrega (o reemplaza) la sección de diagnósticos CIE-11 dictados, antes de la transcripción literal. */
export function withDiagnosesSection(body: string, diagnoses: DiagnosisItem[]): string {
  const lines = withoutSection(withoutSection(body.replace(/\r\n/g, "\n").split("\n"), DIAGNOSES_HEADER), LEGACY_DIAGNOSES_HEADER);
  // Un mismo código sin pieza sobra si ya está con pieza («FDI 4.3: Pérdida de dientes…» y «Pérdida de dientes…»).
  const withTooth = new Set(diagnoses.filter((item) => item.tooth).map((item) => item.code));
  const textOnly = diagnoses.filter((item) => !item.code.startsWith("DA08.0") && !(!item.tooth && withTooth.has(item.code))).map((item) => ({ ...item, label: clinicalDiagnosisText(item.label || diagnosisLabel(item)) }));
  if (!textOnly.length) return lines.join("\n").trim();
  const cut = lines.findIndex((line) => line.trim() === TRANSCRIPT_HEADER);
  const at = cut >= 0 ? cut : lines.length;
  lines.splice(at, 0, ...(at > 0 && lines[at - 1].trim() !== "" ? [""] : []), DIAGNOSES_HEADER, ...[...new Set(textOnly.map((item) => item.label))], "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Arma el texto clínico que se guarda: nota revisada y odontograma aceptado; el dictado queda fuera del historial. */
export function finalizeEvolution(body: string, accepted: OdontogramChange[], diagnoses?: DiagnosisItem[]): string {
  // Sin lista se respeta la nota tal como quedó editada (incluida su sección CIE-11); con lista (aunque vacía),
  // la sección refleja exactamente las etiquetas confirmadas por el profesional.
  const lines = (diagnoses ? withDiagnosesSection(body, diagnoses) : body.replace(/\r\n/g, "\n")).split("\n");
  const cut = lines.findIndex((line) => line.trim() === TRANSCRIPT_HEADER);
  const kept = cut >= 0 ? lines.slice(0, cut) : lines;
  let at = kept.findIndex((line) => line.trim() === EXAM_REGISTRY_HEADER);
  if (at >= 0) {
    let stop = at + 1;
    while (stop < kept.length && kept[stop].trim() !== "") stop += 1;
    kept.splice(at, stop - at + (stop < kept.length ? 1 : 0));
  } else {
    const exam = kept.findIndex((line) => /^examen\b/i.test(line.trim()));
    if (exam >= 0) {
      let stop = exam + 1;
      while (stop < kept.length && kept[stop].trim() !== "") stop += 1;
      at = stop + 1;
    } else at = kept.length;
  }
  const registry = examLines(accepted).map(withoutIcdCodes);
  if (registry.length) kept.splice(Math.min(at, kept.length), 0, EXAM_REGISTRY_HEADER, ...registry, "");
  const note = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return note.slice(0, 30000);
}

function dedupeKey(item: OdontogramChange): string {
  return [item.tooth, item.kind, item.surface ?? "", item.status ?? "", item.foundation ?? "", item.finding?.condition ?? "", item.finding?.depth ?? "", item.finding?.icdas ?? "", item.material ?? ""].join(":");
}

export function structureTranscript(transcript: string, options: { today?: string } = {}): DictationProposal {
  const today = options.today ?? santiagoToday();
  const clarifications: string[] = [];
  const odontogram: OdontogramChange[] = [];
  const budget: BudgetChange[] = [];
  const perio: PerioStub[] = [];
  const perioPending: PerioPending[] = [];
  let lastPerioItems: PerioStub[] = [];
  let lastAnyMention: Extract<Mention, { ok: true }> | null = null;
  let lastPerioMention: ReturnType<typeof toothMentions>[number] | null = null;
  const mobility: MobilityChange[] = [];
  let perioClassification: PerioClassificationChange | undefined;
  const recession: RecessionChange[] = [];
  const payments: PaymentChange[] = [];
  const appointments: AppointmentChange[] = [];
  const incomplete: OdontogramChange[] = [];
  const assumedSealant = new Set<number>();
  const ficha: FichaChange[] = [];
  const priorEndo: PriorEndoChange[] = [];
  const seen = new Set<string>();
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}-${++counter}`;

  // Frases que no están bajo «Plan», «Diagnóstico», «Antecedentes»…: solo ellas pueden decir lo hecho hoy.
  const doneToday = new Set(noteSentences(doneTodayText(transcript)).map((line) => normalizeEvidence(line)));
  const allSentences = sentences(transcript).flatMap((line) => {
    const parts = line.split(/,?\s+y\s+(?=ausencia\s+de(?:l|\s+la|\s+las)?\s)/iu).filter((part) => part.trim());
    // «caries … en la 4.6, y caries … en la 4.5»: cada hallazgo con su pieza va aparte para no mezclar las caras.
    return parts.flatMap((part) => {
      const pieces = part.split(/,\s+(?:y\s+)?(?=(?:caries|obturaci[oó]n|restauraci[oó]n|sellantes?|fractura|lesi[oó]n)(?!\p{L}))/iu).filter((piece) => piece.trim());
      return pieces.length > 1 && pieces.every((piece) => toothMentions(piece).some((found) => found.ok)) ? pieces : [part];
    });
  });
  // «El diagnóstico está claro…» no es un diagnóstico perdido si en otra frase sí se dictó uno reconocido.
  const transcriptHasDiagnosis = allSentences.some((line) => isDiagnosisSentence(line));
  for (const [sentenceIndex, sentence] of allSentences.entries()) {
    if (isPriorEndoSentence(sentence)) {
      for (const found of toothMentions(sentence)) {
        if (!found.ok || priorEndo.some((item) => item.tooth === found.tooth)) continue;
        priorEndo.push({ id: nextId("epr"), tooth: found.tooth, numberingLabel: found.numberingLabel, year: priorEndoYear(sentence, today), evidence: clip(sentence, 300), origin: "reglas" });
      }
    }
    const field = fichaFrom(sentence);
    if (field && toothMentions(sentence).length === 0) {
      for (const part of fichaParts(sentence)) {
        ficha.push({ id: nextId("fic"), field: part.field, text: ensurePeriod(capitalize(clip(part.text, 400))), evidence: clip(part.text, 400), origin: "reglas" });
      }
      continue;
    }
    // Un diagnóstico dictado queda como etiqueta para confirmar en la revisión: no hace falta el aviso.
    const ownMention = toothMentions(sentence).find((item): item is Extract<Mention, { ok: true }> => item.ok);
    const taggedDiagnosis = isDiagnosisSentence(sentence);
    if (!taggedDiagnosis && !/^\s*Aclaraci[oó]n\s*:/iu.test(sentence) && !diagnosisUncertaintyAnswered(sentence, transcript)) {
      const question = uncertainDiagnosisQuestion(sentence);
      if (question) clarifications.push(question);
    }
    if (!taggedDiagnosis && !perioClassificationFrom(sentence) && /\b(?:epb|l[oö]e[\s-]?silness|aap[\s-]?efp|estadio|grado)\b/i.test(sentence) && /\b(?:periodon|sextante|epb|gingival)\b/i.test(sentence)) {
      clarifications.push("El dictado menciona tamizaje o clasificación periodontal. No se infiere diagnóstico ni se guarda el periodontograma.");
    }
    if (!taggedDiagnosis && !transcriptHasDiagnosis && /\bdiagn[oó]stico\b/i.test(sentence)) {
      clarifications.push("No se creó un diagnóstico confirmado a partir del dictado.");
    }
    const inheritedMention = lastAnyMention;
    if (ownMention) lastAnyMention = ownMention;
    const grade = mobilityGrade(sentence);
    if (grade) {
      // «Movilidad grado 1.» sin pieza: se refiere a la pieza del sondaje anterior.
      const own = toothMentions(sentence);
      for (const mention of own.length ? own : lastPerioMention ? [lastPerioMention] : []) {
        if (mention.ok) mobility.push({ id: nextId("mov"), tooth: mention.tooth, numberingLabel: mention.numberingLabel, grade, evidence: clip(sentence, 400), origin: "reglas" });
      }
    }
    const furcationGrade = furcationGradeFrom(sentence);
    if (furcationGrade) {
      const own = toothMentions(sentence);
      const fallback = lastPerioMention ?? inheritedMention;
      for (const mention of own.length ? own : fallback ? [fallback] : []) {
        if (mention.ok) mobility.push({ id: nextId("mov"), tooth: mention.tooth, numberingLabel: mention.numberingLabel, grade: furcationGrade, evidence: clip(sentence, 400), origin: "reglas", kind: "furcacion" });
      }
    }
    for (const reading of recessionReadings(sentence)) {
      const own = toothMentions(sentence);
      const mention = own.find((item) => item.ok) ?? lastPerioMention ?? inheritedMention;
      if (!mention?.ok) continue;
      if (!reading.site) { clarifications.push(`¿En qué sitio está la recesión de ${reading.mm} mm en FDI ${mention.numberingLabel.replace(/^FDI\s*/, "")} (mesial o distal con vestibular o palatino/lingual)? «${clip(sentence, 120)}»`); continue; }
      if (!recession.some((done) => done.tooth === mention.tooth && done.site === reading.site)) recession.push({ id: nextId("rec"), tooth: mention.tooth, numberingLabel: mention.numberingLabel, site: reading.site, mm: reading.mm, evidence: clip(sentence, 400), origin: "reglas" });
    }
    const classified = perioClassificationFrom(sentence);
    if (classified) perioClassification = { id: nextId("cla"), ...classified, evidence: clip(sentence, 400), origin: "reglas" };
    // «Sangrado en los tres sitios» / «todos con sangrado» (frase suelta): marca las lecturas de la frase anterior.
    if (lastPerioItems.length && !toothMentions(sentence).length && /(?<!\p{L})(?:(?:todos|todas|los\s+(?:tres|seis)\s+sitios)\s+(?:con\s+)?sangrado|sangrado(?:\s+al\s+sondaje)?\s+(?:en|de)\s+(?:todos|los\s+(?:tres|seis)\s+sitios))(?!\p{L})/iu.test(sentence)) {
      for (const item of lastPerioItems) item.bleeding = true;
      continue;
    }
    lastPerioItems = [];
    if (/(?<!\p{L})(?:sondaje|sondeo)(?!\p{L})/iu.test(sentence) || (/(?<!\p{L})periodontograma(?!\p{L})/iu.test(sentence) && /\d/.test(sentence)) || perioFragments(sentence).length >= 2 || (lastPerioMention && perioTriplets(sentence, lastPerioMention).length > 0)) {
      // Tres cifras por cara («5 5 6 por vestibular y 4 4 5 por lingual»): mesial, central y distal en ese orden.
      const triplets = perioTriplets(sentence, inheritedMention);
      if (triplets.length) {
        for (const part of triplets) {
          const item: PerioStub = {
            id: nextId("per"), tooth: part.mention.tooth, numberingLabel: part.mention.numberingLabel, site: part.site, siteLabel: SITE_LABEL[part.site],
            depth: part.depth, sourceText: clip(sentence), persisted: false, bleeding: part.bleeding, suppuration: part.suppuration, evidence: clip(sentence, 400), origin: "reglas",
          };
          perio.push(item); lastPerioItems.push(item);
        }
        lastPerioMention = triplets[0].mention;
        continue;
      }
      // Varias mediciones en una frase («mesiovestibular 5 mm con sangrado, distovestibular 6 mm»): una lectura por sitio.
      const several = perioFragments(sentence);
      if (several.length >= 2) {
        for (const part of several) {
          const item: PerioStub = {
            id: nextId("per"), tooth: part.mention.tooth, numberingLabel: part.mention.numberingLabel, site: part.site, siteLabel: SITE_LABEL[part.site],
            depth: part.depth, sourceText: clip(sentence), persisted: false, bleeding: part.bleeding, suppuration: part.suppuration, evidence: clip(sentence, 400), origin: "reglas",
          };
          perio.push(item); lastPerioItems.push(item);
        }
        lastPerioMention = several[0].mention;
        continue;
      }
      const reading = perioReading(sentence, inheritedMention);
      if (/(?<!\p{L})(?:sondaje|sondeo)(?:\s+de)?\s+\d{1,2}[.,]\d+\s*(?:mm|mil[ií]metros)/iu.test(sentence)) clarifications.push("El sondaje con decimal no se anota. Usa milímetros enteros.");
      else if (!reading.mention && /(?<!\p{L})(?:generalizad\p{L}*|en\s+general|en\s+toda\s+la\s+boca|boca\s+completa|todas\s+las\s+piezas|localizad\p{L}*)(?!\p{L})/iu.test(sentence)) {
        // «Sangrado al sondaje generalizado» es una nota periodontal, no un registro por pieza: queda en la evolución.
      } else if (!reading.mention) { if (!/(?<!\p{L})(?:sextantes?|generaliz\p{L}*|toda\s+la\s+boca|todas\s+las\s+piezas)(?!\p{L})/iu.test(sentence)) clarifications.push(`Sondaje sin una pieza identificada: «${clip(sentence)}». ¿En qué pieza?`); }
      else if (reading.depth !== null && reading.depth > 15) clarifications.push(`Sondaje fuera de 0 a 15 mm: «${clip(sentence)}».`);
      else if (reading.depth === null && !reading.bleeding && !reading.suppuration) clarifications.push(`Sondaje sin milímetros enteros: «${clip(sentence)}». No se anota.`);
      else if (reading.depth === null || !reading.site) {
        perioPending.push({ id: nextId("pen"), tooth: reading.mention.tooth, numberingLabel: reading.mention.numberingLabel, site: reading.site, depth: reading.depth, bleeding: reading.bleeding, suppuration: reading.suppuration, evidence: clip(sentence, 400), origin: "reglas" });
      } else {
        perio.push({
          id: nextId("per"),
          tooth: reading.mention.tooth,
          numberingLabel: reading.mention.numberingLabel,
          site: reading.site,
          siteLabel: SITE_LABEL[reading.site],
          depth: reading.depth,
          sourceText: clip(sentence),
          persisted: false,
          bleeding: reading.bleeding,
          suppuration: reading.suppuration,
          evidence: clip(sentence, 400),
          origin: "reglas",
        });
      }
      continue;
    }

    if (isPaymentText(sentence) && !isFuturePayment(sentence)) {
      const concept = paymentConcept(sentence);
      const details = paymentAmountDetails(sentence, paymentContextAmounts(sentence, transcript));
      if (details) payments.push({
        id: nextId("pag"),
        amount: details.amount,
        method: paymentMethodFrom(sentence),
        concept,
        evidence: clip(sentence, 400),
        origin: "reglas",
        ...(details.baseAmount ? { baseAmount: details.baseAmount, percentage: details.percentage } : {}),
      });
      else clarifications.push(`Pago sin monto base inequívoco: «${clip(sentence)}». ¿Cuál es el monto total al que corresponde el abono?`);
      const isBudget = isNewBudgetQuote(sentence);
      if (isBudget) {
        const budgetAmount = parseAmount(sentence) ?? spokenAmounts(sentence)[0]?.value ?? null;
        const label = budgetLabel(sentence);
        if (budgetAmount) budget.push({ id: nextId("pre"), title: "Presupuesto dictado", label, amount: budgetAmount, sourceText: clip(sentence) });
        else {
          budget.push({ id: nextId("pre"), title: "Presupuesto dictado", label, amount: 0, sourceText: clip(sentence) });
          clarifications.push(`Falta el monto en pesos de «${label}». Complétalo antes de guardar.`);
        }
      }
      continue;
    }
    if (isAppointmentText(sentence)) {
      const appointment = appointmentFrom(sentence, today, nextId("cit"), "reglas");
      // «Hasta la próxima sesión» es una despedida: sin fecha ni hora no hay cita que crear ni que preguntar.
      if (!appointment.day && !appointment.time && /\bhasta\s+(?:la\s+)?pr[oó]xim[ao]\b/iu.test(sentence)) continue;
      appointments.push(appointment);
      continue;
    }

    const isBudget = /\b(?:presupuesto|presupuesta|cotizaci[oó]n|honorarios)\b/i.test(sentence);
    // Un monto hablado también es de presupuesto si la frase es del plan o dice «pesos»/«lucas» (sin la palabra «presupuesto»).
    const priced = isBudget || isPlan(sentence) || inPlanContext(allSentences, sentenceIndex) || /(?<!\p{L})(?:pesos|lucas?|lukas?)(?!\p{L})/iu.test(sentence);
    const amount = parseAmount(sentence) ?? (priced ? spokenAmounts(sentence)[0]?.value ?? null : null);
    if (amount) {
      // «Se planifica regeneración ósea guiada. Presupuesto de 350 mil pesos»: si la frase del monto no nombra la prestación, se usa la de la frase anterior.
      let label = budgetLabel(sentence);
      const previous = sentenceIndex > 0 ? allSentences[sentenceIndex - 1] : "";
      if (label === "Prestación dictada" && previous && !parseAmount(previous) && !spokenAmounts(previous).length) {
        const fromPrevious = budgetLabel(previous);
        if (fromPrevious !== "Prestación dictada") label = fromPrevious;
      }
      budget.push({ id: nextId("pre"), title: "Presupuesto dictado", label, amount, sourceText: clip(sentence) });
    } else if (/\b(?:presupuesto|cotizaci[oó]n|honorarios)\b/i.test(sentence)) {
      const label = budgetLabel(sentence);
      budget.push({ id: nextId("pre"), title: "Presupuesto dictado", label, amount: 0, sourceText: clip(sentence) });
      clarifications.push(`Falta el monto en pesos de «${label}». Complétalo antes de guardar.`);
    }

    if (isPatient(sentence)) {
      if (/(?:^|\P{L})(?:caries|ausente|implantes?|obturaci\p{L}*|corona|extraj\p{L}*|extra[ií]d\p{L}*|exodoncia)(?!\p{L})/iu.test(sentence)) {
        clarifications.push(`Relato, no hallazgo confirmado: «${clip(sentence)}».`);
      }
      continue;
    }
    if ((isPlan(sentence) || inPlanContext(allSentences, sentenceIndex)) && !isPerformed(sentence) && !EXTRACTION_INDICATED.test(sentence)) {
      if (isPlanStrict(sentence) && /\b(?:implante|corona|exodoncia|caries|obturaci)\b/i.test(sentence)) {
        clarifications.push(`Plan o presupuesto, sin cambio de odontograma: «${clip(sentence)}».`);
      }
      continue;
    }
    if (isNegatedFinding(sentence) && !/\b(?:sana|sano|sin\s+lesi[oó]n)\b/i.test(sentence)) {
      clarifications.push(`Hallazgo negado, sin cambio de odontograma: «${clip(sentence)}».`);
      continue;
    }
    // «Fractura de raíz en la 1.4» sin tipo: no se adivina el estado, pero se pregunta para no perderla.
    if (/(?<!\p{L})fractur\p{L}*(?!\p{L})/iu.test(sentence) && !lesionStatusesFrom(sentence).length
      && !/(?<!\p{L})fractur\p{L}*\s+(?:de(?:l)?\s+)?(?:la\s+|el\s+|una\s+|un\s+)?(?:limas?|instrumentos?|provisori\p{L}*|provisional\p{L}*|corona\s+provisori\p{L}*|restauraci\p{L}*|resinas?|amalgamas?|obturaci\p{L}*|pr[oó]tesis|carillas?|incrustaci\p{L}*|perno|poste|implantes?|tornillo|aparato|bracket)/iu.test(sentence)
      && !isPlan(sentence) && !isNegatedFinding(sentence) && !LESION_NOT_CONFIRMED.test(sentence)) {
      for (const mention of toothMentions(sentence)) {
        const ask = `Fractura en FDI ${formatFdi(mention.ok ? mention.tooth : 0)} sin tipo (coronaria de esmalte, con dentina o con pulpa expuesta; corono-radicular; radicular horizontal o vertical): elige el estado si corresponde registrarla.`;
        if (mention.ok && !clarifications.includes(ask)) clarifications.push(ask);
      }
    }
    if (/\bresto\s+radicular\b/i.test(sentence) && !/\bendodoncia\b/i.test(sentence) && !EXTRACTION_DONE.test(sentence)) {
      clarifications.push("Hay un resto radicular sin decir si tiene endodoncia. No se cambió el estado general.");
    }

    if (/(?<!\p{L})(?:exodoncia|extracci[oó]n)\s+(?:de|del)\s+(?:la\s+|el\s+|los\s+|las\s+)?(?:pieza|diente|molar|premolar|incisivo|canino|muela|cordal|\d|(?:diez|once|doce|trece|catorce|quince|diecis[eé]is|diecisiete|dieciocho|diecinueve|veinte|veinti\p{L}+|treinta|cuarenta)(?!\p{L}))/iu.test(sentence)
      && !EXTRACTION_DONE.test(sentence) && !EXTRACTION_INDICATED.test(sentence)
      // Un título o motivo («Extracción de la pieza 2.1 e implante») seguido de «se realiza extracción…»: ya está respondido.
      && !allSentences.some((other) => other !== sentence && EXTRACTION_DONE.test(other))
      && !/(?<!\p{L})(?:planific\p{L}*|se\s+indic\p{L}*|se\s+plante\p{L}*|program\p{L}*|agend\p{L}*|pr[oó]xim\p{L}*|requiere|necesita|futur\p{L}*)(?!\p{L})/iu.test(sentence)) {
      clarifications.push(`¿La exodoncia ya se realizó o solo está indicada? No se cambió el estado de la pieza: «${clip(sentence)}».`);
    }

    let mentions = toothMentions(sentence);
    // «ausencia de la 2.5 y la 2.6, pilares la 2.4 y la 2.7»: solo las dos primeras faltan.
    const absence = /(?<!\p{L})ausencia\s+(?:de(?:l|\s+la|\s+las)?\s+)/iu.exec(sentence);
    if (absence && !/(?<!\p{L})ausentes?(?!\p{L})/iu.test(sentence)) {
      const tail = sentence.slice(absence.index).split(/(?<!\p{L})(?:pilar(?:es)?|soport\p{L}*|apoyad\p{L}*|(?:y\s+)?se\s+planifica)(?!\p{L})/iu)[0];
      mentions = toothMentions(tail);
    }
    const scope = surfaceScope(sentence);
    const onImplant = crownOnImplantSentence(sentence);
    const explicitStatus = isPaymentText(sentence) ? null : statusFrom(sentence);
    // «Se realiza endodoncia», sin etapa dicha y sin otra regla que la reconozca: se ofrece «en proceso», sin marcar.
    const endoUnspecified = !explicitStatus && doneToday.has(normalizeEvidence(sentence)) && !isPlan(sentence) && endoDoneWithoutStage(sentence, mentionsTooth);
    const canalsPending = explicitStatus === "Endodoncia terminada" && gutaperchaDone(sentence) && canalsLeftOpen(transcript);
    // «Plan», «Antecedentes»…: la obturación con gutapercha escrita ahí no es de hoy.
    const guttaElsewhere = explicitStatus === "Endodoncia terminada" && !ENDO_FINISHED.test(sentence) && gutaperchaDone(sentence) && !doneToday.has(normalizeEvidence(sentence));
    const status = guttaElsewhere ? null : explicitStatus ?? (endoUnspecified ? "Endodoncia en proceso" : null);
    const surfaceResult = onImplant || status === "Ausente" || status === "Implante" || ROOT_CANAL_FILLING.test(scope) ? null : findingFrom(scope);
    if (!mentions.length && (status || surfaceResult)) {
      // Dictado conversacional: la pieza puede estar en la frase anterior o en la siguiente.
      // Solo se hereda si el entorno apunta a una única pieza válida; si no, se pregunta.
      // En una charla clínica lo que se hace sigue a lo que se acaba de nombrar: se usa la frase anterior
      // más cercana que nombre pieza (hasta tres atrás) y, solo si no hay ninguna, la siguiente.
      // «Pieza 1.6: caries oclusal. Caries de dentina en M y D. Obturación de resina en oclusal. Sellante…»: todo es de la 1.6
      // hasta que se nombre otra pieza (se mira hasta seis frases atrás).
      const previous = allSentences.slice(Math.max(0, sentenceIndex - 6), sentenceIndex).reverse().map((other) => toothMentions(other)).find((found) => found.length > 0);
      const following = allSentences.slice(sentenceIndex + 1, sentenceIndex + 3).flatMap((other) => toothMentions(other));
      // Una endodoncia larga (conducto por conducto) aleja la pieza más de seis frases: si todo lo anterior habla de una
      // sola pieza, sigue siendo esa.
      const elsewhere = /(?<!\p{L})(?:vecin\p{L}*|antagonist\p{L}*|contralateral|adyacente|otr[oa]s?\s+(?:piezas?|dientes?|molar\p{L}*|premolar\p{L}*)|herman[oa]s?|madre|padre|hij[oa]s?|familiar\p{L}*)(?!\p{L})/iu.test(sentence);
      const earlier = previous || elsewhere ? null : allSentences.slice(0, sentenceIndex).flatMap((other) => toothMentions(other));
      const near = previous ?? (earlier?.length && new Set(earlier.map((m) => (m.ok ? m.tooth : -1))).size === 1 ? earlier : following);
      const distinct = new Map(near.filter((m) => m.ok).map((m) => [m.tooth, m]));
      if (distinct.size === 1 && near.every((m) => m.ok)) mentions = [...distinct.values()];
    }
    // «Caries en 2.5 O-D y 2.6 O-M… Se efectúan restauraciones de resina en las caras comprometidas»: van en las caras
    // con caries recién dictadas de esas piezas.
    if (!mentions.length && surfaceResult && "finding" in surfaceResult && surfaceResult.finding.condition === "restored"
      && COMPROMISED_FACES.test(sentence) && !isPlan(sentence) && !isNegatedFinding(sentence)) {
      const window = allSentences.slice(Math.max(0, sentenceIndex - 3), sentenceIndex);
      const teethOf = (line: string) => toothMentions(line).flatMap((m) => (m.ok ? [m.tooth] : []));
      // Las piezas trabajadas («eliminación de caries en 2.5 y 2.6») mandan; una pieza nombrada en plan, indicación o control queda fuera.
      const worked = window.filter((line) => WORKED_TEETH.test(line) && !isPlan(line)).flatMap(teethOf);
      const excluded = new Set(window.filter((line) => isPlan(line) || /(?<!\p{L})(?:indic\p{L}*|deriv\p{L}*|control\p{L}*|pendiente)(?!\p{L})/iu.test(line)).flatMap(teethOf));
      const recent = new Set(worked.length ? worked : window.flatMap(teethOf).filter((tooth) => !excluded.has(tooth)));
      const carious = odontogram.filter((item) => item.kind === "surface" && item.surface && item.finding?.condition === "caries" && recent.has(item.tooth));
      if (carious.length) {
        for (const decay of carious) {
          odontogram.push({
            id: nextId("odo"), tooth: decay.tooth, numbering: decay.numbering, numberingLabel: decay.numberingLabel,
            sourceText: clip(sentence, 400), evidence: clip(sentence, 400), origin: "reglas", kind: "surface", surface: decay.surface, finding: surfaceResult.finding,
          });
        }
        continue;
      }
    }
    // «El sellante no se realiza», «destartraje en el grupo V»: una negación o un sector no es una pieza que falte.
    // «Se utiliza Denticlean, capa híbrida, adhesivo y resina…»: los pasos de una restauración ya registrada; y un plan no es un hallazgo sin pieza.
    if (!mentions.length && (status || surfaceResult) && (isPlan(sentence) || MATERIAL_STEPS_ONLY.test(sentence))) continue;
    if (!mentions.length && (status || surfaceResult) && (/(?<!\p{L})no\s+se\s+(?:realiz|efect[uú]|colo|inst)\p{L}*|(?<!\p{L})(?:grupo|sextante|sector)\s+(?:[IV]{1,3}|[1-6])(?!\p{L})/iu.test(sentence))) continue;
    if (!mentions.length && (status || surfaceResult)) {
      clarifications.push(`Falta una pieza identificable en: «${clip(sentence)}».`);
      continue;
    }
    for (const mention of mentions) {
      if (!mention.ok) {
        clarifications.push(mention.reason);
        continue;
      }
      if (mentions.filter((m) => m.ok).length > 1 && NEIGHBOUR_MARKER.test(sentence)) {
        // «la 20 está adyacente al implante de la 19»: el implante es de la 19, no de la 20.
        const own = neighbourScoped(sentence, mention.tooth);
        if (own !== sentence && (onImplant ? !crownOnImplantSentence(own) : status ? statusFrom(own) !== status : false)) continue;
      }
      // «Plan: obturar 1.6 y 2.5, endodoncia en la 3.6 y después corona»: un estado explícito (corona…) de otro tramo
      // no se cuelga de las demás piezas de la frase. Sin estado propio en el tramo, vale el de la frase.
      if (status && !onImplant && mentions.filter((m) => m.ok).length > 1) {
        const own = toothClause(sentence, mention.tooth);
        const ownStatus = own ? statusFrom(own) : null;
        if (ownStatus && ownStatus !== status) continue;
      }
      if (onImplant || status) {
        const base = {
          tooth: mention.tooth,
          numbering: mention.numbering,
          numberingLabel: mention.numberingLabel,
          sourceText: clip(sentence, 400),
          evidence: clip(sentence, 400),
          origin: "reglas" as const,
        };
        const items: OdontogramChange[] = onImplant
          ? [
              { ...base, id: nextId("odo"), kind: "status", status: "Implante" },
              { ...base, id: nextId("odo"), kind: "crown", status: "Corona", foundation: "implant", material: materialFrom(sentence), shade: shadeFrom(sentence) },
            ]
          : [{
              ...base,
              id: nextId("odo"),
              kind: status === "Corona" ? "crown" : "status",
              status: status ?? "Sin hallazgos",
              ...(status === "Corona" ? { foundation: "tooth" as const, material: materialFrom(sentence), shade: shadeFrom(sentence) } : {}),
              ...(endoUnspecified ? { advisory: ENDO_STAGE_UNSAID } : canalsPending ? { advisory: ENDO_CANALS_PENDING } : {}),
              ...((status === "Ausente" || status === "Indicación de exodoncia") && missingReasonFrom(sentence) ? { missingReason: missingReasonFrom(sentence) } : {}),
            }];
        // «Fisura coronaria y fractura de esmalte»: cada lesión dictada en la frase es un cambio propio.
        if (status && isLesionStatus(status)) {
          for (const other of lesionStatusesFrom(sentence)) if (other !== status) items.push({ ...base, id: nextId("odo"), kind: "status", status: other });
        }
        for (const item of items) {
          const key = dedupeKey(item);
          if (!seen.has(key)) {
            seen.add(key);
            odontogram.push(item);
          } else if (item.status === "Endodoncia en proceso" && !item.advisory) {
            // La etapa dicha después («se deja medicación») confirma la que estaba sin precisar.
            const earlier = odontogram.find((done) => dedupeKey(done) === key);
            if (earlier) delete earlier.advisory;
          }
        }
        // Una lesión apical o fractura convive con lo observado en las caras («caries distal y quiste radicular»).
        if (!(status && isLesionStatus(status) && surfaceResult)) continue;
      }
      if (!surfaceResult) continue;
      // «Obturé la 1.6 oclusal y la 2.5 mesial con resina…»: cada pieza usa solo SU tramo de la frase (antes todas recibían todas las caras).
      const clause = mentions.filter((m) => m.ok).length > 1 ? toothClause(sentence, mention.tooth) : null;
      const ownScope = clause ? surfaceScope(clause) : scope;
      let ownResult: FindingResult = surfaceResult;
      if (clause) {
        const alone = findingFrom(ownScope);
        if (alone && !("error" in alone) && !("error" in surfaceResult) && alone.finding.condition === "restored" && !alone.finding.restorationMaterial && surfaceResult.finding.condition === "restored" && surfaceResult.finding.restorationMaterial) {
          ownResult = { ...alone, finding: { ...alone.finding, restorationMaterial: surfaceResult.finding.restorationMaterial } };
        } else if (alone) ownResult = alone;
        // El tramo no trae su propio hallazgo («Obturé la 1.6 oclusal»): vale el de la frase, con las caras del tramo.
      }
      if (!ownResult) continue;
      if ("error" in ownResult) {
        clarifications.push(ownResult.error);
        if (ownResult.partial) {
          for (const surface of resolveDictatedSurfaces(ownScope, mention.tooth).surfaces) {
            incomplete.push({
              id: nextId("inc"),
              tooth: mention.tooth,
              numbering: mention.numbering,
              numberingLabel: mention.numberingLabel,
              sourceText: clip(sentence, 400),
              evidence: clip(sentence, 400),
              origin: "reglas",
              kind: "surface",
              surface,
              finding: ownResult.partial,
            });
          }
        }
        continue;
      }
      let resolved = resolveDictatedSurfaces(ownScope, mention.tooth);
      // «Caries profunda en oclusal de la 3.7. Se restaura con resina compuesta.»: la restauración sin cara va en la cara recién dictada.
      if (!resolved.surfaces.length && !resolved.notes.length && ownResult.finding.condition === "restored") {
        for (const other of allSentences.slice(Math.max(0, sentenceIndex - 2), sentenceIndex).reverse()) {
          if (!toothMentions(other).some((found) => found.ok && found.tooth === mention.tooth)) continue;
          // «conductos mesiovestibular, distovestibular y palatino»: son conductos, no caras de la pieza.
          if (/(?<!\p{L})(?:conductos?|canales?|conductometr\p{L}*)(?!\p{L})/iu.test(other)) break;
          const inherited = resolveDictatedSurfaces(surfaceScope(other), mention.tooth).surfaces;
          if (inherited.length) { resolved = { ...resolved, surfaces: inherited }; break; }
        }
      }
      // Dos incrustaciones en piezas distintas en una sola frase: no se sabe qué cara es de cuál, se pregunta.
      if (ownResult.finding.condition === "other_restoration" && inlaySeated(sentence) && mentions.filter((m) => m.ok).length > 1 && (sentence.match(/(?<!\p{L})(?:oclus|mesi|dist|vestib|lingu|palat)\p{L}*/giu)?.length ?? 0) > 1) {
        resolved = { surfaces: [], notes: [] };
      } else if (!resolved.surfaces.length && ownResult.finding.condition === "other_restoration" && inlaySeated(sentence)) {
        resolved = { ...resolved, surfaces: inlaySurfaces(allSentences, mention.tooth) };
      }
      for (const note of resolved.notes) clarifications.push(note);
      // Sellante sin cara en un premolar o molar: el de fosas y fisuras va en oclusal. Se propone sin marcar, para confirmar.
      if (!resolved.surfaces.length && !resolved.notes.length && ownResult.finding.condition === "sealant" && mention.tooth % 10 >= 4) {
        resolved = { ...resolved, surfaces: ["O"] };
        assumedSealant.add(mention.tooth);
        const assumed = `Cara no dictada: el sellante de fosas y fisuras de FDI ${formatFdi(mention.tooth)} se propone en oclusal; corrígelo si fue otra cara.`;
        if (!clarifications.includes(assumed)) clarifications.push(assumed);
      }
      if (!resolved.surfaces.length) {
        // «pieza 1.6 sin caries» sin cara: queda en la nota, no cambia el odontograma ni pregunta la cara.
        if (ownResult.finding.condition === "sound" && /\b(?:sin|no)\s+(?:se\s+observa\s+)?caries\b/i.test(sentence)) continue;
        // «Se procede a eliminación de caries y trepanación»: es un procedimiento realizado, no un hallazgo; no pregunta la cara.
        if (/\b(?:eliminaci[oó]n|remoci[oó]n|retiro|elimina|elimin[oó]|remueve|retira)\s+(?:de\s+(?:la\s+|las\s+)?)?caries\b|\btrepanaci[oó]n\b|\bintraconducto\b|\bblanqueamiento\s+intracoronari\w*|\btope\s+cervical\b/i.test(sentence)) continue;
        // Obturación hecha hoy con pieza y sin cara: queda registrada como incompleta (la pieza y el material), y se pregunta la cara.
        if (!resolved.notes.length && ownResult.finding.condition === "restored" && RESTORED_TODAY.test(sentence) && !NEGATED_PERFORMED.test(sentence) && !isPlan(sentence) && !NOT_A_SURFACE_ACT.test(sentence)) {
          if (!incomplete.some((done) => done.tooth === mention.tooth && !done.surface && done.finding?.condition === "restored")) {
            incomplete.push({ id: nextId("inc"), tooth: mention.tooth, numbering: mention.numbering, numberingLabel: mention.numberingLabel, sourceText: clip(sentence, 400), evidence: clip(sentence, 400), origin: "reglas", kind: "surface", finding: ownResult.finding });
            clarifications.push(missingRestorationFace(mention.tooth, sentence));
          }
          continue;
        }
        const provisionalFilling = PROVISIONAL.test(sentence) && fillingDone(sentence) && !isPlan(sentence)
          && !allSentences.some((other) => ENDO_ACT.test(other) && (other === sentence || toothMentions(other).some((found) => found.ok && found.tooth === mention.tooth)));
        if (!resolved.notes.length && (provisionalFilling || !NOT_A_SURFACE_ACT.test(sentence))) clarifications.push(`Falta la superficie del hallazgo: «${clip(sentence)}».`);
        continue;
      }
      if (ownResult.depthNote !== undefined && !/^aclaraci[oó]n:/iu.test(sentence)) clarifications.push(depthQuestion(`FDI ${formatFdi(mention.tooth)}`, ownResult.depthNote || undefined, sentence));
      for (const surface of resolved.surfaces) {
        // Una «Aclaración:» con la profundidad completa la caries ya propuesta en vez de duplicarla.
        const earlier = ownResult.finding.condition === "caries"
          ? odontogram.find((done) => done.kind === "surface" && done.tooth === mention.tooth && done.surface === surface && done.finding?.condition === "caries")
          : undefined;
        if (earlier?.finding) {
          const next = ownResult.finding;
          earlier.finding = { ...earlier.finding, depth: next.depth ?? earlier.finding.depth ?? null, activity: next.activity ?? earlier.finding.activity ?? null, icdas: next.icdas ?? earlier.finding.icdas ?? null };
          continue;
        }
        const item: OdontogramChange = {
          id: nextId("odo"),
          tooth: mention.tooth,
          numbering: mention.numbering,
          numberingLabel: mention.numberingLabel,
          sourceText: clip(sentence, 400),
          evidence: clip(sentence, 400),
          origin: "reglas",
          kind: "surface",
          surface,
          finding: ownResult.finding,
        };
        const key = dedupeKey(item);
        if (!seen.has(key)) {
          seen.add(key);
          odontogram.push(item);
        }
      }
    }
  }

  // «Aclaración: 2.2 vestibular» completa la obturación dictada sin cara: la cara va con el material ya dictado.
  for (const item of incomplete) {
    if (item.surface || item.finding?.condition !== "restored") continue;
    if (odontogram.some((done) => done.kind === "surface" && done.tooth === item.tooth && done.finding?.condition === "restored")) continue;
    for (const sentence of allSentences) {
      if (!/^\s*aclaraci[oó]n\s*:/iu.test(sentence) || !toothMentions(sentence).some((found) => found.ok && found.tooth === item.tooth)) continue;
      const faces = resolveDictatedSurfaces(surfaceScope(sentence), item.tooth).surfaces;
      if (!faces.length) continue;
      for (const surface of faces) odontogram.push({ ...item, id: nextId("odo"), surface, evidence: clip(`${item.evidence ?? ""} ${sentence}`, 400) });
      break;
    }
  }
  // Una caries completada después con «Aclaración:» deja de estar incompleta y deja de preguntarse.
  // Una obturación sin cara queda completa si otra frase dicta la cara de esa pieza («Aclaración: 2.2 vestibular»).
  const completed = (item: OdontogramChange) => odontogram.some((done) => done.kind === "surface" && done.tooth === item.tooth && (item.surface ? done.surface === item.surface : done.finding?.condition === item.finding?.condition));
  const facelessDone = new Set(incomplete.filter((item) => !item.surface && completed(item)).map((item) => missingRestorationFace(item.tooth, item.sourceText ?? "")));
  const solved = new Set(incomplete.filter(completed).map((item) => normalizeEvidence(item.sourceText)));
  const openIncomplete = incomplete.filter((item) => !completed(item));
  const openClarifications = clarifications.filter((note) => !facelessDone.has(note)).filter((note) => {
    const quoted = note.match(/«([^»]+)»/)?.[1];
    return !(quoted && /caries/i.test(note) && solved.has(normalizeEvidence(quoted.replace(/…$/, ""))));
  });
  oneEndoStage(odontogram);
  const implanted = implantedToday(odontogram);
  if (implanted.size) odontogram.splice(0, odontogram.length, ...withoutExtractionBeforeImplant(odontogram, implanted));
  const checked = validateProposal({ evolution: null, odontogram, budget, perio, clarifications: tidyClarifications([...openClarifications, ...numberingDoubts(transcript)], odontogram) });
  // El sellante con la cara supuesta (oclusal) se propone sin marcar: el profesional confirma la cara.
  const validated = assumedSealant.size ? { ...checked, odontogram: checked.odontogram.map((item) => item.kind === "surface" && item.surface === "O" && item.finding?.condition === "sealant" && assumedSealant.has(item.tooth) && !item.advisory ? { ...item, advisory: SEALANT_FACE_ADVISORY } : item) } : checked;
  const routed = finishRouting({
    ...validated,
    incomplete: openIncomplete,
    ficha,
    procedures: [],
    transcript: transcript.trim(),
    perioPending,
    mobility,
    ...(perioClassification ? { perioClassification } : {}),
    ...(recession.length ? { recession } : {}),
    payments,
    appointments,
  });
  return { ...routed, odontogram: markUnderCrown(reconcileTreatedCaries(routed.odontogram, transcript), transcript), ...(priorEndo.length ? { priorEndo } : {}), evolution: composeEvolution(transcript, routed.odontogram, routed.clarifications, ficha) };
}

// ---------------------------------------------------------------------------
// Rutas nuevas: periodontograma, pagos y próxima cita.
// ---------------------------------------------------------------------------

const SPOKEN_MM: Record<string, number> = { uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8 };

/** «Recesión de 3 mm por vestibular», «recesión gingival 2 mm en mesiovestibular»: una por fragmento. */
function recessionReadings(sentence: string): Array<{ mm: number; site: PerioSite | null }> {
  const out: Array<{ mm: number; site: PerioSite | null }> = [];
  for (const part of sentence.split(/\s*[;,]\s*|\s+y\s+(?=recesi)/iu)) {
    const match = fold(part).match(/\brecesi\w*\s+(?:gingival\s+)?(?:de\s+)?(\d{1,2}|uno|un|dos|tres|cuatro|cinco|seis|siete|ocho)\b/);
    if (!match) continue;
    const mm = /^\d/.test(match[1]) ? Number(match[1]) : SPOKEN_MM[match[1]];
    if (mm >= 1 && mm <= 10) out.push({ mm, site: perioSite(part) });
  }
  return out;
}

const FURCATION_GRADES: Record<string, MobilityChange["grade"]> = { "1": "I", i: "I", uno: "I", "2": "II", ii: "II", dos: "II", "3": "III", iii: "III", tres: "III" };

/** «Furcación grado 2», «lesión de furca II»: grado I–III de la lesión de furcación. */
function furcationGradeFrom(sentence: string): MobilityChange["grade"] | null {
  const match = fold(sentence).match(/\b(?:furcacion|furca|lesion\s+de\s+furca(?:cion)?)\s+(?:dentaria\s+)?(?:(?:de\s+)?grado\s+)?(1|2|3|iii|ii|i|uno|dos|tres)\b/);
  return match ? FURCATION_GRADES[match[1]] ?? null : null;
}

const STAGES: Record<string, "I" | "II" | "III" | "IV"> = { "1": "I", i: "I", uno: "I", "2": "II", ii: "II", dos: "II", "3": "III", iii: "III", tres: "III", "4": "IV", iv: "IV", cuatro: "IV" };

/** «Periodontitis estadio 3 grado B generalizada»: solo si el profesional lo dice explícitamente. */
function perioClassificationFrom(sentence: string): Pick<PerioClassificationChange, "stage" | "grade" | "extent"> | null {
  const text = fold(sentence);
  if (!/\b(?:periodontitis|periodontal|periodonto)\b|\bestadio\b/.test(text)) return null;
  const stage = text.match(/\b(?:estadio|etapa)\s+(1|2|3|4|iv|iii|ii|i|uno|dos|tres|cuatro)\b/)?.[1];
  const grade = text.match(/\bgrado\s+(a|b|c)\b/)?.[1];
  if (!stage && !grade) return null;
  const extent = /\bgeneralizad[oa]\b/.test(text) ? "generalized" : /\blocalizad[oa]\b/.test(text) ? "localized" : undefined;
  return { ...(stage ? { stage: STAGES[stage] } : {}), ...(grade ? { grade: grade.toUpperCase() as "A" | "B" | "C" } : {}), ...(extent ? { extent } : {}) };
}

function mobilityGrade(sentence: string): MobilityChange["grade"] | null {
  const match = fold(sentence).match(/\bmovilidad\s+(?:dentaria\s+)?(?:(?:de\s+)?grado\s+)?(0|1|2|3|i{1,3}|cero|uno|dos|tres)\b/);
  if (!match) return null;
  const map: Record<string, MobilityChange["grade"]> = { "0": "0", cero: "0", "1": "I", i: "I", uno: "I", "2": "II", ii: "II", dos: "II", "3": "III", iii: "III", tres: "III" };
  return map[match[1]] ?? null;
}

/** Lecturas completas (sitio + milímetros) dentro de una misma frase de sondaje; sirve solo si hay dos o más. */
function perioFragments(sentence: string) {
  const mention = toothMentions(sentence).find((item): item is Extract<Mention, { ok: true }> => item.ok);
  if (!mention) return [];
  const out: Array<{ mention: typeof mention; site: PerioSite; depth: number; bleeding: boolean; suppuration: boolean }> = [];
  for (const part of sentence.split(/\s*[,;]\s*|\s+y\s+/iu)) {
    const reading = perioReading(part);
    // «mesial vestibular 7, central 5, distal vestibular 6, todos con sangrado».
    if (/(?<!\p{L})(?:todos|todas|los\s+(?:tres|seis)\s+sitios)\s+(?:con\s+)?sangrado(?!\p{L})/iu.test(part) && !reading.site && out.length) { for (const item of out) item.bleeding = true; continue; }
    if (!reading.site && /(?<!\p{L})central(?!\p{L})/iu.test(part) && out.length) reading.site = out[out.length - 1].site.endsWith("L") ? "L" : "V";
    // «…, vestibular 3, distovestibular 5 con supuración»: el sitio ya fijó la unidad en el primer fragmento.
    if (reading.depth === null && reading.site && !toothMentions(part).length) {
      const bare = fold(part).match(/(?<![\d.,])(\d{1,2})(?![\d.,]?\d)/);
      if (bare && Number(bare[1]) <= 15 && out.length) reading.depth = Number(bare[1]);
    }
    if (reading.depth === null && !reading.site) continue; // encabezado («Sondaje en la pieza 3.6»)
    // «…, supuración en el distal vestibular»: completa un sitio ya medido.
    if (reading.depth === null && reading.site && (reading.suppuration || reading.bleeding)) {
      const done = out.find((item) => item.site === reading.site);
      if (done) { done.suppuration ||= reading.suppuration; done.bleeding ||= reading.bleeding; continue; }
    }
    if (reading.depth === null || !reading.site || reading.depth > 15) return [];
    if (out.some((item) => item.site === reading.site)) return [];
    out.push({ mention, site: reading.site, depth: reading.depth, bleeding: reading.bleeding, suppuration: reading.suppuration });
  }
  return out;
}

/** «5 5 6 por vestibular»: tres cifras por cara, de mesial a distal. */
function perioTriplets(sentence: string, fallback: Extract<Mention, { ok: true }> | null = null) {
  const mention = toothMentions(sentence).find((item): item is Extract<Mention, { ok: true }> => item.ok) ?? fallback;
  if (!mention) return [];
  const out: Array<{ mention: typeof mention; site: PerioSite; depth: number; bleeding: boolean; suppuration: boolean }> = [];
  const text = fold(sentence);
  const FACE = "(vestibular|bucal|lingual|palatin[oa]|palatal)";
  const after = [...text.matchAll(new RegExp("(?<![\\d.,])(\\d{1,2})[\\s,]+(\\d{1,2})[\\s,]+(\\d{1,2})(?![\\d.,]?\\d)\\s*(?:mm|milimetros)?\\s*(?:por|en|de)?\\s*(?:la\\s+cara\\s+)?" + FACE + "\\b", "g"))].map((m) => ({ index: m.index ?? 0, end: (m.index ?? 0) + m[0].length, face: m[4], depths: [m[1], m[2], m[3]] }));
  // «por vestibular 6 5 7»: la cara primero y las tres cifras después.
  const before = [...text.matchAll(new RegExp("\\b" + FACE + "\\s*(?:de|con)?\\s*(\\d{1,2})[\\s,]+(\\d{1,2})[\\s,]+(\\d{1,2})(?![\\d.,]?\\d)", "g"))].map((m) => ({ index: m.index ?? 0, end: (m.index ?? 0) + m[0].length, face: m[1], depths: [m[2], m[3], m[4]] }));
  const matches = [...after, ...before].sort((a, b) => a.index - b.index);
  const allBleed = /\bsangra(?:n)?\s+(?:todo|todos|todas)\b|\bcon\s+sangrado\s+(?:en\s+)?(?:todo|todos|todas)\b/.test(text);
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const buccal = /^(?:vestibular|bucal)$/.test(match.face);
    const sites: PerioSite[] = buccal ? ["MV", "V", "DV"] : ["ML", "L", "DL"];
    const tail = text.slice(match.end, matches[index + 1]?.index ?? undefined);
    const bleeding = allBleed || (/\bcon\s+sangrado\b|\bsangra\b/.test(tail) && !/\bsangra\s+en\b/.test(tail));
    const suppuration = /\bcon\s+supuracion\b/.test(tail);
    const depths = match.depths.map(Number);
    if (depths.some((depth) => depth > 15) || out.some((item) => sites.includes(item.site))) return [];
    sites.forEach((site, i) => out.push({ mention, site, depth: depths[i], bleeding, suppuration }));
  }
  // «sangra en el distovestibular»: solo ese sitio.
  const bleedAt = fold(sentence).match(/\bsangra\s+en\s+(?:el\s+|la\s+)?([a-z-]+(?:\s+(?:vestibular|lingual|palatin[oa]|bucal))?)/)?.[1];
  const bleedSite = bleedAt ? perioSite(bleedAt) : null;
  if (bleedSite) for (const item of out) if (item.site === bleedSite) item.bleeding = true;
  return out;
}

function perioReading(sentence: string, fallback: Extract<Mention, { ok: true }> | null = null) {
  const folded = fold(sentence);
  const mention = toothMentions(sentence).find((item): item is Extract<Mention, { ok: true }> => item.ok) ?? fallback;
  return {
    mention,
    // Sin «mm»: la cifra pegada al nombre del sitio («mesial vestibular 7»).
    depth: depthFrom(sentence) ?? (() => { const bare = folded.match(/(?:vestibular|bucal|lingual|palatin[oa]|palatal|mesial|distal|central)\s+(?:de\s+)?(\d{1,2})(?![\d.,]?\d)/); return bare ? Number(bare[1]) : null; })(),
    site: perioSite(folded),
    bleeding: /\b(?:sangra\w*|sangrado|hemorragia)\b/.test(folded) && !/\b(?:sin|no)\s+(?:hay\s+)?(?:sangra\w*|sangrado)\b/.test(folded),
    suppuration: /\b(?:supura\w*|pus)\b/.test(folded) && !/\b(?:sin|no)\s+(?:hay\s+)?(?:supura\w*|pus)\b/.test(folded),
  };
}

function paymentConcept(sentence: string): string {
  const termPattern = /\b(?:implante|exodoncia|endodoncia|destartraje|detartraje|corona|pr[oó]tesis|obturaci\p{L}*|resina|carilla|ortodoncia|limpieza|blanqueamiento|pulido coronario|tratamiento periodontal|tratamiento restaurador|cirug[ií]a bucal|cirug[ií]a oral|injerto [oó]seo|membrana|sutura|consulta|control|urgencia)\b/giu;
  const terms = [...sentence.matchAll(termPattern)];
  const cueAt = fold(sentence).search(/\b(?:abona|abono|paga|pago|pagado|deja|dejan|dejo|cancela|cancelo)\b/);
  const prior = cueAt >= 0 ? terms.filter((match) => (match.index ?? -1) <= cueAt) : terms;
  const match = prior[prior.length - 1] ?? terms[0];
  return match ? capitalize(match[0]) : "";
}

function isNewBudgetQuote(sentence: string): boolean {
  return /\b(?:presupuesto\s+(?:de|del|para)|cotizaci[oó]n\s+(?:de|del|para)|se\s+(?:presupuesta|cotiza)|(?:precio|valor|costo)\s+(?:total\s+)?(?:de|del))\b/i.test(sentence);
}

function paymentContextAmounts(evidence: string, transcript: string): number[] {
  const conceptTokens = normalizeEvidence(paymentConcept(evidence)).split(" ").filter((word) => word.length > 3);
  const rows = sentences(transcript).map((text) => ({
    normalized: normalizeEvidence(text),
    amounts: spokenAmounts(text).map((item) => item.value),
  })).filter((row) => row.amounts.length > 0);
  const priceCue = /\b(?:presupuesto|cotizaci[oó]n|honorarios?|costo|precio|valor|vale|cuesta|sale|total|importe)\b/;
  const related = conceptTokens.length
    ? rows.filter((row) => priceCue.test(row.normalized) && conceptTokens.some((token) => row.normalized.includes(token)))
    : [];
  const relatedValues = [...new Set(related.flatMap((row) => row.amounts))];
  if (relatedValues.length) return relatedValues;
  const priced = rows.filter((row) => priceCue.test(row.normalized));
  return [...new Set(priced.flatMap((row) => row.amounts))];
}

function paymentBudgetMatch(payment: PaymentChange, budgets: BudgetChange[]): BudgetChange | undefined {
  let candidates = budgets.filter((budget) => budget.amount > 0);
  if (payment.baseAmount) candidates = candidates.filter((budget) => budget.amount === payment.baseAmount);
  const conceptTokens = normalizeEvidence(payment.concept).split(" ").filter((word) => word.length > 3);
  if (conceptTokens.length) {
    const matches = candidates.filter((budget) => {
      const haystack = normalizeEvidence([budget.title, budget.label, budget.evidence ?? "", budget.sourceText].join(" "));
      return conceptTokens.some((token) => haystack.includes(token));
    });
    if (matches.length) candidates = matches;
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

function appointmentFrom(sentence: string, today: string, id: string, origin: ItemOrigin): AppointmentChange {
  const date = resolveSpokenDate(sentence, today);
  const time = resolveSpokenTime(sentence);
  const reasonMatch = sentence.match(/(?<!\p{L})(?:para|a)\s+((?:control|evaluaci\p{L}*|endodoncia|obturaci\p{L}*|resina|corona|limpieza|destartraje|exodoncia|implante|cementaci\p{L}*|retiro|sesi[oó]n|continuar|terminar|pr[oó]tesis|blanqueamiento|ajuste|tratamiento|radiograf\p{L}*|toma)[^,.;]*)/iu);
  const reason = reasonMatch ? capitalize(clip(reasonMatch[1].trim(), 120)) : "Control";
  return {
    id,
    day: date?.date ?? null,
    time: time?.time ?? null,
    reason,
    said: [date?.said, time?.said].filter(Boolean).join(" ") || "",
    evidence: clip(sentence, 400),
    origin,
    ...(date?.note ? { note: date.note } : date?.doubt ? { note: date.doubt } : {}),
    ...(time?.doubt ? { timeDoubt: time.doubt } : {}),
  };
}

/** Preguntas que salen de lo que falta. Se recalculan cada vez, por eso llevan un prefijo propio. */
/** La profundidad de caries es opcional: se pregunta en la revisión, pero no queda como pendiente en la nota. */
const DEPTH_QUESTION = /^(?:IA:\s*)?FDI \d\.\d: [^«]*¿profundidad de la caries/;
const ROUTING_QUESTION = /^(?:¿Con qué medio se pagaron|¿Qué día es la próxima cita|¿A qué hora es la cita|¿En qué sitio se midió|¿Cuántos mm midió|Confirma la hora de la cita)/;

const money = (amount: number) => `$${amount.toLocaleString("es-CL").replace(/,/g, ".")}`;

function originUnion(a: ItemOrigin, b: ItemOrigin): ItemOrigin {
  return a === b ? a : "ia+reglas";
}

/** Une repetidos (lo dictado + la aclaración, o IA + reglas) y genera las preguntas de lo que falta. */
/** Vincula con el catálogo las prestaciones del presupuesto dictado; sin coincidencia clara no se toca. */
const ORDINAL_WORD: Record<string, number> = { uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };

/** Fase y opción del plan en que se dictó una prestación: la última mención («fase dos», «opción B») hasta su frase. */
export function budgetContext(transcript: string | string[], evidence: string): { phase?: string; option?: string } {
  // La cita puede venir del texto corregido o del dictado original: se busca en ambos, por el inicio y por el final.
  let upto = evidence;
  const clean = evidence.trim().toLowerCase();
  search: for (const text of Array.isArray(transcript) ? transcript : [transcript]) {
    const lower = (text ?? "").toLowerCase();
    for (const probe of [clean.slice(0, 40), clean.slice(-30)]) {
      const at = probe.length >= 8 ? lower.indexOf(probe) : -1;
      if (at >= 0) { upto = (text ?? "").slice(0, at + (probe === clean.slice(-30) ? probe.length : evidence.length)); break search; }
    }
  }
  const out: { phase?: string; option?: string } = {};
  const phase = [...upto.matchAll(/(?<!\p{L})(?:fase|etapa)\s+(\d+|uno|una|dos|tres|cuatro|cinco)(?!\p{L})/giu)].pop();
  if (phase) {
    const number = /^\d+$/.test(phase[1]) ? Number(phase[1]) : ORDINAL_WORD[phase[1].toLowerCase()];
    if (number >= 1 && number <= 9) out.phase = `Fase ${number}`;
  }
  const option = [...upto.matchAll(/(?<!\p{L})opci[oó]n\s+([abc]|be|bé|ce|cé|\d|uno|una|dos|tres)(?!\p{L})/giu)].pop();
  if (option) {
    const raw = option[1].toLowerCase();
    const index = /^\d$/.test(raw) ? Number(raw) : raw in ORDINAL_WORD ? ORDINAL_WORD[raw] : raw.charCodeAt(0) - 96; // «be» y «ce»: la primera letra
    if (index >= 1 && index <= 3) out.option = String.fromCharCode(64 + index);
  }
  return out;
}

function withCatalogCodes(proposal: DictationProposal): DictationProposal {
  return {
    ...proposal,
    budget: proposal.budget.map((item) => {
      const context = budgetContext([proposal.corrected?.text ?? "", proposal.transcript ?? ""], item.evidence || item.sourceText || "");
      const withContext = { ...item, ...(item.phase ? {} : context.phase ? { phase: context.phase } : {}), ...(item.option ? {} : context.option ? { option: context.option } : {}) };
      if (withContext.catalogCode) return withContext;
      const found = matchPrestacion(withContext.label);
      return found ? { ...withContext, catalogCode: found.code } : withContext;
    }),
  };
}

export function finishRouting(proposal: DictationProposal): DictationProposal {
  // Varias frases sobre la misma corona («se instala… / es de zirconio…») son un solo cambio: se funden y conservan el material.
  const crownKey = (item: OdontogramChange) => item.kind === "crown" ? `${item.tooth}|${item.foundation ?? ""}` : "";
  const odontogram: OdontogramChange[] = [];
  for (const item of proposal.odontogram) {
    const key = crownKey(item);
    const same = key ? odontogram.find((done) => crownKey(done) === key) : undefined;
    if (!same || item.kind !== "crown" || same.kind !== "crown") { odontogram.push(item); continue; }
    if (!same.material && item.material) same.material = item.material;
    same.origin = originUnion(same.origin ?? "reglas", item.origin ?? "reglas");
  }
  proposal = { ...proposal, odontogram };
  const payments: PaymentChange[] = [];
  for (const item of proposal.payments ?? []) {
    const itemEvidence = normalizeEvidence(item.evidence);
    const same = payments.find((done) => {
      if (done.amount !== item.amount) return false;
      const doneEvidence = normalizeEvidence(done.evidence);
      if (doneEvidence === itemEvidence) return true;
      const [shorter, longer] = doneEvidence.length <= itemEvidence.length
        ? [doneEvidence, itemEvidence]
        : [itemEvidence, doneEvidence];
      return shorter.length >= 12 && longer.includes(shorter);
    });
    if (!same) { payments.push({ ...item }); continue; }
    same.origin = originUnion(same.origin, item.origin);
    if (!same.method && item.method) same.method = item.method;
    if (!same.concept && item.concept) same.concept = item.concept;
    if (!same.baseAmount && item.baseAmount) same.baseAmount = item.baseAmount;
    if (!same.percentage && item.percentage) same.percentage = item.percentage;
  }
  let appointments: AppointmentChange[] = [];
  for (const item of proposal.appointments ?? []) {
    const same = appointments.find((done) => (item.day && done.day === item.day) || (!item.day && !done.day));
    if (!same) { appointments.push({ ...item }); continue; }
    same.origin = originUnion(same.origin, item.origin);
    // Una hora dicha sin dudas gana a una hora supuesta.
    if (item.time && (!same.time || (same.timeDoubt && !item.timeDoubt))) { same.time = item.time; same.timeDoubt = item.timeDoubt; }
    if (same.reason === "Control" && item.reason !== "Control") same.reason = item.reason;
  }
  if (appointments.some((item) => item.day)) appointments = appointments.filter((item) => item.day);
  // Una cita para el mismo día dicha dos veces (dictado + aclaración) queda una sola.
  const perio: PerioStub[] = [];
  for (const item of proposal.perio) {
    const same = perio.find((done) => done.tooth === item.tooth && done.site === item.site);
    if (!same) { perio.push({ ...item }); continue; }
    // Si la IA y las reglas discrepan en los mm del mismo sitio, vale la lectura literal de las reglas.
    if (same.depth !== item.depth && item.origin === "reglas" && same.origin !== "reglas") { same.depth = item.depth; same.evidence = item.evidence; same.sourceText = item.sourceText; same.origin = "reglas"; }
    same.bleeding = same.bleeding || item.bleeding;
    same.suppuration = same.suppuration || item.suppuration;
    if (same.origin && item.origin) same.origin = originUnion(same.origin, item.origin);
  }
  const pending: PerioPending[] = [];
  for (const item of proposal.perioPending ?? []) {
    const done = perio.some((reading) => reading.tooth === item.tooth && (item.depth === null || reading.depth === item.depth) && (!item.site || reading.site === item.site));
    if (done || pending.some((other) => other.tooth === item.tooth && other.depth === item.depth && other.site === item.site)) continue;
    pending.push({ ...item });
  }
  const mobility: MobilityChange[] = [];
  for (const item of proposal.mobility ?? []) {
    const same = mobility.find((done) => done.tooth === item.tooth && done.kind === item.kind);
    if (same) { if (same.grade === item.grade) same.origin = originUnion(same.origin, item.origin); continue; }
    mobility.push({ ...item });
  }

  const questions: string[] = [];
  for (const item of payments) {
    if (!item.method) questions.push(`¿Con qué medio se pagaron ${money(item.amount)} (efectivo, débito, crédito o transferencia)? «${clip(item.evidence)}»`);
  }
  for (const item of appointments) {
    if (!item.day) questions.push(`¿Qué día es la próxima cita? «${clip(item.evidence)}»`);
    else if (!item.time) questions.push(`¿A qué hora es la cita del ${describeDate(item.day)}? «${clip(item.evidence)}»`);
    else if (item.timeDoubt) questions.push(`Confirma la hora de la cita: ${item.timeDoubt} «${clip(item.evidence)}»`);
  }
  for (const item of pending) {
    const label = `FDI ${formatFdi(item.tooth)}`;
    if (item.depth === null) questions.push(`¿Cuántos mm midió el sondaje en ${label}? «${clip(item.evidence)}»`);
    else questions.push(`¿En qué sitio se midió el sondaje de ${item.depth} mm en ${label} (mesial, distal o central; vestibular o palatino/lingual)? «${clip(item.evidence)}»`);
  }
  const kept = proposal.clarifications.filter((note) => !ROUTING_QUESTION.test(note));
  const linkedPayments = payments.map((item) => {
    const budget = paymentBudgetMatch(item, proposal.budget);
    return budget ? { ...item, budgetRef: budget.id } : item;
  });
  return withCatalogCodes({
    ...proposal,
    perio,
    perioPending: pending,
    mobility,
    payments: linkedPayments,
    appointments,
    clarifications: [...new Set([...kept, ...questions])],
  });
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? clip(value, max) : "";
}

function coerceFinding(value: unknown): SurfaceFinding | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "Hallazgo de superficie incompleto." };
  const record = value as Record<string, unknown>;
  const condition = text(record.condition, 32);
  if (!["not_examined", "sound", "caries", "restored", "sealant", "other_restoration"].includes(condition)) {
    return { error: "Estado de superficie no reconocido." };
  }
  if (condition !== "caries") {
    const stage = text(record.restorationStage, 16);
    const material = text(record.restorationMaterial, 32);
    return { condition: condition as SurfaceFinding["condition"], depth: null, icdas: null, activity: null,
      ...(condition === "restored" && ["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"].includes(material) ? { restorationMaterial: material as RestorationMaterial } : {}),
      ...(condition === "restored" && (stage === "provisional" || stage === "definitive") ? { restorationStage: stage } : {}),
    };
  }
  // Profundidad opcional; ICDAS y actividad solo si venían de un registro anterior válido.
  const depth = isCariesDepth(record.depth) ? record.depth : null;
  const icdas = Number(record.icdas);
  const activity = text(record.activity, 16);
  const stage = text(record.restorationStage, 16);
  const material = text(record.restorationMaterial, 32);
  const cover = activity === "inactive" && ["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"].includes(material);
  return {
    condition: "caries",
    depth,
    icdas: (Number.isInteger(icdas) && icdas >= 1 && icdas <= 6 ? icdas : null) as SurfaceFinding["icdas"],
    activity: (["active", "inactive", "uncertain"].includes(activity) ? activity : null) as SurfaceFinding["activity"],
    ...(cover ? { restorationMaterial: material as RestorationMaterial, restorationStage: (stage === "provisional" || stage === "definitive" ? stage : null) as SurfaceFinding["restorationStage"] } : {}),
  };
}

function coerceOdontogram(value: unknown): OdontogramChange | { error: string } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "Un cambio de odontograma no tiene forma válida." };
  const record = value as Record<string, unknown>;
  const tooth = Number(record.tooth);
  if (!isValidFdi(tooth)) return { error: `La pieza ${String(record.tooth)} no es un FDI válido y se dejó fuera.` };
  const numbering: ToothNumbering | null = record.numbering === "FDI" || record.numbering === "chilena" || record.numbering === "universal" ? record.numbering : null;
  if (!numbering) {
    return { error: `Falta el sistema de numeración de FDI ${formatFdi(tooth)}. No se marcó la pieza.` };
  }
  const kind = record.kind === "crown" || record.kind === "surface" || record.kind === "status" ? record.kind : null;
  if (!kind) return { error: `Tipo de cambio no reconocido en FDI ${formatFdi(tooth)}.` };
  const base = {
    id: "odo",
    tooth,
    numbering,
    numberingLabel: text(record.numberingLabel, 80) || (numbering === "FDI" ? `FDI ${formatFdi(tooth)}` : numbering),
    sourceText: text(record.sourceText, 400),
    ...(typeof record.evidence === "string" && record.evidence.trim() ? { evidence: clip(record.evidence, 400) } : {}),
    ...(record.origin === "ia" || record.origin === "reglas" || record.origin === "ia+reglas" ? { origin: record.origin as ItemOrigin } : {}),
    ...(record.conflict === true ? { conflict: true } : {}),
    ...(typeof record.advisory === "string" && record.advisory ? { advisory: text(record.advisory, 240) } : {}),
  };
  if (kind === "surface") {
    const surface = record.surface;
    if (surface !== "V" && surface !== "P" && surface !== "M" && surface !== "D" && surface !== "O") {
      return { error: `Superficie no reconocida en FDI ${formatFdi(tooth)}.` };
    }
    const finding = coerceFinding(record.finding);
    if ("error" in finding) return finding;
    return { ...base, kind, surface, finding };
  }
  const status = kind === "crown" ? "Corona" : text(record.status, 48);
  if (!TOOTH_STATUSES.includes(status as ToothStatus)) return { error: `Estado general no reconocido en FDI ${formatFdi(tooth)}.` };
  const item: OdontogramChange = { ...base, kind, status: status as ToothStatus };
  if (status === "Corona") {
    const material = text(record.material, 40);
    if (material) {
      if (!CROWN_MATERIALS.includes(material as CrownMaterial)) return { error: `Material de corona no reconocido en FDI ${formatFdi(tooth)}.` };
      item.material = material as CrownMaterial;
    }
    const shade = text(record.shade, 8);
    if (shade) {
      if (!/^[A-D][1-4](?:\.5)?$/i.test(shade)) return { error: `Color de corona no reconocido en FDI ${formatFdi(tooth)}.` };
      item.shade = shade.toUpperCase();
    }
  }
  if ((status === "Ausente" || status === "Indicación de exodoncia") && typeof record.missingReason === "string") {
    if (!["caries", "other", "unknown"].includes(record.missingReason)) return { error: "Causa de ausencia no reconocida." };
    item.missingReason = record.missingReason as OdontogramChange["missingReason"];
  }
  if ((status === "Corona" || status === "Implante") && (record.foundation === "implant" || record.foundation === "tooth")) item.foundation = record.foundation;
  return item;
}

export function validateProposal(input: unknown): DictationProposal {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("La propuesta no es un objeto JSON.");
  const record = input as Record<string, unknown>;
  const clarifications: string[] = [];
  if (Array.isArray(record.clarifications)) {
    for (const item of record.clarifications) {
      if (typeof item === "string" && item.trim()) clarifications.push(clip(item, 400));
    }
  }
  let evolution: DictationProposal["evolution"] = null;
  if (record.evolution && typeof record.evolution === "object" && !Array.isArray(record.evolution)) {
    const source = record.evolution as Record<string, unknown>;
    const body = typeof source.body === "string" ? source.body.trim().slice(0, 30000) : "";
    const title = text(source.title, 180) || "Evolución dictada";
    if (body) evolution = { title, body };
  }
  const odontogram: OdontogramChange[] = [];
  if (Array.isArray(record.odontogram)) {
    for (const raw of record.odontogram.slice(0, 64)) {
      const item = coerceOdontogram(raw);
      if ("error" in item) clarifications.push(item.error);
      else odontogram.push({ ...item, id: `odo-${odontogram.length + 1}` });
    }
  }
  const blocked = new Set(odontogram.filter((item) => item.kind !== "surface" && (item.status === "Implante" || item.status === "Implante con pilar" || item.status === "Ausente")).map((item) => item.tooth));
  const kept = odontogram.filter((item) => {
    if (item.kind === "surface" && blocked.has(item.tooth)) {
      clarifications.push(`No se propone superficie en FDI ${formatFdi(item.tooth)} porque el estado general es ${odontogram.find((status) => status.tooth === item.tooth && status.kind !== "surface")?.status}.`);
      return false;
    }
    return true;
  });
  const budget: BudgetChange[] = [];
  if (Array.isArray(record.budget)) {
    for (const raw of record.budget.slice(0, 12)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const source = raw as Record<string, unknown>;
      const amount = Number(typeof source.amount === "string" ? source.amount.replace(/\./g, "") : source.amount);
      const label = text(source.label, 180);
      if (!label || !Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000_000) {
        clarifications.push("Una prestación del presupuesto no tiene monto válido y se omitió.");
        continue;
      }
      budget.push({
        id: `pre-${budget.length + 1}`,
        title: text(source.title, 180) || "Presupuesto dictado",
        label,
        amount,
        sourceText: text(source.sourceText, 400),
        ...(typeof source.evidence === "string" && source.evidence.trim() ? { evidence: clip(source.evidence, 400) } : {}),
        ...(source.origin === "ia" || source.origin === "reglas" || source.origin === "ia+reglas" ? { origin: source.origin as ItemOrigin } : {}),
      });
    }
  }
  const perio: PerioStub[] = [];
  if (Array.isArray(record.perio)) {
    for (const raw of record.perio.slice(0, 32)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const source = raw as Record<string, unknown>;
      const tooth = Number(source.tooth);
      const site = source.site;
      const depth = Number(source.depth);
      if (!isValidFdi(tooth) || (site !== "MV" && site !== "V" && site !== "DV" && site !== "ML" && site !== "L" && site !== "DL") || !Number.isInteger(depth) || depth < 0 || depth > 15) {
        clarifications.push("Un sondaje quedó incompleto y no se anota.");
        continue;
      }
      if (source.persisted === true) clarifications.push("El sondaje no se guarda en este prototipo.");
      perio.push({
        id: `per-${perio.length + 1}`,
        tooth,
        numberingLabel: text(source.numberingLabel, 80) || `FDI ${formatFdi(tooth)}`,
        site,
        siteLabel: text(source.siteLabel, 80) || SITE_LABEL[site],
        depth,
        sourceText: text(source.sourceText, 180),
        persisted: false,
        ...(typeof source.bleeding === "boolean" ? { bleeding: source.bleeding } : {}),
        ...(typeof source.suppuration === "boolean" ? { suppuration: source.suppuration } : {}),
        ...(typeof source.evidence === "string" && source.evidence.trim() ? { evidence: clip(source.evidence, 400) } : {}),
        ...(source.origin === "ia" || source.origin === "reglas" || source.origin === "ia+reglas" ? { origin: source.origin as ItemOrigin } : {}),
      });
    }
  }
  return { evolution, odontogram: kept.map((item, index) => ({ ...item, id: `odo-${index + 1}` })), budget, perio, clarifications: [...new Set(clarifications)] };
}

/**
 * Arreglos mínimos y seguros para JSON de modelos chicos: comillas tipográficas, comas finales,
 * saltos de línea dentro de cadenas y salida cortada (cierra cadenas y llaves abiertas).
 * No inventa contenido: si no queda un JSON válido, falla y se usa el siguiente modelo.
 */
export function repairModelJson(raw: string): string {
  let text = raw.replace(/[\u201C\u201D]/g, '"').replace(/^\uFEFF/, "");
  let out = "";
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (const char of text) {
    if (inString) {
      if (escaped) { escaped = false; out += char; continue; }
      if (char === "\\") { escaped = true; out += char; continue; }
      if (char === '"') { inString = false; out += char; continue; }
      if (char === "\n") { out += "\\n"; continue; }
      if (char === "\r" || char === "\t") { out += " "; continue; }
      out += char;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{" || char === "[") stack.push(char === "{" ? "}" : "]");
    else if (char === "}" || char === "]") stack.pop();
    out += char;
  }
  if (escaped) out = out.slice(0, -1);
  if (inString) out += '"';
  // Salida cortada: quita un par clave/valor a medias y cierra lo abierto.
  if (stack.length) out = out.replace(/,\s*"[^"]*"\s*:?\s*$/, "").replace(/[,:]\s*$/, "");
  out += stack.reverse().join("");
  text = out.replace(/,(\s*[}\]])/g, "$1");
  return text;
}

export function parseModelJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/i);
  const raw = (fenced?.[1] ?? text).trim();
  const start = raw.indexOf("{");
  if (start < 0) throw new Error("El modelo no devolvió JSON.");
  const end = raw.lastIndexOf("}");
  if (end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)) as unknown; } catch { /* se intenta reparar abajo */ }
  }
  try {
    return JSON.parse(repairModelJson(raw.slice(start))) as unknown;
  } catch {
    throw new Error("El modelo devolvió JSON inválido.");
  }
}

const MODEL_ARRAY_FIELDS = ["hallazgos", "procedimientos", "presupuesto", "ficha", "periodonto", "pagos", "citas", "diagnosticos", "diagnosticos_sugeridos", "dudas"] as const;

/**
 * Valida la forma de la respuesta (los modelos chicos a veces devuelven otra cosa).
 * Completa con vacío lo que falte; si la forma no sirve, lanza error para pasar al siguiente modelo.
 */
export function validateModelOutput(output: unknown): Record<string, unknown> {
  if (!output || typeof output !== "object" || Array.isArray(output)) throw new Error("JSON del modelo sin objeto principal.");
  const record = { ...(output as Record<string, unknown>) };
  const nota = record.nota;
  if (!nota || typeof nota !== "object" || Array.isArray(nota)) throw new Error("JSON del modelo sin «nota».");
  const sections: Record<string, string> = {};
  let filled = 0;
  for (const [key] of NOTE_SECTIONS) {
    const value = (nota as Record<string, unknown>)[key];
    if (value != null && typeof value !== "string") throw new Error(`JSON del modelo: «nota.${key}» no es texto.`);
    sections[key] = typeof value === "string" ? value : "";
    if (sections[key].trim()) filled += 1;
  }
  moveActsOutOfExam(sections);
  const corrected = record.texto_corregido;
  if (corrected != null && typeof corrected !== "string") throw new Error("JSON del modelo: «texto_corregido» no es texto.");
  if (!filled && !(typeof corrected === "string" && corrected.trim())) throw new Error("JSON del modelo vacío.");
  record.nota = sections;
  record.texto_corregido = typeof corrected === "string" ? corrected : "";
  // «actos» es complementario: si viene mal formado se ignora, sin descartar el resto de la extracción.
  if (!Array.isArray(record.actos)) record.actos = [];
  // «lista_clinica» también: los modelos de respaldo sin esquema estricto pueden omitirla (las reglas la reconstruyen).
  if (!Array.isArray(record.lista_clinica)) record.lista_clinica = [];
  for (const field of MODEL_ARRAY_FIELDS) {
    const value = record[field];
    if (value == null) { record[field] = []; continue; }
    if (!Array.isArray(value)) throw new Error(`JSON del modelo: «${field}» no es lista.`);
    record[field] = value.filter((item) => item !== null && (typeof item === "object" || typeof item === "string"));
  }
  return record;
}

export function modelOutputToJson(result: unknown): unknown {
  if (typeof result === "string") return parseModelJson(result);
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Respuesta del modelo vacía.");
  const record = result as Record<string, unknown>;
  if ("nota" in record || "hallazgos" in record || "evolution" in record || "odontogram" in record) return result;
  if (typeof record.response === "string") return parseModelJson(record.response);
  if (record.response && typeof record.response === "object") return record.response;
  const choice = Array.isArray(record.choices) ? (record.choices[0] as Record<string, unknown> | undefined) : undefined;
  const message = choice?.message as Record<string, unknown> | undefined;
  if (typeof message?.content === "string") return parseModelJson(message.content);
  if (message?.content && typeof message.content === "object") return message.content;
  if (typeof choice?.text === "string") return parseModelJson(choice.text);
  throw new Error("Respuesta del modelo vacía.");
}

// ---------------------------------------------------------------------------
// Paso de IA: redacta la nota y extrae datos con cita literal. Todo lo que
// devuelve se contrasta con la transcripción antes de proponerlo.
// ---------------------------------------------------------------------------

const ACT_NOUN = String.raw`(?:instalaci[oó]n|colocaci[oó]n|cementaci[oó]n|confecci[oó]n|realizaci[oó]n|extracci[oó]n|exodoncia|preparaci[oó]n|obturaci[oó]n|restauraci[oó]n|destartraje|profilaxis|pulpectom[ií]a|pulpotom[ií]a|endodoncia|sutura|cirug[ií]a)`;
const OBSERVED_ACT = new RegExp(String.raw`^\s*Se\s+(?:observa|evidencia|aprecia|constata|objetiva|visualiza)\s+(?:la\s+|una\s+|el\s+)?${ACT_NOUN}\b`, "iu");

/**
 * Una prestación es un acto, no un hallazgo: «Se observa instalación de una corona» no pertenece a «Examen».
 * Pasa a «Procedimientos realizados» como «Se realiza …» (sin duplicar lo que ya está allí).
 */
export function moveActsOutOfExam(sections: Record<string, string>): void {
  const exam = sections.examen ?? "";
  if (!exam.trim()) return;
  const parts = exam.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];
  const moved: string[] = [];
  for (const part of parts) (OBSERVED_ACT.test(part) ? moved : kept).push(part);
  if (!moved.length) return;
  sections.examen = kept.join(" ").trim();
  const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const existing = fold(sections.procedimientos ?? "");
  const fresh = moved
    .map((part) => part.replace(/^\s*Se\s+(?:observa|evidencia|aprecia|constata|objetiva|visualiza)\s+/iu, "Se realiza "))
    .filter((part) => {
      const noun = fold(part).match(new RegExp(ACT_NOUN.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\[oó\]/g, "o").replace(/\[ií\]/g, "i"), "u"))?.[0];
      return !noun || !existing.includes(noun);
    });
  if (fresh.length) sections.procedimientos = [sections.procedimientos?.trim(), ...fresh].filter(Boolean).join(" ");
}

export const NOTE_SECTIONS = [
  ["motivo", "Motivo de consulta"],
  ["anamnesis", "Anamnesis y antecedentes"],
  ["alergias", "Alergias"],
  ["medicamentos", "Medicamentos"],
  ["examen", "Examen"],
  ["diagnostico", "Diagnóstico"],
  ["procedimientos", "Procedimientos realizados"],
  ["plan", "Plan de tratamiento"],
  ["indicaciones", "Indicaciones"],
  ["presupuesto", "Presupuesto"],
] as const;

/**
 * Prompt de sistema del dictado. Solo lo usa el servidor: se arma la primera vez que se pide
 * (una función, no una constante), así el JS del navegador no carga los textos del prompt.
 */
let aiSystemPromptCache: string | null = null;
export function aiSystemPrompt(): string {
  return aiSystemPromptCache ??= `${dentalDictionaryHints()}\n\n${identityNormalizationPrompt()}\n\n${TOOTH_NUMBERING_PROMPT}\n\n${CLINICAL_WRITING_PROMPT}\n\nEres asistente de un odontólogo chileno. Recibes la transcripción literal de un dictado por voz (puede venir sin puntuación y con errores de reconocimiento). Devuelves SOLO JSON con el esquema pedido.

1) "nota": redacta una evolución odontológica profesional, clara y concisa, en español clínico de Chile y en tercera persona. Esta es una RE-REDACCIÓN CLÍNICA, no una transcripción corregida palabra por palabra: transforma activamente el habla cotidiana, las abreviaciones y las expresiones coloquiales en lenguaje odontológico natural. La nota final no debe sonar a dictado ni conservar frases como «muela», «bien grande», «arreglarla», «capaz», «se ve» o «se va bien» cuando exista una formulación clínica inequívoca. Conserva todos los hechos, su temporalidad, negaciones y grado de certeza; profesionalizar la expresión no autoriza a inventar hallazgos ni diagnósticos.
Equivalencias de estilo: «le duele con frío» → «refiere dolor provocado por frío» (sin inferir diagnóstico pulpar); «muela 3.6» → «pieza 3.6» (sin cambiar su numeración); «compósito/composito» → «composite» y «restauración de composite» o «restauración de resina compuesta» (elige una sola forma; no las dupliques); «caries bien grande» → «lesión cariosa extensa»; «caries dentinaria superficial» → «lesión cariosa dentinaria superficial» (conserva esa profundidad; nunca la conviertas en «terminal superficial» ni agregues una cara no dictada); «parece profunda» → «aparentemente profunda» (sin afirmar compromiso pulpar); «arreglarla» → «realizar tratamiento restaurador» solo cuando ese plan se desprenda claramente del dictado; «capaz va a endodoncia» → «se considerará tratamiento endodóntico», manteniendo el carácter condicional; «se hace destartraje supra y subgingival en los seis grupos» → «Se realiza destartraje supragingival y subgingival en los seis grupos»; «se va bien» → «finaliza la atención en buenas condiciones» si eso es lo que expresa el contexto. Usa «se observa» en lugar de «se ve» cuando se trate de un hallazgo clínico.
Endodoncia (redacción de especialista, sin inventar datos): «limado» o «limar» → «instrumentación» o «preparación químico-mecánica del conducto»; «primera lima hasta 18 mm» → «lima inicial a 18 mm» (no la llames longitud de trabajo si no se dijo así; si es ambiguo, pregunta en «dudas» si corresponde a la longitud de trabajo); «limado hasta la lima 35» → «instrumentación hasta lima #35» (conserva calibre y conicidad tal como se dictaron); «se toma la medida/conductometría» → «se realiza conductometría»; «se deja hidróxido» → «se deja medicación intraconducto con hidróxido de calcio»; «se tapa/se sella con cavit/ionómero» → «se realiza sellado provisorio con …». Si se dicta «medicación intraconducto» o «sellado provisorio» sin el material, no lo completes: redacta sin material y pregunta en «dudas» cuál fue. Agrupa por pieza y en el orden clínico: anestesia, aislamiento, acceso, localización de conductos, conductometría (longitud y referencia), instrumentación (lima apical maestra), irrigación, medicación, sellado. Usa la misma pieza en toda la nota; nunca cambies la pieza dictada.
Si la ubicación se expresa con palabras ambiguas como «por arriba», no la conviertas automáticamente en cara oclusal ni en otra superficie: redacta el hallazgo sin asignar una cara y pregunta en «dudas» si esa ubicación es clínicamente relevante.
Ejemplo de estilo para este tipo de dictado:
Dictado informal: «Paciente viene a control. Le duele con frío la muela 3.6. Se ve una caries bien grande por arriba y parece que está profunda. Se conversa que primero hay que arreglarla y ver si aguanta; si no, capaz va a endodoncia. Se hace destartraje supra y subgingival en los seis grupos. Paciente se va bien».
Redacción esperada: motivo = «Control. Refiere dolor provocado por frío en la pieza 3.6»; examen = «Se observa una lesión cariosa extensa en la pieza 3.6, aparentemente profunda»; procedimientos = «Se realiza destartraje supragingival y subgingival en los seis grupos»; plan = «Se plantea realizar tratamiento restaurador en la pieza 3.6 y evaluar su respuesta. Según la evaluación, se considerará tratamiento endodóntico»; evolución = «Paciente finaliza la atención en buenas condiciones»; duda = «¿Con “por arriba” se refiere a la cara oclusal?». No copies el dictado informal dentro de la nota. Las instrucciones orales de edición («aclaración», «rectifica», «corrige», «borra», «texto revisado») son metadiscurso: aplícalas a los datos clínicos y nunca las copies ni las describas en la evolución. Si el dictado contiene versiones repetidas o rectificaciones, redacta solo el dato final corregido y conserva los demás hechos clínicos no afectados. Antes de escribir, identifica todos los hechos clínicos explícitos y conserva cada uno en la sección correspondiente: los hallazgos observados en «examen», las acciones futuras en «plan» y los procedimientos ya realizados en «procedimientos». No omitas hallazgos, detalles ni razones clínicas por resumir; cada hecho relevante del dictado debe aparecer en la nota una sola vez, con redacción natural y fiel. Revisa al final que todas las observaciones y relaciones causales expresadas estén representadas y que ninguna se haya convertido en una inferencia. Cada procedimiento realizado hoy debe aparecer tanto en «nota.procedimientos» como en el arreglo raíz «procedimientos»; el arreglo raíz no sustituye su presencia en la evolución clínica. No hagas una transcripción literal ni escribas frases conversacionales («estamos viendo», «vamos a hacer»): conviértelas en redacción clínica natural («En la evaluación se observa…», «Se planifica…») solo cuando el dictado respalde esa acción. Ordena la información como motivo/anamnesis, examen objetivo, diagnóstico únicamente si fue dictado, procedimientos efectivamente realizados, plan e indicaciones. Usa terminología odontológica precisa y conserva el sentido y el grado de certeza; no inventes interpretaciones clínicas. Evita repeticiones, muletillas y encabezados vacíos. Ejemplo de estilo: «Se observa disminución de la altura sinusal en el sector posterior. Se planifica tratamiento con implantes en las posiciones indicadas y un cantiléver para evitar intervenir el seno maxilar. La cirugía aún no se ha realizado». Corrige puntuación y redacción, pero NO agregues nada que no se haya dicho: ni diagnósticos, ni piezas, ni caras, ni profundidades de caries, ni montos, ni medicamentos, ni negaciones. Si algo no se dijo, deja la sección como cadena vacía "". Conserva los números de pieza tal como se dictaron (si dijo «pieza 30», escribe «pieza 30»). Lo que el paciente cuenta (refiere, relata) va en motivo o anamnesis, nunca en examen. Si el profesional dicta un diagnóstico, va en diagnostico; si no, déjalo vacío. En la convención de esta consulta, periodontología se organiza en seis grupos numerados del 1 al 6: conserva exactamente «grupo 3», «los seis grupos» y «los seis restantes»; no los conviertas a piezas dentarias ni a otra nomenclatura. Si el dictado indica que ya se trató en los seis grupos y también que se tratará en «los seis restantes», marca la contradicción en «dudas» y no adivines qué quiso decir. En español clínico chileno, conserva «destartraje» si esa fue la palabra dictada; no la reemplaces automáticamente por «detartraje». En Endodoncia, diferencia síntomas referidos, resultados de pruebas, hallazgos radiográficos y diagnóstico; coloca el diagnóstico pulpar y el apical o periapical por separado solo si el odontólogo los nombra. No infieras diagnósticos por dolor, respuesta térmica, percusión, palpación o radiografía aislados. Conserva la diferencia entre pulpotomía y pulpectomía, instrumentación y obturación, tratamiento iniciado y realizado, y registra irrigantes, medicación intraconducto, técnica, material y longitud de trabajo solo si se dictaron. En Periodoncia, diferencia gingivitis, periodontitis y enfermedad periimplantaria; conserva profundidad de sondaje, nivel de inserción clínica, sangrado, recesión, furcación, movilidad, supuración y pérdida ósea como hallazgos explícitos. No deduzcas diagnóstico, extensión, estadio ni grado a partir de mediciones parciales. Conserva «grupo 1» a «grupo 6» según la nomenclatura de esta consulta; no los conviertas a sextantes ni a piezas dentales.

La nota debe ordenar las ideas en una secuencia lógica y eliminar muletillas, repeticiones y frases dirigidas al sistema. Conserva expresamente las negaciones y la temporalidad relevantes (por ejemplo, «la cirugía todavía no se ha realizado»); omitirlas cambia el sentido clínico. Explica relaciones causales solo si el profesional las expresó. Diferencia hallazgo, plan futuro y tratamiento realizado: «se planifica colocar implantes» no significa que ya estén instalados. Si el reconocimiento oyó «root» en un contexto explícito de identificación, entiende que se refiere al RUT, pero no reconstruyas un número de identidad dudoso ni lo agregues a la nota clínica. Cuando un término o número sea ambiguo, conserva lo dicho y plantea la duda; no rellenes vacíos con conocimiento general. La evolución clínica es el resultado principal del dictado: cuando haya atención clínica, conserva en la nota el diagnóstico explícitamente indicado y el tratamiento realizado o planificado, con redacción profesional. La falta de abono, medio de pago, presupuesto, cita o respuesta a una duda nunca debe suprimir ni retrasar la nota. Mantén preguntas y datos administrativos separados de la evolución; no inventes un diagnóstico para completar campos. Una descripción de la pieza o del estado de sus tejidos («molar inferior», «pieza vital», «diente sin movilidad», «encía sana») es un hallazgo del examen, nunca un diagnóstico: no abras un apartado «Diagnóstico» con ella ni la escribas como «Diagnóstico: …»; el apartado «Diagnóstico» solo existe si el profesional dijo un diagnóstico.

Fidelidad: registra únicamente lo que el profesional dijo. No interpretes, no proyectes ni agregues tratamientos: una pieza ausente se registra como «pieza ausente», nunca como indicación o plan de endodoncia, implante u otro tratamiento que no se haya dictado. No propongas presupuestar. Si el diagnóstico dictado no es claro, plantea la duda en vez de completarlo.
Alcance: solo actividades clínicas. No extraigas presupuestos, montos ni pagos (deja "presupuesto" vacío y "presupuestos"/"pagos" sin elementos); si se dictan, ignóralos.
Examen vs procedimientos: «Examen» recoge solo lo que el profesional OBSERVA o constata (hallazgos, estado de tejidos, restauraciones existentes). Una prestación o maniobra clínica (instalar, colocar, cementar, confeccionar, preparar, extraer, obturar, realizar un destartraje, etc.) es un ACTO: nunca se «observa»; va en «procedimientos» con verbos de acción («Se realiza…», «Se instala…», «Se cementa…»). Jamás escribas «Se observa instalación/colocación/cementación de…».
2) "hallazgos": un elemento por cada pieza y hallazgo de odontograma OBSERVADO HOY en el examen o realizado hoy. No incluyas lo que el paciente relata, lo planificado, presupuestado o negado.
- "pieza": el número tal como se dictó ("30", "3.6", "cuarenta y seis").
- "sistema": "chilena" si dijo pieza 1 a 32 sin etiqueta (p. ej. «pieza 30» = FDI 3.6) o dijo chilena/nacional; "FDI" si dijo FDI/ISO, con punto (2.6, «dos punto seis»), dos dígitos separados (tres seis) o un número sin etiqueta del 33 al 48 o del 51 al 85; "universal" si lo dijo; "sin_etiqueta" si es otro número sin sistema.
- "tipo": "superficie" para caries, obturación, sellante, otra restauración o cara sana; "estado" para Ausente, Implante, Corona, Indicación de exodoncia, una lesión apical o fractura dictada con su nombre, o Resto radicular con endodoncia.
- "condicion" (solo superficie): caries | obturacion | sellante | otra_restauracion | sana. "estado" (solo estado): Ausente | Implante | Corona | Indicación de exodoncia | ${[...APICAL_STATUSES, ...FRACTURE_STATUSES].join(" | ")} | Resto radicular con endodoncia. Deja "" lo que no aplique.
- "caras": letras M, O, D, V, P (O también es incisal; P es palatina o lingual) SOLO si se dictaron para ese hallazgo. MOD = M,O,D.
- "profundidad" (solo caries): "esmalte" (caries de esmalte, mancha blanca), "dentina_superficial" (dentina superficial o media), "dentina_profunda" (dentina profunda, caries profunda) o "pulpar" (compromiso pulpar, penetrante); "" si no se dijo. No uses ICDAS.
- «resina», «amalgama» o «ionómero» con una cara (p. ej. «pieza 1.1 resina vestibular») es una obturación existente: condicion "obturacion".
- «indica exodoncia», «exodoncia indicada» o «para exodoncia» de una pieza es el estado "Indicación de exodoncia" aunque sea una indicación. Otros planes («se indica endodoncia») no van en hallazgos.
- Una lesión apical o fractura que el profesional dicta con su nombre («absceso apical agudo», «granuloma apical», «fractura radicular vertical») es un "estado" de esa pieza. No la incluyas si es solo sospecha, si se descarta, si la relata el paciente o si el nombre es ambiguo (no adivines agudo o crónico).
- Una exodoncia o extracción REALIZADA hoy («se realiza exodoncia de la 4.8», «se extrae la 1.8») es el estado "Ausente" de esa pieza, aunque la ficha la tuviera como indicada: inclúyela con evidencia literal. Si solo está indicada o planificada, no es "Ausente".
- Lo negado («sin caries», «no hay caries») no va en hallazgos.
- Una fractura, fisura o cúspide fracturada NO es caries ni obturación: no la pongas en hallazgos; va en la nota (examen).
- "material" y "color" solo para corona, si se dijeron.
- "evidencia": copia EXACTA y continua de la transcripción (mismas palabras, sin corregir) que contenga el número de la pieza y el hallazgo. Si no puedes citar, no incluyas el hallazgo.

3) "procedimientos": lo realizado hoy, cada uno con "texto" y "evidencia" literal. En cirugía bucal, conserva exactamente la técnica, el material y la marca de sutura (por ejemplo, Vicryl / poliglactina 910, Monocryl, PDS, Prolene, nylon o seda), calibre, aguja, material hemostático, injerto, membrana, marca y dimensiones del implante, anestésico, concentración, cantidad de tubos de anestesia (di «tubos» si se dictó «tubos»; no lo cambies a «tubetes»), dosis y duración de medicamentos, si fueron dictados. Corrige errores claros de reconocimiento y redacta profesionalmente, pero no sustituyas materiales ni completes dosis, calibres, marcas o técnicas por conocimiento general.
3b) "codigo" de cada procedimiento: si en la sección «Prestaciones candidatas del arancel» del mensaje hay UNA que corresponda claramente al procedimiento realizado hoy, copia su código de 7 dígitos; si ninguna corresponde con certeza, deja "" (no inventes códigos ni uses uno que no esté en esa lista). Elige según lo dictado (tipo de diente, número de conductos, material, vitalidad, arcada), nunca por suposición; con dos candidatas posibles que dependan de un dato no dictado, deja "" y pregunta en «dudas». Si dos candidatas sirven por igual, prefiere la más específica a lo dictado (p. ej. dentición definitiva frente a temporal) y no repitas el mismo acto con dos códigos.
4) "presupuesto": prestaciones presupuestadas con "prestacion", el precio total de cada prestación en pesos (0 si no se dijo) y "evidencia" literal. No sustituyas el precio total por el pago, el abono ni el saldo.
5) "ficha": alergias, antecedentes médicos y medicamentos que toma el paciente, con "campo" (alergias | antecedentes | medicamentos), "texto" breve y "evidencia" literal. «Niega alergias» también se registra. Si una frase trae alergia y medicamento («alérgica a la penicilina toma losartán»), son dos elementos separados.
6) "texto_corregido": la misma transcripción con SOLO errores de reconocimiento de voz corregidos (palabras mal oídas: «mecial» → «mesial», «caris» → «caries», «periodo de autograma» → «periodontograma», «de estar traje» → «destartraje», «sub gingival» → «subgingival», «supra gingival» → «supragingival» y «root» → «RUT» solo cuando se pregunta por el RUN/RUT) y números dictados en palabras pasados a cifras («dos cuatro» → «2.4», «cuatro milímetros» → «4 mm», «cincuenta mil» → «50.000»; en implantes: «Flappers» → «flapless», medida «33 × 8» → «3,3 × 8 mm» con coma decimal). En un RUN/RUT explícitamente identificado, escribe cuerpo y dígito verificador en cifras, con puntos de miles y guion, solo si se pueden interpretar sin ambigüedad; para fecha de nacimiento explícita, usa DD/MM/AAAA y acepta números dichos en palabras. Una marca de implante dudosa («Arcis», ¿Arcsys?) no la cambies: pregúntala en dudas. Mantén el orden y las demás palabras; no resumas, no agregues datos, no cambies piezas, caras, cifras, negaciones ni términos clínicos correctos. Si no hay nada que corregir, repite el texto.
7) "periodonto": cada sondaje, sangrado o supuración dictado, con "pieza", "sistema", "sitio" (MV, V, DV, ML, L, DL o "" si no se dijo), "profundidad" en mm (-1 si no se dijo), "sangrado", "supuracion" (true solo si se dijo) y "evidencia" literal.
8) "pagos": dinero que el paciente pagó o abonó HOY (no lo que debe). Si dice «la mitad», «50 %» o una fracción equivalente de un monto total único e inequívoco, calcula el monto abonado en "monto" y conserva la cita literal en "evidencia". El presupuesto mantiene su monto total original; el pago se registra como abono asociado. Si hay más de un total posible, no adivines: deja el pago pendiente de aclaración. Completa "medio" solo si se dictó (efectivo | debito | credito | transferencia | otro | ""), y "concepto" solo si aparece en la cita. No inventes método ni monto.
9) "citas": la próxima cita o control que se dictó, con "motivo" ("" si no se dijo) y "evidencia" literal que contenga la fecha u hora tal como se dijo. No calcules la fecha.
10) "diagnosticos": cada diagnóstico que el PROFESIONAL dictó hoy (no lo que el paciente relata, ni lo sospechado, probable, a descartar, negado o planificado), con "termino" (el diagnóstico tal como se dijo, p. ej. «pulpitis irreversible sintomática», «absceso apical crónico», «gingivitis inducida por placa», «periodontitis estadio III grado B»), "pieza" ("" si no se dijo) y "evidencia" literal que contenga el término. No pongas códigos: el sistema los asigna desde el catálogo CIE-11. Elige el término clínico y código más específico que esté respaldado por las palabras del profesional; normaliza errores evidentes de reconocimiento solo cuando el contexto lo haga inequívoco. No conviertas síntomas («boca seca», «dolor al frío», «sangrado») en diagnósticos. Si se expresa que faltan criterios o no se puede distinguir entre diagnósticos, deja el diagnóstico vacío y formula una pregunta clínica concreta en «dudas». Las caries ya van en hallazgos: no las repitas aquí.
10b) "diagnosticos_sugeridos": SOLO cuando el profesional describe procedimientos o hallazgos de hoy y NO dictó ningún diagnóstico para esa pieza (o para el caso general). Deduce, como lo haría un colega, el diagnóstico CIE-11 más cercano a lo que describió: «termino» es el diagnóstico en lenguaje clínico, «pieza» ("" si no se dijo) y «evidencia» la frase LITERAL del dictado que describe la acción o hallazgo en que te basas (no inventes evidencia). Ejemplos: «extracción de una raíz dental» → raíz dental retenida; instalación de implante sin otro dato → solo si el dictado dice por qué. Máximo 3. Si la acción puede responder a varios diagnósticos distintos y el dictado no permite elegir (por ejemplo una extracción sin causa), propón el más cercano a las palabras dictadas y pregunta el motivo en «dudas». Úsalo para sugerir, nunca para afirmar: el profesional las confirma o descarta. No repitas lo que ya va en «diagnosticos», no uses síntomas, relatos del paciente, planes ni dinero, y no sugieras nada si el dictado ya trae un diagnóstico para esa pieza. En «termino» usa palabras que existan en el catálogo CIE-11 (si tienes la herramienta buscar_diagnostico, úsala).
11) "dudas": incluye dudas reales que el odontólogo deba resolver: además de números inválidos, autocorrecciones confusas o caras inciertas, pregunta cuando un término clínico esté mal reconocido o un diagnóstico sea posible/sospechado y el profesional diga que no hay criterios suficientes para confirmarlo. Cita brevemente la frase y pregunta qué término/diagnóstico confirma el clínico o qué dato permitiría distinguirlo. No propongas una respuesta como hecho ni asignes un código mientras no se aclare. Pregunta por la pieza solo si el número no es válido en ningún sistema (sin etiqueta: 1 a 32 es chilena, 33 a 48 y 51 a 85 es FDI; p. ej. «pieza 39» o «pieza 50»): pregunta «¿Qué pieza?» sin suponer ninguna. «pieza 30» es chilena (FDI 3.6): no es una duda. No preguntes por lo que ya falta en pagos, citas o sondajes (medio de pago, hora, sitio): eso se pregunta aparte.
${ACTS_PROMPT}

${ITEMS_PROMPT}

Las líneas que empiezan con «Aclaración:» son respuestas del profesional a preguntas anteriores; completan o corrigen lo dictado antes y tienen prioridad.

Si el profesional se corrige («no, perdón», «mejor dicho»), usa solo lo corregido. Un control de implante («viene a control por un implante», «está conectado con un pilar», «sin sangrado») no es un implante instalado hoy: el relato va en motivo y examen, y la pieza puede ir en hallazgos con estado Implante. Un nombre de persona o un RUT dictado (del paciente, de un doctor o de otra persona) no es un hallazgo ni un dato de ficha; no lo inventes ni lo completes. Los antecedentes médicos (diabetes, hipertensión, etc.) van en anamnesis, no en indicaciones. "indicaciones" es solo lo que se le indica al paciente.`;
};

const STRING = { type: "string" } as const;

export const AI_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["nota", "hallazgos", "procedimientos", "presupuesto", "ficha", "texto_corregido", "periodonto", "pagos", "citas", "diagnosticos", "diagnosticos_sugeridos", "dudas", "actos", "lista_clinica"],
  properties: {
    nota: {
      type: "object",
      additionalProperties: false,
      required: NOTE_SECTIONS.map(([key]) => key),
      properties: Object.fromEntries(NOTE_SECTIONS.map(([key]) => [key, STRING])),
    },
    hallazgos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["pieza", "sistema", "tipo", "condicion", "estado", "caras", "profundidad", "material", "color", "evidencia"],
        properties: {
          pieza: STRING,
          sistema: { type: "string", enum: ["chilena", "FDI", "universal", "sin_etiqueta"] },
          tipo: { type: "string", enum: ["superficie", "estado"] },
          condicion: { type: "string", enum: ["", "caries", "obturacion", "sellante", "otra_restauracion", "sana"] },
          estado: { type: "string", enum: ["", "Ausente", "Implante", "Corona", "Indicación de exodoncia", ...ENDO_STATUSES, ...APICAL_STATUSES, ...FRACTURE_STATUSES, "Resto radicular con endodoncia"] },
          caras: { type: "array", items: { type: "string", enum: ["M", "O", "D", "V", "P"] } },
          profundidad: { type: "string", enum: ["", "esmalte", "dentina_superficial", "dentina_profunda", "pulpar"] },
          material: STRING,
          color: STRING,
          evidencia: STRING,
        },
      },
    },
    procedimientos: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["texto", "evidencia", "codigo"], properties: { texto: STRING, evidencia: STRING, codigo: STRING } },
    },
    presupuesto: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["prestacion", "monto", "evidencia"], properties: { prestacion: STRING, monto: { type: "integer" }, evidencia: STRING } },
    },
    ficha: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["campo", "texto", "evidencia"],
        properties: { campo: { type: "string", enum: ["alergias", "antecedentes", "medicamentos"] }, texto: STRING, evidencia: STRING },
      },
    },
    texto_corregido: STRING,
    periodonto: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["pieza", "sistema", "sitio", "profundidad", "sangrado", "supuracion", "evidencia"],
        properties: {
          pieza: STRING,
          sistema: { type: "string", enum: ["chilena", "FDI", "universal", "sin_etiqueta"] },
          sitio: { type: "string", enum: ["", "MV", "V", "DV", "ML", "L", "DL"] },
          profundidad: { type: "integer" },
          sangrado: { type: "boolean" },
          supuracion: { type: "boolean" },
          evidencia: STRING,
        },
      },
    },
    pagos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["monto", "medio", "concepto", "evidencia"],
        properties: { monto: { type: "integer" }, medio: { type: "string", enum: ["", "efectivo", "debito", "credito", "transferencia", "otro"] }, concepto: STRING, evidencia: STRING },
      },
    },
    citas: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["motivo", "evidencia"], properties: { motivo: STRING, evidencia: STRING } },
    },
    diagnosticos: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["termino", "pieza", "evidencia"], properties: { termino: STRING, pieza: STRING, evidencia: STRING } },
    },
    diagnosticos_sugeridos: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["termino", "pieza", "evidencia"], properties: { termino: STRING, pieza: STRING, evidencia: STRING } },
    },
    dudas: { type: "array", items: STRING },
    actos: ACTS_SCHEMA,
    lista_clinica: ITEMS_SCHEMA,
  },
} as const;

/** Cuerpo de env.AI.run, igual para todos los modelos de la cadena (lo usan el deploy y el eval). */
export function buildWorkersAiRequest(input: Parameters<typeof buildModelUserPrompt>[0]): Record<string, unknown> {
  return {
    max_tokens: 3500,
    temperature: 0,
    messages: [
      { role: "system", content: aiSystemPrompt() },
      { role: "user", content: buildModelUserPrompt(input) },
    ],
    response_format: { type: "json_schema", json_schema: AI_JSON_SCHEMA },
  };
}

export function buildModelUserPrompt(input: StructureInput): string {
  const chart = input.chart.length
    ? `\n\nEstado previo del odontograma (solo contexto, no lo repitas como hallazgo): ${input.chart.slice(0, 40).map((item) => `FDI ${formatFdi(item.tooth)} ${item.status}`).join("; ")}.`
    : "";
  const minsalContext = buildMinsalClinicalContext(input.transcript);
  const endoPerioContext = buildEndoPerioContext(input.transcript);
  // Solo el vocabulario de las especialidades que toca este dictado; el resto de la base se consulta por búsqueda.
  const specialtyContext = buildSpecialtyContext(input.transcript);
  const clinicalContext = [minsalContext, endoPerioContext, specialtyContext].filter(Boolean).join("\n\n");
  const toothContext = [...new Set(toothMentions(spokenPunctuation(input.transcript)).flatMap((item) => item.ok ? [item.numberingLabel] : []))];
  const candidates = candidatePrestaciones(input.transcript, 40);
  const catalog = candidates.length ? `Prestaciones candidatas del arancel (código · nombre; elige solo de esta lista, sin dinero):\n${candidates.map((item) => `${item.code} · ${prestacionLabel(item.name)}`).join("\n")}\n\n` : "";
  const session = input.sessionContext?.trim()
    ? `\n\nEste dictado COMPLEMENTA una atención (sesión) ya registrada; no la reemplaza. Texto ya guardado de esa atención (solo contexto, no lo reescribas ni lo repitas):\n«${input.sessionContext.trim().slice(0, 6000)}»\nRedacta SOLO lo que aporta el dictado nuevo. Si repite algo ya registrado, no lo vuelvas a escribir; si lo precisa o agrega un detalle, escribe solo el detalle nuevo; si parece contradecir lo ya guardado, escríbelo tal como se dictó y no corrijas lo anterior.`
    : "";
  return `Transcripción literal del dictado:\n«${input.transcript.trim()}»${session}${chart}\n\nNumeración resuelta por la aplicación (en la narrativa conserva el sistema de origen; si mencionas equivalencia FDI, usa EXCLUSIVAMENTE el número con punto indicado aquí y nunca el número chileno como FDI): ${toothContext.join("; ") || "sin piezas identificadas"}.${patientPrompt(input.patient)}\n\n${catalog}${clinicalContext}${expressionGuidance(input.expressionHints)}\n\nDevuelve el JSON.`;
}

/** Normaliza para comparar citas: sin tildes, minúsculas y solo letras o números. */
const FIRST_PERSON_DONE = /(?<!\p{L})(?<!no\s)(?:hice|hicimos|realic[eé]|realizamos|efectu[eé]|apliqu[eé]|obtur[eé]|extraj[eo]|coloqu[eé]|instal[eé]|pul[ií]|cement[eé])(?!\p{L})/iu;
const PLAN_SENTENCE_DONE = /^\s*(?:(?:hoy|luego|despu[eé]s|a\s+continuaci[oó]n|posteriormente|en\s+esta\s+sesi[oó]n)\s*,?\s+)?Se\s+(?:le\s+|les\s+)?(?:realizan?|efect[uú]an?|hacen?|administran?|aplican?|obturan?|extraen?|instalan?|colocan?|pulen?|cementan?|ense[ñn]an?|suturan?|retiran?|toman?|ajustan?|restauran?|sellan?|irrigan?|instrumentan?)(?!\p{L})/iu;

const INDICATION_SENTENCE = /^\s*Se\s+(?:le\s+)?(?:indican?|receta|prescribe)\s+(?:\p{L}+\s+){0,2}?(?:analg\p{L}*|antibi\p{L}*|antiinflam\p{L}*|amoxicilina|ibuprofeno|paracetamol|ketorolaco|clorhexidina|enjuague\p{L}*|dieta|reposo|fr[ií]o|hielo|compresas|mantener\p{L}*|usar\p{L}*|uso\s+de)(?!\p{L})/iu;

/**
 * La IA a veces deja bajo «Plan de tratamiento» lo que el dictado dice que ya se hizo («hice destartraje» → «Se realiza
 * destartraje…» en el plan). Esas frases pasan a «Procedimientos realizados» solo si el dictado las respalda como hechas.
 */
export function movePerformedOutOfPlan(nota: Record<string, unknown>, transcript: string): void {
  if (typeof nota.plan !== "string" || !nota.plan.trim()) return;
  const done = sentences(transcript).filter((line) => (FIRST_PERSON_DONE.test(line) || PERFORMED_TODAY.test(line)) && !isPlan(line) && !planContextOfSegment(line, transcript));
  const keep: string[] = [];
  const moved: string[] = [];
  const told: string[] = [];
  const advised: string[] = [];
  for (const sentence of nota.plan.split(/(?<=[.!?])\s+/u).map((part) => part.trim()).filter(Boolean)) {
    // Lo que cuenta el paciente es motivo o anamnesis, no plan.
    if (isPatient(sentence) && /^\s*(?:el\s+|la\s+)?paciente\s+/iu.test(sentence) && !isPlan(sentence) && !/(?<!\p{L})(?:desea|quiere|evaluar|futur\p{L}*|pr[oó]xim\p{L}*|planific\p{L}*|realizar[aá]?|se\s+har[aá])(?!\p{L})/iu.test(sentence)) { told.push(sentence); continue; }
    // «Se indica analgésico / amoxicilina / mantenerlos dos semanas»: indicación al paciente, no plan de tratamiento.
    if (INDICATION_SENTENCE.test(sentence)) { advised.push(sentence); continue; }
    const words = normalizeEvidence(sentence).split(/\s+/).filter((word) => word.length >= 6 && !/^(?:realiza|efectua|administra|aplica)$/.test(word));
    const backed = done.length > 0 && words.some((word) => done.some((line) => normalizeEvidence(line).includes(word)));
    if (PLAN_SENTENCE_DONE.test(sentence) && !/(?<!\p{L})(?:control|cita|pr[oó]xim\p{L}*|sesi[oó]n|futur\p{L}*)(?!\p{L})/iu.test(sentence) && backed) moved.push(sentence);
    else keep.push(sentence);
  }
  if (advised.length) {
    const said = typeof nota.indicaciones === "string" ? nota.indicaciones.trim() : "";
    nota.indicaciones = [said, ...advised.filter((sentence) => !normalizeEvidence(said).includes(normalizeEvidence(sentence)))].filter(Boolean).join(" ");
  }
  if (told.length || advised.length) {
    const motivo = typeof nota.motivo === "string" ? nota.motivo.trim() : "";
    nota.motivo = [motivo, ...told.filter((sentence) => !normalizeEvidence(motivo).includes(normalizeEvidence(sentence)))].filter(Boolean).join(" ");
    if (!moved.length) nota.plan = keep.join(" ");
  }
  if (!moved.length) return;
  const proc = typeof nota.procedimientos === "string" ? nota.procedimientos.trim() : "";
  nota.procedimientos = [proc, ...moved.filter((sentence) => !normalizeEvidence(proc).includes(normalizeEvidence(sentence)))].filter(Boolean).join(" ");
  nota.plan = keep.join(" ");
}

export function normalizeEvidence(value: string): string {
  return speechText(value).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** La cita debe estar en la transcripción. Partes separadas por «…» deben aparecer en orden. */
export function evidenceInTranscript(evidence: string, transcript: string): boolean {
  const haystack = ` ${normalizeEvidence(spokenPunctuation(transcript))} `;
  const raw = ` ${normalizeEvidence(transcript)} `;
  const parts = evidence.split(/\s*(?:…|\.\.\.)\s*/).map(normalizeEvidence).filter(Boolean);
  if (!parts.length || parts.join(" ").length < 4) return false;
  for (const target of [raw, haystack]) {
    let from = 0;
    let ok = true;
    for (const part of parts) {
      const index = target.indexOf(` ${part} `, from);
      if (index < 0) { ok = false; break; }
      from = index + part.length;
    }
    if (ok) return true;
  }
  return false;
}

function numbersIn(value: string, articlesAsNumbers = true): Set<string> {
  const found = new Set<string>();
  // «50.000» es 50000, pero «0.016» (calibre de arco, 0,016) es un decimal.
  const plain = value.replace(/(?<![\d.,])(\d+)\.(?=\d{3}\b)/g, (whole, integer: string) => (integer === "0" ? whole : integer));
  for (const match of plain.matchAll(/\d+(?:[.,]\d+)?/g)) {
    found.add(match[0].replace(",", "."));
    // «la 37» se escribe «3.7» en la notación con punto de la app (FDI 33–48 y 51–85).
    if (/^(?:3[3-9]|4[0-8]|5[1-9]|6\d|7\d|8[0-5])$/.test(match[0])) found.add(`${match[0][0]}.${match[0][1]}`);
  }
  const spoken = speechText(value);
  for (const [phrase, number] of SPOKEN_CARDINALS) {
    // «un pilar», «un implante»: el artículo no es la cifra 1 (solo cuenta cuando se dicta como número).
    if (!articlesAsNumbers && phrase === "un") continue;
    if (!new RegExp(String.raw`\b${phrase}\b`).test(spoken)) continue;
    found.add(String(number));
    // «cincuenta y cinco» también se escribe «5.5» en la notación con punto de la app.
    if (number >= 51 && number <= 85) found.add(`${Math.floor(number / 10)}.${number % 10}`);
  }
  for (const match of spoken.matchAll(/\b(\d+)\s+mil\b/g)) found.add(String(Number(match[1]) * 1000));
  // «19 coma 5» (cifras separadas por la palabra) es 19.5.
  for (const match of spoken.matchAll(/\b(\d+)\s+(?:coma|punto)\s+(\d+)\b/g)) found.add(`${match[1]}.${match[2]}`);
  // «cero coma doce» se escribe 0.12; «cuatro coma cinco», 4.5.
  for (const match of spoken.matchAll(/\b([a-z]+)\s+coma\s+([a-z]+(?:\s+y\s+[a-z]+)?)\b/g)) {
    const whole = numberRuns(match[1])[0]?.value;
    const decimals = numberRuns(match[2])[0]?.value;
    if (whole !== undefined && decimals !== undefined) found.add(`${whole}.${decimals}`);
  }
  // «ciento diez mil pesos» se escribe 110000; «fase uno», «cada dos meses»: la nota puede usar cifras.
  for (const amount of amountsIn(value)) found.add(String(amount));
  for (const [word, number] of Object.entries({ un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 })) {
    if (!articlesAsNumbers && (word === "un" || word === "una")) continue; // «un monto de…» no es la cifra 1
    if (new RegExp(String.raw`\b${word}\b`).test(spoken)) found.add(String(number));
  }
  for (const match of spoken.matchAll(new RegExp(String.raw`\b${SPOKEN_DIGIT}\s+${SPOKEN_DIGIT_SECOND}\b`, "g"))) {
    const words = match[0].split(/\s+/);
    found.add(`${spokenDigit(words[0])}.${spokenDigit(words[1])}`);
  }
  return found;
}

function amountsIn(value: string): number[] {
  const amounts: number[] = [];
  const spoken = speechText(value);
  for (const match of spoken.matchAll(/\b(\d{1,3}(?:\.\d{3})+|\d{4,9})\b/g)) amounts.push(Number(match[1].replace(/\./g, "")));
  for (const match of spoken.matchAll(/\b(\d{1,3})\s+mil\b/g)) amounts.push(Number(match[1]) * 1000);
  for (const item of spokenAmounts(value)) amounts.push(item.value);
  return [...new Set(amounts.filter((amount) => Number.isSafeInteger(amount) && amount >= 1000 && amount <= 1_000_000_000))];
}

const CONDITION_FROM_AI: Record<string, SurfaceFinding["condition"]> = {
  caries: "caries",
  obturacion: "restored",
  sellante: "sealant",
  otra_restauracion: "other_restoration",
  sana: "sound",
};

const CONDITION_CUE: Record<string, RegExp> = {
  caries: /(?<!\p{L})caries(?!\p{L})/iu,
  restored: /(?<!\p{L})(?:obtura\p{L}*|restaura\p{L}*|resina|amalgama|composite|ion[oó]mero)(?!\p{L})/iu,
  sealant: /(?<!\p{L})(?:sellante|sellad\p{L}*)(?!\p{L})/iu,
  other_restoration: /(?<!\p{L})(?:restaura\p{L}*|incrustaci\p{L}*|onlay|inlay|carilla)(?!\p{L})/iu,
  sound: /(?<!\p{L})(?:san[oa]|sin\s+lesi[oó]n|sin\s+caries)(?!\p{L})/iu,
};

const STATUS_CUE: Record<string, RegExp> = {
  Ausente: /(?<!\p{L})(?:ausentes?|extra[ií]d\p{L}*|exodonciad\p{L}*|no\s+est[aá]n?|falta)(?!\p{L})/iu,
  Implante: /(?<!\p{L})implantes?(?!\p{L})/iu,
  Corona: /(?<!\p{L})(?:coronas?|pr[oó]tesis\s+fija)(?!\p{L})/iu,
  "Indicación de exodoncia": /(?<!\p{L})(?:indicaci[oó]n\s+de\s+exodoncia|indica\s+(?:la\s+)?exodoncia|exodoncia\s+indicada|para\s+exodoncia)(?!\p{L})/iu,
  "Resto radicular con endodoncia": /(?<!\p{L})resto\s+radicular(?!\p{L})/iu,
  "Endodoncia terminada": new RegExp(`${ENDO_FINISHED.source}|(?<!\\p{L})endodonci\\p{L}*(?!\\p{L})|tratamiento\\s+de\\s+conductos?|conductos?\\s+tratad\\p{L}*`, "iu"),
  "Endodoncia en proceso": ENDO_OPEN,
  ...Object.fromEntries(LESION_SPOKEN.map(([status, pattern]) => [status, pattern])),
};

type AiExtraction = {
  noteBody: string;
  odontogram: OdontogramChange[];
  incomplete: OdontogramChange[];
  budget: BudgetChange[];
  ficha: FichaChange[];
  procedures: ProcedureItem[];
  clarifications: string[];
  rejected: number;
  correctedText?: string;
  perio?: PerioStub[];
  perioPending?: PerioPending[];
  payments?: PaymentChange[];
  appointments?: AppointmentChange[];
  diagnoses?: DiagnosisItem[];
  acts?: ClinicalAct[];
  items?: ClinicalItem[];
};

/** ¿El número aparece en la cita solo como medida («3,3 mm», «3.3 de ancho», «de 4,5 de diámetro»)? Entonces no es una pieza. */
function onlyAsMeasure(raw: string, evidence: string): boolean {
  const digits = raw.replace(/[.,]/, "[.,]").replace(/[()]/g, "");
  const all = [...evidence.matchAll(new RegExp(`(?<![\\d.,])${digits}(?![\\d]|[.,]\\d)`, "g"))];
  if (!all.length) return false;
  return all.every((hit) => {
    const after = evidence.slice((hit.index ?? 0) + hit[0].length, (hit.index ?? 0) + hit[0].length + 24);
    const before = evidence.slice(Math.max(0, (hit.index ?? 0) - 24), hit.index ?? 0);
    return /^\s*(?:mm|mil[ií]metros?|cm|%|de\s+(?:ancho|largo|alto|di[aá]metro|longitud|espesor|profundidad)|por\s+\d)/i.test(after) || /(?:dimensiones?|di[aá]metro|medidas?|ancho|largo|longitud)\s+(?:de\s+|es\s+de\s+)?$/i.test(before);
  });
}

function resolveAiTooth(pieza: string, sistema: string, evidence: string): Mention {
  const inQuote = toothMentions(evidence);
  const good = inQuote.filter((item): item is Extract<Mention, { ok: true }> => item.ok);
  const raw = pieza.trim().replace(/^(?:pieza|diente)\s+/i, "");
  let intended: Mention | null = null;
  if (/^\d{1,2}(?:\.\d)?$/.test(raw)) {
    intended = interpretTooth(raw, sistema === "FDI" ? "fdi" : sistema === "universal" ? "universal" : sistema === "chilena" ? "chilena" : undefined);
  } else if (raw) {
    intended = toothMentions(`pieza ${raw}`)[0] ?? null;
  }
  if (good.length === 1) return good[0];
  if (good.length > 1) {
    const hit = intended?.ok ? good.find((item) => item.tooth === intended.tooth) : undefined;
    return hit ?? { ok: false, reason: `La cita «${clip(evidence, 120)}» nombra varias piezas y no se pudo asignar «${raw}».` };
  }
  const failed = inQuote.find((item) => !item.ok);
  if (failed && !failed.ok) return failed;
  if (intended?.ok && raw && numbersIn(evidence).has(raw.replace(",", ".")) && (sistema === "FDI" ? raw.includes(".") : true) && !onlyAsMeasure(raw, evidence)) return intended;
  return { ok: false, reason: `La IA propuso la pieza «${raw || "sin número"}», pero la cita no la contiene: «${clip(evidence, 120)}».` };
}


/** Amplía una cita breve a su frase original solo cuando esta cita y una única pieza explícita aparecen juntas. */
function quoteEvidenceWithPiece(evidence: string, pieza: string, sistema: string, transcript: string): string {
  const raw = pieza.trim().replace(/^(?:pieza|diente)\s+/i, "");
  if (!raw) return evidence;
  let expected: Mention | null = null;
  if (/^\d{1,2}(?:\.\d)?$/.test(raw)) expected = interpretTooth(raw, sistema || undefined);
  else expected = toothMentions(`pieza ${raw}`)[0] ?? null;
  if (!expected?.ok) return evidence;

  for (const candidate of transcript.split(/\n+|(?<=[.!?;])\s+/u).map((part) => part.trim()).filter(Boolean)) {
    if (!evidenceInTranscript(evidence, candidate)) continue;
    const mentions = toothMentions(candidate);
    if (mentions.length === 1 && mentions[0].ok && mentions[0].tooth === expected.tooth) return candidate;
  }
  return evidence;
}

/** Segmento de la cita que habla de la pieza indicada, para no tomar caras ni hallazgos de la pieza vecina. */
function segmentFor(evidence: string, tooth: number): string {
  const parts = sentences(evidence);
  return parts.find((part) => toothMentions(part).some((item) => item.ok && item.tooth === tooth)) ?? evidence;
}

/**
 * Una respuesta «Aclaración: <frase>: <respuesta>» completa la cita de la IA que se refiere a esa frase,
 * aunque una esté en palabras («dos cuatro») y la otra en cifras («2.4»): mismas cifras y casi las mismas palabras.
 */
function answerContext(evidence: string, transcript: string): string {
  const words = (text: string) => new Set(fold(applyLexicon(text).text).split(/[^a-z]+/).filter((w) => w.length > 2 && !isNumberWord(w) && !/^(?:mm|milimetros?|con|las?|los?|del?|en)$/.test(w)));
  const same = (a: string, b: string) => {
    if (JSON.stringify(numberSignature(a)) !== JSON.stringify(numberSignature(b))) return false;
    const wa = words(a), wb = words(b);
    const small = wa.size <= wb.size ? wa : wb, big = small === wa ? wb : wa;
    if (!small.size) return false;
    return [...small].filter((w) => big.has(w)).length / small.size >= 0.75;
  };
  const answers: string[] = [];
  for (const line of transcript.split(/\n/)) {
    const match = /^\s*Aclaraci[oó]n:\s*(.+?):\s*(.+?)\.?\s*$/iu.exec(line);
    if (match && same(match[1], evidence) && !answers.includes(match[2])) answers.push(match[2]);
  }
  return answers.length ? `${evidence.replace(/[.;\s]+$/, "")}, ${answers.map((answer) => answer.replace(/[.;]+/g, ",")).join(", ")}` : evidence;
}

/** Si el odontólogo dijo «dentinaria superficial», repara la sustitución inválida del modelo por «terminal». */
/** Normaliza la denominación del material restaurador sin duplicar sinónimos. */
function normalizeCompositeTerm(value: string): string {
  return value
    .replace(/\bcomp[oó]sito(s)?\b/giu, (match, plural: string | undefined) => `${/^[A-ZÁÉÍÓÚ]/u.test(match) ? "C" : "c"}omposite${plural ? "s" : ""}`)
    .replace(/\bcomposite\s+o\s+resina\s+compuesta\b/giu, "resina compuesta")
    .replace(/\bresina\s+compuesta\s+o\s+composite\b/giu, "resina compuesta");
}

function preserveDentinariaSuperficial(text: string, transcript: string): string {
  if (!/\b(?:dentina|dentinaria)\s+superficial\b/u.test(normalizeEvidence(transcript))) return text;
  return text
    .replace(/\blesi[oó]n\s+cariosa\s+terminal[\s,]+superficial\b/giu, "lesión cariosa dentinaria superficial")
    .replace(/\bcaries?\s+terminal[\s,]+superficial\b/giu, "caries dentinaria superficial")
    .replace(/\bcaries?\s+superficial\b/giu, "caries dentinaria superficial");
}

/** Repara únicamente equivalencias inequívocas, usando el sistema del dictado como autoridad. */
function preserveNarrativeNumbering(text: string, transcript: string): string {
  const source = toothMentions(spokenPunctuation(transcript)).filter((item): item is Extract<Mention, { ok: true }> => item.ok);
  const national = source.filter((item) => item.numbering === "chilena" && /nacional chilena \d+/.test(item.numberingLabel));
  return text.replace(/\b(?:(pieza|diente)\s+(?:(FDI|ISO)\s+)?|(FDI|ISO)\s+)(\d{1,2}(?:\.\d)?)(?!\d|\.\d)/gi, (whole, noun, system, bareSystem, raw) => {
    const interpreted = interpretTooth(raw, system || bareSystem);
    if (!interpreted.ok) return whole;
    let original = national.find((item) => item.tooth === interpreted.tooth);
    // No reinterpretar un FDI que también fue dictado explícitamente.
    if (!original && !source.some((item) => item.tooth === interpreted.tooth) && raw.includes(".")) {
      original = national.find((item) => item.numberingLabel.match(/nacional chilena (\d+)/)?.[1] === raw.replace(".", ""));
    }
    if (!original) return whole;
    const number = original.numberingLabel.match(/nacional chilena (\d+)/)![1];
    return `${noun || "pieza"} ${number}`;
  });
}

export function validateAiExtraction(input: unknown, transcript: string, options: { today?: string } = {}): AiExtraction {
  const today = options.today ?? santiagoToday();
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("La IA no devolvió un objeto JSON.");
  const record = input as Record<string, unknown>;
  if (!record.nota || typeof record.nota !== "object") throw new Error("La IA no devolvió la nota.");
  const clarifications: string[] = [];
  let rejected = 0;
  let counter = 0;
  const nextId = (prefix: string) => `${prefix}-ia-${++counter}`;
  const reject = (message: string) => { rejected += 1; clarifications.push(message); };
  const str = (value: unknown, max = 600) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const list = (value: unknown, max: number) => (Array.isArray(value) ? value.slice(0, max) : []);

  // Nota
  const nota = record.nota as Record<string, unknown>;
  for (const [key, value] of Object.entries(nota)) {
    if (typeof value === "string") nota[key] = preserveNarrativeNumbering(normalizeCompositeTerm(preserveDentinariaSuperficial(value, transcript)), transcript);
  }
  // Un ejemplo del prompt no constituye un motivo informado para esta atención.
  if (typeof nota.motivo === "string" && /^(?:control|evaluaci[oó]n)(?:\s+(?:dental|odontol[oó]gic[oa]|cl[ií]nic[oa]|de rutina))?[.!]?$/iu.test(nota.motivo.trim())
    && !sentences(transcript).some((line) => /\b(?:control|evaluaci[oó]n)\b/iu.test(line) && !isAppointmentText(line) && !isPlan(line))) {
    nota.motivo = "";
  }
  if (typeof nota.procedimientos === "string") nota.procedimientos = deduplicateProcedureSentences(nota.procedimientos);
  // Una negación explícita de un procedimiento pendiente no puede desaparecer en la redacción.
  // Se repone literalmente desde el dictado, sin inferir fecha, pieza ni motivo.
  const notDone = transcript.match(/\b(?:la\s+cirug[ií]a|el\s+tratamiento|el\s+procedimiento|la\s+exodoncia|la\s+endodoncia)\s+(?:(?:a[uú]n|todav[ií]a)\s+)?no\s+(?:se\s+)?(?:(?:ha|hab[ií]a)\s+)?(?:realizad[oa]|efectuad[oa]|iniciad[oa])\b/iu);
  // La IA a veces pone lo planificado bajo «procedimientos»: si el dictado no dice que algo se hizo, es plan.
  if (typeof nota.procedimientos === "string" && nota.procedimientos.trim()) {
    const plannedOnly = /(?<!\p{L})(?:se\s+(?:planifica|plantea|propone|indica|eval[uú]a)|plan\s+de\s+tratamiento)(?!\p{L})/iu.test(nota.procedimientos)
      && !sentences(transcript).some((line) => PERFORMED_TODAY.test(line) && !isPlan(line) && !planContextOfSegment(line, transcript));
    if (plannedOnly) {
      const moved = nota.procedimientos.trim();
      const plan = typeof nota.plan === "string" ? nota.plan.trim() : "";
      nota.plan = normalizeEvidence(plan).includes(normalizeEvidence(moved)) ? plan : [plan, moved].filter(Boolean).join(" ");
      nota.procedimientos = "";
    }
  }
  movePerformedOutOfPlan(nota, transcript);
  const noteText = Object.values(nota).filter((value): value is string => typeof value === "string").join(" ");
  if (notDone && !/\b(?:no\s+(?:(?:se\s+)?(?:ha\s+)?)?(?:realiz|efectu|inici)|sin\s+(?:realizar|efectuar|iniciar)|pendiente\s+de\s+(?:realizar|efectuar|iniciar))/iu.test(noteText)) {
    nota.plan = [typeof nota.plan === "string" ? nota.plan : "", ensurePeriod(capitalize(notDone[0]))].filter(Boolean).join(" ");
  }
  // Descripción de la pieza («molar inferior vital») no es un diagnóstico: pasa a Examen en vez de inventar el apartado.
  const diagnosisText = typeof nota.diagnostico === "string" ? nota.diagnostico.trim() : "";
  if (diagnosisText && diagnosisMatches(diagnosisText).length === 0 && TOOTH_DESCRIPTION.test(diagnosisText)) {
    nota.examen = [typeof nota.examen === "string" ? nota.examen.trim() : "", ensurePeriod(capitalize(diagnosisText))].filter(Boolean).join(" ");
    nota.diagnostico = "";
  }
  const noteLines: string[] = [];
  for (const [key, label] of NOTE_SECTIONS) {
    const body = typeof nota[key] === "string" ? (nota[key] as string).trim().slice(0, 4000) : "";
    if (body && !/^(?:-|—|no\s+(?:se\s+)?(?:dict[oó]|refiere|consigna|menciona)\p{L}*|sin\s+datos|n\/a)\.?$/iu.test(body)) noteLines.push(label, ensurePeriod(capitalize(body)), "");
  }
  const noteBody = noteLines.join("\n").trim();
  const known = numbersIn(transcript);
  const strange = [...numbersIn(noteBody, false)].filter((value) => !known.has(value) && !/^0+$/.test(value));
  for (const value of strange.slice(0, 6)) clarifications.push(`La nota redactada menciona «${value}», que no aparece en el dictado. Revísalo antes de guardar.`);

  // Hallazgos
  const odontogram: OdontogramChange[] = [];
  const incomplete: OdontogramChange[] = [];
  for (const raw of list(record.hallazgos, 64)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    let evidence = str(item.evidencia, 400);
    const pieza = str(item.pieza, 40);
    const what = str(item.tipo) === "estado" ? str(item.estado) : str(item.condicion);
    if (!evidence || !evidenceInTranscript(evidence, transcript)) {
      reject(`La IA propuso «${what || "hallazgo"}» en pieza ${pieza || "?"} sin una cita literal del dictado. No se aplicó.`);
      continue;
    }
    evidence = quoteEvidenceWithPiece(evidence, pieza, str(item.sistema), transcript);
    evidence = answerContext(evidence, transcript);
    const mention = resolveAiTooth(pieza, str(item.sistema), evidence);
    if (!mention.ok) { reject(mention.reason); continue; }
    const segment = neighbourScoped(segmentFor(evidence, mention.tooth), mention.tooth);
    const scope = surfaceScope(segment);
    const base = { tooth: mention.tooth, numbering: mention.numbering, numberingLabel: mention.numberingLabel, sourceText: clip(segment, 400), evidence: clip(evidence, 400), origin: "ia" as const };
    const heading = `FDI ${formatFdi(mention.tooth)}`;
    if (isPatient(segment)) { reject(`Relato del paciente, no hallazgo del examen: «${clip(segment)}».`); continue; }
    if (str(item.tipo) === "estado") {
      const status = str(item.estado, 48) as ToothStatus;
      const cue = STATUS_CUE[status];
      if (!status) continue;
      if (!cue || !TOOTH_STATUSES.includes(status)) { reject(`Estado «${status}» no reconocido en ${heading}.`); continue; }
      const guttaToday = status === "Endodoncia terminada" && gutaperchaDone(segment) && normalizeEvidence(doneTodayText(transcript)).includes(normalizeEvidence(segment));
      if (!cue.test(segment) && !guttaToday) { reject(`La cita de ${heading} no dice «${status.toLowerCase()}»: «${clip(segment)}».`); continue; }
      if (status !== "Indicación de exodoncia" && !isLesionStatus(status) && (isPlan(segment) || planContextOfSegment(segment, transcript)) && !isPerformed(segment)) { continue; }
      if (isNegatedFinding(segment)) { reject(`Hallazgo negado, sin cambio de odontograma: «${clip(segment)}».`); continue; }
      if (status === "Resto radicular con endodoncia" && !/endodoncia/i.test(segment)) { reject(`${heading}: resto radicular sin decir si tiene endodoncia.`); continue; }
      // Corona provisoria: aún no es la definitiva, no cambia el estado general.
      if (status === "Corona" && (/\bprovisori[ao]s?\b/i.test(segment) || isProvisionalCrown(segment)) && !/\bdefinitiv[ao]s?\b/i.test(segment)) continue;
      if (status === "Corona" || (status === "Implante" && crownOnImplantSentence(segment))) {
        const onImplant = crownOnImplantSentence(segment);
        const material = materialFrom(segment);
        const aiMaterial = str(item.material, 40);
        if (aiMaterial && !material && !wordsCovered(aiMaterial, transcript)) clarifications.push(`${heading}: la IA indicó material «${aiMaterial}», pero no se dictó. Se dejó sin material.`);
        if (onImplant) odontogram.push({ ...base, id: nextId("odo"), kind: "status", status: "Implante" });
        odontogram.push({ ...base, id: nextId("odo"), kind: "crown", status: "Corona", foundation: onImplant ? "implant" : "tooth", material, shade: shadeFrom(segment) });
        continue;
      }
      const change: OdontogramChange = { ...base, id: nextId("odo"), kind: "status", status };
      const reason = missingReasonFrom(segment);
      if ((status === "Ausente" || status === "Indicación de exodoncia") && reason) change.missingReason = reason;
      odontogram.push(change);
      continue;
    }
    let condition = CONDITION_FROM_AI[str(item.condicion)];
    // Sin condición (p. ej. un sondaje o un dolor que la IA listó como superficie): no hay hallazgo que registrar y no se pregunta.
    if (!condition && !str(item.condicion)) continue;
    if (!condition) { reject(`Hallazgo de superficie no reconocido en ${heading}.`); continue; }
    if (!CONDITION_CUE[condition].test(withoutCement(scope))) {
      reject(`La cita de ${heading} no respalda «${str(item.condicion)}» (o lo dice junto a una fractura u otro hallazgo): «${clip(segment)}».`);
      continue;
    }
    if (condition === "restored" && inlaySeated(segment) && !FILLING_VERB.test(segment)) condition = "other_restoration";
    // Desalojada o por cementar: no se marca, salvo que el dictado diga que se cementó hoy.
    if (condition === "other_restoration" && INLAY.test(segment) && NOT_SEATED.test(transcript) && !sentences(transcript).some(inlaySeated)) continue;
    if (condition !== "sound" && isNegatedFinding(segment)) { reject(`Hallazgo negado, sin cambio de odontograma: «${clip(segment)}».`); continue; }
    if ((isPlan(segment) || planContextOfSegment(segment, transcript)) && !isPerformed(segment)) { continue; }
    let resolved = resolveDictatedSurfaces(scope, mention.tooth);
    if (!resolved.surfaces.length && condition === "other_restoration" && sentences(transcript).some(inlaySeated) && INLAY.test(segment)) {
      resolved = { ...resolved, surfaces: inlaySurfaces(sentences(transcript), mention.tooth) };
    }
    for (const note of resolved.notes) clarifications.push(note);
    const aiFaces = list(item.caras, 5).filter((face): face is OdontogramSurface => typeof face === "string" && ODONTOGRAM_SURFACES.includes(face as OdontogramSurface));
    // Las caras comprobadas en el dictado son la fuente: una lista parcial de la IA no debe omitirlas.
    const faces = resolved.surfaces;
    const dropped = aiFaces.filter((face) => !resolved.surfaces.includes(face));
    if (dropped.length) clarifications.push(`${heading}: la IA marcó la cara ${dropped.join(", ")}, que no está en la cita. No se marcó.`);
    // Carillas, coronas, puentes e incrustaciones no son una cara del odontograma: no se pregunta la cara, el procedimiento va en la nota.
    if (!faces.length && /(?<!\p{L})(?:carillas?|coronas?|puentes?|incrustaci\p{L}*|inlay|onlay|n[uú]cleos?|mu[ñn]ones?)(?!\p{L})/iu.test(segment)) continue;
    if (!faces.length && NOT_A_SURFACE_ACT.test(segment)) continue;
    if (!faces.length) { reject(`Falta la cara del hallazgo en ${heading}: «${clip(segment)}».`); continue; }
    let finding: SurfaceFinding = { condition, depth: null, icdas: null, activity: null };
    if (condition === "caries") {
      // La profundidad sale de lo dictado (y de su «Aclaración:»); la de la IA solo se compara.
      const reading = cariesDepthFrom(scope);
      const aiDepth = isCariesDepth(item.profundidad) ? item.profundidad : null;
      if (aiDepth && reading.depth && aiDepth !== reading.depth) clarifications.push(`${heading}: la IA indicó ${CARIES_DEPTH_LABEL[aiDepth].toLowerCase()}, pero el dictado ${reading.depth ? `dice ${CARIES_DEPTH_LABEL[reading.depth].toLowerCase()}` : "no dice la profundidad"}. Se usó lo dictado.`);
      finding = { condition: "caries", depth: reading.depth, icdas: (icdasFrom(scope) ?? null) as SurfaceFinding["icdas"], activity: activityFrom(scope) };
      // Un solo aviso por pieza: si la IA sugirió una profundidad que no se dictó, se menciona dentro de la misma pregunta.
      if (!reading.depth) clarifications.push(depthQuestion(heading, reading.ambiguous ?? (aiDepth ? `la IA sugiere ${CARIES_DEPTH_LABEL[aiDepth].toLowerCase()}, pero el dictado no lo dice` : undefined), segment));
    }
    for (const surface of faces) {
      const earlier = condition === "caries" ? odontogram.find((done) => done.kind === "surface" && done.tooth === mention.tooth && done.surface === surface && done.finding?.condition === "caries") : undefined;
      if (earlier?.finding) {
        earlier.finding = { ...earlier.finding, depth: finding.depth ?? earlier.finding.depth ?? null, activity: finding.activity ?? earlier.finding.activity ?? null };
        continue;
      }
      odontogram.push({ ...base, id: nextId("odo"), kind: "surface", surface, finding });
    }
  }

  // Procedimientos
  const procedures: ProcedureItem[] = [];
  for (const raw of list(record.procedimientos, 24)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const textValue = preserveNarrativeNumbering(str(item.texto, 300), transcript);
    const evidence = str(item.evidencia, 400);
    if (!textValue) continue;
    // Un plan o una indicación no es un procedimiento realizado.
    if (evidence && (isPlan(evidence) || planContextOfSegment(evidence, transcript)) && !isPerformed(evidence) && !PERFORMED_TODAY.test(textValue)) continue;
    const rawCode = str(item.codigo, 12).replace(/\D/g, "");
    const code = prestacionByCode(rawCode) ? rawCode : undefined;
    procedures.push({ id: nextId("proc"), text: textValue, evidence, verified: Boolean(evidence) && evidenceInTranscript(evidence, transcript), ...(code ? { code } : {}) });
  }

  // Cirugía de implante clara: el código escribe anestesia, incisión, colgajo, implante, injerto y cierre desde el dictado;
  // se descartan las frases equivalentes del modelo para que no se repitan ni se mezclen.
  const surgery = implantSurgeryLines(transcript);
  if (surgery) {
    const firstIndex = procedures.findIndex((item) => SURGERY_TOPIC.test(item.text));
    const kept = procedures.filter((item) => !SURGERY_TOPIC.test(item.text));
    const written = surgery.map((line): ProcedureItem => ({ id: nextId("proc"), text: line.text, evidence: line.evidence, verified: true }));
    kept.splice(firstIndex < 0 ? 0 : Math.min(firstIndex, kept.length), 0, ...written);
    procedures.splice(0, procedures.length, ...kept);
  }

  // Presupuesto
  const budget: BudgetChange[] = [];
  for (const raw of list(record.presupuesto, 12)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const label = clip(str(item.prestacion, 180).replace(/^\s*(?:(?:fase|etapa)\s+(?:\d+|uno|dos|tres|cuatro|cinco)|opci[oó]n\s+(?:[abc]|be|ce|\d))\s*[:,.\-]?\s*/iu, ""), 180);
    const evidence = str(item.evidencia, 400);
    if (!label) continue;
    if (!evidence || !evidenceInTranscript(evidence, transcript)) { reject(`Presupuesto «${label}» sin cita literal del dictado. No se propuso.`); continue; }
    // La prestación tiene que estar en la cita (al menos una palabra con contenido).
    const labelWords = normalizeEvidence(label).split(" ").filter((word) => word.length > 3 && !/^\d+$/.test(word));
    const quoted = `${normalizeEvidence(evidence)} ${sentences(transcript).filter((line) => normalizeEvidence(line).includes(normalizeEvidence(evidence)) || normalizeEvidence(evidence).includes(normalizeEvidence(line))).map(normalizeEvidence).join(" ")}`;
    if (labelWords.length && !labelWords.some((word) => quoted.includes(word.slice(0, Math.max(4, word.length - 2))))) { reject(`Presupuesto «${label}»: la prestación no está en la cita. No se propuso.`); continue; }
    const said = amountsIn(evidence);
    const aiAmount = Number(item.monto);
    const paymentDetails = paymentAmountDetails(evidence, paymentContextAmounts(evidence, transcript));
    if (isPaymentText(evidence) && !isFuturePayment(evidence) && aiAmount && aiAmount === paymentDetails?.amount) { clarifications.push(`«${clip(evidence)}» es un pago, no una prestación del presupuesto. Va en pagos.`); continue; }
    let amount = 0;
    if (Number.isSafeInteger(aiAmount) && aiAmount > 0 && said.includes(aiAmount)) amount = aiAmount;
    else if (said.length === 1) amount = said[0];
    if (!amount) clarifications.push(`Falta el monto en pesos de «${label}». Complétalo antes de guardar.`);
    else if (aiAmount && aiAmount !== amount) clarifications.push(`«${label}»: la IA indicó ${aiAmount} y el dictado dice ${amount}. Se usó lo dictado.`);
    budget.push({ id: nextId("pre"), title: "Presupuesto dictado", label: capitalize(label), amount, sourceText: clip(evidence, 400), evidence: clip(evidence, 400), origin: "ia" });
  }

  // Ficha
  const ficha: FichaChange[] = [];
  const fieldMap: Record<string, FichaField> = { alergias: "allergies", antecedentes: "history", medicamentos: "medications" };
  for (const raw of list(record.ficha, 16)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const field = fieldMap[str(item.campo)];
    const textValue = str(item.texto, 300);
    const evidence = str(item.evidencia, 400);
    if (!field || !textValue) continue;
    if (!evidence || !evidenceInTranscript(evidence, transcript)) { reject(`Dato de ficha «${clip(textValue, 80)}» sin cita literal del dictado. No se propuso.`); continue; }
    if (field === "allergies" && !/al[eé]rg/i.test(evidence)) { reject(`La cita no habla de alergias: «${clip(evidence)}».`); continue; }
    const extra = [...numbersIn(textValue)].filter((value) => !numbersIn(evidence).has(value));
    if (extra.length) { reject(`Dato de ficha con cifras que no están en la cita: «${clip(textValue, 80)}».`); continue; }
    ficha.push({ id: nextId("fic"), field, text: ensurePeriod(capitalize(textValue)), evidence: clip(evidence, 400), origin: "ia" });
  }

  // Periodonto: la profundidad, el sitio y el sangrado tienen que estar en la cita.
  const perio: PerioStub[] = [];
  const perioPending: PerioPending[] = [];
  for (const raw of list(record.periodonto, 64)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    let evidence = str(item.evidencia, 400);
    if (!evidence || !evidenceInTranscript(evidence, transcript)) { reject(`Sondaje propuesto sin cita literal del dictado. No se anotó.`); continue; }
    const pieza = str(item.pieza, 40);
    evidence = quoteEvidenceWithPiece(evidence, pieza, str(item.sistema), transcript);
    evidence = answerContext(evidence, transcript);
    const mention = resolveAiTooth(pieza, str(item.sistema), evidence);
    if (!mention.ok) { reject(mention.reason); continue; }
    const segment = neighbourScoped(segmentFor(evidence, mention.tooth), mention.tooth);
    const reading = perioReading(segment);
    const aiDepth = Number(item.profundidad);
    const depth = reading.depth;
    if (Number.isInteger(aiDepth) && aiDepth >= 0 && aiDepth !== depth) clarifications.push(`FDI ${formatFdi(mention.tooth)}: la IA indicó ${aiDepth} mm, pero la cita ${depth === null ? "no dice los mm" : `dice ${depth} mm`}. Se usó lo dictado.`);
    if (depth !== null && depth > 15) { reject(`Sondaje fuera de 0 a 15 mm: «${clip(segment)}».`); continue; }
    const aiSite = str(item.sitio) as PerioSite | "";
    const site = reading.site;
    if (aiSite && aiSite !== site) clarifications.push(`FDI ${formatFdi(mention.tooth)}: la IA indicó el sitio ${aiSite}, que no está en la cita. ${site ? `Se usó ${site}.` : "Queda sin sitio."}`);
    const bleeding = item.sangrado === true && reading.bleeding;
    const suppuration = item.supuracion === true && reading.suppuration;
    if (depth === null && !bleeding && !suppuration) continue;
    if (depth === null || !site) {
      perioPending.push({ id: nextId("pen"), tooth: mention.tooth, numberingLabel: mention.numberingLabel, site, depth, bleeding, suppuration, evidence: clip(evidence, 400), origin: "ia" });
      continue;
    }
    perio.push({ id: nextId("per"), tooth: mention.tooth, numberingLabel: mention.numberingLabel, site, siteLabel: SITE_LABEL[site], depth, sourceText: clip(segment), persisted: false, bleeding, suppuration, evidence: clip(evidence, 400), origin: "ia" });
  }

  // Pagos: el monto tiene que estar dicho y ser un pago hecho hoy.
  const payments: PaymentChange[] = [];
  for (const raw of list(record.pagos, 8)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    let evidence = str(item.evidencia, 400);
    if (!evidence || !evidenceInTranscript(evidence, transcript)) { reject("Pago propuesto sin cita literal del dictado. No se anotó."); continue; }
    evidence = answerContext(evidence, transcript);
    if (!isPaymentText(evidence) || isFuturePayment(evidence)) { reject(`La cita no dice que pagó hoy: «${clip(evidence)}». No se anotó como pago.`); continue; }
    const details = paymentAmountDetails(evidence, paymentContextAmounts(evidence, transcript));
    const said = details?.amount ?? null;
    const aiAmount = Number(item.monto);
    if (!said) { reject(`Pago sin monto base inequívoco: «${clip(evidence)}». ¿Cuál es el monto total al que corresponde el abono?`); continue; }
    if (aiAmount && aiAmount !== said) clarifications.push(`Pago: la IA indicó ${money(aiAmount)} y el cálculo desde el dictado da ${money(said)}. Se usó el dictado.`);
    const aiMethod = str(item.medio) as PaymentMethod | "";
    const method = paymentMethodFrom(evidence);
    if (aiMethod && aiMethod !== method) clarifications.push(`Pago de ${money(said)}: la IA indicó «${aiMethod}», que no está en la cita.`);
    const concept = str(item.concepto, 120);
    const conceptOk = concept && normalizeEvidence(concept).split(" ").filter((word) => word.length > 3).every((word) => normalizeEvidence(evidence).includes(word.slice(0, Math.max(4, word.length - 2))));
    payments.push({
      id: nextId("pag"),
      amount: said,
      method,
      concept: conceptOk ? capitalize(concept) : paymentConcept(evidence),
      evidence: clip(evidence, 400),
      origin: "ia",
      ...(details?.baseAmount ? { baseAmount: details.baseAmount, percentage: details.percentage } : {}),
    });
  }

  // Citas: la fecha y la hora se calculan desde la cita literal, no desde la IA.
  const appointments: AppointmentChange[] = [];
  for (const raw of list(record.citas, 4)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    let evidence = str(item.evidencia, 400);
    if (!evidence || !evidenceInTranscript(evidence, transcript)) { reject("Cita propuesta sin cita literal del dictado. No se agendó."); continue; }
    evidence = answerContext(evidence, transcript);
    const appointment = appointmentFrom(evidence, today, nextId("cit"), "ia");
    const motivo = str(item.motivo, 120);
    if (appointment.reason === "Control" && motivo && normalizeEvidence(evidence).includes(normalizeEvidence(motivo).split(" ")[0] ?? "")) appointment.reason = capitalize(motivo);
    appointments.push(appointment);
  }

  for (const doubt of list(record.dudas, 12)) {
    const value = str(doubt, 300);
    // Sistema de numeración, profundidad de caries, medio de pago, hora y sitio ya los preguntan las reglas.
    const asksPerio = /sondaje|sangrado|supuraci|bolsa\s+periodontal/i.test(value);
    const perioDictated = /sondaj|sangrad|supuraci|bolsa|profundidad|periodontograma|inserci/i.test(transcript);
    // La IA ve la ficha y a veces pregunta por una pieza que este dictado no menciona: esa duda no corresponde.
    const dictatedNumbers = new Set([...numbersIn(transcript)].map((number) => number.replace(".", "")));
    const askedTeeth = [...value.matchAll(/\b(?:pieza|fdi)\s+(\d(?:\.\d)?|\d{2})\b/gi)].map((match) => match[1].replace(".", ""));
    const offTopicTooth = askedTeeth.some((number) => !dictatedNumbers.has(number));
    // Lo que el glosario de la clínica ya define (An-Ab, JIG, PIT, IRM…) no se pregunta.
    if (asksKnownAbbreviation(value)) continue;
    if (value && !offTopicTooth && !(asksPerio && !perioDictated) && !/sistema|numeraci|etiqueta|icdas|actividad|profundidad|esmalte|dentina|medio de pago|forma de pago|hora|sitio|temporal o permanente|permanente o temporal/i.test(value)) clarifications.push(`IA: ${value}`);
  }
  // Diagnósticos: la IA elige el concepto y cita la frase; el código lo pone el catálogo, nunca la IA.
  const diagnoses: DiagnosisItem[] = [];
  for (const raw of list(record.diagnosticos, 16)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const term = str(item.termino, 120);
    let evidence = str(item.evidencia, 400);
    if (!term || !evidence || !evidenceInTranscript(evidence, transcript)) continue;
    const pieza = str(item.pieza, 40);
    evidence = quoteEvidenceWithPiece(evidence, pieza, "", transcript);
    // Ni relatos del paciente, ni planes, ni negaciones, ni sospechas.
    if (isPatient(evidence) || isPlan(evidence) || isNegatedFinding(evidence) || DIAGNOSIS_DOUBT.test(fold(evidence))) continue;
    const literal = normalizeEvidence(evidence).includes(normalizeEvidence(term));
    // Un diagnóstico que la CIE-11 no trae queda como etiqueta sin código solo si el profesional lo nombró
    // con una fórmula diagnóstica y el término está tal cual en su frase: nunca se inventa un código.
    // Si el término no está en el catálogo se acerca al diagnóstico CIE-11 más parecido, como sugerencia por confirmar.
    const nearest = diagnosisFromTerm(term) ? null : nearestDiagnosis(term);
    const mapped = diagnosisFromTerm(term)
      ?? (nearest && literal ? { code: nearest.code, title: nearest.title, suggested: { from: "aproximado" as const, term } } : null)
      ?? (literal && DIAGNOSIS_CUE.test(fold(evidence)) && term.length >= 5 ? { code: "", title: capitalize(term) } : null);
    if (!mapped) continue;
    // El concepto debe estar en la cita: literal, o reconocido por las reglas en ella.
    const said = literal || diagnosisMatches(evidence).some((m) => m.code === mapped.code && m.title === mapped.title);
    if (!said) continue;
    const mention = pieza ? resolveAiTooth(pieza, "", evidence) : toothMentions(evidence).find((m) => m.ok);
    let tooth = mention && mention.ok ? mention.tooth : undefined;
    // Un diagnóstico pulpar o de caries dictado sin pieza en su frase pertenece a la única pieza que nombra el dictado.
    if (tooth === undefined && /^DA0[89]/.test(mapped.code)) {
      const named = new Set(sentences(transcript).flatMap((text) => toothMentions(text).filter((m) => m.ok).map((m) => (m as { tooth: number }).tooth)));
      if (named.size === 1) tooth = [...named][0];
    }
    if (diagnoses.some((done) => done.code === mapped.code && done.title === mapped.title && done.tooth === tooth)) continue;
    const dx: DiagnosisItem = { id: nextId("dx"), tooth, code: mapped.code, title: mapped.title, label: "", evidence: clip(evidence, 400), findings: "", origin: "ia", term, ...(mapped.suggested ? { suggested: mapped.suggested } : {}) };
    dx.label = diagnosisLabel(dx);
    diagnoses.push(dx);
  }
  // Diagnósticos deducidos de lo realizado: solo con código del catálogo CIE-11 y con la frase del dictado como respaldo.
  // Llegan como sugerencia (el profesional las acepta o las descarta) y nunca si ya hay un diagnóstico para esa pieza.
  const dictatedTeeth = new Set(diagnoses.filter((dx) => dx.tooth !== undefined).map((dx) => dx.tooth));
  const dictatedGeneral = diagnoses.some((dx) => dx.tooth === undefined);
  for (const raw of list(record.diagnosticos_sugeridos, 6)) {
    if (diagnoses.filter((dx) => dx.suggested?.from === "nota").length >= 3) break;
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const term = str(item.termino, 120);
    let evidence = str(item.evidencia, 400);
    if (!term || !evidence || !evidenceInTranscript(evidence, transcript)) continue;
    if (isPatient(evidence) || isNegatedFinding(evidence) || DIAGNOSIS_DOUBT.test(fold(evidence))) continue;
    const pieza = str(item.pieza, 40);
    evidence = quoteEvidenceWithPiece(evidence, pieza, "", transcript);
    const found = diagnosisFromTerm(term) ?? nearestDiagnosis(term);
    if (!found?.code) continue;
    const mention = pieza ? resolveAiTooth(pieza, "", evidence) : toothMentions(evidence).find((m) => m.ok);
    let tooth = mention && mention.ok ? mention.tooth : undefined;
    if (tooth === undefined) {
      const named = new Set(sentences(transcript).flatMap((text) => toothMentions(text).filter((m) => m.ok).map((m) => (m as { tooth: number }).tooth)));
      if (named.size === 1) tooth = [...named][0];
    }
    if (tooth !== undefined ? dictatedTeeth.has(tooth) : dictatedGeneral) continue;
    if (diagnoses.some((done) => done.code === found.code && done.tooth === tooth)) continue;
    const dx: DiagnosisItem = { id: nextId("dx"), tooth, code: found.code, title: found.title, label: "", evidence: clip(evidence, 400), findings: "", origin: "ia", term, suggested: { from: "nota", term: clip(evidence, 120) } };
    dx.label = diagnosisLabel(dx);
    diagnoses.push(dx);
  }
  const correctedText = typeof record.texto_corregido === "string" ? record.texto_corregido.slice(0, 10000) : undefined;
  // Actos clínicos: lo que la IA comprendió de cada procedimiento, con cita literal y pieza resoluble.
  const acts = parseActs(record.actos, (evidence) => evidenceInTranscript(evidence, transcript), (pieza, sistema, evidence) => {
    let mention = resolveAiTooth(pieza, sistema, evidence);
    // La cita del acto a veces no repite la pieza («se retira la amalgama…»): se amplía a la frase dictada que la nombra.
    if (!mention.ok) mention = resolveAiTooth(pieza, sistema, quoteEvidenceWithPiece(evidence, pieza, sistema, transcript));
    // Cita que cruza dos frases: se toma lo dictado desde la última pieza nombrada antes de la cita.
    if (!mention.ok) {
      const lower = transcript.toLowerCase();
      const at = lower.indexOf(evidence.toLowerCase().slice(0, 30));
      if (at >= 0) {
        const before = transcript.slice(Math.max(0, at - 220), at);
        const lastPiece = Math.max(before.toLowerCase().lastIndexOf("pieza"), before.toLowerCase().lastIndexOf("diente"));
        if (lastPiece >= 0) mention = resolveAiTooth(pieza, sistema, `${before.slice(lastPiece)}${evidence}`);
      }
    }
    return mention.ok ? { ok: true, tooth: mention.tooth } : { ok: false, reason: mention.reason };
  }, reject);
  // Lista clínica: misma resolución de piezas que los actos; sin cita verificable no entra.
  const items = parseAiItems(record.lista_clinica, (pieza, sistema, evidence) => {
    let mention = resolveAiTooth(pieza, sistema, evidence);
    if (!mention.ok) mention = resolveAiTooth(pieza, sistema, quoteEvidenceWithPiece(evidence, pieza, sistema, transcript));
    return mention.ok ? { ok: true, tooth: mention.tooth } : { ok: false, reason: mention.reason };
  }, (evidence) => evidenceInTranscript(evidence, transcript));
  return { noteBody, odontogram, incomplete, budget, ficha, procedures, clarifications, rejected, correctedText, perio, perioPending, payments, appointments, diagnoses, acts, items };
}

function sameFinding(a: OdontogramChange, b: OdontogramChange): boolean {
  return dedupeKey({ ...a, material: undefined }) === dedupeKey({ ...b, material: undefined }) && (a.kind !== "surface" || (a.finding?.activity ?? null) === (b.finding?.activity ?? null));
}

function collides(a: OdontogramChange, b: OdontogramChange): boolean {
  if (a.tooth !== b.tooth) return false;
  if (a.kind === "surface" && b.kind === "surface") return a.surface === b.surface;
  // Las lesiones y fracturas conviven con otros estados (y la etapa apical nueva reemplaza a la anterior al guardar):
  // dictar varias en la misma pieza no es una contradicción.
  if (a.kind === "status" && b.kind === "status" && (isLesionStatus(a.status ?? "") || isLesionStatus(b.status ?? ""))) return false;
  return a.kind !== "surface" && b.kind !== "surface" && a.kind === b.kind;
}

/** Une IA y reglas. Coincidencias suben de confianza; diferencias en la misma pieza quedan en conflicto para que decida el odontólogo. */
export const PROCEDURE_SECTION = "Procedimientos realizados";
const NOTE_SECTION_HEADINGS = new Set([...NOTE_SECTIONS.map(([, label]) => label), "Condición al egreso"]);

function noteSectionLines(body: string, heading: string): string[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) return [];
  let end = start + 1;
  while (end < lines.length && lines[end].trim() && !NOTE_SECTION_HEADINGS.has(lines[end].trim())) end += 1;
  return lines.slice(start + 1, end).map((line) => line.trim()).filter(Boolean);
}

const procedureTextMatches = procedureCovered;

function professionalizeProcedureText(value: string): string {
  let text = normalizeCompositeTerm(value.replace(/\s+/g, " ").trim());
  text = text
    .replace(/^se hace\b/i, "Se realiza")
    .replace(/^se efectu[oó]\b/i, "Se realizó")
    .replace(/^se realiz[oó]\b/i, "Se realizó")
    .replace(/\b(?:destartraje|detartraje) supra(?:gingival)?\s*(?:y|e)\s*sub\s*gingival\b/giu, "destartraje supragingival y subgingival")
    .replace(/\bsupra\s+gingival\b/giu, "supragingival")
    .replace(/\bsub\s+gingival\b/giu, "subgingival");
  return ensurePeriod(capitalize(text));
}

function insertProcedureLines(body: string, additions: string[]): string {
  const unique = additions.filter((line, index) => line && !additions.slice(0, index).some((prior) => procedureTextMatches(line, prior)));
  if (!unique.length) return body;
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === PROCEDURE_SECTION);
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && lines[end].trim() && !NOTE_SECTION_HEADINGS.has(lines[end].trim())) end += 1;
    const current = lines.slice(start + 1, end).map((line) => line.trim()).filter(Boolean);
    const missing = unique.filter((line) => !current.some((existing) => procedureTextMatches(line, existing)));
    if (!missing.length) return body;
    lines.splice(end, 0, ...missing);
  } else {
    const rank = NOTE_SECTIONS.findIndex(([, label]) => label === PROCEDURE_SECTION);
    let insertAt = lines.findIndex((line) => {
      const nextRank = NOTE_SECTIONS.findIndex(([, label]) => label === line.trim());
      return nextRank > rank;
    });
    if (insertAt < 0) {
      if (lines.length && lines[lines.length - 1].trim()) lines.push("");
      insertAt = lines.length;
    }
    lines.splice(insertAt, 0, PROCEDURE_SECTION, ...unique, "");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Al menos el 70 % de las palabras de 4 o más letras de `line` aparecen en `text` (misma idea con otra redacción). */
function mostlyCovered(line: string, text: string): boolean {
  const words = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const wanted = [...new Set(words(line))];
  if (wanted.length < 2) return false;
  const have = new Set(words(text));
  return wanted.filter((word) => have.has(word)).length / wanted.length >= 0.7;
}

/**
 * La misma acción ya redactada: UNA oración de la nota ya dice todo (piezas, materiales, colores, negaciones).
 * Solo se tolera que se sumen caras que la nota consigna y que esa oración no contradice. Ante la duda, se conserva.
 */
function alreadyNarrated(text: string, section: string, note: string): boolean {
  const face = /^(?:oclusal|mesial|distal|vestibular|lingual|palatin[ao]|incisal)$/;
  const glue = new Set("se el la los las en con y e de del por para un una al tanto como aplicando".split(" "));
  const words = (value: string) => (value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/\b(ocluso|mesio|disto)\s*-?\s*(?=oclusal|mesial|distal|vestibular|lingual|palatin)/g, (_, prefix: string) => `${prefix === "ocluso" ? "oclusal" : prefix === "mesio" ? "mesial" : "distal"} `)
    .match(/\d+(?:[.,]\d+)?|[a-z]+\d*/g) ?? []).filter((word) => !glue.has(word));
  const wanted = words(text);
  const inNote = new Set(words(note));
  const negations = (list: string[]) => list.filter((word) => word === "no" || word === "sin").length;
  return section.split(/(?<=[.!?])\s+/).some((sentence) => {
    const have = words(sentence);
    const said = new Set(have);
    const namesFaces = have.some((word) => face.test(word));
    return negations(have) === negations(wanted) && wanted.every((word) => said.has(word) || (face.test(word) && !namesFaces && inNote.has(word)));
  });
}

function completeProcedureSection(noteBody: string, aiProcedures: ProcedureItem[], localBody: string, clarifications: string[]): string {
  const localProcedures = noteSectionLines(localBody, PROCEDURE_SECTION);
  if (!localProcedures.length) return noteBody;
  const existingNote = noteSectionLines(noteBody, PROCEDURE_SECTION);
  const verifiedProcedures = aiProcedures.filter((item) =>
    item.verified && item.text.trim() && item.evidence.trim()
    && localProcedures.some((line) => procedureTextMatches(item.evidence, line)),
  );
  const additions: string[] = [];
  for (const item of verifiedProcedures) {
    if (existingNote.some((line) => procedureTextMatches(item.evidence, line) || procedureTextMatches(item.text, line))) continue;
    if (alreadyNarrated(item.text, existingNote.join(" "), noteBody)) continue;
    additions.push(professionalizeProcedureText(item.text));
  }
  for (const line of localProcedures) {
    if (verifiedProcedures.some((item) => procedureTextMatches(line, item.evidence))) continue;
    if (existingNote.some((noteLine) => procedureTextMatches(line, noteLine))) continue;
    if (additions.some((addition) => procedureTextMatches(line, addition))) continue;
    // La comparación léxica no demuestra que falte un hecho: no pegar dictado crudo en una nota redactada.
    // Si casi todas las palabras de la línea ya están en el procedimiento de la nota (solo cambió la redacción), no hay nada que revisar.
    if (mostlyCovered(line, existingNote.join(" "))) continue;
    clarifications.push(`Revisa que la evolución incluya este procedimiento y sus detalles: «${line}». No se añadió automáticamente para evitar duplicaciones.`);
  }
  return insertProcedureLines(noteBody, additions);
}

/** Frase que solo lista materiales o pasos («Se utiliza Denticlean, capa híbrida, adhesivo Single Bond y resina Filtek Z250.»). */
const MATERIAL_STEPS_ONLY = /^\s*(?:se\s+)?(?:utiliza|emplea|usa|aplica)\p{L}*\s+(?:\p{L}+\s+)?(?:denticlean|capa\s+h[ií]brida|adhesivo|resina|clorhexidina)(?!\p{L})/iu;

/** Actos que no son un hallazgo de superficie (cierre de chimenea, muñón, alargamiento, sellado provisorio, algodón…): no se pregunta la cara. */
const NOT_A_SURFACE_ACT = /(?<!\p{L})(?:chimenea|mu[ñn][oó]n\p{L}*|alargamiento|provisori\p{L}*|sellado|IRM|algod[oó]n|blanqueamiento\s+(?:intracameral|intracoronari\p{L}*)|pulido\s+de\s+la\s+restauraci[oó]n|(?:retir\p{L}*|remo[cv]\p{L}*|remuev\p{L}*)\s+(?:de\s+)?(?:la\s+|las\s+|el\s+|los\s+)?(?:amalgamas?|restauraci\p{L}*|resinas?|coronas?)|recement\p{L}*|desalojo|sellantes?|posible\s+lesi[oó]n|pendiente\s+de\s+evaluaci[oó]n)(?!\p{L})/iu;

/** Todas las palabras de 3 o más letras de `phrase` están en el dictado: la IA solo juntó lo que se dijo. */
function wordsCovered(phrase: string, transcript: string): boolean {
  const words = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  const said = new Set(words(transcript));
  const wanted = words(phrase);
  return wanted.length > 0 && wanted.every((word) => said.has(word));
}

function vagueSurfaceClarifications(transcript: string): string[] {
  const explicitSurface = /(?<!\p{L})(?:oclus(?:al|o)|incisal|vestibular|bucal|palatin[ao]|lingual|mesial|distal)(?!\p{L})/iu;
  return sentences(transcript)
    .filter((sentence) =>
      /(?<!\p{L})(?:por arriba|parte de arriba|por encima)(?!\p{L})/iu.test(sentence)
      && /(?<!\p{L})(?:caries|lesi[oó]n|cavidad)(?!\p{L})/iu.test(sentence)
      && !explicitSurface.test(sentence),
    )
    .map((sentence) => "¿Qué superficie clínica quiso indicar con «por arriba»? «" + clip(sentence, 180) + "»");
}

function completeDischargeCondition(body: string, localBody: string): string {
  const localOthers = noteSectionLines(localBody, "Otros dichos");
  const explicitGoodEgress = localOthers.some((line) => {
    const normalized = normalizeEvidence(line);
    return /^(?:paciente )?(?:se va|se retira|egresa)(?: bien| en buenas condiciones(?: generales)?)$/.test(normalized);
  });
  if (!explicitGoodEgress) return body;
  const normalizedBody = body.replace(/\b(?:el )?paciente se va bien\b/giu, "Finaliza la atención en buenas condiciones");
  const alreadyRecorded = /\b(?:finaliza|concluye)\b.{0,60}\b(?:bien|buenas condiciones)\b|\b(?:egresa|se retira|se va)\b.{0,60}\b(?:bien|buenas condiciones)\b/iu.test(normalizedBody);
  if (alreadyRecorded) return normalizedBody.trim();
  const section = "Condición al egreso\nFinaliza la atención en buenas condiciones.";
  return normalizedBody.trim() ? normalizedBody.trim() + "\n\n" + section : section;
}

/** «Endodoncia en la pieza 3.6» y «Endodoncia en la 3.6 por 180»: misma prestación (mismo primer término y misma pieza, si ambas la nombran). */
function sameTreatment(a: string, b: string): boolean {
  const key = (text: string) => normalizeEvidence(text).split(" ").find((word) => word.length > 3);
  if (!key(a) || key(a) !== key(b)) return false;
  const teeth = (text: string) => new Set(text.match(/\b[1-8]\.[1-8]\b/g) ?? []);
  const ta = teeth(a), tb = teeth(b);
  if (!ta.size || !tb.size) return false;
  return [...ta].some((tooth) => tb.has(tooth));
}

export function mergeProposals(ai: AiExtraction, local: DictationProposal, transcript: string): DictationProposal {
  const odontogram: OdontogramChange[] = [];
  const clarifications = [...ai.clarifications];
  const conflicts = new Set<string>();
  const implanted = implantedToday([...ai.odontogram, ...local.odontogram]);
  const aiOdontogram = withoutExtractionBeforeImplant(ai.odontogram, implanted);
  const localOdontogram = withoutExtractionBeforeImplant(local.odontogram, implanted);
  for (const candidate of aiOdontogram) {
    const same = odontogram.find((item) => sameFinding(item, candidate));
    if (same) {
      if (same.origin && candidate.origin) same.origin = originUnion(same.origin, candidate.origin);
      else same.origin = same.origin ?? candidate.origin;
      if (!same.material && candidate.material) same.material = candidate.material;
      if (!same.shade && candidate.shade) same.shade = candidate.shade;
      continue;
    }
    const rivals = odontogram.filter((item) => collides(item, candidate));
    if (rivals.length) {
      for (const item of rivals) item.conflict = true;
      odontogram.push({ ...candidate, conflict: true });
      const key = candidate.kind === "surface"
        ? `surface:${candidate.tooth}:${candidate.surface}`
        : `${candidate.kind}:${candidate.tooth}`;
      if (!conflicts.has(key)) {
        conflicts.add(key);
        const location = candidate.kind === "surface" && candidate.surface
          ? `la superficie ${candidate.surface}`
          : candidate.kind === "crown" ? "la corona" : "el estado general";
        clarifications.push(`La IA entregó propuestas incompatibles para ${location} de FDI ${formatFdi(candidate.tooth)}. Elige una antes de guardar.`);
      }
      continue;
    }
    odontogram.push({ ...candidate });
  }
  for (const rule of localOdontogram) {
    const same = odontogram.find((item) => item.origin !== "reglas" && sameFinding(item, rule));
    if (same) {
      same.origin = "ia+reglas";
      // Un conducto pendiente deja la terminada sin marcar aunque la IA también la proponga.
      if (rule.advisory === ENDO_CANALS_PENDING) same.advisory = rule.advisory;
      if (!same.material && rule.material) same.material = rule.material;
      if (!same.shade && rule.shade) same.shade = rule.shade;
      if (!same.treatedCaries && rule.treatedCaries) same.treatedCaries = rule.treatedCaries;
      continue;
    }
    const rival = odontogram.filter((item) => item.origin !== "reglas" && collides(item, rule));
    if (rival.length) {
      for (const item of rival) item.conflict = true;
      odontogram.push({ ...rule, origin: "reglas", conflict: true });
      clarifications.push(`FDI ${formatFdi(rule.tooth)}: la IA y las reglas no coinciden. Elige una de las dos propuestas.`);
      continue;
    }
    odontogram.push({ ...rule, origin: "reglas" });
  }
  // La IA decide y las reglas verifican: una pieza que solo detectaron las reglas (la IA, que sí leyó el dictado, no la nombró)
  // es sospechosa de falso positivo de patrón (p. ej. un color «A3.5» leído como pieza). No se acepta sola: parte sin aceptar.
  const aiTeeth = new Set([...ai.odontogram, ...ai.incomplete].map((item) => item.tooth));
  if (aiTeeth.size) {
    for (const item of odontogram) {
      const explicitExtraction = item.kind === "status" && item.status === "Ausente" && EXTRACTION_DONE.test(item.sourceText ?? "");
      if (item.origin === "reglas" && !item.conflict && !item.advisory && !aiTeeth.has(item.tooth) && !explicitExtraction) {
        item.advisory = `Solo las reglas detectaron esto en FDI ${formatFdi(item.tooth)}; la IA no lo vio. Revisa que sea la pieza correcta antes de aceptarlo.`;
      }
    }
  }
  // La IA y las reglas tampoco dejan una pieza con las dos etapas: se elige.
  oneEndoStageAfterMerge(odontogram, clarifications);
  // Caries dictada y luego restaurada en la misma superficie: queda la restauración y la caries sigue como diagnóstico.
  const folded = new Set<number>();
  for (const restored of odontogram) {
    if (restored.kind !== "surface" || restored.finding?.condition !== "restored") continue;
    const caries = odontogram.find((item) => item !== restored && item.kind === "surface" && item.tooth === restored.tooth && item.surface === restored.surface && item.finding?.condition === "caries");
    if (!caries?.finding) continue;
    restored.treatedCaries = caries.finding;
    restored.origin = originUnion(restored.origin ?? "reglas", caries.origin ?? "reglas");
    odontogram.splice(odontogram.indexOf(caries), 1);
    folded.add(restored.tooth);
  }
  for (const tooth of folded) {
    for (const item of odontogram) if (item.tooth === tooth && !odontogram.some((other) => other !== item && collides(other, item))) item.conflict = undefined;
    if (!odontogram.some((item) => item.tooth === tooth && item.conflict)) {
      const note = `FDI ${formatFdi(tooth)}: la IA y las reglas no coinciden. Elige una de las dos propuestas.`;
      for (let index = clarifications.length - 1; index >= 0; index--) if (clarifications[index] === note) clarifications.splice(index, 1);
    }
  }
  // Una caries completa no debe quedar además como incompleta.
  const incomplete: OdontogramChange[] = [];
  for (const item of [...ai.incomplete, ...(local.incomplete ?? [])]) {
    if (odontogram.some((done) => done.tooth === item.tooth && done.surface === item.surface && done.kind === "surface")) continue;
    // Obturación sin cara de las reglas cuando la propuesta ya trae una cara obturada de esa pieza: ya está completa.
    if (!item.surface && item.finding?.condition === "restored" && odontogram.some((done) => done.kind === "surface" && done.tooth === item.tooth && done.finding?.condition === "restored")) continue;
    if (incomplete.some((done) => done.tooth === item.tooth && done.surface === item.surface)) continue;
    incomplete.push(item);
  }
  const budget = [...ai.budget];
  const skipNotes = new Set<string>();
  const aiQuotes = ai.clarifications.map((note) => note.match(/«([^»]+)»/)?.[1]).filter((quote): quote is string => Boolean(quote)).map((quote) => normalizeEvidence(quote.replace(/…$/, "")));
  for (const rule of local.budget) {
    const ruleText = normalizeEvidence(rule.sourceText);
    const overlaps = (item: BudgetChange) => {
      const text = normalizeEvidence(item.evidence ?? item.sourceText);
      return Boolean(text) && (ruleText.includes(text) || text.includes(ruleText));
    };
    const ruleLabelText = normalizeEvidence(rule.label);
    const same = budget.find((item) => {
      if (rule.amount === 0) return overlaps(item) || (item.amount === 0 && ruleText.includes(ruleLabelText.split(" ")[0] ?? ""));
      if (item.amount !== rule.amount) return false;
      const itemLabelText = normalizeEvidence(item.label);
      return overlaps(item) || itemLabelText === ruleLabelText || itemLabelText.includes(ruleLabelText) || ruleLabelText.includes(itemLabelText) || sameTreatment(item.label, rule.label);
    });
    // La IA dejó en 0 un monto dicho en palabras que las reglas sí leyeron: se completa en vez de duplicar.
    const zero = rule.amount > 0 ? budget.find((item) => item.amount === 0 && overlaps(item)) : undefined;
    if (!same && zero) {
      zero.amount = rule.amount;
      zero.origin = "ia+reglas";
      continue;
    }
    if (same) {
      same.origin = "ia+reglas";
      // La IA leyó el monto que las reglas no pudieron leer: no se pide de nuevo.
      if (rule.amount === 0 && same.amount > 0) skipNotes.add(`Falta el monto en pesos de «${rule.label}». Complétalo antes de guardar.`);
      continue;
    }
    budget.push({ ...rule, origin: "reglas" });
  }
  const ficha = [...ai.ficha];
  for (const rule of local.ficha ?? []) {
    const same = ficha.find((item) => item.field === rule.field && (normalizeEvidence(rule.evidence).includes(normalizeEvidence(item.evidence)) || normalizeEvidence(item.evidence).includes(normalizeEvidence(rule.evidence))));
    if (same) { same.origin = "ia+reglas"; continue; }
    ficha.push({ ...rule, origin: "reglas" });
  }
  // Una cara que la IA no pudo citar pero que las reglas sí resolvieron no queda como duda.
  for (let index = clarifications.length - 1; index >= 0; index -= 1) {
    const fdi = clarifications[index].match(/^(?:Falta la cara del hallazgo en|Hallazgo de superficie no reconocido en|FDI) (\d\.\d)/)?.[1];
    if (fdi && /cara|no reconocido/.test(clarifications[index]) && odontogram.some((item) => item.kind === "surface" && formatFdi(item.tooth) === fdi)) clarifications.splice(index, 1);
  }
  for (const note of local.clarifications) {
    // Lo que las reglas no resolvieron pero la IA sí (con cita validada) no se repite como duda.
    const quoted = note.match(/«([^»]+)»/)?.[1];
    if (skipNotes.has(note)) continue;
    const faceless = note.match(/^Cara no dictada: la obturación de FDI (\d\.\d)/)?.[1];
    if (faceless && odontogram.some((item) => item.kind === "surface" && formatFdi(item.tooth) === faceless && item.finding?.condition === "restored")) continue;
    if (quoted && /caries/i.test(note) && aiQuotes.includes(normalizeEvidence(quoted.replace(/…$/, "")))) continue;
    if (quoted && /ICDAS|profundidad de la caries|superficie|mezcla/i.test(note) && odontogram.some((item) => item.origin !== "reglas" && normalizeEvidence(item.evidence ?? "").includes(normalizeEvidence(quoted.replace(/…$/, ""))))) continue;
    clarifications.push(note);
  }
  const ids = new Map<string, number>();
  const renumber = <T extends { id: string }>(items: T[], prefix: string) => items.map((item) => {
    const next = (ids.get(prefix) ?? 0) + 1;
    ids.set(prefix, next);
    return { ...item, id: `${prefix}-${next}` };
  });
  const sure = odontogram.filter((item) => !item.conflict);
  const exam = examLines(sure);
  const noteBody = completeProcedureSection(ai.noteBody, ai.procedures, local.evolution?.body ?? "", clarifications);
  const body = [
    noteBody,
    exam.length ? `\n${EXAM_REGISTRY_HEADER}\n${exam.join("\n")}` : "",
  ].join("\n").trim();
  const completedBody = completeDischargeCondition(body, local.evolution?.body ?? "");
  const routed = finishRouting({
    evolution: completedBody ? { title: "Evolución dictada", body: completedBody } : local.evolution,
    odontogram: renumber(odontogram, "odo"),
    budget,
    perio: [...(ai.perio ?? []), ...local.perio.map((item) => ({ ...item, origin: item.origin ?? ("reglas" as const) }))],
    clarifications: [...new Set(clarifications)],
    incomplete: renumber(incomplete, "inc"),
    ficha: renumber(ficha, "fic"),
    procedures: ai.procedures,
    transcript: transcript.trim(),
    perioPending: [...(ai.perioPending ?? []), ...(local.perioPending ?? [])],
    mobility: local.mobility ?? [],
    ...(local.perioClassification ? { perioClassification: local.perioClassification } : {}),
    ...(local.recession?.length ? { recession: local.recession } : {}),
    payments: [...(ai.payments ?? []), ...(local.payments ?? [])],
    appointments: [...(ai.appointments ?? []), ...(local.appointments ?? [])],
    ...(local.priorEndo?.length ? { priorEndo: local.priorEndo } : {}),
  });
  const finalBudget = renumber(routed.budget, "pre");
  const finalPayments = renumber(routed.payments ?? [], "pag").map((item) => {
    const budget = paymentBudgetMatch(item, finalBudget);
    return budget ? { ...item, budgetRef: budget.id } : { ...item, budgetRef: undefined };
  });
  // Propuestas de la IA que no pasaron la verificación y no se aplicaron: si las reglas ya registraron esa pieza, el aviso solo ensucia.
  const handledTeeth = new Set<string>([
    ...routed.odontogram.map((item) => formatFdi(item.tooth)),
    ...routed.perio.map((item) => formatFdi(item.tooth)),
    ...(routed.mobility ?? []).map((item) => formatFdi(item.tooth)),
  ]);
  const aiDiscard = /^(?:La cita de FDI ([\d.]+) no |La IA propuso «[^»]+» en pieza ([\d.]+) sin una cita|FDI ([\d.]+): la IA indic[oó] (?:el sitio|\d+ mm))/;
  const tidyNotices = routed.clarifications.filter((note) => {
    const match = note.match(aiDiscard);
    if (match?.[1] || match?.[2]) return false; // propuesta de la IA sin cita: nada se aplicó, el aviso solo ensucia
    const tooth = match?.[3];
    return !(tooth && handledTeeth.has(tooth));
  });
  return withCatalogCodes({
    ...routed,
    clarifications: tidyNotices,
    budget: finalBudget,
    perio: renumber(routed.perio, "per"),
    perioPending: renumber(routed.perioPending ?? [], "pen"),
    payments: finalPayments,
    appointments: renumber(routed.appointments ?? [], "cit"),
    mobility: renumber(routed.mobility ?? [], "mov"),
  });
}

export function sanitizeChart(value: unknown): StructureInput["chart"] {
  if (!Array.isArray(value)) return [];
  const chart: StructureInput["chart"] = [];
  for (const item of value.slice(0, 80)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const tooth = Number(record.tooth);
    const status = typeof record.status === "string" ? record.status : "";
    // La ficha puede tener estados que la dictación no propone («Exfoliado»): se leen igual para avisar.
    if (!isValidFdi(tooth) || !ALL_TOOTH_STATUSES.includes(status)) continue;
    const foundation = record.foundation === "implant" || record.foundation === "tooth" ? record.foundation : undefined;
    const extras = Array.isArray(record.extras) ? record.extras.filter((x): x is string => typeof x === "string" && ALL_TOOTH_STATUSES.includes(x)).slice(0, 8) : [];
    chart.push({ tooth, status, ...(foundation ? { foundation } : {}), ...(extras.length ? { extras } : {}) });
  }
  return chart;
}

export type DictationLog = (event: string, detail: Record<string, string | number>) => void;

const defaultDictationLog: DictationLog = (event, detail) => {
  console.error(event, detail);
};

/** Resultado de un modelo con el nombre del que respondió (cadena de respaldo). */
export type ModelAnswer = { usedModel: string; output: unknown; /** Aviso discreto, p. ej. «Corregido con OpenAI (cupo de Workers AI agotado)». */ note?: string };

function isModelAnswer(value: unknown): value is ModelAnswer {
  return Boolean(value) && typeof value === "object" && typeof (value as ModelAnswer).usedModel === "string" && "output" in (value as object);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`sin respuesta en ${Math.round(ms / 1000)} s`)), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (cause) => { clearTimeout(timer); reject(cause); });
  });
}

/** Tema y destino de una pregunta: así IA y reglas no preguntan lo mismo dos veces. */
function clarificationKey(note: string): string {
  const notFdi = note.match(/«pieza (\d{1,2})» no es una pieza válida/);
  if (notFdi) return `pieza-no-fdi:${notFdi[1]}`;
  const plain = normalizeEvidence(note.replace(/^IA:\s*/i, ""));
  const tooth = note.match(/FDI (\d\.\d)/)?.[1];
  if (tooth && /profundidad de la caries/i.test(note)) return `profundidad:${tooth}`;
  if (/medio (?:de pago|se pagaron)|forma de pago/i.test(note)) return `pago:${note.match(/\$\s?[\d.]+/)?.[0] ?? plain}`;
  return plain;
}

/** Quita preguntas repetidas y las de profundidad ya respondidas (la caries de esa pieza ya tiene profundidad). */
export function tidyClarifications(notes: string[], odontogram: OdontogramChange[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const note of notes) {
    const tooth = note.match(/^(?:IA:\s*)?FDI (\d)\.(\d)/);
    if (tooth && /profundidad de la caries/i.test(note)) {
      const fdi = Number(`${tooth[1]}${tooth[2]}`);
      const caries = odontogram.filter((item) => item.tooth === fdi && item.finding?.condition === "caries");
      if (caries.length && caries.every((item) => item.finding?.depth)) continue;
    }
    const key = clarificationKey(note);
    if (seen.has(key)) {
      // La versión con «Primera opción» reemplaza a la pregunta simple de la misma pieza.
      if (key.startsWith("pieza-no-fdi:") && /Primera opción/.test(note)) {
        const at = out.findIndex((item) => clarificationKey(item) === key);
        if (at >= 0 && !/Primera opción/.test(out[at])) out[at] = note;
      }
      continue;
    }
    seen.add(key);
    out.push(note);
  }
  return out;
}

/** Contexto de procedimiento que comparten dos menciones de pieza (implante, corona, caries…). */
const PROCEDURE_CONTEXT: Array<[string, RegExp]> = [
  ["implante", /\bimplantes?\b|\bpilar(?:es)?\b/iu],
  ["corona", /\bcoronas?\b/iu],
  ["endodoncia", /\bendodoncia|\bconductos?\b/iu],
  ["obturación", /\bobturaci|\bresina|\bamalgama/iu],
  ["caries", /\bcaries\b/iu],
  ["exodoncia", /\bexodoncia|\bextracci/iu],
];

function contextsIn(slice: string): string[] {
  return PROCEDURE_CONTEXT.filter(([, re]) => re.test(slice)).map(([name]) => name);
}

/**
 * Contexto de una mención: lo que se dice desde la pieza hasta la siguiente pieza. Si ahí no hay procedimiento,
 * lo que se dijo antes en la misma frase, siempre que no haya otra pieza entremedio («implante en pieza 2.6»).
 */
function mentionContext(text: string, mention: { index: number; length: number }, all: Array<{ index: number; length: number }>): string[] {
  const next = all.filter((item) => item.index > mention.index).map((item) => item.index).sort((a, b) => a - b)[0] ?? text.length;
  const after = contextsIn(text.slice(mention.index, next));
  if (after.length) return after;
  const sentenceStart = Math.max(text.lastIndexOf(".", mention.index - 1), text.lastIndexOf("\n", mention.index - 1)) + 1;
  const earlier = all.some((item) => item.index < mention.index && item.index >= sentenceStart);
  return earlier ? [] : contextsIn(text.slice(sentenceStart, mention.index));
}

/** Piezas válidas dictadas en el texto, con su posición (3.6, «pieza 30» chilena = 3.6, «pieza 36» FDI, «dos seis» ya corregido a 2.6). */
function fdiMentionsWithIndex(text: string): Array<{ tooth: number; index: number; length: number }> {
  const out: Array<{ tooth: number; index: number; length: number }> = [];
  for (const match of text.matchAll(/(?<![\d.,])([1-8])[.,]([1-8])(?![\d.,]?\d)(?!\s*(?:mm|mil[ií]metros?|cm|%|[x×]))/gu)) {
    const tooth = Number(`${match[1]}${match[2]}`);
    if (isValidFdi(tooth)) out.push({ tooth, index: match.index ?? 0, length: match[0].length });
  }
  for (const match of text.matchAll(/(?<!\p{L})(?:pieza|diente)(?:\s+(fdi))?:?\s+(\d{1,2})(?![\d.,]\d)(?!\p{L})/giu)) {
    const value = Number(match[2]);
    const tooth = match[1] ? (isValidFdi(value) ? value : null) : bareToothNumber(value);
    if (tooth) out.push({ tooth, index: match.index ?? 0, length: match[0].length });
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * «pieza N» sin sistema que no existe ni en numeración chilena (1–32) ni en FDI (33–48, 51–85): no se asume.
 * Si el dictado nombra otra pieza válida en el mismo contexto (p. ej. «implante 2.6» antes), se sugiere
 * como primera opción, sin marcarla.
 */
/** Actos clínicos que no caben en una pieza ausente (salvo implantes e injertos) ni en un implante. */
const ACT_ON_NATURAL_TOOTH = /(?<!\p{L})(?:conductos?|endodoncia|pulpectom\p{L}*|pulpotom\p{L}*|sellantes?|obturaci\p{L}*|restaura\p{L}*|resina|composite|amalgama|ion[oó]mero|base\s+cavitaria|tapadura|incrustaci\p{L}*|carilla|perno|exodoncia|extracci\p{L}*|caries)(?!\p{L})/iu;
const ACT_ON_ABSENT_TOOTH = /(?<!\p{L})(?:conductos?|endodoncia|pulpectom\p{L}*|pulpotom\p{L}*|sellantes?|obturaci\p{L}*|restaura\p{L}*|resina|composite|amalgama|ion[oó]mero|base\s+cavitaria|tapadura|incrustaci\p{L}*|carilla|perno|exodoncia|extracci\p{L}*|corona|caries)(?!\p{L})/iu;

/** En una pieza sin erupcionar sí cabe una exodoncia quirúrgica; lo demás necesita la pieza en boca. */
const ACT_ON_UNERUPTED_TOOTH = /(?<!\p{L})(?:conductos?|endodoncia|pulpectom\p{L}*|pulpotom\p{L}*|sellantes?|obturaci\p{L}*|restaura\p{L}*|resina|composite|amalgama|ion[oó]mero|base\s+cavitaria|tapadura|incrustaci\p{L}*|carilla|perno|corona|caries)(?!\p{L})/iu;

/**
 * Pregunta cuando lo dictado no cuadra con el estado actual de la ficha: un tratamiento de diente natural sobre un
 * implante, o un acto sobre una pieza que no está en boca. No cambia nada: solo avisa para que se confirme la pieza.
 */
export function chartConsistencyDoubts(text: string, chart: StructureInput["chart"] = []): string[] {
  if (!chart.length) return [];
  const byTooth = new Map(chart.map((item) => [item.tooth, item.status]));
  const out: string[] = [];
  const seen = new Set<string>();
  let lastTeeth: number[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const mentions = toothMentions(sentence).filter((mention) => mention.ok).map((mention) => mention.tooth);
    if (mentions.length) lastTeeth = [...new Set(mentions)];
    if (/(?<!\p{L})(?:ausente|implantes?|pilar|planific\p{L}*|se\s+indica|indicaci[oó]n)(?!\p{L})/iu.test(sentence)) continue;
    const targets = mentions.length ? [...new Set(mentions)] : lastTeeth;
    for (const tooth of targets) {
      const status = byTooth.get(tooth);
      if (!status) continue;
      const label = `FDI ${formatFdi(tooth)}`;
      const absent = ((status === "Ausente" || status === "Exfoliado") && ACT_ON_ABSENT_TOOTH.test(sentence))
        || (status === "Sin erupcionar" && ACT_ON_UNERUPTED_TOOTH.test(sentence));
      const implant = /^Implante/.test(status) && ACT_ON_NATURAL_TOOTH.test(sentence);
      if (!absent && !implant) continue;
      const key = `${tooth}:${absent ? "a" : "i"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(`${label} figura como ${absent ? status.toLowerCase() : "implante"} en la ficha y se dictó un tratamiento en esa pieza: «${clip(sentence)}». ¿Es la pieza correcta?`);
    }
  }
  return out;
}

const CHART_CONTRADICTION_RE = /^FDI [1-8]\.[1-8] figura como (?:ausente|exfoliado|sin erupcionar|implante)/i;

/** Contradicciones críticas entre el dictado y el estado actual del odontograma que requieren confirmación explícita. */
export function clinicalContradictions(
  proposal: Pick<DictationProposal, "clarifications" | "odontogram">,
  teeth?: Array<{ coherence?: string; advisory?: string }>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (text: string | undefined) => {
    const trimmed = text?.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };
  for (const item of proposal.clarifications ?? []) {
    if (CHART_CONTRADICTION_RE.test(item)) add(item);
  }
  for (const item of teeth ?? proposal.odontogram ?? []) {
    if (item.coherence === "incoherente" && item.advisory) add(item.advisory);
  }
  return out;
}

export function numberingDoubts(text: string, chart: StructureInput["chart"] = []): string[] {
  const out: string[] = [];
  const seen = new Set<number>();
  const valid = fdiMentionsWithIndex(text);
  const implantsInChart = [...new Set(chart.filter((item) => /^Implante/.test(item.status)).map((item) => item.tooth))];
  const invalid: Array<{ value: number; index: number; length: number }> = [];
  for (const match of text.matchAll(/(?<!\p{L})(?:pieza|diente):?\s+(\d{1,2})(?![\d.,]\d|\s*(?:mm|mil[ií]metros?))(?!\p{L})/giu)) {
    const before = text.slice(Math.max(0, (match.index ?? 0) - 12), match.index ?? 0);
    if (/(?:fdi|iso|chilena|nacional|universal)\s*$/i.test(before)) continue;
    const value = Number(match[1]);
    if (bareToothNumber(value)) continue;
    invalid.push({ value, index: match.index ?? 0, length: match[0].length });
  }
  const all = [...valid, ...invalid];
  for (const mention of invalid) {
    if (seen.has(mention.value)) continue;
    seen.add(mention.value);
    const context = mentionContext(text, mention, all);
    let candidate: { tooth: number; shared: string } | undefined;
    for (const item of [...valid].sort((x, y) => Math.abs(x.index - mention.index) - Math.abs(y.index - mention.index))) {
      const shared = mentionContext(text, item, all).find((name) => context.includes(name));
      if (shared) { candidate = { tooth: item.tooth, shared }; break; }
    }
    // Sin otra pieza en el dictado: si se habla de un implante y el odontograma tiene uno solo, se sugiere ese.
    const fromChart = !candidate && context.includes("implante") && implantsInChart.length === 1 ? implantsInChart[0] : null;
    const suggestion = candidate
      ? `FDI ${formatFdi(candidate.tooth)} (${candidate.shared} dicho en este mismo dictado)`
      : fromChart ? `FDI ${formatFdi(fromChart)} (único implante en el odontograma)` : undefined;
    out.push(invalidToothQuestion(String(mention.value), suggestion));
  }
  return out;
}

/** Pieza principal de la evolución para el título: la primera del odontograma o la primera dictada. */
function mainToothLabel(text: string, odontogram: OdontogramChange[]): string | null {
  const first = odontogram[0];
  // Varias piezas en la misma atención: el título las nombra todas («FDI 2.6, 3.6, 4.6»), no solo la primera.
  const teeth = [...new Set(odontogram.filter((item) => !item.advisory).map((item) => item.tooth))];
  if (teeth.length > 1) return `FDI ${teeth.slice(0, 6).map(formatFdi).join(", ")}${teeth.length > 6 ? "…" : ""}`;
  if (first) return first.numberingLabel || `FDI ${formatFdi(first.tooth)}`;
  const mention = toothMentions(text).find((item): item is Extract<Mention, { ok: true }> => item.ok);
  return mention ? mention.numberingLabel : null;
}

const PLANNED_BEFORE = /(?:se\s+decide|decid\p{L}*|para\s+luego|luego\s+(?:se\s+)?(?:tallar|realizar|instalar|hacer)|se\s+planifica|planific\p{L}*|se\s+indica|indic\p{L}*\s+(?:de\s+)?|presupuest\p{L}*|se\s+eval[uú]a|evaluaci[oó]n\s+(?:de|para)|derivad[oa]s?|deriv[oa]|necesidad\s+de|a\s+futuro|pr[oó]xim[oa]|para(?:\s+(?:las?|los?|un|una))?|requiere|necesita)\s*(?:[\p{L}\s,]{0,40}?)$/iu;
const STATUS_WORDS: Record<string, RegExp> = {
  Implante: /implantes?/giu,
  "Implante con pilar": /implantes?|pilar(?:es)?/giu,
  Corona: /coronas?/giu,
};
const INCLUDED = /(?<!\p{L})(?:incluid[oa]s?|semi\s*-?\s*erupcionad[oa]s?|semierupcion\p{L}*|retenid[oa]s?|impactad[oa]s?|desinclusi[oó]n|fenestraci[oó]n)(?!\p{L})/iu;

const LIST_FINDING = /(?<!\p{L})(?:caries|fractur\p{L}*|obtur\p{L}*|restaur\p{L}*|resinas?|ausentes?|coronas?|implantes?|lesi[oó]n|absceso|movilidad|sellantes?|endodon\p{L}*|exodoncia|extracci[oó]n|amalgamas?)(?!\p{L})/iu;

/** Piezas que el texto describe como incluidas, semierupcionadas o a desincluir: no están «ausentes». */
export function includedTeeth(text: string): Set<number> {
  const out = new Set<number>();
  for (const sentence of sentences(text)) {
    // «las piezas 1.7, 3.8 y 4.8 incluidas»: las piezas enumeradas antes de la coma comparten el «incluidas» final.
    let listed: number[] = [];
    // La enumeración solo se arrastra si la abrió una frase sin hallazgo propio («Se observa caries en 1.6, 1.7…» no).
    let listing = true;
    for (const clause of sentence.split(/\s*(?:[,;]|\s-\s)\s*/)) {
      const teeth = toothMentions(clause).flatMap((mention) => (mention.ok ? [mention.tooth] : []));
      const onlyTeeth = teeth.length > 0 && !clause.replace(/\d+(?:[.,]\d)?/g, " ").replace(/(?<!\p{L})(?:y|e|las?|los?|el|piezas?|dientes?|fdi|n[uú]mero)(?!\p{L})/giu, " ").trim();
      // «Extracción de la 3.8 incluida»: se sacó hoy; sí queda ausente.
      if (!INCLUDED.test(clause) || /(?<!\p{L})(?:extracci[oó]n|exodoncia|extra[ií]d[oa]s?|se\s+extra(?:e|jo|en))(?!\p{L})/iu.test(sentence) && !/(?<!\p{L})(?:para|derivad[oa]|indica)\s+(?:\p{L}+\s+){0,2}(?:la\s+)?(?:extracci|exodoncia|desinclusi)/iu.test(sentence)) {
        if (!onlyTeeth) {
          listing = !LIST_FINDING.test(clause);
          // «Se observan las piezas 1.7, …»: la frase sin hallazgo que termina nombrando piezas abre la lista con ellas.
          listed = listing && teeth.length && /(?:piezas?|dientes?)\s+[\d.\s,ye]+$/iu.test(clause) ? teeth : [];
          continue;
        }
        // «…, y las piezas 1.7»: una enumeración nueva que abre con «las piezas» empieza su propia lista.
        if (/^\s*(?:y\s+|e\s+)?(?:las?\s+|los?\s+)?(?:piezas?|dientes?)(?!\p{L})/iu.test(clause)) { listing = true; listed = []; }
        listed = listing ? [...listed, ...teeth] : [];
        continue;
      }
      // Solo un «incluidas» en plural alcanza a las piezas enumeradas antes («1.7, 3.8 incluida»: solo la 3.8).
      const plural = /(?<!\p{L})(?:incluid|erupcionad|retenid|impactad)[oa]s(?!\p{L})/iu.test(clause);
      for (const tooth of [...(plural ? listed : []), ...teeth]) out.add(tooth);
      listed = [];
    }
  }
  return out;
}

/** ¿Cada vez que se nombra el estado (implante, corona) es como plan («se decide … implante», «para luego … coronas»)? */
function statusOnlyPlanned(status: string, text: string): boolean {
  const words = STATUS_WORDS[status];
  if (!words) return false;
  const plain = text.replace(/\s+/g, " ");
  const hits = [...plain.matchAll(new RegExp(words.source, "giu"))];
  if (!hits.length) return false;
  return hits.every((hit) => {
    const start = Math.max(0, (hit.index ?? 0) - 70);
    const before = plain.slice(start, hit.index ?? 0).split(/[.;/]|\s-\s/).pop() ?? "";
    // «Retiro de coronas antiguas», «se retira la corona»: lo que se saca hoy no queda como corona.
    return PLANNED_BEFORE.test(before) || /(?:retiro\s+de(?:\s+(?:la|las|los|el))?|se\s+retiran?(?:\s+(?:la|las|los|el))?|retir[oa]\s+(?:la|las|los|el)?|sin)\s*$/iu.test(before);
  });
}

/**
 * Tramos por grupo de piezas: «Pzas 3.7-3.6 Corona Cerec … / Pzas 4.7-4.5-3.5 Rc …» son dos grupos, cada uno con su texto.
 * Devuelve, para cada pieza (FDI con punto), el texto de su grupo. Sin dos grupos o más, vacío (no hay nada que separar).
 */
export function toothGroupSpans(text: string): Map<number, string> {
  const marks = [...text.matchAll(/(?<![\p{L}\d.,])([1-8])\.([1-8])(?![\d.,]\d)/gu)].map((m) => ({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, tooth: Number(m[1]) * 10 + Number(m[2]) }));
  const groups: Array<{ teeth: number[]; start: number; end: number }> = [];
  for (const mark of marks) {
    const last = groups[groups.length - 1];
    const gap = last ? text.slice(last.end, mark.at) : "";
    if (last && /^\s*(?:-|,|y|e|a)?\s*$/iu.test(gap)) { last.teeth.push(mark.tooth); last.end = mark.end; }
    else groups.push({ teeth: [mark.tooth], start: mark.at, end: mark.end });
  }
  const spans = new Map<number, string>();
  // Solo el estilo de ficha «Pieza(s) X.X <acto>», donde el acto va DESPUÉS de la pieza; en el habla («se cementa corona en
  // el 3.6») el acto va antes y este corte no sirve.
  const headed = groups.filter((group) => /(?:^|[\n.;:/]\s*)(?:piezas?|pzas?)\.?\s*:?\s*$/iu.test(text.slice(Math.max(0, group.start - 40), group.start)));
  if (groups.length < 2 || headed.length < 2 || headed.length !== groups.length) return spans;
  groups.forEach((group, index) => {
    const next = groups[index + 1];
    const span = text.slice(group.start, next ? next.start : text.length);
    for (const tooth of group.teeth) spans.set(tooth, `${spans.get(tooth) ?? ""} ${span}`);
  });
  return spans;
}

// Lo dicho como no realizado, rechazado, suspendido o pendiente no cambia el odontograma. Los hallazgos observados
// (caries, fracturas, lesiones) no pasan por aquí: «caries con obturación pendiente» sigue siendo caries.
const EXTRACTION_WORDS = "(?:exodoncia|extracci[oó]n|extraer|extraerl[ao]|extra[ií]d[oa]s?|se\\s+extrae|se\\s+extrajo)";
const STATUS_ACTS: Record<string, string> = {
  Ausente: `(?:${EXTRACTION_WORDS}|ausentes?|ausencia)`,
  "Indicación de exodoncia": EXTRACTION_WORDS,
  Corona: "(?:coronas?|pr[oó]tesis\\s+fija|cement(?:a|ar|[oó]|ad[oa]|aci[oó]n))",
  Implante: "(?:implantes?)",
  "Implante con pilar": "(?:implantes?|pilar(?:es)?)",
  "Endodoncia terminada": "(?:endodoncia|conductos?|trepanaci[oó]n|pulpectom[ií]a|pulpotom[ií]a)",
  "Endodoncia en proceso": "(?:endodoncia|conductos?|trepanaci[oó]n|pulpectom[ií]a|pulpotom[ií]a)",
};
const SURFACE_ACTS: Record<string, string> = {
  restored: "(?:obtura\\p{L}*|restaura\\p{L}*|resina|amalgama|composite|ion[oó]mero|incrustaci[oó]n)",
  sealant: "(?:sellantes?|sellado|sellar)",
};

/** Verbos que por sí solos son el acto: «no se cementa», «no se extrae», «no se obtura». */
const OWN_VERBS: Record<string, string> = {
  [STATUS_ACTS.Ausente]: "(?:extrae|extrajo)",
  [STATUS_ACTS.Corona]: "(?:cementa|cement[oó])",
  [SURFACE_ACTS.restored]: "(?:obtura|obtur[oó]|restaura|restaur[oó])",
  [SURFACE_ACTS.sealant]: "(?:sella|sell[oó])",
};

/** Palabras entre la negación y el acto: sin cruzar puntuación ni «antes de», «después de», «tras»… (hablan de otra cosa). */
const ACT_GAP = "(?:(?!(?<!\\p{L})(?:antes|despu[eé]s|previ[oa]|post|tras|durante)(?!\\p{L}))(?:[1-8]\\.[1-8]|[^,;.])){0,45}?";
const PERFORMED_ACT = /(?<!\p{L})(?<!(?<!\p{L})no\s)(?:se\s+(?:realiza|realiz[oó]|hace|hizo|efect[uú]a|efectu[oó]|obtura|obtur[oó]|restaura|restaur[oó]|extrae|extrajo|instala|instal[oó]|coloca|coloc[oó]|cementa|cement[oó]|atornilla|atornill[oó]|completa|complet[oó]|termina|termin[oó]|sella|sell[oó])|(?:realizad|cementad|instalad|efectuad)[oa]s?)(?!\p{L})/iu;
/** Remate suelto que niega lo dicho justo antes: «Exodoncia de la 3.5, se suspende por hipertensión». */
const TAIL_DENIAL = /^(?:(?:por\s+lo\s+que|y|pero)\s+)?(?:finalmente\s+)?(?:se\s+(?:suspend|difier|difir|posterg|pospon|pospus|aplaz|cancel|reagend)\p{L}*|queda\s+pendiente|(?:el\s+|la\s+)?paciente\s+(?:rechaza|no\s+acepta|reagenda)\p{L}*|no\s+se\s+(?:realiza|realiz[oó]|hace|hizo|efect[uú]a|efectu[oó])|no\s+fue\s+posible)(?:\s+(?:por|hasta|para|debido)(?!\p{L})[^,;]*|\s+(?:realizarl[ao]|hoy))?\s*\.?$/iu;

function denialPatterns(status: string, act: string): { hard: RegExp[]; soft: RegExp[] } {
  const word = `(?<!\\p{L})${act}(?!\\p{L})`;
  const make = (source: string) => new RegExp(source, "iu");
  if (status === "Indicación de exodoncia") {
    // Rechazar o diferir no borra la indicación; solo negarla o descartarla.
    return { soft: [], hard: [
      make(`(?<!\\p{L})(?:no\\s+(?:se\\s+)?(?:indica|requiere|necesita)|no\\s+(?:est[aá]\\s+)?indicada|sin\\s+indicaci[oó]n|no\\s+(?:presenta|tiene)\\s+indicaci[oó]n|se\\s+descarta|descartad[oa])${ACT_GAP}${word}`),
      make(`${word}${ACT_GAP}(?<!\\p{L})(?:no\\s+(?:est[aá]\\s+)?indicada|no\\s+se\\s+indica|descartada)(?!\\p{L})`),
    ] };
  }
  const soft = "(?:se\\s+(?:suspend|difier|difir|posterg|pospon|pospus|aplaz|cancel|descart|reagend)\\p{L}*|(?:suspendid|diferid|postergad|pospuest|aplazad|cancelad|descartad)[oa]s?|reagend\\p{L}*|pendientes?(?!\\s+(?:de\\s+)?(?:el\\s+|la\\s+)?(?:pulido|control|ajuste|radiograf|sutura|retiro|alta))|rechaz\\p{L}*|no\\s+(?:acepta|desea|quiere|autoriza|consiente)\\p{L}*|se\\s+niega)(?!\\p{L})";
  return {
    hard: [
      make(`(?<!\\p{L})(?:no\\s+(?:se\\s+|le\\s+|se\\s+le\\s+|se\\s+ha\\s+)?(?:(?:pudo|puede|podr[aá]|logr[oó]|alcanz[oó]\\s+a|va\\s+a)\\s+)?(?:realiz|efect[uú]|hac|hiz|practic|extra|cement|instal|coloc|insert|obtur|restaur|indic|complet|termin|proced|sell)\\p{L}*|no\\s+fue\\s+posible|sin\\s+(?:poder\\s+)?(?:realizar|efectuar|cementar|instalar|colocar|obturar|restaurar|extraer|indicaci[oó]n))${ACT_GAP}${word}`),
      make(`(?<!\\p{L})no\\s+(?:se\\s+)?(?:presenta|observa|hay|aprecia|requiere|necesita|tiene)\\s+(?:de\\s+)?(?:(?:una?|la|el)\\s+)?${word}`),
      ...(OWN_VERBS[act] ? [make(`(?<!\\p{L})no\\s+(?:se\\s+)?${OWN_VERBS[act]}(?!\\p{L})`)] : []),
      make(`${word}${ACT_GAP}(?<!\\p{L})(?:no\\s+se\\s+(?:pudo\\s+)?(?:realiz|efect[uú]|hac|hiz|complet|cement|instal|coloc)\\p{L}*|no\\s+(?:est[aá]\\s+)?indicada|no\\s+fue\\s+posible)(?=\\s*(?:$|[.;,]|(?:por|hasta|para|debido|hoy)(?!\\p{L})))`),
    ],
    soft: [make(`${word}${ACT_GAP}(?<!\\p{L})${soft}`), make(`(?<!\\p{L})${soft}${ACT_GAP}${word}`)],
  };
}

/** ¿Todo lo que el texto dice sobre este acto en esta pieza es que no se hizo (negado, rechazado, suspendido o pendiente)? */
function actNotDone(item: OdontogramChange, text: string): boolean {
  const status = item.kind === "surface" ? "" : item.kind === "crown" ? "Corona" : item.status ?? "";
  const act = item.kind === "surface" ? SURFACE_ACTS[item.finding?.condition ?? ""] : STATUS_ACTS[status];
  if (!act) return false;
  const has = new RegExp(`(?<!\\p{L})${act}(?!\\p{L})`, "iu");
  const { hard, soft } = denialPatterns(status, act);
  const evidence = normalizeEvidence(item.evidence || item.sourceText || "");
  const clauses: Array<{ text: string; relevant: boolean; denied: boolean; affirmed: boolean }> = [];
  // Frases por puntuación: el corte por muletillas de `sentences` separa «no» de «se realizó».
  for (const sentence of spokenPunctuation(text).split(/\n+|(?<=[.!?;])\s+/).filter((part) => part.trim())) {
    const normalized = normalizeEvidence(sentence);
    const named = toothMentions(sentence).some((m) => m.ok && m.tooth === item.tooth);
    const inPool = named || Boolean(evidence && (normalized.includes(evidence) || evidence.includes(normalized)));
    for (const part of sentence.split(/\s*(?:[,;]|\s-\s)\s*|\s+(?=(?:pero|aunque|sino)\s)|\s+y\s+(?=(?:se|no)\s)|(?<!(?<!\p{L})no)\s+(?=se\s+(?:realiza|realiz[oó]|extrae|extrajo|instala|instal[oó]|cementa|cement[oó]|obtura|obtur[oó])\s)/iu)) {
      const clause = part.trim();
      if (!clause) continue;
      const previous = clauses[clauses.length - 1];
      if (status !== "Indicación de exodoncia" && previous && TAIL_DENIAL.test(clause) && !has.test(clause) && !PERFORMED_ACT.test(previous.text)) {
        if (previous.relevant && previous.affirmed) { previous.affirmed = false; previous.denied = true; }
        continue;
      }
      const teeth = toothMentions(clause).flatMap((m) => (m.ok ? [m.tooth] : []));
      const mine = teeth.includes(item.tooth);
      const relevant = inPool && (mine || (!teeth.length && has.test(clause)));
      const denied = relevant && (hard.some((p) => p.test(clause))
        || (!PERFORMED_ACT.test(clause) && (soft.some((p) => p.test(clause)) || (mine && !has.test(clause) && status !== "Indicación de exodoncia" && /(?<!\p{L})(?:pendiente|diferid[oa]|suspendid[oa])(?!\p{L})/iu.test(clause)))));
      clauses.push({ text: clause, relevant, denied, affirmed: relevant && !denied && has.test(clause) });
    }
  }
  return clauses.some((c) => c.denied) && !clauses.some((c) => c.affirmed);
}

export function guardPlannedStatuses(odontogram: OdontogramChange[], text: string): { odontogram: OdontogramChange[]; removed: string[] } {
  const included = includedTeeth(text);
  const spans = toothGroupSpans(text);
  const removed: string[] = [];
  const kept = odontogram.filter((item) => {
    if (actNotDone(item, text)) {
      const what = item.kind === "surface" ? (item.finding?.condition === "sealant" ? "sellante" : "obturación") : item.kind === "crown" ? "Corona" : item.status;
      removed.push(`FDI ${formatFdi(item.tooth)}: «${what}» se dijo como no realizado, rechazado o pendiente; no se propone.`);
      return false;
    }
    if ((item.kind !== "status" && item.kind !== "crown") || !item.status) return true;
    if (item.status === "Ausente" && included.has(item.tooth)) {
      removed.push(`FDI ${formatFdi(item.tooth)}: está incluida o por desincluir; no se marca «Ausente».`);
      return false;
    }
    // El estado de un grupo de piezas no pasa al grupo siguiente (corona de 3.7-3.6 ≠ resinas de 4.7-4.5-3.5).
    const own = spans.get(item.tooth);
    const word = STATUS_WORDS[item.status];
    // Solo si ese grupo dice su propio acto («Rc …», «endodoncia…»); «la 2.1 también» sigue compartiendo el de antes.
    const ownAct = own !== undefined && /(?<!\p{L})(?:resina|restauraci[oó]n|obturaci[oó]n|endodoncia|conductos?|exodoncia|extracci[oó]n|sellante|carilla|incrustaci[oó]n|onlay|inlay|destartraje|implantes?|coronas?)(?!\p{L})/iu.test(own);
    if (own !== undefined && ownAct && word && !new RegExp(word.source, "iu").test(own) && new RegExp(word.source, "iu").test(text)) {
      removed.push(`FDI ${formatFdi(item.tooth)}: «${item.status}» se dictó para otras piezas; no se copia a esta.`);
      return false;
    }
    if (item.status in STATUS_WORDS && statusOnlyPlanned(item.status, text) && !(item.status === "Corona" && crownPlacedToday(item.evidence || item.sourceText || ""))) {
      removed.push(`FDI ${formatFdi(item.tooth)}: «${item.status}» se dictó como plan, no como hecho; queda fuera del odontograma.`);
      return false;
    }
    return true;
  });
  return { odontogram: kept, removed };
}

/**
 * Aplica el tipo de evolución al odontograma. Un control no vuelve a marcar lo que ya está registrado
 * (control de un implante que ya figura como implante = sin cambio). Si el odontograma no lo muestra,
 * queda propuesto pero sin marcar, con el aviso. Nada se borra de la ficha: solo se deja de proponer.
 */
const SEMI_ERUPTED = /(?<!\p{L})(?:semi\s*-?\s*erupcionad[oa]s?|semierupcion\p{L}*)(?!\p{L})/iu;
const UNERUPTED_NOT_CONFIRMED = /(?<!\p{L})(?:descart\p{L}*|sospech\p{L}*|posible|probable|eventual|se\s+(?:realiz[oó]|hizo|efectu[oó])|realizad[oa]|post\s*-?\s*operatori\p{L}*|postoperatori\p{L}*|control\s+(?:de\s+)?(?:la\s+)?(?:desinclusi|exodoncia|cirug)\p{L}*|hace\s+(?:\d+|un|una|dos|tres)\s+(?:d[ií]as?|semanas?|mes(?:es)?|a[ñn]os?))(?!\p{L})/iu;
const UNERUPTED_OTHER_MEANING = /(?<!\p{L})(?:resto\s+radicular|ra[ií]z|ra[ií]ces|coronas?|pr[oó]tesis|implantes?|puentes?|tornillos?|cemento|temporal(?:es)?|placa|biofilm|sarro|t[aá]rtaro|alimentos?|comida|restos?\s+aliment\p{L}*|pins?|pernos?|postes?|adhesiv\p{L}*|restauraci\p{L}*|resinas?|obturaci\p{L}*|amalgamas?|sellantes?|brackets?|retenedor\p{L}*)(?!\p{L})/iu;
const UNERUPTED_ADVISORY = "Semierupcionada: se propone «Sin erupcionar». Márcalo si aún no sale del todo; si ya erupcionó, déjalo sin marcar.";

/** Piezas permanentes descritas como incluidas, retenidas o impactadas (o a desincluir): se proponen «Sin erupcionar». */
function unerupted(odontogram: OdontogramChange[], chart: StructureInput["chart"], text: string): OdontogramChange[] {
  const current = new Map(chart.map((item) => [item.tooth, item.status] as const));
  const all = sentences(text);
  const out: OdontogramChange[] = [];
  for (const tooth of includedTeeth(text)) {
    if (tooth >= 50 || current.get(tooth) === "Sin erupcionar") continue;
    // Otro estado de la pieza dictado hoy (exodoncia hecha o indicada, implante): ese manda.
    if (odontogram.some((item) => item.tooth === tooth && (item.kind === "status" || item.kind === "crown") && !isLesionStatus(item.status ?? ""))) continue;
    const lines = all.filter((line) => INCLUDED.test(line) && toothMentions(line).some((m) => m.ok && m.tooth === tooth));
    if (!lines.length) continue;
    // Lo negado, descartado, sospechado, relatado por el paciente o ya resuelto («se realizó desinclusión…») no se marca.
    if (lines.some((line) => isPatient(line) || isNegatedFinding(line) || UNERUPTED_NOT_CONFIRMED.test(line))) continue;
    // «placa retenida», «resina retenida por pins», «resto radicular retenido»: «retenido» no habla de la erupción.
    if (lines.some((line) => UNERUPTED_OTHER_MEANING.test(line) && !/(?<!\p{L})(?:incluid|impactad)/iu.test(line))) continue;
    const sentence = lines[0]!;
    const mention = toothMentions(sentence).find((m): m is Extract<Mention, { ok: true }> => m.ok && m.tooth === tooth);
    // «2.7 semierupcionada»: ya asoma en boca; se deja para que el clínico decida.
    const semi = lines.every((line) => SEMI_ERUPTED.test(line) && !/(?<!\p{L})(?:incluid|retenid|impactad)[oa]s?(?!\p{L})|desinclusi/iu.test(line));
    const inChart = current.get(tooth);
    const faces = odontogram.some((item) => item.tooth === tooth && (item.kind === "surface" || isLesionStatus(item.status ?? "")));
    const planOnly = lines.every((line) => isPlan(line) || /(?<!\p{L})deriv\p{L}*(?!\p{L})/iu.test(line));
    const advisory = semi ? UNERUPTED_ADVISORY
      : inChart && inChart !== "Sin hallazgos" ? `El odontograma muestra FDI ${formatFdi(tooth)} como «${inChart}» y se dictó incluida: márcalo «Sin erupcionar» solo si el registro anterior estaba errado.`
      : faces ? `Se dictó FDI ${formatFdi(tooth)} incluida y también una cara o lesión: «Sin erupcionar» borraría eso. Márcalo solo si corresponde.`
      : planOnly ? `FDI ${formatFdi(tooth)} se nombró incluida en el plan o la derivación: márcala «Sin erupcionar» si se confirmó.`
      : null;
    out.push({
      id: `odo-sin-erupcionar-${tooth}`,
      tooth,
      numbering: mention?.numbering ?? "FDI",
      numberingLabel: mention?.numberingLabel ?? `FDI ${formatFdi(tooth)}`,
      sourceText: clip(sentence, 400),
      evidence: clip(sentence, 400),
      origin: "reglas",
      kind: "status",
      status: "Sin erupcionar",
      ...(advisory ? { advisory } : {}),
    });
  }
  return out;
}

export function applyEvolutionPolicy(proposal: DictationProposal, chart: StructureInput["chart"], text: string): DictationProposal {
  const current = new Map(chart.map((item) => [item.tooth, item.status] as const));
  const extrasOf = new Map(chart.map((item) => [item.tooth, item.extras ?? []] as const));
  const isImplant = (status: string | undefined) => status === "Implante" || status === "Implante con pilar";
  const notes: string[] = [];
  const mentioned = [...new Set(toothMentions(text).flatMap((item) => (item.ok ? [item.tooth] : [])))];
  const implantInChart = mentioned.some((tooth) => isImplant(current.get(tooth)));
  const kind = classifyEvolution(text, null, implantInChart);
  // Pilar protésico instalado o conectado hoy (el de cicatrización es transitorio y queda solo en la evolución).
  const pilarToday = kind.type === "implante-rehabilitacion" && kind.detail === "pilar";
  // Evolución mixta (corona en una pieza y pilar en otra): el pilar se toma de la frase que lo dice.
  const pilarSentenceTeeth = [...new Set(sentences(text).flatMap((sentence) => {
    const folded = fold(sentence);
    if (/\b(?:control\w*|seguimiento|revision|chequeo|aflojad\w*|reaprie\w*|reapriet\w*|desatornill\w*)\b/.test(folded) || /\b(?:cicatriz\w*)\b/.test(folded)) return [];
    if (!/\bimplantes?\b[^;!?\n]{0,40}\bcon\s+(?:el\s+)?pilar(?:es)?\b|\bpilar(?:es)?\b[^;!?\n]{0,30}\b(?:conectad\w*|atornillad\w*|instalad\w*|colocad\w*)\b|\bse\s+(?:instalan?|instalo|conectan?|conecto|atornillan?|atornillo)\s+(?:un\s+|el\s+|los\s+|dos\s+|tres\s+)?pilar/.test(folded)) return [];
    return toothMentions(sentence).flatMap((item) => (item.ok ? [item.tooth] : []));
  }))];
  const pilarTeeth = pilarSentenceTeeth.length ? pilarSentenceTeeth : pilarToday
    ? (mentioned.filter((tooth) => isImplant(current.get(tooth))).length ? mentioned.filter((tooth) => isImplant(current.get(tooth))) : mentioned.slice(0, 1))
    : pilarSentenceTeeth;
  const odontogram: OdontogramChange[] = [];
  for (const item of proposal.odontogram) {
    if (pilarTeeth.includes(item.tooth) && item.kind === "status" && item.status === "Implante") continue;
    if (item.advisory === ENDO_STAGE_UNSAID && [current.get(item.tooth), ...(extrasOf.get(item.tooth) ?? [])].some((status) => KEEPS_ENDO.test(status ?? ""))) continue;
    // También si la lesión ya figura entre las que conviven en la pieza (corona + granuloma, varias fracturas).
    if (item.kind === "status" && item.status && (current.get(item.tooth) === item.status || (extrasOf.get(item.tooth) ?? []).includes(item.status))) {
      notes.push(`FDI ${formatFdi(item.tooth)} ya figura como ${item.status.toLowerCase()} en el odontograma: no se vuelve a marcar.`);
      continue;
    }
    if (item.kind === "status" && item.status === "Implante" && current.get(item.tooth) === "Implante con pilar") {
      const crownToo = proposal.odontogram.some((other) => other.tooth === item.tooth && other.kind === "crown" && other.foundation === "implant");
      notes.push(crownToo
        ? `FDI ${formatFdi(item.tooth)} figura como implante con pilar: al guardar la corona queda como implante con corona.`
        : `FDI ${formatFdi(item.tooth)} ya figura como implante con pilar en el odontograma: no se cambia.`);
      continue;
    }
    // Control de un implante ya rehabilitado («tiene una corona de circonio arriba»): la corona ya estaba; no es un acto de hoy.
    if (kind.type === "implante-control" && item.status === "Corona" && (isImplant(current.get(item.tooth))
      || proposal.odontogram.some((other) => other.tooth === item.tooth && other.kind === "status" && isImplant(other.status))
      || sentences(text).some((line) => /\bimplantes?\b/i.test(line) && toothMentions(line).some((m) => m.ok && m.tooth === item.tooth)))) {
      odontogram.push({ ...item, foundation: "implant", advisory: `Es un control: la corona de FDI ${formatFdi(item.tooth)} ya estaba. Márcala solo si faltaba registrarla.` });
      continue;
    }
    if (kind.type === "implante-control" && item.kind === "status" && item.status === "Implante") {
      odontogram.push({ ...item, advisory: `Es un control: el odontograma no muestra implante en FDI ${formatFdi(item.tooth)}. Márcalo solo si faltaba registrarlo.` });
      continue;
    }
    if (kind.type === "implante-rehabilitacion" && kind.detail !== "corona" && !pilarToday && item.kind === "status" && item.status === "Implante") {
      odontogram.push({ ...item, advisory: `Se instaló un pilar de cicatrización: queda en la evolución. Marca «Implante» solo si faltaba registrarlo.` });
      continue;
    }
    // «Se retira la corona…» / «se prepara para corona nueva»: la corona no está colocada, no se marca.
    if (item.status === "Corona") {
      const said = fold(item.evidence || item.sourceText || "");
      // «Se retira la corona antigua… Se confecciona corona CEREC y se cementa»: la nueva sí queda.
      const lines = sentences(text);
      const newCrown = lines.some((line, index) => {
        const folded = fold(line);
        // «IPS e.max» parte la frase en el punto: el cemento puede quedar en la frase siguiente.
        const withNext = fold(`${line} ${lines[index + 1] ?? ""}`);
        // Colocada hoy: verbo en presente o pasado, o confeccionada en el sillón (CEREC) con su cemento. «Se cementará»,
        // «pendiente», provisional, prueba o escaneo no dejan corona.
        const placed = /\b(?:se\s+(?:cementa|instala|coloca|atornilla)n?|cement(?:o|e|amos)|instal(?:o|e)|atornill(?:o|e)|cementad[ao]s?)\b/.test(folded)
          || (/\bconfecciona\w*\b/.test(folded) && /\bcerec\b/.test(folded) && /\b(?:duolink|relyx|variolink|panavia|multilink|cemento\s+resinoso)\b/.test(withNext));
        return /\bcoronas?\b/.test(folded) && placed && !/\b(?:retir\w*|provisori\w*|provisional\w*|temporal\w*|pendiente|prueba|escane\w*|impresion\w*|cementara\w*|proxima)\b/.test(folded) && !isPlan(line)
          && (toothMentions(line).length ? toothMentions(line) : toothMentions(text)).every((m) => m.ok && m.tooth === item.tooth);
      });
      if (!newCrown && /\b(?:retir\w*|saca\w*|remuev\w*|removi\w*)\s+(?:la\s+|una\s+)?corona\b|\bprepara\w*\s+(?:\w+\s+){0,3}(?:para|de)\s+(?:una\s+)?corona\b/.test(said) && !/\b(?:cementa\w*|instala\w*|atornilla\w*|coloca\w*)\b/.test(said)) {
        notes.push(`FDI ${formatFdi(item.tooth)}: la corona se retiró o la pieza está en preparación; no se marca corona.`);
        continue;
      }
    }
    // Corona cementada en una pieza que el odontograma ya muestra como implante (o que hoy se dicta con implante): es corona sobre implante.
    if (item.status === "Corona" && item.foundation !== "implant" && (isImplant(current.get(item.tooth))
      || proposal.odontogram.some((other) => other.tooth === item.tooth && other.kind === "status" && isImplant(other.status))) && !/\b(?:muñ[oó]n\s+natural|diente\s+natural)\b/iu.test(item.evidence ?? "")) {
      odontogram.push({ ...item, foundation: "implant" });
      continue;
    }
    odontogram.push(item);
  }
  const pilarItems: OdontogramChange[] = [];
  for (const tooth of pilarTeeth) {
    const status = current.get(tooth);
    if (status === "Implante con pilar") {
      notes.push(`FDI ${formatFdi(tooth)} ya figura como implante con pilar en el odontograma: no se vuelve a marcar.`);
      continue;
    }
    const mention = toothMentions(text).find((item): item is Extract<Mention, { ok: true }> => item.ok && item.tooth === tooth);
    const sentence = sentences(text).find((line) => /pilar/i.test(line) && toothMentions(line).some((item) => item.ok && item.tooth === tooth))
      ?? sentences(text).find((line) => /pilar/i.test(line)) ?? text;
    const item: OdontogramChange = {
      id: `odo-pilar-${tooth}`,
      tooth,
      numbering: mention?.numbering ?? "FDI",
      numberingLabel: mention?.numberingLabel ?? `FDI ${formatFdi(tooth)}`,
      sourceText: clip(sentence, 400),
      evidence: clip(sentence, 400),
      origin: "reglas",
      kind: "status",
      status: "Implante con pilar",
    };
    pilarItems.push(status === "Implante"
      ? item
      : { ...item, advisory: `El odontograma no muestra implante en FDI ${formatFdi(tooth)}. Márcalo como implante con pilar solo si faltaba registrar el implante.` });
  }
  odontogram.unshift(...pilarItems);
  const finalKind = classifyEvolution(text, mainToothLabel(text, odontogram.length ? odontogram : proposal.odontogram), implantInChart);
  if (finalKind.type === "implante-rehabilitacion" && finalKind.detail === "pilar de cicatrización") {
    notes.push("Pilar de cicatrización: queda en la evolución. El estado «Implante con pilar» es para el pilar protésico.");
  }
  // Capa 1: sentido clínico (trepanación ≠ implante, la 20 no es la 19…). Marca con aviso y deja sin aceptar por defecto.
  const reviewed = clinicalCoherence(odontogram, chart, (tooth) => sentences(text).filter((sentence) => toothMentions(sentence).some((m) => m.ok && m.tooth === tooth)).map((sentence) => neighbourScoped(sentence, tooth)));
  odontogram.splice(0, odontogram.length, ...reviewed.odontogram);
  notes.push(...reviewed.notes);
  // Plan, examen y derivación no son lo hecho: «se decide exo e implante», «para luego tallar y realizar coronas»,
  // «derivada para desinclusión de 3.8 y 4.8» / «1.7 incluido» no dejan Implante, Corona ni Ausente en el odontograma.
  const guarded = guardPlannedStatuses(odontogram, text);
  if (guarded.removed.length) {
    odontogram.splice(0, odontogram.length, ...guarded.odontogram);
    notes.push(...guarded.removed);
  }
  // Endodoncia iniciada y obturada en la misma atención: queda solo «terminada» (son etapas de un mismo proceso).
  const endoDone = new Set(odontogram.filter((item) => item.status === "Endodoncia terminada").map((item) => item.tooth));
  for (let i = odontogram.length - 1; i >= 0; i--) {
    if (odontogram[i]!.status === "Endodoncia en proceso" && endoDone.has(odontogram[i]!.tooth)) odontogram.splice(i, 1);
  }
  // Varias lesiones apicales en una misma pieza: al guardar, cada una reemplaza a la anterior (son etapas de un mismo proceso).
  // Se proponen sin marcar para que el clínico elija la que corresponde. Las fracturas sí se acumulan y quedan como están.
  for (const inGroup of [(status: string) => (APICAL_STATUSES as readonly string[]).includes(status)]) {
    const byTooth = new Map<number, OdontogramChange[]>();
    for (const item of odontogram) if (item.kind === "status" && item.status && inGroup(item.status)) byTooth.set(item.tooth, [...(byTooth.get(item.tooth) ?? []), item]);
    for (const [tooth, items] of byTooth) {
      if (new Set(items.map((item) => item.status)).size < 2) continue;
      const names = [...new Set(items.map((item) => `«${item.status}»`))].join(", ");
      for (const item of items) {
        const at = odontogram.indexOf(item);
        if (!item.advisory) odontogram[at] = { ...item, advisory: `En FDI ${formatFdi(tooth)} se dictaron ${names}: queda registrada una sola. Marca la que corresponde.` };
      }
    }
  }
  // Lesión de una pieza que hoy se extrae («exodoncia … y curetaje del granuloma»): se fue con la pieza.
  const extracted = new Set(odontogram.filter((item) => item.status === "Ausente").map((item) => item.tooth));
  for (let i = odontogram.length - 1; i >= 0; i--) {
    const item = odontogram[i]!;
    if (extracted.has(item.tooth) && item.status && isLesionStatus(item.status)) odontogram.splice(i, 1);
  }
  odontogram.push(...unerupted(odontogram, chart, text));
  const changed = odontogram.length !== proposal.odontogram.length || odontogram.some((item) => item.advisory) || pilarItems.length > 0;
  const evolution = proposal.evolution ? { ...proposal.evolution, title: finalKind.title, ...(changed ? { body: replaceExamSection(proposal.evolution.body, odontogram.filter((item) => !item.advisory)) } : {}) } : null;
  return { ...proposal, odontogram: markUnderCrown(reconcileTreatedCaries(odontogram, text), text), evolution, evolutionKind: finalKind, policyNotes: notes };
}

/** Motivo de la falla de la IA en palabras simples (el cupo diario gratuito de Workers AI se renueva a las 00:00 UTC). */
export function aiFailureReason(message: string): string {
  const text = message.replace(/\s+/g, " ");
  const openAi = /openai: OpenAI respondió HTTP (\d{3})/.exec(text);
  if (openAi || /openai:/.test(text)) {
    const base = aiFailureReason(text.replace(/;?\s*openai:.*$/, "")) ;
    const detail = `el respaldo OpenAI tampoco respondió${openAi ? ` (HTTP ${openAi[1]})` : ""}`;
    return /^(error|sin tiempo para la IA)$/.test(base) || !text.replace(/;?\s*openai:.*$/, "").trim() ? detail : `${base}; ${detail}`;
  }
  if (/\b4006\b|daily free allocation|neurons/i.test(text)) return "se agotó el cupo diario gratuito de Workers AI; se renueva a las 00:00 UTC (21:00 hora de Chile en horario de verano, 20:00 en invierno)";
  if (/tard[oó]|timeout|timed out/i.test(text)) return "la IA tardó demasiado en responder";
  return text.replace(/[«»"].*$/, "").trim().slice(0, 160) || "error";
}

/** Alcance clínico: el dictado no propone presupuestos ni pagos, ni deja preguntas o secciones sobre dinero. */
const MONEY_NOTE = /presupuest|\bmonto|\bpag(?:o|os|ar|aron|ó|ado)\b|\babon|\bcobr|\bvalor(?:es)?\b|pesos|\$/i;
export function withoutMoney(proposal: DictationProposal): DictationProposal {
  const lines = proposal.evolution?.body.split("\n") ?? [];
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^(?:Presupuesto|Pagos)$/.test(lines[index].trim())) {
      while (index + 1 < lines.length && lines[index + 1].trim()) index += 1;
      if (lines[index + 1] === "") index += 1;
      continue;
    }
    kept.push(lines[index]);
  }
  return {
    ...proposal,
    budget: [],
    payments: [],
    clarifications: proposal.clarifications.filter((note) => !MONEY_NOTE.test(note)),
    ...(proposal.evolution ? { evolution: { ...proposal.evolution, body: kept.join("\n").trim() } } : {}),
  };
}

/** Capa 2: un «dentista revisor» (IA) mira la propuesta ya armada. Si falla o tarda, la propuesta sigue como estaba. */
async function secondOpinion(model: ClinicalModel, proposal: DictationProposal, text: string, chart: StructureInput["chart"], log: DictationLog): Promise<DictationProposal> {
  if (!model.review || (!proposal.odontogram.length && !(proposal.prestaciones ?? []).length)) return proposal;
  try {
    const payload = reviewPayload(text, chart, proposal.odontogram, { note: proposal.evolution?.body, prestaciones: proposal.prestaciones, acts: proposal.acts });
    const raw = await withTimeout(Promise.resolve(model.review(REVIEW_PROMPT, payload)), 20_000);
    const observations = parseReview(raw, proposal.odontogram);
    const extras = parseReviewExtras(raw, (proposal.prestaciones ?? []).map((item) => item.code));
    if (!observations.length && !extras.prestaciones.length && !extras.nota.length) return proposal;
    const applied = observations.length ? applyAiReview(proposal.odontogram, observations, chart) : { odontogram: proposal.odontogram, notes: [] };
    const prestaciones = (proposal.prestaciones ?? []).map((item) => {
      // Si el revisor nombra la pieza, solo se objeta el código de esa pieza; si no, el código en todas.
      const hit = extras.prestaciones.find((obs) => obs.code === item.code && (obs.tooth === null || obs.tooth === item.tooth));
      return hit ? { ...item, advisory: hit.motivo } : item;
    });
    log("dictation.review_flagged", { items: observations.length + extras.prestaciones.length + extras.nota.length });
    const evolution = proposal.evolution && observations.length ? { ...proposal.evolution, body: replaceExamSection(proposal.evolution.body, applied.odontogram.filter((item) => !item.advisory)) } : proposal.evolution;
    return {
      ...proposal, odontogram: applied.odontogram, evolution, prestaciones,
      clarifications: [
        ...proposal.clarifications,
        ...applied.notes.map((note) => `Revisión clínica (IA): ${note}`),
        ...extras.prestaciones.map((item) => `Revisión clínica (IA) · prestación ${item.code}: ${item.motivo} Quedó sin marcar.`),
        ...extras.nota.map((note) => `Revisión clínica (IA) · nota: ${note}`),
      ],
    };
  } catch {
    log("dictation.review_failed", {});
    return proposal;
  }
}

/** Herramientas de lectura de piezas y frases que usa la lista clínica. */
const ITEM_TOOLS = {
  sentences: (text: string) => sentences(text),
  teethIn: (sentence: string) => toothMentions(sentence).flatMap((mention) => (mention.ok ? [mention.tooth] : [])),
  isPlan: (sentence: string) => isPlan(sentence),
  formatFdi: (tooth: number) => formatFdi(tooth),
};

/** Piezas (FDI compacto) que nombra un texto, con las mismas reglas de numeración que el dictado. */
export function teethInText(text: string): number[] {
  return [...new Set(sentences(text).flatMap((sentence) => ITEM_TOOLS.teethIn(sentence)))];
}

/** Revisión del texto original, incluso si la propuesta solo conserva una de las dos caras. */
export function focusedToothReview(transcript: string, tooth: number) {
  const otherTeeth = [...new Set(ITEM_TOOLS.teethIn(spokenPunctuation(transcript)))].filter(value => value !== tooth);
  const faces = new Set<string>();
  for (const sentence of sentences(transcript)) {
    if (isPlan(sentence)) continue;
    const text = fold(sentence);
    if (/\bcaries\s+(?:(?:en\s+)?(?:las\s+)?caras\s+)?(?:mesial\s+y\s+(?:caries\s+)?distal|distal\s+y\s+(?:caries\s+)?mesial)\b/.test(text)) continue;
    for (const match of text.matchAll(/\bcaries\s+(?:en\s+(?:(?:la\s+)?cara\s+)?)?(mesial|distal)\b(?:\s+o\s+(mesial|distal)\b)?/g)) {
      faces.add(match[1]!);
      if (match[2]) faces.add(match[2]);
    }
  }
  return { otherTeeth, cariesFaceQuestion: faces.has("mesial") && faces.has("distal") };
}

/** «piezas 1-8, 2-8, 3-6»: el reconocimiento de voz escribe con guion el número FDI dicto «uno ocho»; en una lista de dos o más, es FDI. */
export function hyphenFdiLists(text: string): string {
  // Solo la cadena que sigue a «piezas/dientes/fdi»; dosis («1-2 comprimidos») y fechas («1-8 de diciembre») no se tocan.
  const TOKEN = String.raw`[1-8]-[1-8](?![\d-])(?!\s+de\s+(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre))`;
  const chain = new RegExp(String.raw`(?<!\p{L})(piezas?|dientes?|fdi)(\s+)((?<![\d-])${TOKEN}(?:\s*(?:,|y|e)\s*(?<![\d-])${TOKEN})*)`, "giu");
  return text.replace(chain, (whole, label: string, gap: string, list: string) => {
    const count = (list.match(/[1-8]-[1-8]/g) ?? []).length;
    if (count < 2 && !/^fdi$/i.test(label)) return whole;
    return `${label}${gap}${list.replace(/([1-8])-([1-8])/g, "$1.$2")}`;
  });
}

export async function proposeFromTranscript(
  input: StructureInput,
  model: ClinicalModel | null,
  log: DictationLog = defaultDictationLog,
  options: { timeoutMs?: number; today?: string; learned?: Learned; sensitivity?: Sensitivity; /** Glosario personal del usuario (pares activos). */ personalTerms?: readonly LearnedPair[] } = {},
): Promise<StructureOutcome> {
  // La biblioteca conserva la revisión completa si nadie dice otra cosa; la aplicación (API y pantalla) manda «basic» por defecto.
  const sensitivity = options.sensitivity ?? "full";
  const transcript = input.transcript.trim();
  if (transcript.length < 3) throw new Error("El dictado está vacío.");
  if (transcript.length > 8000) throw new Error("El dictado es demasiado largo para este prototipo.");
  const today = options.today ?? santiagoToday();
  // 1) Diccionario de errores típicos del reconocimiento de voz (mecial → mesial…).
  // y autocorrecciones dichas en voz alta («la 2.4, no, perdón, la 2.5» → «la 2.5»), visibles en «Texto corregido».
  // 0) Saludo y cierre («Hola, quiero evolucionar la ficha de…», «eso es todo») no van a la nota ni a la IA.
  const frame = stripDictationFrame(transcript);
  // Siglas de la clínica (Rc, Pza, OBC, Cdto, A2%, PFP…) antes del diccionario de voz.
  const shorthand = expandClinicShorthand(frame.text);
  // Lo que este usuario ya corrigió a mano antes (su glosario personal), antes del diccionario común.
  const personal = applyPersonalGlossary(shorthand.text, options.personalTerms ?? []);
  const dictionary = applyLexicon(normalizeShades(personal.text));
  const selfFix = applySelfCorrections(dictionary.text);
  const stutter = collapseRepeatedPhrases(selfFix.text);
  const lexicon = { text: stutter.text, corrections: [...frame.corrections, ...shorthand.corrections, ...personal.corrections, ...dictionary.corrections, ...selfFix.corrections, ...stutter.corrections] };
  const fixed = hyphenFdiLists(lexicon.text);
  const localOnly = structureTranscript(fixed, { today });
  // Lista clínica (diagnóstico · plan · realizado): reconcilia odontograma, arancel y CIE-11, y pule la nota.
  const withClinicalItems = (proposal: DictationProposal, text: string, aiItems: ClinicalItem[]): DictationProposal => {
    const itemsApplied = applyClinicalItems(proposal, { text, aiItems, chart: input.chart ?? [] }, ITEM_TOOLS);
    // Lo que la lista clínica reescribió pasa por el mismo filtro de plan/examen que la política.
    const guard = guardPlannedStatuses(itemsApplied.odontogram, text);
    const guarded = guard.removed.length ? { ...itemsApplied, odontogram: guard.odontogram, itemWarnings: [...(itemsApplied.itemWarnings ?? []), ...guard.removed] } : itemsApplied;
    // Corona dictada junto al implante de la misma pieza (el implante puede llegar en cualquier paso): es corona sobre implante.
    const implantTeeth = new Set(guarded.odontogram.filter((item) => item.kind === "status" && (item.status === "Implante" || item.status === "Implante con pilar")).map((item) => item.tooth));
    const applied = guarded.odontogram.some((item) => item.status === "Corona" && item.foundation !== "implant" && implantTeeth.has(item.tooth))
      ? { ...guarded, odontogram: guarded.odontogram.map((item) => item.status === "Corona" && item.foundation !== "implant" && implantTeeth.has(item.tooth) ? { ...item, foundation: "implant" as const } : item) }
      : guarded;
    if (!applied.evolution) return applied;
    const chileanTeeth = new Map<number, number>();
    for (const mention of toothMentions(spokenPunctuation(text))) {
      if (mention.ok && mention.numbering === "chilena") {
        const chile = fdiToChile(mention.tooth);
        if (chile) chileanTeeth.set(chile, mention.tooth);
      }
    }
    const polished = polishNote(applied.evolution.body, input.patient, chileanTeeth);
    let body = polished.body;
    const changed = applied.odontogram.length !== proposal.odontogram.length || applied.odontogram.some((change, index) => change !== proposal.odontogram[index]);
    if (changed && body.split("\n").some((line) => line.trim() === EXAM_REGISTRY_HEADER)) body = replaceExamSection(body, applied.odontogram.filter((item) => !item.advisory));
    return reconcileRestoration({ ...applied, evolution: { ...applied.evolution, body }, itemWarnings: [...(applied.itemWarnings ?? []), ...polished.notes] }, text);
  };
  const withText = (proposal: DictationProposal, text: string, corrections: TranscriptCorrection[], aiDiagnoses: DiagnosisItem[] = [], aiItems: ClinicalItem[] = []): DictationProposal => {
    // En la nota solo entran los diagnósticos no sugeridos; las equivalencias sugeridas esperan confirmación.
    const diagnoses = mergeDiagnoses(cariesDiagnoses(proposal.odontogram), textDiagnoses(text), aiDiagnoses);
    const doubts = [...lexiconDoubts(text), ...numberingDoubts(text, input.chart ?? []), ...vagueSurfaceClarifications(text), ...chartConsistencyDoubts(text, input.chart ?? [])];
    const clarifications = tidyClarifications([...proposal.clarifications, ...doubts.filter((item) => !proposal.clarifications.includes(item))], proposal.odontogram);
    const evolution = proposal.evolution ? { ...proposal.evolution, body: withDiagnosesSection(proposal.evolution.body, diagnoses.filter((item) => !item.suggested)) } : null;
    const policy = applyEvolutionPolicy({ ...proposal, evolution, clarifications, diagnoses }, input.chart ?? [], text);
    // Después de la política: un implante que ya figuraba (segunda fase, control) queda con aviso y no se deduce nada para él.
    const deduced = deducedDiagnoses(policy.odontogram, diagnoses, text);
    const promptQuestions = deduced.prompts.map((prompt) => prompt.question).filter((question) => !policy.clarifications.includes(question));
    const typed: DictationProposal = {
      ...policy,
      clarifications: [...policy.clarifications, ...promptQuestions],
      diagnoses: [...(policy.diagnoses ?? []), ...deduced.suggested.filter((dx) => !(policy.diagnoses ?? []).some((done) => done.tooth === dx.tooth))],
      ...(deduced.prompts.length ? { diagnosisPrompts: deduced.prompts } : {}),
    };
    // Lo comprendido manda: una cara «obturada» que solo quedó con caries inactivada vuelve a caries, y el material es el colocado.
    if (typed.acts?.length) {
      const corrected = applyActsToOdontogram(typed.odontogram, typed.acts, (value) => cariesDepthFrom(value).depth);
      let added = 0;
      const completed = addFacesFromActs(corrected.odontogram, typed.acts, text, (value) => cariesDepthFrom(value).depth, () => `odo-acto-${++added}`, input.chart ?? []);
      const understood = { odontogram: completed.odontogram, notes: [...corrected.notes, ...completed.notes] };
      if (understood.notes.length) {
        typed.odontogram = understood.odontogram;
        typed.clarifications = [...typed.clarifications, ...understood.notes.map((note) => `Comprensión clínica: ${note}`)];
        if (typed.evolution) typed.evolution = { ...typed.evolution, body: replaceExamSection(typed.evolution.body, typed.odontogram.filter((item) => !item.advisory)) };
      } else typed.odontogram = understood.odontogram;
    }
    const normalizedText = normalizeIdentityNumbers(text);
    // Registro chileno: la nota no lleva términos que no se usan aquí (salvo que el profesional los haya dictado).
    const normalizedEvolution = typed.evolution ? (() => { const numbered = normalizeIdentityNumbers(typed.evolution.body); return { ...numbered, text: withoutRepeatedSentences(applyClinicalRegister(numbered.text, `${text} ${transcript}`).text) }; })() : null;
    const finished = withCatalogCodes(withoutMoney({
      ...typed,
      prestaciones: suggestPrestaciones([...typed.odontogram, ...(typed.incomplete ?? []).filter((item) => item.kind === "surface" && !item.surface)], procedureLinesOf(normalizedEvolution?.text ?? typed.evolution?.body ?? ""), (typed.procedures ?? []).map((proc) => ({ text: proc.text, evidence: proc.evidence, code: proc.code })), `${text} ${(typed.diagnoses ?? []).map((dx) => dx.title).join(" ")}`, typed.acts ?? []),
      ...(normalizedEvolution ? { evolution: { ...typed.evolution!, body: normalizedEvolution.text } } : {}),
      transcript,
      corrected: { text: normalizedText.text, corrections: [...corrections, ...normalizedText.corrections] },
      ...(frame.spokenName ? { spokenName: frame.spokenName } : {}),
    }));
    // Preguntas repetidas o ya resueltas: la marca preguntada por las reglas y por la IA es una sola; y si las reglas ya
    // sugirieron una prestación, la IA no necesita preguntar «qué código corresponde».
    const ruleBrandAsked = finished.clarifications.some((item) => /^¿La marca del implante es Arcsys/.test(item));
    // «La IA propuso la pieza 4.3, pero la cita no la contiene»: si esa pieza ya quedó en el odontograma o en el texto, la pregunta sobra.
    const placedTeeth = new Set([...finished.odontogram.map((item) => item.tooth), ...(finished.diagnoses ?? []).flatMap((item) => (item.tooth ? [item.tooth] : []))]);
    const alreadyPlaced = (item: string) => {
      const match = /^La IA propuso la pieza «([1-8])\.([1-8])», pero la cita no la contiene/.exec(item);
      if (!match) return false;
      const tooth = Number(match[1]) * 10 + Number(match[2]);
      // Si el dictado completo nombra esa pieza («en la 3.1»), la cita de la IA era solo un recorte: la pregunta sobra.
      return placedTeeth.has(tooth) || toothMentions(text).some((mention) => mention.ok && mention.tooth === tooth);
    };
    const hasPrestaciones = (finished.prestaciones ?? []).length > 0;
    const endoQuestions = endodonticQuestions(procedureLinesOf(finished.evolution?.body ?? ""), finished.prestaciones ?? []).filter((item) => !finished.clarifications.includes(item));
    const surgeryAsks = surgeryQuestions(fixed).filter((item) => !finished.clarifications.includes(item));
    // Lo aprendido de este profesional: sugerencias que nunca toma dejan de proponerse (lo dictado nunca se oculta).
    const learned = options.learned;
    if (learned?.dxCodes.length) finished.diagnoses = (finished.diagnoses ?? []).filter((dx) => !(isDeducedSuggestion(dx.suggested) && learned.dxCodes.includes(dx.code)));
    if (learned?.hideUntimedAppointments && (finished.appointments ?? []).some((item) => !item.time)) {
      const reminders = (finished.appointments ?? []).filter((item) => !item.time).map((item) => `Control indicado ${item.said || clip(item.evidence, 60)}${item.day ? ` (≈ ${item.day.split("-").reverse().join("-")})` : ""}: agéndalo con «Agendar control» en la ficha.`);
      finished.appointments = (finished.appointments ?? []).filter((item) => item.time);
      // Sin la cita propuesta, la pregunta «¿A qué hora es la cita…?» sobra: queda solo el recordatorio.
      finished.clarifications = [...finished.clarifications.filter((item) => !/^¿A qué hora es la cita/.test(item)), ...reminders];
    }
    return withClinicalItems({
      ...finished,
      clarifications: calmClarifications([...finished.clarifications, ...endoQuestions, ...surgeryAsks], sensitivity).filter((item) => !(ruleBrandAsked && /^IA: ¿La marca dictada como/.test(item)) && !(hasPrestaciones && /^IA: No hay una prestaci[oó]n candidata/.test(item)) && !alreadyPlaced(item)),
    }, text, aiItems);
  };
  if (!model) return { engine: "reglas-locales", model: null, notice: LOCAL_NOTICE, proposal: withText(localOnly, fixed, lexicon.corrections) };
  const started = Date.now();
  try {
    const raw = await withTimeout(Promise.resolve(model.complete({ transcript: fixed, chart: input.chart, ...(input.expressionHints?.length ? { expressionHints: input.expressionHints } : {}), ...(input.patient ? { patient: input.patient } : {}), ...(input.sessionContext ? { sessionContext: input.sessionContext } : {}) })), options.timeoutMs ?? 50_000);
    const usedModel = isModelAnswer(raw) ? raw.usedModel : model.model;
    const aiNote = isModelAnswer(raw) && typeof raw.note === "string" && raw.note ? raw.note : undefined;
    const json = modelOutputToJson(isModelAnswer(raw) ? raw.output : raw);
    const aiText = json && typeof json === "object" && typeof (json as Record<string, unknown>).texto_corregido === "string" ? (json as Record<string, string>).texto_corregido : "";
    // 2) La corrección de la IA se acepta palabra por palabra solo si no cambia cifras ni términos clínicos.
    const reconciled = aiText.trim() ? reconcileCorrection(fixed, aiText) : { text: fixed, corrections: [] };
    const corrected = reconciled.text;
    const local = corrected === fixed ? localOnly : structureTranscript(corrected, { today });
    // Las citas de la IA pueden venir del texto corregido o de lo dictado.
    const haystack = [...new Set([corrected, fixed, transcript])].join("\n");
    const ai = validateAiExtraction(json, haystack, { today });
    const proposal = { ...mergeProposals(ai, local, corrected), ...(ai.acts?.length ? { acts: ai.acts } : {}) };
    const aiMs = Date.now() - started;
    log("dictation.ai_ok", { model: usedModel, ms: aiMs, items: ai.odontogram.length, rejected: ai.rejected, corrections: reconciled.corrections.filter((item) => item.applied).length });
    return { engine: "ia+reglas", model: usedModel, notice: AI_NOTICE, proposal: await (sensitivity === "full" ? secondOpinion(model, withText(proposal, corrected, [...lexicon.corrections, ...reconciled.corrections], ai.diagnoses ?? [], ai.items ?? []), corrected, input.chart ?? [], log) : Promise.resolve(withText(proposal, corrected, [...lexicon.corrections, ...reconciled.corrections], ai.diagnoses ?? [], ai.items ?? []))), aiMs, ...(aiNote ? { aiNote } : {}) };
  } catch (cause) {
    const aiMs = Date.now() - started;
    const reason = cause instanceof Error ? cause.message.replace(/\s+/g, " ").slice(0, 120) : "error";
    log("dictation.ai_failed", { model: model.model, ms: aiMs, reason: reason.replace(/[«»"].*$/, "") });
    const aiError = aiFailureReason(cause instanceof Error ? cause.message : String(cause));
    return { engine: "reglas-locales", model: null, notice: `${AI_FAILED_NOTICE} (${aiError}).`, aiError, proposal: withText(localOnly, fixed, lexicon.corrections), aiMs };
  }
}

export function reviewIssue(item: OdontogramChange): string | null {
  const normalized = coerceOdontogram(item);
  return "error" in normalized ? normalized.error : null;
}

export function parseDisplayedFdi(value: string): number | null {
  const match = value.trim().match(/^([1-8])\.([1-8])$/);
  if (!match) return null;
  const tooth = Number(match[1]) * 10 + Number(match[2]);
  return isValidFdi(tooth) ? tooth : null;
}

function statusOf(chart: ChartSnapshot, tooth: number): string {
  return chart.teeth[tooth] ?? chart.teeth[String(tooth) as unknown as number] ?? "Sin hallazgos";
}

function readTeeth(chart: ChartSnapshot): Map<number, string> {
  const teeth = new Map<number, string>();
  for (const [key, value] of Object.entries(chart.teeth ?? {})) teeth.set(Number(key), value);
  return teeth;
}

// Lista cerrada a propósito: una frase con cualquier otra palabra (no, pendiente, requiere, parcial, tiene, próxima…) no confirma nada.
const CARIES_REMOVED = /(?<!\p{L})(?:se\s+(?:elimina|eliminan|elimin[oó]|remueve|remueven|removi[oó])|eliminamos|elimino|elimin[eé]|removemos|remuevo|remov[ií]|eliminaci[oó]n\s+de|remoci[oó]n\s+de)\s+(?:(?:la|las|toda\s+la)\s+)?caries(?!\p{L})/iu;
const PLAIN_WORDS = new Set(("a al de del la las el los en y e con cara caras pieza diente molar premolar numero número fdi oclusal distal mesial vestibular palatino palatina lingual incisal cervical ocluso mesio disto " +
  "resina composite compuesta fluida flow vidrio ionomero ionómero base liner color se luego posterior").split(" "));
const REMOVAL_WORDS = new Set("elimina eliminan eliminó eliminamos elimino eliminé remueve remueven removió removemos remuevo removí eliminación eliminacion remoción remocion toda caries coloca colocamos pone ponemos".split(" "));
const RESTORATION_WORDS = new Set("restauración restauracion obturación obturacion".split(" "));
const onlyWords = (sentence: string, extra: Set<string>) => (sentence.toLowerCase().match(/\p{L}+/gu) ?? [])
  .every((word) => word.length === 1 || PLAIN_WORDS.has(word) || extra.has(word));
const NOT_FINISHED = /(?<!\p{L})(?:pendientes?|parcial(?:es|mente)?|incomplet[oa]s?|remanentes?|queda\s+caries|no\s+(?:se|alcanz|logr|pud))/iu;

/** «Eliminamos caries… Restauración de resina…», sin verbo en la restauración: ¿quedó hecha en esa cara hoy? */
function removalConfirms(diagnosis: OdontogramChange, treatment: OdontogramChange, transcript: string): boolean {
  if (NOT_FINISHED.test(transcript)) return false;
  const all = sentences(transcript);
  const own = normalizeEvidence(treatment.evidence || treatment.sourceText || "");
  const said = all.findIndex((sentence) => normalizeEvidence(sentence).includes(own) || own.includes(normalizeEvidence(sentence)));
  if (said < 0 || !onlyWords(all[said], RESTORATION_WORDS)) return false;
  const teethOf = (text: string) => toothMentions(text).flatMap((mention) => (mention.ok ? [mention.tooth] : []));
  const oneTooth = new Set(teethOf(transcript)).size === 1;
  const diagnosed = normalizeEvidence(diagnosis.evidence || diagnosis.sourceText || "");
  const from = all.findIndex((sentence) => normalizeEvidence(sentence).includes(diagnosed) || diagnosed.includes(normalizeEvidence(sentence)));
  const removals = all.slice(Math.max(0, from), said + 1).filter((sentence) => CARIES_REMOVED.test(sentence) && onlyWords(sentence, REMOVAL_WORDS))
    .filter((sentence) => { const named = teethOf(sentence); return named.length ? named.includes(treatment.tooth) : oneTooth; });
  if (!removals.length) return false;
  // Si la eliminación nombra caras, solo confirma las que nombra.
  const faces = removals.flatMap((sentence) => resolveDictatedSurfaces(sentence, treatment.tooth).surfaces);
  return !faces.length || faces.includes(treatment.surface!);
}

/** Un diagnóstico seguido de un tratamiento confirmado no es un conflicto de escritura. */
function reconcileTreatedCaries(items: OdontogramChange[], transcript: string): OdontogramChange[] {
  const byFace = new Map<string, OdontogramChange[]>();
  for (const item of items) {
    if (item.kind !== "surface" || !item.surface) continue;
    const key = `${item.tooth}:${item.surface}`;
    byFace.set(key, [...(byFace.get(key) ?? []), item]);
  }
  const replaced = new Set<OdontogramChange>();
  const final = new Map<OdontogramChange, OdontogramChange>();
  const spoken = normalizeEvidence(transcript);
  for (const pair of byFace.values()) {
    if (pair.length !== 2) continue;
    const [diagnosis, treatment] = pair;
    if (diagnosis.finding?.condition !== "caries" || treatment.finding?.condition !== "restored"
      || pair.some(item => item.conflict || item.advisory || item.coherence === "incoherente")) continue;
    const d = diagnosis.evidence || diagnosis.sourceText;
    const t = treatment.evidence || treatment.sourceText;
    if (!d || !t || isPlan(t) || planContextOfSegment(t, transcript) || isPatient(t) || isNegatedFinding(t)
      || /\b(?:no|sin)\s+(?:se\s+)?(?:obtur|restaur|realiz|coloc)\w*/iu.test(t)) continue;
    if (!TREATED_RESTORATION.test(t) && !PERFORMED_TODAY.test(t) && !/(?<!\p{L})(?:obtur[eé]|restaur[eé]|obturamos|restauramos|(?:le\s+)?(?:pongo|puse|coloqu[eé]))(?!\p{L})/iu.test(t) && !removalConfirms(diagnosis, treatment, transcript)) continue;
    const diagnosedAt = spoken.indexOf(normalizeEvidence(d));
    const treatedAt = spoken.indexOf(normalizeEvidence(t));
    if (diagnosedAt < 0 || treatedAt <= diagnosedAt) continue;
    const details = restorationDetailsFrom(treatment.sourceText);
    replaced.add(diagnosis);
    final.set(treatment, { ...treatment, treatedCaries: diagnosis.finding, finding: {
      ...treatment.finding,
      restorationMaterial: treatment.finding.restorationMaterial ?? details.restorationMaterial,
      restorationStage: treatment.finding.restorationStage ?? details.restorationStage,
    } });
  }
  const paired = replaced.size ? items.filter(item => !replaced.has(item)).map(item => final.get(item) ?? item) : items;
  return restoreCariesByAnaphora(paired, transcript);
}

/** «Se eliminan las caries y se restauran con resina», sin repetir la pieza: se refiere a las caries recién dictadas. */
const ANAPHORIC_RESTORATION = /(?<!\p{L})(?:se\s+(?:restaura|restauran|obtura|obturan)(?!\p{L})|(?:se\s+)?(?:realizan?|efect[uú]an?)\s+(?:las\s+|sus\s+)?(?:restauraciones|obturaciones)(?!\p{L}))/iu;

function restoreCariesByAnaphora(items: OdontogramChange[], transcript: string): OdontogramChange[] {
  const all = sentences(transcript);
  const toothIn = (sentence: string) => toothMentions(sentence).some((mention) => mention.ok);
  const sentenceOf = (evidence: string) => {
    const target = normalizeEvidence(evidence);
    return target ? all.findIndex((line) => { const text = normalizeEvidence(line); return text.includes(target) || target.includes(text); }) : -1;
  };
  // Primera frase sin pieza que restaura, después de la caries y antes de que se nombre otra pieza.
  const restorationAfter = (index: number): string | null => {
    for (let k = index + 1; k < all.length; k += 1) {
      if (toothIn(all[k])) return null;
      if (ANAPHORIC_RESTORATION.test(all[k]) && !isPlan(all[k]) && !inPlanContext(all, k) && !isNegatedFinding(all[k])) return all[k];
    }
    return null;
  };
  const restoredFaces = new Set(items.filter((item) => item.kind === "surface" && item.finding?.condition === "restored").map((item) => `${item.tooth}:${item.surface}`));
  return items.map((item) => {
    if (item.kind !== "surface" || !item.surface || item.finding?.condition !== "caries" || item.advisory || item.conflict) return item;
    if (restoredFaces.has(`${item.tooth}:${item.surface}`)) return item;
    const at = sentenceOf(item.evidence || item.sourceText || "");
    const sentence = at >= 0 ? restorationAfter(at) : null;
    if (!sentence) return item;
    const details = restorationDetailsFrom(sentence);
    return { ...item, treatedCaries: item.finding, finding: { ...restoredFinding(sentence), ...(details.restorationMaterial ? { restorationMaterial: details.restorationMaterial } : {}) } };
  });
}

function cariesBeforeRestoration(item: OdontogramChange): SurfaceFinding | null {
  if (item.kind !== "surface" || !item.surface || item.finding?.condition !== "restored") return null;
  if (item.treatedCaries?.condition === "caries") return item.treatedCaries;
  const source = item.sourceText;
  const treatmentAt = source.search(TREATED_RESTORATION);
  if (treatmentAt < 0 || !/\bcaries\b/i.test(source)) return null;
  const mentions = fdiMentionsWithIndex(source);
  if (mentions.length !== 1 || mentions[0].tooth !== item.tooth) return null;
  const beforeTreatment = source.slice(0, treatmentAt);
  const treatment = source.slice(treatmentAt);
  const diagnosisSurfaces = resolveDictatedSurfaces(beforeTreatment, item.tooth).surfaces;
  const treatmentSurfaces = resolveDictatedSurfaces(treatment, item.tooth).surfaces;
  const allSurfaces = resolveDictatedSurfaces(source, item.tooth).surfaces;
  if (diagnosisSurfaces.length && !diagnosisSurfaces.includes(item.surface)) return null;
  if (treatmentSurfaces.length && !treatmentSurfaces.includes(item.surface)) return null;
  if (!diagnosisSurfaces.length && !allSurfaces.includes(item.surface)) return null;
  const reading = cariesDepthFrom(source);
  return {
    condition: "caries",
    depth: reading.depth ?? null,
    icdas: (icdasFrom(source) ?? null) as SurfaceFinding["icdas"],
    activity: activityFrom(source),
  };
}

function surfaceHistoryTitle(item: OdontogramChange, finding: SurfaceFinding): string {
  // «Caries inactivada con vidrio ionómero provisorio · mesial»: en el historial de la pieza debe quedar qué se hizo con la caries.
  if (finding.condition === "caries" && finding.activity === "inactive" && finding.restorationMaterial && item.surface)
    return `Caries inactivada con ${finding.restorationMaterial.toLowerCase()}${finding.restorationStage === "provisional" ? " provisorio" : ""} · ${facesLabel(item.tooth, [item.surface])}`;
  const detail = describeFinding(item.tooth, finding, item.surface ? [item.surface] : []);
  const kind = finding.condition === "caries" ? "Diagnóstico" : finding.condition === "restored" ? "Tratamiento" : "Hallazgo";
  return kind + " · " + detail;
}

/** Estado general con que queda cada pieza si se aplican los cambios aceptados. */
function acceptedStatuses(accepted: OdontogramChange[]): Map<number, string> {
  const general = new Map<number, string>();
  for (const item of accepted) {
    if (item.kind === "status" && item.status) general.set(item.tooth, item.status);
    else if (item.kind === "crown" && item.foundation === "implant") {
      if (!general.has(item.tooth)) general.set(item.tooth, "Implante");
    } else if (item.kind === "crown") general.set(item.tooth, "Corona");
  }
  return general;
}

/** Caras aceptadas que no se pueden escribir porque la pieza no está en boca o tiene implante: se avisan, no se pierden en silencio. */
export function surfacesNotApplied(before: ChartSnapshot, accepted: OdontogramChange[]): Array<{ tooth: number; message: string }> {
  const general = acceptedStatuses(accepted);
  const byTooth = new Map<number, OdontogramSurface[]>();
  for (const item of accepted) {
    if (item.kind !== "surface" || !item.surface || !item.finding) continue;
    if (!hasNoSurfaces(general.get(item.tooth) ?? statusOf(before, item.tooth))) continue;
    byTooth.set(item.tooth, [...(byTooth.get(item.tooth) ?? []), item.surface]);
  }
  return [...byTooth].map(([tooth, surfaces]) => ({
    tooth,
    message: `FDI ${formatFdi(tooth)}: no se registró en el odontograma la cara ${facesLabel(tooth, [...new Set(surfaces)])} porque la pieza figura «${general.get(tooth) ?? statusOf(before, tooth)}».`,
  }));
}

export function planChartWrites(patientId: number, before: ChartSnapshot, after: ChartSnapshot, accepted: OdontogramChange[]): ChartAction[] {
  const actions: ChartAction[] = [];
  const acceptedGeneral = acceptedStatuses(accepted);
  const acceptedSurfaces = new Set(accepted.filter((item) => item.kind === "surface" && item.surface && !item.underCrown).map((item) => `${item.tooth}:${item.surface}`));
  const toothIds = new Set<number>([...readTeeth(before).keys(), ...readTeeth(after).keys(), ...accepted.map((item) => item.tooth)]);

  for (const tooth of [...toothIds].sort((a, b) => a - b)) {
    if (acceptedGeneral.has(tooth)) continue;
    const previous = statusOf(before, tooth);
    const current = statusOf(after, tooth);
    if (previous !== current) actions.push({ action: "setToothStatus", patientId, tooth, status: previous });
    const crown = before.crowns?.[tooth];
    if (crown && CROWN_MATERIALS.includes(crown.material as CrownMaterial) && ((previous === "Corona" && current !== "Corona") || (previous === "Implante" && crown.foundation === "implant" && current !== "Implante"))) {
      actions.push({ action: "setCrownDetails", patientId, tooth, material: crown.material, shade: crown.shade || "", foundation: crown.foundation === "implant" ? "implant" : "tooth" });
    }
  }

  // Lo visto hoy bajo la corona se anota primero: queda en el historial de la pieza y la corona lo saca del dibujo.
  const covered = new Set(accepted.filter((item) => item.kind === "crown" && item.coversFaces).map((item) => item.tooth));
  for (const item of accepted) {
    if (item.kind !== "surface" || !item.underCrown || !item.surface || !item.finding || !covered.has(item.tooth) || hasNoSurfaces(statusOf(before, item.tooth))) continue;
    actions.push({ action: "setToothSurface", patientId, tooth: item.tooth, surface: item.surface, finding: item.finding, underCrown: true, sourceActionId: item.id + ":under", historyTitle: surfaceHistoryTitle(item, item.finding) });
  }

  for (const item of accepted) {
    if (item.kind === "crown" && item.foundation === "implant") {
      actions.push({ action: "setToothStatus", patientId, tooth: item.tooth, status: "Implante" });
      actions.push({ action: "setCrownDetails", patientId, tooth: item.tooth, material: item.material || "", shade: item.shade || "", foundation: "implant" });
      continue;
    }
    if (item.kind !== "status" && item.kind !== "crown") continue;
    const status = item.kind === "crown" ? "Corona" : item.status;
    if (!status) continue;
    actions.push({ action: "setToothStatus", patientId, tooth: item.tooth, status, ...(status === "Corona" && covered.has(item.tooth) ? { clearSurfaces: true } : {}) });
    if (item.missingReason && (status === "Ausente" || status === "Indicación de exodoncia")) {
      actions.push({ action: "setToothMissingReason", patientId, tooth: item.tooth, reason: item.missingReason });
    }
    if (status === "Corona" && item.material) {
      actions.push({ action: "setCrownDetails", patientId, tooth: item.tooth, material: item.material, shade: item.shade || "", foundation: "tooth" });
    }
  }

  const blocksSurfaces = (tooth: number) => hasNoSurfaces(acceptedGeneral.get(tooth) ?? statusOf(before, tooth));

  for (const tooth of [...toothIds].sort((a, b) => a - b)) {
    if (blocksSurfaces(tooth) || covered.has(tooth)) continue;
    const previous = before.surfaces?.[tooth] ?? before.surfaces?.[String(tooth) as unknown as number] ?? {};
    const current = after.surfaces?.[tooth] ?? after.surfaces?.[String(tooth) as unknown as number] ?? {};
    for (const surface of ODONTOGRAM_SURFACES) {
      if (acceptedSurfaces.has(`${tooth}:${surface}`)) continue;
      const prior = previous[surface];
      const next = current[surface];
      if (prior && JSON.stringify(prior) !== JSON.stringify(next ?? null)) {
        // Se restaura tal cual, incluida una caries antigua con ICDAS.
        const finding: SurfaceFinding = prior.condition === "caries"
          ? { condition: "caries", depth: prior.depth ?? null, icdas: prior.icdas ?? null, activity: prior.activity ?? null,
              ...(prior.activity === "inactive" && prior.restorationMaterial ? { restorationStage: prior.restorationStage ?? null, restorationMaterial: prior.restorationMaterial } : {}) }
          : {
              condition: prior.condition, depth: null, icdas: null, activity: null,
              ...(prior.restorationStage ? { restorationStage: prior.restorationStage } : {}),
              ...(prior.restorationMaterial ? { restorationMaterial: prior.restorationMaterial } : {}),
            };
        actions.push({ action: "setToothSurface", patientId, tooth, surface, finding });
      }
    }
  }

  for (const item of accepted) {
    if (item.kind === "surface" && item.surface && item.finding && !blocksSurfaces(item.tooth) && !item.underCrown) {
      const priorCaries = cariesBeforeRestoration(item);
      if (priorCaries) {
        actions.push({
          action: "setToothSurface", patientId, tooth: item.tooth, surface: item.surface, finding: priorCaries,
          sourceActionId: item.id + ":diagnosis", historyTitle: surfaceHistoryTitle(item, priorCaries),
        });
      }
      const details = item.finding.condition === "restored" ? restorationDetailsFrom(item.sourceText) : null;
      const finalFinding: SurfaceFinding = item.finding.condition === "restored" ? {
        ...item.finding,
        restorationStage: item.finding.restorationStage ?? details?.restorationStage ?? null,
        // El material comprendido (el que se colocó) manda sobre la lectura por palabras de la frase.
        restorationMaterial: item.finding.restorationMaterial ?? details?.restorationMaterial ?? null,
      } : item.finding;
      actions.push({
        action: "setToothSurface", patientId, tooth: item.tooth, surface: item.surface, finding: finalFinding,
        sourceActionId: item.id + ":state", historyTitle: surfaceHistoryTitle(item, finalFinding),
        // La cita del dictado queda en el detalle del hito cuando se inactivó una caries con un material provisorio.
        ...(finalFinding.condition === "caries" && finalFinding.activity === "inactive" && finalFinding.restorationMaterial ? { historyDetail: (item.evidence || item.sourceText || "").slice(0, 280) } : {}),
      });
    }
  }
  return actions;
}

export type SavedNote = { id?: number; patientId: number; title: string; body: string };
export type SavedBudget = { id?: number; patientId: number; title: string; items: { label: string; amount: number }[]; isAlternative?: boolean; parentBudgetId?: number | null };

export function verifyDictationSave(input: {
  patientId: number;
  before: ChartSnapshot;
  note: { id?: number; title: string; body: string } | null;
  accepted: OdontogramChange[];
  budgets: BudgetChange[];
  /** Id del plan guardado de cada presupuesto aceptado, en el mismo orden (varias prestaciones comparten plan). */
  savedBudgetIds?: Array<number | undefined>;
  payments?: { amount: number; method: string; savedId?: number }[];
  appointments?: { day: string; time: string; reason: string; savedId?: number }[];
  perio?: { examId?: number; readings: { tooth: number; site: PerioSite; depth: number; bleeding: boolean; suppuration: boolean }[]; mobility: { tooth: number; grade: string; kind?: "furcacion" }[]; recessions?: { tooth: number; site: PerioSite; mm: number }[] } | null;
}, snapshot: {
  notes: SavedNote[];
  budgets: SavedBudget[];
  toothStatuses: Record<number, ChartSnapshot | undefined>;
  payments?: { id: number; patientId: number; amount: number; method: string }[];
  appointments?: { id: number; patientId: number; day: string; time: string; reason: string }[];
  periodontalExams?: Record<number, { id: number; teeth: Record<number, { sites?: Partial<Record<PerioSite, { depth: number | null; margin?: number | null; bleeding: boolean; suppuration: boolean }>>; mobility?: string; furcation?: string }> }[] | undefined>;
}): { ok: boolean; messages: string[] } {
  const messages: string[] = [];
  const errors: string[] = [];
  if (input.note) {
    const found = snapshot.notes.find((note) => note.patientId === input.patientId && (input.note?.id ? note.id === input.note.id : note.title === input.note?.title && note.body === input.note?.body));
    if (!found || found.title !== input.note.title || found.body !== input.note.body) errors.push("La evolución releída no coincide con el texto confirmado.");
    else messages.push("Evolución releída y coincide con el texto confirmado.");
  }
  const chart = snapshot.toothStatuses[input.patientId] ?? { teeth: {}, surfaces: {} };
  const acceptedStatus = new Map<number, string>();
  for (const item of input.accepted) {
    if (item.kind === "status" && item.status) acceptedStatus.set(item.tooth, item.status);
    if (item.kind === "crown" && item.foundation === "implant") {
      if (!acceptedStatus.has(item.tooth)) acceptedStatus.set(item.tooth, "Implante");
    } else if (item.kind === "crown") acceptedStatus.set(item.tooth, "Corona");
  }
  const toothIds = new Set<number>([...readTeeth(input.before).keys(), ...readTeeth(chart).keys(), ...acceptedStatus.keys()]);
  for (const tooth of toothIds) {
    const actual = statusOf(chart, tooth);
    const expected = acceptedStatus.get(tooth) ?? statusOf(input.before, tooth);
    if (actual !== expected && !(chart.extras?.[tooth] ?? []).includes(expected)) errors.push(`FDI ${formatFdi(tooth)} quedó «${actual}» y se esperaba «${expected}».`);
  }
  const skipped = surfacesNotApplied(input.before, input.accepted);
  errors.push(...skipped.map((entry) => entry.message));
  const checkedSurfaces = new Map<string, string>();
  for (const item of input.accepted) {
    if (item.kind === "crown" && item.material) {
      const crown = chart.crowns?.[item.tooth];
      if (!crown || crown.material !== item.material || (crown.shade || "") !== (item.shade || "") || (item.foundation === "implant" && crown.foundation !== "implant") || (item.foundation !== "implant" && crown.foundation === "implant")) errors.push(`La corona de FDI ${formatFdi(item.tooth)} no coincide al releer.`);
      else messages.push(`Corona FDI ${formatFdi(item.tooth)}: ${item.material}.`);
    }
    if (item.kind === "surface" && item.surface && item.finding && !skipped.some((entry) => entry.tooth === item.tooth)) {
      const key = `${item.tooth}:${item.surface}`;
      const signature = [item.finding.condition, item.finding.depth ?? "", item.finding.icdas ?? "", item.finding.activity ?? ""].join(":");
      const previous = checkedSurfaces.get(key);
      if (previous === "conflict") continue;
      if (previous !== undefined) {
        if (previous !== signature) {
          checkedSurfaces.set(key, "conflict");
          errors.push(`Hay más de una propuesta aceptada para la superficie ${item.surface} de FDI ${formatFdi(item.tooth)}. Elige una sola.`);
        }
        continue;
      }
      checkedSurfaces.set(key, signature);
      const actual = chart.surfaces?.[item.tooth]?.[item.surface];
      if (!actual || actual.condition !== item.finding.condition || (actual.depth ?? null) !== (item.finding.depth ?? null) || (actual.icdas ?? null) !== (item.finding.icdas ?? null) || (actual.activity ?? null) !== (item.finding.activity ?? null)) {
        errors.push(`La superficie ${item.surface} de FDI ${formatFdi(item.tooth)} no coincide al releer.`);
      } else messages.push(`Superficie ${item.surface} de FDI ${formatFdi(item.tooth)} confirmada.`);
    }
    if ((item.kind === "status" || item.kind === "crown") && !errors.some((error) => error.includes(formatFdi(item.tooth)))) {
      messages.push(`FDI ${formatFdi(item.tooth)}: ${acceptedStatus.get(item.tooth)}.`);
    }
  }
  input.budgets.forEach((item, index) => {
    const savedId = input.savedBudgetIds?.[index];
    const found = snapshot.budgets.find((budget) => budget.patientId === input.patientId && (savedId ? budget.id === savedId : budget.title === item.title && budget.items.some((line) => line.label === item.label && line.amount === item.amount)));
    const line = found?.items.find((entry) => entry.label === item.label && entry.amount === item.amount);
    if (!found || !line) errors.push(`El presupuesto «${item.label}» no aparece al releer.`);
    else messages.push(`Presupuesto «${item.label}» releído.`);
  });
  for (const item of input.payments ?? []) {
    const label = `$${item.amount.toLocaleString("es-CL")}`;
    const found = (snapshot.payments ?? []).find((pay) => pay.patientId === input.patientId && (item.savedId ? pay.id === item.savedId : pay.amount === item.amount && pay.method === item.method));
    if (!found || found.amount !== item.amount || found.method !== item.method) errors.push(`El pago de ${label} no aparece al releer.`);
    else messages.push(`Pago de ${label} releído.`);
  }
  for (const item of input.appointments ?? []) {
    const shown = item.day.split("-").reverse().join("-");
    const found = (snapshot.appointments ?? []).find((visit) => visit.patientId === input.patientId && (item.savedId ? visit.id === item.savedId : visit.day === shown && visit.time === item.time));
    if (!found || found.day !== shown || found.time !== item.time || found.reason !== item.reason) errors.push(`La cita del ${shown} ${item.time} no aparece al releer.`);
    else messages.push(`Cita del ${shown} a las ${item.time} releída.`);
  }
  if (input.perio && (input.perio.readings.length || input.perio.mobility.length || (input.perio.recessions?.length ?? 0))) {
    const exams = snapshot.periodontalExams?.[input.patientId] ?? [];
    const exam = input.perio.examId ? exams.find((entry) => entry.id === input.perio?.examId) : exams[0];
    const okReadings = exam && input.perio.readings.every((reading) => {
      const site = exam.teeth[reading.tooth]?.sites?.[reading.site];
      return site && site.depth === reading.depth && site.bleeding === reading.bleeding && site.suppuration === reading.suppuration;
    });
    const okMobility = exam && input.perio.mobility.every((item) => ((item.kind === "furcacion" ? exam.teeth[item.tooth]?.furcation : exam.teeth[item.tooth]?.mobility) ?? "") === item.grade);
    const okRecession = exam && (input.perio.recessions ?? []).every((item) => exam.teeth[item.tooth]?.sites?.[item.site]?.margin === -item.mm);
    if (!okReadings || !okMobility || !okRecession) errors.push("El sondaje dictado no coincide al releer el periodontograma.");
    else messages.push(`Periodontograma releído: ${input.perio.readings.length} sitio(s)${input.perio.mobility.length ? ` y ${input.perio.mobility.length} movilidad(es)` : ""}.`);
  }
  if (!errors.length && !messages.length) messages.push("No había cambios aceptados para guardar.");
  return { ok: errors.length === 0, messages: [...messages, ...errors] };
}

/** Frase citada entre «…» en una aclaración, sin el recorte final. */
export function clarificationQuote(question: string): string {
  const match = question.match(/«([^»]+)»/);
  return match ? match[1].replace(/…$/, "").trim() : "";
}

/**
 * Convierte las respuestas del profesional en líneas «Aclaración: <frase>: <respuesta>.»
 * que se agregan al texto y se vuelven a interpretar. Las respuestas vacías se omiten.
 */
export function answerLines(answers: { question: string; answer: string }[]): string[] {
  const lines: string[] = [];
  for (const { question, answer } of answers) {
    const clean = answer.replace(/\s+/g, " ").trim().replace(/[.。]+$/, "");
    if (!clean) continue;
    const quote = clarificationQuote(question).replace(/[:.]+$/, "");
    lines.push(quote ? `Aclaración: ${quote}: ${clean}.` : `Aclaración: ${clean}.`);
  }
  return lines;
}

/** Agrega las líneas de aclaración al texto revisado (sin repetir las ya presentes). */
export function withAnswers(text: string, lines: string[]): string {
  const base = text.trim();
  const fresh = lines.filter((line) => !base.includes(line));
  return fresh.length ? `${base}\n${fresh.join("\n")}` : base;
}

/** Examen periodontal nuevo con solo los sitios y movilidades dictados y aceptados. */
export function buildDictatedPerio(
  readings: { tooth: number; site: PerioSite; depth: number; bleeding: boolean; suppuration: boolean }[],
  mobility: { tooth: number; grade: string; kind?: "furcacion" }[],
  recessions: { tooth: number; site: PerioSite; mm: number }[] = [],
): Record<number, { sites: Partial<Record<PerioSite, { depth: number | null; margin: number | null; bleeding: boolean; suppuration: boolean }>>; mobility: string; furcation: string }> {
  const teeth: Record<number, { sites: Partial<Record<PerioSite, { depth: number | null; margin: number | null; bleeding: boolean; suppuration: boolean }>>; mobility: string; furcation: string }> = {};
  const entry = (tooth: number) => (teeth[tooth] ??= { sites: {}, mobility: "", furcation: "" });
  for (const reading of readings) entry(reading.tooth).sites[reading.site] = { depth: reading.depth, margin: null, bleeding: reading.bleeding, suppuration: reading.suppuration };
  for (const item of recessions) {
    const sites = entry(item.tooth).sites;
    sites[item.site] = { depth: sites[item.site]?.depth ?? null, margin: -item.mm, bleeding: sites[item.site]?.bleeding ?? false, suppuration: sites[item.site]?.suppuration ?? false };
  }
  for (const item of mobility) { if (item.kind === "furcacion") entry(item.tooth).furcation = item.grade; else entry(item.tooth).mobility = item.grade; }
  return teeth;
}

/**
 * «Falta: …» breve y opcional para la revisión. Nunca bloquea el guardado ni pide la ficha completa:
 * prioriza dinero (presupuesto/pagos), lo que se hará (plan) y los hallazgos; la próxima cita va al final.
 */
export function missingData(proposal: DictationProposal): string[] {
  const body = proposal.evolution?.body ?? "";
  const plan = (proposal.procedures?.length ?? 0) > 0 || /^(?:Plan de tratamiento|Procedimientos realizados|Indicaciones)$/m.test(body);
  const next = (proposal.appointments?.length ?? 0) > 0 || /^Próxima cita$/m.test(body);
  const missing: string[] = [];
  if (!plan) missing.push("Plan: ¿qué se hará y en qué pieza?");
  // Sin «Hallazgos: ¿alguna pieza…?»: el odontograma es opcional al evolucionar (Luis, 15-dic-2026: «no obligues a llenar todo el odontograma»).
  if (!next) missing.push("Próxima cita: ¿cuándo vuelve?");
  return missing;
}
