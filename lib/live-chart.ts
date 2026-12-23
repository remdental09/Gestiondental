import { ALL_TOOTH_STATUSES, EXFOLIATED_PERMANENT_ERROR, statusAllowedForTooth } from "./tooth-status.ts";
import { chileToFdiTooth, formatFdiTooth, isFdiTooth } from "./tooth-numbering.ts";
import { nizaToothLabel, untaggedTooth } from "./dental-numbering-preference.ts";

// Odontograma por voz, por piezas (pedido de Luis, 10-dic-2026): casi nunca se llena el odontograma completo, solo lo
// que se va a trabajar. Niza no recorre los 32 dientes uno por uno: pregunta abierto «¿qué piezas y qué les marco?»,
// acepta varias piezas en una respuesta, lee el resumen completo y, con un solo «sí» hablado, lo guarda todo.
// Cada cambio pasa por las mismas funciones del servidor de siempre (set_tooth_status / set_tooth_surface), con sus reglas.

export const liveChartNames = new Set(["mark_teeth"]);

/** askVoiceConfirmation corta en 400 caracteres: un resumen más largo no se confirma (se pide dividir en tandas). */
export const TOOTH_MARKS_MAX_QUESTION = 390;

export const CHART_OPEN_QUESTION = "¿Qué piezas quieres marcar y qué les hago?";

export const LIVE_CHART_INSTRUCTION = "Odontograma por piezas: cuando pida entrar, llenar, editar o trabajar el odontograma de un paciente, ábrelo con open_patient_record tab odontograma y pregunta abierto «" + CHART_OPEN_QUESTION + "». Nunca recorras las piezas una por una ni preguntes por las 32: el profesional marca solo lo que va a trabajar. Si en la misma frase ya dijo piezas y qué marcar, no preguntes: ve directo. Acepta varias piezas en una respuesta («la 14 caries oclusal en dentina, la 36 corona y la 46 ausente») y pásalas juntas a mark_teeth en changes, con la pieza tal como la dijo (sin convertirla); si varias piezas llevan lo mismo («pieza 1, 2, 4, 5, 7 y 8 sanas»), un solo cambio con teeth y status «Sin hallazgos». mark_teeth arma el resumen y devuelve needsVoiceConfirmation: léelo una vez completo y, con su «sí», repite la llamada con confirmationId; se guarda todo junto, sin preguntar pieza por pieza. Si devuelve questions, pregunta solo eso (por ejemplo la profundidad de una caries o qué marcar en una pieza que nombró sin decir qué) y vuelve a llamar con lo que falte. Al terminar responde corto («Marcadas.») y pregunta «¿Algo más?»; si dice que no, listo. Si una pieza falla (failed), di cuál y por qué con su message. Si devuelve tooLong, divide en tandas. Lo que mark_teeth no cubre (material de corona, causa de la ausencia, quitar un estado) va pieza a pieza con set_tooth_status (crownMaterial, missingReason, remove=true). Si es el dictado de una evolución con piezas, sigue el flujo de la evolución (revisor de la ficha), no mark_teeth.";

const SURFACE_WORDS: [RegExp, string][] = [
  [/^(v|b|vestibular(es)?|bucal(es)?|labial(es)?)$/, "V"],
  [/^(p|l|palatin[ao]s?|lingual(es)?)$/, "P"],
  [/^(m|mesial(es)?)$/, "M"],
  [/^(d|distal(es)?)$/, "D"],
  [/^(o|i|oclusal(es)?|incisal(es)?)$/, "O"],
];
const SURFACE_NAMES: Record<string, string> = { V: "vestibular", P: "palatina o lingual", M: "mesial", D: "distal", O: "oclusal" };
const LETTER_SURFACES: Record<string, string> = { V: "V", B: "V", P: "P", L: "P", M: "M", D: "D", O: "O", I: "O" };

const CONDITIONS = ["sound", "caries", "restored", "sealant", "other_restoration"] as const;
const CONDITION_NAMES: Record<string, string> = { sound: "sana", caries: "caries", restored: "obturada", sealant: "sellante", other_restoration: "otra restauración" };
const DEPTHS = ["esmalte", "dentina_superficial", "dentina_profunda", "pulpar"] as const;
const DEPTH_NAMES: Record<string, string> = { esmalte: "en esmalte", dentina_superficial: "en dentina superficial", dentina_profunda: "en dentina profunda", pulpar: "con compromiso pulpar" };
const MATERIALS = ["Resina compuesta", "Vidrio ionómero", "Amalgama", "Cavit", "IRM", "Eugenato", "Otro"] as const;

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Pieza dicha: con punto o coma es FDI (2.6); si nombró el sistema (numbering), ese; un número suelto sigue la nomenclatura de Configuración. */
export function spokenTooth(value: unknown, numbering?: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const token = String(value).trim().replace(/^pieza\s+/i, "");
  const dotted = token.match(/^([1-8])\s*(?:[.,]|punto)\s*([1-8])$/i);
  if (dotted) { const tooth = Number(dotted[1]) * 10 + Number(dotted[2]); return isFdiTooth(tooth) ? tooth : null; }
  if (numbering === "fdi") { const tooth = Number(token); return /^\d{2}$/.test(token) && isFdiTooth(tooth) ? tooth : null; }
  if (numbering === "chile") return chileToFdiTooth(token);
  return untaggedTooth(token);
}

const STATUS_ALIASES: [RegExp, string][] = [
  [/^(sanas?|sanos?|sin hallazgos?|normal(es)?|bien)$/, "Sin hallazgos"],
  [/^(ausentes?|perdidas?|faltantes?|no esta|no estan)$/, "Ausente"],
  [/^(coronas?)$/, "Corona"],
  [/^(implantes?)$/, "Implante"],
  [/^(exodoncia|exodoncia indicada|para extraer|extraccion|indicacion de exodoncia)$/, "Indicación de exodoncia"],
  [/^(sin erupcionar|no erupcionad[ao]s?|incluid[ao]s?)$/, "Sin erupcionar"],
  [/^(exfoliad[ao]s?)$/, "Exfoliado"],
];

/** Estado dicho: el nombre de la app tal cual, o lo habitual en voz («sanas», «ausentes», «para extraer»). */
export function spokenStatus(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  const exact = ALL_TOOTH_STATUSES.find(status => plain(status) === plain(value));
  if (exact) return exact;
  return STATUS_ALIASES.find(([pattern]) => pattern.test(plain(value)))?.[1] ?? value.trim();
}

/** Caras dichas: «oclusal», «mesial y distal», «MOD», ["V","P"]. Devuelve letras V/P/M/D/O sin repetir, o null si algo no se entiende. */
export function spokenSurfaces(value: unknown): string[] | null {
  const parts = (Array.isArray(value) ? value : [value]).flatMap(item => typeof item === "string" ? plain(item).replace(/\b(palatin[ao]s?|lingual(es)?)\s+o\s+(palatin[ao]s?|lingual(es)?)\b/g, "palatina").replace(/\b(oclusal|incisal)\s+o\s+(oclusal|incisal)\b/g, "oclusal").split(/\s*(?:,|\by\b|\be\b|\s)\s*/) : []).filter(Boolean);
  const found: string[] = [];
  for (const part of parts) {
    const word = SURFACE_WORDS.find(([pattern]) => pattern.test(part));
    if (word) { found.push(word[1]); continue; }
    if (/^[vbplmdoi]{2,5}$/.test(part)) { for (const letter of part.toUpperCase()) found.push(LETTER_SURFACES[letter]); continue; }
    return null;
  }
  return found.length ? [...new Set(found)] : null;
}

export type ToothAction = { name: "set_tooth_status" | "set_tooth_surface"; args: Record<string, unknown> };
export type ToothMarkPlan = { actions: ToothAction[]; lines: string[]; questions: string[] };

const toothLabel = (tooth: number) => nizaToothLabel(tooth);

/** Convierte lo dictado en cambios del odontograma. Lo que falta o no se entiende vuelve como pregunta, sin adivinar. */
export function planToothMarks(input: Record<string, unknown>): ToothMarkPlan {
  const patientId = Number(input.patientId);
  const fullName = typeof input.fullName === "string" ? input.fullName.trim() : "";
  const identity = Object.fromEntries(["identityBirthDate", "identityRut"].filter(key => typeof input[key] === "string" && (input[key] as string).trim()).map(key => [key, input[key]]));
  const changes = Array.isArray(input.changes) ? input.changes.slice(0, 32) : [];
  const actions: ToothAction[] = [], lines: string[] = [], questions: string[] = [];
  // «Pieza 1, 2, 4, 5, 7 y 8 sanas»: un mismo cambio para varias piezas (teeth) se abre en una entrada por pieza.
  const expanded = changes.flatMap(raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const change = raw as Record<string, unknown>;
    const teeth = Array.isArray(change.teeth) ? change.teeth.filter(item => typeof item === "string" || typeof item === "number") : [];
    return teeth.length ? teeth.slice(0, 52).map(tooth => ({ ...change, tooth })) : [change];
  });
  const entries: { label: string; detail: string }[] = [];
  for (const change of expanded) {
    const tooth = spokenTooth(change.tooth, change.numbering);
    if (!tooth) { questions.push(`No entendí la pieza «${String(change.tooth ?? "")}»: ¿cuál es, y en FDI o en numeración chilena?`); continue; }
    const label = toothLabel(tooth);
    const base = { patientId, fullName, ...identity, toothFDI: tooth };
    const status = spokenStatus(change.status);
    const hasSurfaces = change.surfaces !== undefined && change.surfaces !== null && change.surfaces !== "";
    if (!status && !hasSurfaces) { questions.push(`¿Qué le marco a la pieza ${label}?`); continue; }
    if (status) {
      if (!ALL_TOOTH_STATUSES.includes(status)) questions.push(`No reconozco el estado «${status}» para la pieza ${label}: ¿cuál es?`);
      else if (!statusAllowedForTooth(status, tooth)) questions.push(`Pieza ${label}: ${EXFOLIATED_PERMANENT_ERROR}`);
      else { actions.push({ name: "set_tooth_status", args: { ...base, status } }); entries.push({ label, detail: status.toLowerCase() }); }
    }
    if (!hasSurfaces) continue;
    const surfaces = spokenSurfaces(change.surfaces);
    const condition = typeof change.condition === "string" ? change.condition : "";
    if (!surfaces) { questions.push(`¿Qué caras de la pieza ${label}? (vestibular, palatina o lingual, mesial, distal, oclusal)`); continue; }
    const where = surfaces.map(surface => SURFACE_NAMES[surface]).join(", ");
    if (!(CONDITIONS as readonly string[]).includes(condition)) { questions.push(`¿Qué le marco en ${where} de la pieza ${label}: caries, obturación, sellante u otra restauración?`); continue; }
    const depth = typeof change.depth === "string" ? change.depth : "";
    if (condition === "caries" && !(DEPTHS as readonly string[]).includes(depth)) { questions.push(`¿Qué profundidad tiene la caries ${where} de la pieza ${label}: esmalte, dentina superficial, dentina profunda o pulpar?`); continue; }
    const material = typeof change.restorationMaterial === "string" && (MATERIALS as readonly string[]).includes(change.restorationMaterial) ? change.restorationMaterial : "";
    const stage = change.restorationStage === "provisional" || change.restorationStage === "definitive" ? change.restorationStage : "";
    const finding: Record<string, unknown> = { condition };
    if (condition === "caries") finding.depth = depth;
    if (condition === "restored" || condition === "other_restoration") { if (material) finding.restorationMaterial = material; if (stage) finding.restorationStage = stage; }
    for (const surface of surfaces) actions.push({ name: "set_tooth_surface", args: { ...base, surface, finding: { ...finding } } });
    const detail = [CONDITION_NAMES[condition], condition === "caries" ? DEPTH_NAMES[depth] : "", material ? "de " + material.toLowerCase() : "", stage === "provisional" ? "provisoria" : ""].filter(Boolean).join(" ");
    entries.push({ label, detail: `${where}: ${detail}` });
  }
  // Piezas con el mismo cambio van juntas: «piezas 1.8 (1), 1.7 (2) y 1.5 (4): sin hallazgos».
  const groups = new Map<string, string[]>();
  for (const entry of entries) groups.set(entry.detail, [...(groups.get(entry.detail) ?? []), entry.label]);
  for (const [detail, labels] of groups) lines.push(`${labels.length > 1 ? "piezas " + labels.slice(0, -1).join(", ") + " y " + labels[labels.length - 1] : "pieza " + labels[0]}${detail.includes(":") ? ", " : ": "}${detail}`);
  if (!changes.length) questions.push(CHART_OPEN_QUESTION);
  return { actions, lines, questions };
}

/** La pregunta hablada: todo el resumen de una vez, para un solo «sí». */
export function describeToothMarks(plan: ToothMarkPlan, fullName?: string): string {
  const who = fullName && fullName.trim() ? " a " + fullName.trim() : "";
  return `Voy a marcar${who}: ${plan.lines.join("; ")}. ¿Lo guardo?`;
}

export const liveChartFunctions = [{
  type: "function" as const, name: "mark_teeth", strict: false,
  description: "Marca en el odontograma varias piezas de una vez, solo las que el profesional nombró (no recorre las 32). Cada cambio: tooth tal como lo dijo, sin convertir («14», «2.6»; un número suelto sigue la nomenclatura configurada) y status (estado general) o surfaces + condition (caras). Devuelve el resumen para confirmar todo con un solo «sí» hablado (needsVoiceConfirmation); si falta algo, devuelve questions para preguntar solo eso. Guarda con las reglas de siempre y relee el odontograma.",
  parameters: { type: "object", properties: {
    patientId: { type: "integer", minimum: 1, description: "ID de la ficha (si se omite, la ficha abierta)" },
    fullName: { type: "string", description: "Nombre tal como figura en la ficha" },
    identityBirthDate: { type: "string", description: "Fecha de nacimiento para distinguir homónimos, si el servidor la pide" },
    identityRut: { type: "string", description: "RUT para distinguir homónimos, si el servidor lo pide" },
    changes: { type: "array", maxItems: 32, description: "Una entrada por pieza nombrada, en el orden dictado", items: { type: "object", properties: {
      tooth: { type: "string", description: "Pieza tal como la dijo, sin convertir (14, 2.6)" },
      teeth: { type: "array", items: { type: "string" }, maxItems: 32, description: "Varias piezas con el mismo cambio («pieza 1, 2, 4, 5, 7 y 8 sanas» → [\"1\",\"2\",\"4\",\"5\",\"7\",\"8\"]); en vez de tooth" },
      numbering: { type: "string", enum: ["chile", "fdi"], description: "Solo si nombró el sistema («FDI 14», «chilena 14»)" },
      status: { type: "string", description: "Estado general: " + ALL_TOOTH_STATUSES.join(", ") + ". «Sanas» = Sin hallazgos." },
      surfaces: { type: "array", items: { type: "string" }, description: "Caras dichas: vestibular, palatina/lingual, mesial, distal, oclusal/incisal, o letras (MOD)" },
      condition: { type: "string", enum: [...CONDITIONS], description: "Hallazgo en esas caras" },
      depth: { type: "string", enum: [...DEPTHS], description: "Profundidad de la caries, solo si la dijo" },
      restorationMaterial: { type: "string", enum: [...MATERIALS] },
      restorationStage: { type: "string", enum: ["provisional", "definitive"] },
    }, additionalProperties: false } },
  }, required: ["fullName", "changes"], additionalProperties: false },
}];

/** Resultado para Niza tras guardar: qué quedó y qué pieza falló (con el motivo del servidor). */
export function summarizeToothMarks(actions: ToothAction[], results: unknown[]) {
  const failed: { tooth: string; surface?: string; message: string }[] = [];
  let applied = 0;
  actions.forEach((action, index) => {
    const result = results[index] && typeof results[index] === "object" ? results[index] as Record<string, unknown> : {};
    if (result.saved === true) { applied += 1; return; }
    const message = [result.error, result.message, Array.isArray(result.invalidFields) ? "Revisar: " + result.invalidFields.join(", ") : ""].find(text => typeof text === "string" && text) as string | undefined;
    failed.push({ tooth: toothLabel(Number(action.args.toothFDI)), ...(action.args.surface ? { surface: SURFACE_NAMES[String(action.args.surface)] } : {}), message: message || "No se pudo comprobar el guardado." });
  });
  return {
    saved: failed.length === 0 && applied > 0, applied, failed,
    // Cada pieza se relee al guardarla (persistMcpToothStatus/Surface); el grupo queda verificado solo si todas lo están.
    verified: failed.length === 0 && applied > 0 && results.every(result => !!result && typeof result === "object" && (result as Record<string, unknown>).verified === true),
    message: failed.length ? `Quedaron ${applied} de ${actions.length} cambios; di cuáles fallaron y por qué.` : `Guardé los ${applied} cambios en el odontograma. Responde corto («Marcadas.») y pregunta «¿Algo más?».`,
  };
}
