import { CONSENT_TEMPLATES, consentTemplateById, consentTemplateContent } from "./consent-templates.ts";
import { VOICE_CONFIRM_PROPERTY } from "./live-voice-confirm.ts";
import { fold, numberRuns } from "./dictation/spoken.ts";
import { DOSE_UNITS, DOSE_UNIT_KEYS, MEDICATION_MAX, TIME_UNITS, VIAS, autoQuantityText, medicationDosis, medicationLine, parseAmount, type ClinicalDocumentContent, type Medication } from "./clinical-documents.ts";

// Documentos de la ficha guiados por voz (Niza): receta, receta magistral, orden, certificado y consentimiento. El dentista tiene los guantes puestos: Niza abre el documento de la
// ficha abierta, escribe lo dictado, pregunta solo lo que falta (en orden), lee el documento completo y lo guarda
// cuando el profesional lo confirma. Aquí está la parte pura (sin pantalla): entender lo dictado, mezclarlo con lo
// que ya está escrito, decidir la próxima pregunta y armar la lectura final. Nada de esto receta por su cuenta:
// el medicamento, la dosis y la duración los dice siempre el profesional.

export const LIVE_DOCUMENT_KINDS = ["receta", "receta_magistral", "orden", "certificado", "consentimiento"] as const;
export type LiveDocumentKind = typeof LIVE_DOCUMENT_KINDS[number];
export const isLiveDocumentKind = (value: unknown): value is LiveDocumentKind => typeof value === "string" && (LIVE_DOCUMENT_KINDS as readonly string[]).includes(value);

/** Únicamente comandos aislados e inequívocos de crear/abrir un formulario nuevo. */
export function explicitNewDocumentKind(utterance:string):LiveDocumentKind|undefined {
  if(/[¿?]/.test(utterance))return undefined;
  const clean=fold(utterance).toLowerCase().replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim().replace(/^(?:niza|nisa) /,"").replace(/ por favor$/,"");
  const match=clean.match(/^(?:(necesito|quiero|abre|abreme|crea|creame|haz|hazme|hacer|crear|abrir) )?(?:(?:un|una) )?(?:(nuevo|nueva|otro|otra) )?(receta magistral|receta medica|receta|certificado medico|certificado|orden de examenes|orden de procedimientos|orden|consentimiento informado|consentimiento)(?: (nuevo|nueva))?$/);
  if(!match || (!match[2]&&!match[4]&&!/^(?:necesito|quiero|crea|creame|haz|hazme|hacer|crear)$/.test(match[1]??"")))return undefined;
  const doc=match[3];
  return doc==="receta magistral"?"receta_magistral":doc.startsWith("receta")?"receta":doc.startsWith("certificado")?"certificado":doc.startsWith("orden")?"orden":"consentimiento";
}
/** Las órdenes de apertura jamás autorizan leer folios ni guardar, emitir, imprimir o enviar. */
export function newDocumentArgs(args:Record<string,unknown>,kind:LiveDocumentKind,activePatientId?:number):Record<string,unknown>{
  return {kind,newDraft:true,patientId:args.patientId??activePatientId};
}
export const newDocumentConflict=(args:Record<string,unknown>)=>args.newDraft===true&&(args.list===true||args.save===true||args.emit===true||args.email===true||args.print===true||args.downloadPdf===true||args.documentId!==undefined);

type FlowStep = { key: string; question: string; required?: boolean; label: string };
/**
 * Campos que Niza pregunta uno a uno, en este orden (los mismos del formulario). Los no obligatorios se pueden
 * saltar («sin observaciones»). Certificado: motivo → observaciones → vigencia (pedido de Luis).
 * La receta médica pregunta sus medicamentos (ver MEDICATION_ORDER); sus instrucciones se escriben solo si las dicta.
 */
export const DOCUMENT_FLOW: Record<LiveDocumentKind, FlowStep[]> = {
  receta: [],
  receta_magistral: [
    { key: "prescripcion", label: "fórmula", required: true, question: "¿Cuál es la fórmula? Componentes, concentración, forma farmacéutica y cantidad total." },
    { key: "instrucciones", label: "instrucciones", question: "¿Instrucciones al paciente (modo de uso, frecuencia y duración)? Si no hay, di «sin instrucciones»." },
  ],
  orden: [
    { key: "diagnostico", label: "diagnóstico o justificación", question: "¿Cuál es el diagnóstico o la justificación clínica? Si no la pones, di «sin diagnóstico»." },
    { key: "examenes", label: "exámenes", required: true, question: "¿Qué exámenes o procedimientos pides?" },
    { key: "observaciones", label: "observaciones", question: "¿Alguna indicación para quien realiza el examen? Si no hay, di «sin observaciones»." },
  ],
  certificado: [
    { key: "motivo", label: "motivo", required: true, question: "¿Cuál es el motivo del certificado?" },
    { key: "observaciones", label: "observaciones", question: "¿Alguna observación que quieras dejar consignada? Si no hay, di «sin observaciones»." },
    { key: "vigencia", label: "vigencia", question: "¿Qué fecha o vigencia lleva? Si no corresponde, di «sin vigencia»." },
  ],
  consentimiento: [
    { key: "procedimiento", label: "procedimiento", required: true, question: "¿Qué procedimiento se propone?" },
    { key: "descripcion", label: "descripción y alcance", question: "¿Qué se realizará y qué queda fuera?" },
    { key: "riesgos", label: "riesgos", question: "¿Qué riesgos y posibles complicaciones anoto?" },
    { key: "alternativas", label: "alternativas", question: "¿Qué alternativas y consecuencias de no tratar anoto?" },
    { key: "declaracion", label: "declaraciones", question: "¿Algún acuerdo o declaración específica? Si no hay, di «sin declaraciones»." },
  ],
};
/** Campos de texto que la herramienta acepta por tipo (los del flujo más las instrucciones de la receta). */
const documentFields = (kind: LiveDocumentKind) => kind === "receta" ? ["instrucciones", "prescripcion"] : DOCUMENT_FLOW[kind].map(step => step.key);
const KIND_TITLE: Record<LiveDocumentKind, string> = { receta: "Receta", receta_magistral: "Receta magistral", orden: "Orden médica", certificado: "Certificado", consentimiento: "Consentimiento informado" };
const MEDICATION_QUESTION: Record<string, string> = {
  nombre: "¿Qué medicamento y en qué concentración?",
  dosis: "¿Cuánto por toma? (por ejemplo, 1 comprimido)",
  cada: "¿Cada cuántas horas?",
  duracion: "¿Por cuántos días?",
  via: "¿Por qué vía? (oral, sublingual, tópica, enjuague bucal…)",
};
export const MEDICATION_ORDER = ["nombre", "dosis", "cada", "duracion", "via"] as const;
const FIELD_LABEL: Record<string, string> = { ...Object.fromEntries(Object.values(DOCUMENT_FLOW).flat().map(step => [step.key, step.label])), instrucciones: "instrucciones al paciente", prescripcion: "prescripción" };

/** Fila nueva dictada: sin la posología por defecto del formulario (1 comprimido), para que Niza la pregunte. */
export const voiceMedication = (): Medication => ({ nombre: "", dosis: "", via: "", cantidad: "", posologia: "", unidad: "", cada: "", cadaUnidad: "hora", duracion: "", duracionUnidad: "día", indicaciones: "" });

// Palabras dichas → unidad de posología del formulario.
const UNIT_WORDS: Array<[RegExp, string]> = [
  [/^(?:comprimidos?|comp|pastillas?|pildoras?)$/, "comprimido"],
  [/^(?:capsulas?|caps)$/, "cápsula"],
  [/^tabletas?$/, "tableta"],
  [/^sobres?$/, "sobre"],
  [/^gotas?$/, "gota"],
  [/^(?:ml|mililitros?|cc|centimetros? cubicos?)$/, "ml"],
  [/^(?:cucharaditas?)$/, "cucharadita"],
  [/^(?:enjuagues?|buches?|colutorios?)$/, "enjuague"],
  [/^(?:aplicaciones?|aplicacion)$/, "aplicación"],
  [/^(?:puffs?|inhalaciones?)$/, "puff"],
  [/^ampollas?$/, "ampolla"],
  [/^parches?$/, "parche"],
  [/^supositorios?$/, "supositorio"],
  [/^unidad(?:es)?$/, "unidad"],
];
const UNIT_PATTERN = "comprimidos?|comp|pastillas?|pildoras?|capsulas?|caps|tabletas?|sobres?|gotas?|ml|mililitros?|cc|cucharaditas?|enjuagues?|buches?|colutorios?|aplicaciones?|aplicacion|puffs?|inhalaciones?|ampollas?|parches?|supositorios?|unidad(?:es)?";
const unitKey = (word: string) => UNIT_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? "";
const TIME_WORDS: Array<[RegExp, string]> = [[/^(?:horas?|hrs?|h)$/, "hora"], [/^dias?$/, "día"], [/^semanas?$/, "semana"], [/^mes(?:es)?$/, "mes"], [/^anos?$/, "año"]];
const timeKey = (word: string) => TIME_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? "";
const TIME_PATTERN = "horas?|hrs?|h|dias?|semanas?|mes(?:es)?|anos?";

const FRACTIONS: Record<string, string> = { medio: "0.5", media: "0.5", "un cuarto": "0.25", "uno y medio": "1.5", "una y media": "1.5" };
const VIA_BY_FOLD = new Map(VIAS.map(via => [fold(via), via]));

// Vía de administración dicha (17-dic-2026, Luis: «no encontraba la vía de administrar»). Antes solo se entendían las
// palabras exactas del formulario en femenino («tópica», «subcutánea»): «tópico», «por boca», «enjuague» o
// «bajo la lengua» quedaban como NOMBRE del medicamento (pisando el ya dictado) y la vía seguía vacía, así que Niza
// volvía a preguntarla una y otra vez.
/** Formas que se reconocen dentro de una pauta completa sin confundirse con el nombre del medicamento. */
const VIA_IN_DICTATION: Array<[RegExp, string]> = [
  [/\benjuagues? bucal(?:es)?\b/, "enjuague bucal"],
  [/\b(?:sublingual|bajo la lengua|debajo de la lengua)\b/, "sublingual"],
  [/\b(?:topic[ao]s?|topicamente)\b/, "tópica"],
  [/\b(?:oral(?:mente)?|por (?:la )?boca)\b/, "oral"],
  [/\bbucal\b/, "bucal"],
  [/\bintramuscular\b/, "intramuscular"],
  [/\b(?:intravenos[ao]|endovenos[ao])\b/, "intravenosa"],
  [/\bsubcutane[ao]\b/, "subcutánea"],
  [/\b(?:nasal|intranasal)\b/, "nasal"],
  [/\b(?:ocular|oftalmic[ao])\b/, "ocular"],
  [/\botic[ao]\b/, "ótica"],
  [/\brectal\b/, "rectal"],
  [/\btransdermic[ao]\b/, "transdérmica"],
  [/\b(?:inhalatori[ao]|inhalad[ao])\b/, "inhalatoria"],
  [/\bvaginal\b/, "vaginal"],
];
/** Formas que solo valen cuando la respuesta es únicamente la vía («enjuague», «en gel», «local», «tomado»). */
const VIA_ANSWER: Array<[RegExp, string]> = [
  [/^(?:(?:en )?enjuagues?|colutorios?|buches?|gargaras?|(?:en )?colutorio)$/, "enjuague bucal"],
  [/^(?:local(?:mente)?|(?:en )?(?:gel|crema|pomada|unguento)|(?:sobre|en) (?:la )?(?:encia|lesion|zona|piel|mucosa)|cutane[ao]|aplicad[ao])$/, "tópica"],
  [/^(?:tomad[ao]|por boca|boca|vo|v o|tragad[ao]|en (?:comprimidos?|capsulas?|pastillas?))$/, "oral"],
  [/^(?:im|i m)$/, "intramuscular"],
  [/^(?:en la vena|vena|ev|e v|iv|i v)$/, "intravenosa"],
  [/^(?:nebulizacion|nebulizad[ao]|nebulizador)$/, "nebulización"],
  [/^(?:parches?|en parches?)$/, "transdérmica"],
  [/^(?:gotas en (?:los |el )?ojos?|en (?:los |el )?ojos?)$/, "ocular"],
  [/^(?:gotas en (?:los |el )?oidos?|en (?:los |el )?oidos?)$/, "ótica"],
];

/** «Inyectable» no dice la vía: hay que preguntar cuál (intramuscular, intravenosa o subcutánea). */
const INJECTION_ONLY = /^(?:(?:via|por via|es|la via es)\s+)*(?:inyectables?|inyeccion(?:es)?|inyectad[ao]|en inyeccion|parenteral)$/;
export const vagueInjection = (text: unknown) => INJECTION_ONLY.test(fold(String(text ?? "")).replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim());
const INJECTION_QUESTION = "«Inyectable» no indica la vía: pregunta si es intramuscular, intravenosa o subcutánea.";

/**
 * Vía dicha → una de las del formulario. `answer` = la frase es solo la respuesta a «¿por qué vía?»: admite además
 * «enjuague», «local», «en gel», «tomado», «inyectable». Devuelve "" si no la reconoce.
 */
export function spokenVia(text: unknown, answer = false): string {
  const said = fold(String(text ?? "")).replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!said) return "";
  const exact = VIA_BY_FOLD.get(said);
  if (exact) return exact;
  // Muletillas de la respuesta: «vía oral», «por vía tópica», «la vía es oral», «es oral», «oral nomás».
  const bare = said
    .replace(/^(?:(?:ya|ok|bueno|eh|ah|si|la|el|es|seria|va a ser|sera|por|via|de|administracion|administrar|anota|pon(?:le)?|que sea)\s+)+/g, "")
    .replace(/\s+(?:no mas|nomas|nada mas|por favor|gracias)$/g, "")
    .trim();
  if (VIA_BY_FOLD.has(bare)) return VIA_BY_FOLD.get(bare)!;
  if (!answer) return VIA_IN_DICTATION.find(([pattern]) => pattern.test(bare))?.[1] ?? "";
  const hit = VIA_ANSWER.find(([pattern]) => pattern.test(bare));
  if (hit) return hit[1];
  // Como respuesta, la frase entera es la vía (con «en la encía» o «sobre la lesión» detrás, a lo más):
  // «amoxicilina 500 mg vía oral» no es una respuesta, es otro medicamento.
  for (const [pattern, via] of VIA_IN_DICTATION) {
    const match = pattern.exec(bare);
    if (match?.index === 0 && /^(?:\s+(?:en|sobre|a nivel de)\b.*)?$/.test(bare.slice(match[0].length))) return via;
  }
  return "";
}

/** Cifras dichas con palabras → con números («quinientos» → 500, «cada ocho horas» → cada 8 horas). Las fracciones van antes. */
export function digitsFromWords(text: string): string {
  let out = ` ${fold(text).replace(/\s+/g, " ").trim()} `;
  for (const [words, value] of Object.entries(FRACTIONS).sort((a, b) => b[0].length - a[0].length)) out = out.replace(new RegExp(` ${words} `, "g"), ` ${value} `);
  out = out.trim();
  const runs = numberRuns(out).filter(run => run.spoken).reverse();
  for (const run of runs) {
    // «un comprimido», «una cápsula» = 1; «un» suelto delante de otra palabra también es cantidad en una pauta.
    out = out.slice(0, run.start) + String(run.value) + out.slice(run.end);
  }
  return out.replace(/(\d),(\d)/g, "$1.$2");
}

export type SpokenMedication = Partial<Pick<Medication, "nombre" | "posologia" | "unidad" | "cada" | "cadaUnidad" | "duracion" | "duracionUnidad" | "via" | "indicaciones">>;

const INDICATION_PHRASES: Array<[RegExp, string]> = [
  [/\b(?:despues de (?:las |cada )?comidas?|con (?:las )?comidas?|con alimentos?)\b/, "Tomar después de las comidas"],
  [/\ben ayunas\b/, "Tomar en ayunas"],
  [/\b(?:si (?:hay |tiene |presenta )?dolor|en caso de dolor|sos)\b/, "Solo si hay dolor"],
  [/\bantes de (?:las )?comidas?\b/, "Tomar antes de las comidas"],
  [/\bsin tragar\b|\bno tragar\b/, "No tragar"],
];

/**
 * Entiende una pauta dicha: «amoxicilina 500 mg, 1 cápsula cada 8 horas por 7 días vía oral». Devuelve solo lo que oyó;
 * lo que no dijo queda sin llenar para que Niza lo pregunte. La concentración (500 mg) queda en el nombre.
 */
export function parseSpokenMedication(text: string): SpokenMedication {
  const said = digitsFromWords(String(text ?? "").slice(0, 400)).replace(/[;:]/g, ",");
  if (!said.trim()) return {};
  const found: SpokenMedication = {};
  const cuts: number[] = [];
  const note = (index: number | undefined) => { if (index !== undefined && index >= 0) cuts.push(index); };

  const every = new RegExp(`\\bcada (\\d+(?:\\.\\d+)?)?\\s*(${TIME_PATTERN})?\\b`).exec(said);
  if (every && (every[1] || every[2])) {
    found.cada = every[1] ?? "1";
    found.cadaUnidad = every[2] ? timeKey(every[2]) : "hora";
    note(every.index);
  } else {
    const times = /\b(\d+) veces? (?:al|por) dia\b/.exec(said);
    if (times && Number(times[1]) > 0 && 24 % Number(times[1]) === 0) { found.cada = String(24 / Number(times[1])); found.cadaUnidad = "hora"; note(times.index); }
    else {
      const daily = /\b(?:una vez al dia|1 vez al dia|al dia|diari[oa])\b/.exec(said);
      if (daily) { found.cada = "1"; found.cadaUnidad = "día"; note(daily.index); }
    }
  }
  const length = new RegExp(`\\b(?:por|durante|x) (\\d+(?:\\.\\d+)?) (${TIME_PATTERN})\\b`).exec(said);
  if (length) { found.duracion = length[1]; found.duracionUnidad = timeKey(length[2]); note(length.index); }
  const dose = new RegExp(`\\b(\\d+(?:\\.\\d+)?) (${UNIT_PATTERN})\\b`).exec(said);
  if (dose) { found.posologia = dose[1]; found.unidad = unitKey(dose[2]); note(dose.index); }
  // La vía: la primera forma reconocida corta el nombre ahí (y también «vía»/«por vía» delante de ella).
  const routes = VIA_IN_DICTATION.map(([pattern, via]) => ({ via, match: pattern.exec(said) })).filter(item => item.match).sort((a, b) => a.match!.index - b.match!.index);
  const lead = /\b(?:la via es|por via|via)\b/.exec(said);
  if (routes.length) { found.via = routes[0].via; note(lead && lead.index < routes[0].match!.index ? lead.index : routes[0].match!.index); }
  else if (lead) note(lead.index);
  const indications = INDICATION_PHRASES.filter(([pattern]) => pattern.test(said));
  if (indications.length) { found.indicaciones = indications.map(([, value]) => value).join(". "); for (const [pattern] of indications) note(pattern.exec(said)?.index); }

  // Nombre: lo que va antes de la pauta, sin muletillas («receta», «tomar», «de»).
  const end = cuts.length ? Math.min(...cuts) : said.length;
  const name = said.slice(0, end)
    .replace(/^(?:(?:agrega|anota|pon|receta(?:le)?|indica(?:le)?|prescribe(?:le)?|medicamento|tomar|toma|el|la|una?)\s+)+/g, "")
    .replace(/[\s,.-]*(?:tomar|toma|de|,)?\s*$/g, "")
    .trim();
  if (name) found.nombre = capitalizeName(restoreAccents(name, text)).replace(/\bmiligramos?\b/gi, "mg").replace(/\bmicrogramos?\b/gi, "mcg").replace(/\bgramos?\b/gi, "g").replace(/(\d)\.(\d)/g, "$1,$2");
  return found;
}

/** Recupera las tildes del texto original para el nombre («ibuprofeno» queda igual, «ácido» vuelve a llevar tilde). */
function restoreAccents(folded: string, original: string): string {
  const words = String(original ?? "").normalize("NFC").split(/\s+/);
  return folded.split(" ").map(word => words.find(candidate => fold(candidate).replace(/,(?=\d)/g, ".").replace(/[^a-z0-9.%]/g, "") === word) ?? word).join(" ").replace(/[,;:]+$/g, "");
}
const capitalizeName = (name: string) => name.charAt(0).toLocaleUpperCase("es-CL") + name.slice(1);

/** Mezcla lo dictado en una fila: escribe solo lo que vino y recalcula pauta y cantidad igual que el formulario. */
export function mergeMedication(row: Medication, patch: SpokenMedication): Medication {
  const next: Medication = { ...row };
  for (const [key, value] of Object.entries(patch) as Array<[keyof SpokenMedication, string | undefined]>) {
    if (typeof value !== "string" || !value.trim()) continue;
    next[key] = value.trim();
  }
  if (next.unidad && !DOSE_UNITS[next.unidad]) next.unidad = "";
  if (next.via) next.via = spokenVia(next.via, true) || next.via;
  const previousAuto = autoQuantityText(row);
  if (!row.cantidad || row.cantidad === previousAuto) next.cantidad = autoQuantityText(next);
  next.dosis = next.unidad ? medicationDosis(next) : next.dosis;
  return next;
}

/** Lo que falta de un medicamento, en el orden en que se pregunta. */
export function medicationPending(m: Medication): string[] {
  const out: string[] = [];
  if (!m.nombre.trim()) out.push("nombre");
  if (!parseAmount(m.posologia) || !m.unidad) out.push("dosis");
  if (!parseAmount(m.cada)) out.push("cada");
  if (!parseAmount(m.duracion)) out.push("duracion");
  if (!m.via.trim()) out.push("via");
  return out;
}

/** Lo que le falta a un medicamento ya empezado (la pantalla lo marca en rojo). Una fila vacía o una receta antigua con pauta escrita no se marcan. */
export function missingMedicationParts(row: Medication): string[] {
  if (!(row.nombre.trim() || row.cada || row.duracion || row.via || row.indicaciones?.trim())) return [];
  const legacy = !row.unidad && row.dosis.trim();
  return medicationPending(row).filter(key => !(key === "dosis" && legacy));
}

/** Catálogo idéntico al selector manual, sin ficha ni escritura. */
export function listConsentTemplates(query?: unknown) {
  const normalized = typeof query === "string" ? fold(query).toLowerCase().trim() : "";
  const terms = normalized.split(/\s+/).filter(Boolean);
  const templates = CONSENT_TEMPLATES.filter(t => terms.every(term => fold(`${t.id} ${t.specialty} ${t.procedure}`).toLowerCase().includes(term)))
    .map(({id, specialty, procedure}) => ({id, specialty, procedure}));
  return { done: true, templates, message: templates.length ? "Elige la plantilla exacta por su ID; no se modificó ningún documento." : "No hay coincidencias. Consulta sin query para ver todas las plantillas." };
}

/** Aplicar una plantilla solo al borrador; nunca a un folio ni combinado con guardado/emisión/envío. */
export function consentTemplateProblem(args: Record<string, unknown>): string | undefined {
  if (args.templateId === undefined) return;
  if (args.kind !== "consentimiento" || typeof args.templateId !== "string" || !consentTemplateById(args.templateId))
    return "Plantilla de consentimiento no válida. Consulta list_consent_templates y elige un ID exacto.";
  if (args.save === true || args.list === true || args.emit === true || args.email === true || args.print === true || args.downloadPdf === true || args.documentId !== undefined)
    return "Aplica la plantilla únicamente al borrador y revisa su contenido antes de guardar o enviar.";
}

export type LiveDocumentArgs = {
  kind?: unknown; medications?: unknown; removeMedication?: unknown; skip?: unknown; [field: string]: unknown;
};
export type LiveDocumentChange = { content: ClinicalDocumentContent; skipped: string[]; written: string[]; problems: string[] };

const NONE = /^(?:no|nada|ninguna?s?|sin [a-z ]{3,30}|no (?:hay|corresponde|aplica)|no lleva)\.?$/;
const text = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max) : undefined;

/** Filas del formulario (JSON de `medicamentos`), quitando la fila vacía que trae el formulario al abrirse. */
export function editableRows(value: string | undefined): Medication[] {
  try {
    const list = JSON.parse(value || "[]") as unknown;
    if (Array.isArray(list)) return list.filter(item => item && typeof item === "object").map(item => ({ ...voiceMedication(), ...Object.fromEntries(Object.entries(item as Record<string, unknown>).map(([k, v]) => [k, String(v ?? "")])) }) as Medication).filter(row => row.nombre.trim() || row.indicaciones?.trim() || row.cada || row.duracion);
  } catch { /* vacío */ }
  return [];
}

/** Aplica lo dictado al contenido del documento (sin pantalla). `skipped` recuerda lo que el profesional dijo que no lleva. */
export function applyLiveDocument(kind: LiveDocumentKind, content: ClinicalDocumentContent, args: LiveDocumentArgs, skipped: string[]): LiveDocumentChange {
  const next: ClinicalDocumentContent = { ...content };
  const skip = new Set(skipped);
  const written: string[] = [];
  const problems: string[] = [];
  const fields = documentFields(kind);
  const templateProblem = consentTemplateProblem({ ...args, kind });
  if (templateProblem) return { content: next, skipped: [...skip], written, problems: [templateProblem] };
  if (kind === "consentimiento" && typeof args.templateId === "string") {
    const template = consentTemplateById(args.templateId)!;
    // Conservar datos ya dictados o personalizados; completar exclusivamente los campos vacíos.
    for (const [key, value] of Object.entries(consentTemplateContent(template))) {
      if (next[key]?.trim()) continue;
      next[key] = value; skip.delete(key); written.push(FIELD_LABEL[key]);
    }
  }
  const required = new Set(DOCUMENT_FLOW[kind].filter(step => step.required).map(step => step.key));
  for (const key of fields) {
    const value = text((args as Record<string, unknown>)[key], 4000);
    if (value === undefined) continue;
    if (!value || NONE.test(fold(value))) { if (required.has(key)) { problems.push(`El ${FIELD_LABEL[key]} es obligatorio. Pregúntalo.`); continue; } next[key] = ""; skip.add(key); written.push(`${FIELD_LABEL[key]}: no lleva`); continue; }
    next[key] = value; skip.delete(key); written.push(FIELD_LABEL[key]);
  }
  if (Array.isArray(args.skip)) for (const key of args.skip) if (typeof key === "string" && fields.includes(key) && !required.has(key)) { skip.add(key); if (!next[key]?.trim()) written.push(`${FIELD_LABEL[key]}: no lleva`); }

  if (kind === "receta") {
    let rows = editableRows(next.medicamentos);
    const remove = Number(args.removeMedication);
    if (Number.isInteger(remove) && remove >= 1) {
      if (remove <= rows.length) { rows = rows.filter((_, i) => i !== remove - 1); written.push(`quité el medicamento ${remove}`); }
      else problems.push(`No hay medicamento ${remove}; hay ${rows.length}.`);
    }
    if (Array.isArray(args.medications)) for (const raw of args.medications.slice(0, MEDICATION_MAX)) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const heard = typeof item.dictado === "string" ? parseSpokenMedication(item.dictado) : {};
      const explicit: SpokenMedication = {};
      for (const key of ["nombre", "posologia", "unidad", "cada", "cadaUnidad", "duracion", "duracionUnidad", "via", "indicaciones"] as const) {
        const value = item[key];
        if (typeof value === "number" && Number.isFinite(value)) explicit[key] = String(value);
        else if (typeof value === "string" && value.trim()) explicit[key] = value.trim().slice(0, key === "indicaciones" ? 400 : 160);
      }
      if (explicit.unidad && !DOSE_UNITS[explicit.unidad]) { const key = unitKey(fold(explicit.unidad)) || DOSE_UNIT_KEYS.find(unit => fold(unit) === fold(explicit.unidad!)); if (key) explicit.unidad = key; else { problems.push(`No conozco la unidad «${explicit.unidad}». Pregunta: comprimido, cápsula, ml, gotas, sobre, enjuague…`); delete explicit.unidad; } }
      for (const key of ["cadaUnidad", "duracionUnidad"] as const) if (explicit[key] && !TIME_UNITS[explicit[key]!]) { const time = timeKey(fold(explicit[key]!)); if (time) explicit[key] = time; else delete explicit[key]; }
      if (explicit.via && vagueInjection(explicit.via)) { delete explicit.via; problems.push(INJECTION_QUESTION); }
      if (explicit.via) explicit.via = spokenVia(explicit.via, true) || explicit.via;
      let number = Number(item.numero);
      // Respuesta suelta («oral») sin número: completa el medicamento que se estaba preguntando, no abre uno nuevo
      // (antes quedaba una fila 2 con solo la vía y la fila 1 seguía sin vía, así que Niza la volvía a pedir).
      const answerOnly = typeof item.dictado === "string" ? spokenVia(item.dictado, true) : "";
      if (!(Number.isInteger(number) && number >= 1) && !explicit.nombre && (!heard.nombre || answerOnly || vagueInjection(item.dictado))) {
        const open = rows.findIndex(row => row.nombre.trim() && medicationPending(row).length > 0);
        if (open >= 0) number = open + 1;
      }
      // Sobre un medicamento ya nombrado, lo dictado responde a la pregunta en curso: nunca le cambia el nombre
      // («por boca», «la vía es oral» y «enjuague» se escribían como nombre). Para corregir el nombre va en `nombre`.
      const target = Number.isInteger(number) && number >= 1 && number <= rows.length ? rows[number - 1] : null;
      if (target?.nombre.trim() && !explicit.nombre && heard.nombre) {
        const said = String(item.dictado);
        delete heard.nombre;
        if (vagueInjection(said)) { problems.push(INJECTION_QUESTION); continue; }
        if (answerOnly) heard.via = answerOnly;
        else if (!Object.keys(heard).length && !Object.keys(explicit).length) {
          const pending = medicationPending(target)[0];
          problems.push(`No entendí «${said.slice(0, 60)}» para el medicamento ${number} (${target.nombre}).${pending ? ` Vuelve a preguntar: ${MEDICATION_QUESTION[pending]}` : ""} Para cambiar el nombre, pásalo en nombre.`);
          continue;
        }
      }
      const patch = { ...heard, ...explicit };
      if (Number.isInteger(number) && number >= 1) {
        if (number > rows.length + 1) { problems.push(`No hay medicamento ${number}; hay ${rows.length}.`); continue; }
        if (number === rows.length + 1) { if (rows.length >= MEDICATION_MAX) { problems.push(`La receta admite hasta ${MEDICATION_MAX} medicamentos.`); continue; } rows.push(mergeMedication(voiceMedication(), patch)); }
        else rows[number - 1] = mergeMedication(rows[number - 1], patch);
        written.push(`medicamento ${number}`);
      } else {
        if (rows.length >= MEDICATION_MAX) { problems.push(`La receta admite hasta ${MEDICATION_MAX} medicamentos.`); continue; }
        if (!Object.keys(patch).length) { problems.push("No entendí el medicamento. Pregunta cuál es."); continue; }
        rows.push(mergeMedication(voiceMedication(), patch));
        written.push(`medicamento ${rows.length}`);
      }
    }
    next.medicamentos = rows.length ? JSON.stringify(rows) : "";
  }
  return { content: next, skipped: [...skip], written, problems };
}

export type LiveDocumentQuestion = { field: string; question: string; medication?: number };

/** Próxima pregunta, una sola. Receta: cada medicamento en orden (nombre, dosis, cada, duración, vía). Los demás: su DOCUMENT_FLOW. */
export function liveDocumentNext(kind: LiveDocumentKind, content: ClinicalDocumentContent, skipped: string[]): LiveDocumentQuestion | null {
  if (kind !== "receta") {
    for (const step of DOCUMENT_FLOW[kind]) if (!content[step.key]?.trim() && !(skipped.includes(step.key) && !step.required)) return { field: step.key, question: step.question };
    return null;
  }
  const rows = editableRows(content.medicamentos);
  if (!rows.length && !content.prescripcion?.trim()) return { field: "nombre", medication: 1, question: MEDICATION_QUESTION.nombre };
  for (const [index, row] of rows.entries()) {
    const missing = medicationPending(row)[0];
    if (missing) return { field: missing, medication: index + 1, question: (rows.length > 1 || missing !== "nombre" ? `Medicamento ${index + 1}${row.nombre ? ` (${row.nombre})` : ""}: ` : "") + MEDICATION_QUESTION[missing] };
  }
  return null;
}

/** Lectura completa antes de guardar: lo que se imprimirá, en frases cortas. */
export function liveDocumentSummary(kind: LiveDocumentKind, content: ClinicalDocumentContent, patientName = ""): string {
  const parts: string[] = [];
  const who = patientName ? ` para ${patientName}` : "";
  if (kind === "certificado") {
    parts.push(`Certificado${who}.`);
    parts.push(`Motivo: ${content.motivo?.trim() || "sin motivo"}.`);
    parts.push(content.observaciones?.trim() ? `Observaciones: ${content.observaciones.trim()}.` : "Sin observaciones.");
    parts.push(content.vigencia?.trim() ? `Vigencia: ${content.vigencia.trim()}.` : "Sin vigencia.");
    return parts.join(" ").replace(/\.\./g, ".");
  }
  if (kind !== "receta") {
    parts.push(`${KIND_TITLE[kind]}${who}.`);
    for (const step of DOCUMENT_FLOW[kind]) {
      const value = content[step.key]?.trim();
      parts.push(value ? `${capitalizeName(step.label)}: ${value}.` : `Sin ${step.label}.`);
    }
    return parts.join(" ").replace(/\.\./g, ".").replace(/\s+/g, " ");
  }
  const rows = editableRows(content.medicamentos);
  parts.push(`Receta${who}, ${rows.length === 1 ? "1 medicamento" : `${rows.length} medicamentos`}.`);
  rows.forEach((row, index) => {
    const line = medicationLine(row).replace(/\(\d+ [^)]+\)/, "").replace(/\s+\./g, ".").trim();
    const pending = medicationPending(row);
    if (pending.length) {
      const known = [row.posologia ? `Cantidad por toma: ${row.posologia}${row.unidad ? " "+row.unidad : " (unidad pendiente)"}` : "", row.cada ? `Intervalo: ${row.cada} ${row.cadaUnidad ?? ""}` : "", row.duracion ? `Duración: ${row.duracion} ${row.duracionUnidad ?? ""}` : ""].filter(Boolean);
      if (known.length) parts.push(`Datos parciales del medicamento ${index+1}: ${known.join("; ")}. Pendiente: ${pending.join(", ")}.`);
    }
    parts.push(`${index + 1}: ${row.nombre}${line ? `, ${line}` : ""}${row.indicaciones?.trim() ? `. ${row.indicaciones.trim()}` : ""}${row.cantidad ? `. Cantidad a dispensar: ${row.cantidad}` : ""}.`);
  });
  if (content.prescripcion?.trim()) parts.push(`Otras prescripciones: ${content.prescripcion.trim()}.`);
  if (content.instrucciones?.trim()) parts.push(`Instrucciones: ${content.instrucciones.trim()}.`);
  return parts.join(" ").replace(/\.\./g, ".").replace(/\s+/g, " ");
}

/** ¿Tiene lo mínimo para guardarse? Receta: al menos un medicamento completo y ninguno a medias. Los demás: sus campos obligatorios y nada pendiente sin saltar. */
export function liveDocumentReady(kind: LiveDocumentKind, content: ClinicalDocumentContent, skipped: string[]): boolean {
  if (liveDocumentNext(kind, content, skipped) !== null) return false;
  if (kind === "receta") return editableRows(content.medicamentos).length > 0 || Boolean(content.prescripcion?.trim());
  return DOCUMENT_FLOW[kind].filter(step => step.required).every(step => Boolean(content[step.key]?.trim()));
}

/** Las recetas se verifican por campos sin recitar prescripción ni folio. */
export const briefPrescription = (kind: string) => kind === "receta" || kind === "receta_magistral";
export function liveDocumentSavePrompt(kind: LiveDocumentKind, ready: boolean): string {
  if (briefPrescription(kind)) return ready ? "Receta completa. ¿La guardo?" : "Receta incompleta. ¿Guardo el borrador pendiente?";
  return "Lee summary completo y pregunta «¿lo guardo?».";
}
export const liveDocumentNames = new Set(["fill_clinical_document"]);

export const liveDocumentFunctions = [{
  type: "function" as const,
  name: "fill_clinical_document",
  strict: false,
  description: "Receta médica, receta magistral, orden de exámenes, certificado o consentimiento del paciente, 100% por voz (el profesional tiene guantes: nunca le pidas tocar la pantalla). Si piden un documento nuevo, llama con kind, newDraft=true y patientId de la ficha correcta, sin list ni documentId ni guardado; si la ficha ya está activa úsala. En manos libres, desde cualquier pantalla basta el patientId de find_patient: NO abras la ficha ni navegues; en modo con pantalla un documento nuevo abre el editor de la ficha activa; para los demás pasos se prepara, guarda, emite con QR y envía sin mover la pantalla (direct=true; di una vez para quién es). Para aplicar una plantilla de consentimiento usa primero list_consent_templates y después kind=consentimiento, templateId exacto y patientId; completa los campos vacíos del borrador, conserva lo dictado, revisa el resumen y guarda solo en otra llamada autorizada. Escribe lo dictado y devuelve nextQuestion (pregunta SOLO esa, una a la vez), patientAlerts, summary y revision. Receta: pasa cada medicamento en medications con dictado tal como lo dijo («amoxicilina 500 mg 1 cápsula cada 8 horas por 7 días vía oral»); para completar o corregir uno usa numero. Los demás: escribe cada campo dictado (certificado: motivo, luego observaciones, luego vigencia); si dice que no lleva un campo opcional, pásalo en skip. Para recetas verifica ready y nextQuestion internamente; no recites summary, prescripción, medicamentos, dosis ni folio salvo petición expresa o documentos ambiguos. Con ready=true di «Receta completa. ¿La guardo?» solo si no hay orden de guardar/enviar. Si ya pidió enviarla, guarda con save=true y expectedRevision sin otro sí para guardar; usa el documentId devuelto para solicitar envío. Para otros documentos lee summary COMPLETO y pregunta «¿lo guardo?». Si ready=false, ofrece completar o guardar el borrador pendiente para editar después; tras confirmación usa save=true, allowIncompleteDraft=true y expectedRevision. No inventes campos ni interpretes guardar un borrador como autorización de emitir o enviar. Con ready=true usa save=true con expectedRevision tras su sí u orden explícita de guardar/enviar. Si pide imprimir o PDF y aún hay un borrador completo en dictado, guarda primero con save=true y expectedRevision; su orden autoriza guardar. Usa print=true para diálogo de impresión local o downloadPdf=true para descarga del PDF exacto. No combines con email. No anuncies papel impreso ni descarga completada, solo solicitud. Si el profesional pide emitir, imprimir o enviar, llama directamente con documentId del borrador que acabas de guardar y emit=true (print=true o email=true si corresponde): la receta se emite al tiro, sin revisión farmacológica, sin fundamento y sin otra pregunta. Para recetas completas, la orden expresa de enviar ya autoriza email=true sin otro sí. No envíes por iniciativa propia ni por guardar. Otros documentos mantienen needsVoiceConfirmation; lee question y repite con confirmationId tras su sí. No solicites revisión en pantalla. Si no hay un folio inequívoco, consulta list=true y pide el folio entre varios. Para consentimiento sin firma, email=true solicita firma remota por correo (PR #398); si ya está firmado, envía su PDF. Con signatureRequested=true di que se envió el enlace para revisar y firmar y está pendiente de firma, no que ya está firmado. Si emailed=false, no afirmes que se envió. Nunca elijas tú medicamento, dosis ni duración.",
  parameters: {
    type: "object",
    properties: {
      patientId: { type: "integer", minimum: 1, description: "ID único resuelto por find_patient. Basta para preparar, guardar, emitir y enviar sin abrir la ficha. Con otra ficha abierta, confirma antes para quién es." },
      newDraft: { type: "boolean", description: "Abre un documento nuevo vacío del tipo exacto. No lista folios ni guarda, emite, imprime o envía; no descarta un borrador pendiente." },
      list: { type: "boolean", description: "Consulta los documentos existentes de este tipo en la ficha abierta, con folio, fecha, estado y resumen (medicamentos, motivo del certificado, exámenes de la orden o procedimiento del consentimiento); no crea, emite ni envía nada." },
      kind: { type: "string", enum: [...LIVE_DOCUMENT_KINDS], description: "receta (receta médica), receta_magistral, orden (orden de exámenes o procedimientos), certificado (certificado médico) o consentimiento (consentimiento informado)" },
      medications: { type: "array", maxItems: MEDICATION_MAX, items: { type: "object", properties: {
        numero: { type: "integer", minimum: 1, description: "Medicamento a completar o corregir (1, 2…). Sin numero se agrega uno nuevo, salvo que sea solo la respuesta a la pregunta pendiente (p. ej. la vía): esa completa el medicamento preguntado." },
        dictado: { type: "string", description: "Lo que dijo del medicamento, tal cual" },
        nombre: { type: "string", description: "Nombre y concentración (Amoxicilina 500 mg). Para CAMBIAR el nombre de uno ya anotado, pásalo aquí con numero: el dictado de un medicamento ya nombrado solo completa su pauta." },
        posologia: { type: "string", description: "Cantidad por toma (1, 0.5)" },
        unidad: { type: "string", description: "comprimido, cápsula, tableta, sobre, gota, ml, cucharadita, enjuague, aplicación…" },
        cada: { type: "string" }, cadaUnidad: { type: "string", enum: ["hora", "día", "semana", "mes"] },
        duracion: { type: "string" }, duracionUnidad: { type: "string", enum: ["día", "semana", "mes", "año"] },
        via: { type: "string", description: "Vía tal como la dijo: «oral», «por boca», «tópica», «local», «en gel», «enjuague», «sublingual», «bajo la lengua», «intramuscular»… («inyectable» solo no basta: la herramienta pide precisar). La herramienta la lleva a la lista del formulario; no la elijas tú ni la busques en pantalla." }, indicaciones: { type: "string", description: "Por ejemplo «después de las comidas»" },
      }, additionalProperties: false } },
      removeMedication: { type: "integer", minimum: 1, description: "Quita ese medicamento de la receta" },
      instrucciones: { type: "string", description: "Receta o receta magistral: instrucciones al paciente" },
      prescripcion: { type: "string", description: "Receta magistral: fórmula. Receta: otras prescripciones en texto libre" },
      diagnostico: { type: "string", description: "Orden: diagnóstico o justificación clínica" },
      examenes: { type: "string", description: "Orden: exámenes o procedimientos, uno por línea" },
      motivo: { type: "string", description: "Certificado: motivo" },
      observaciones: { type: "string", description: "Certificado u orden: observaciones" },
      vigencia: { type: "string", description: "Certificado: fecha o vigencia" },
      templateId: { type: "string", description: "Solo consentimiento: ID exacto de list_consent_templates. Rellena los campos vacíos del borrador, sin guardar ni emitir. No combina con list, documentId, save, emit, email, print o downloadPdf." },
      procedimiento: { type: "string", description: "Consentimiento: procedimiento propuesto" },
      descripcion: { type: "string", description: "Consentimiento: descripción y alcance" },
      riesgos: { type: "string", description: "Consentimiento: riesgos y posibles complicaciones" },
      alternativas: { type: "string", description: "Consentimiento: alternativas y consecuencias de no tratar" },
      declaracion: { type: "string", description: "Consentimiento: declaraciones o acuerdos específicos" },
      skip: { type: "array", items: { type: "string" }, description: "Campos opcionales que el profesional dijo que no lleva (observaciones, vigencia, instrucciones, diagnostico, declaracion…)" },
      save: { type: "boolean", description: "true tras verificar ready y oír autorización de guardar/enviar; para recetas no recites summary, para otros documentos léelo completo" },
      allowIncompleteDraft: { type: "boolean", description: "Solo si el profesional pidió guardar el borrador pendiente tras oír los avisos y el resumen. No autoriza emitir ni enviar." },
      expectedRevision: { type: "integer", minimum: 1, description: "revision devuelta junto al summary verificado" },
      emit: { type: "boolean", description: "true solo con el sí hablado del profesional: emite con QR el borrador recién guardado (queda bloqueado)" },
      print: { type: "boolean", description: "true por orden expresa de imprimir: abre el diálogo del dispositivo. Solo printRequested confirma la solicitud, no papel impreso." },
      downloadPdf: { type: "boolean", description: "true por orden de generar, guardar o descargar el PDF auténtico del documento exacto, con QR y sin correo. No combina con print/email/save." },
      email: { type: "boolean", description: "true solo por orden expresa de enviar. Receta completa: envío directo sin otro sí. Otros documentos: pregunta devuelta y confirmationId tras su sí. Envía el documento por correo al paciente desde el correo conectado, sin ventanas; consentimiento sin firma: enlace para revisar y firmar; firmado: PDF (si aún es borrador, va con emit=true). Dilo «enviado» solo si emailed=true" },
      documentId: { type: "integer", minimum: 1, description: "ID numérico del folio elegido de esta ficha y tipo. Usa el devuelto al guardar; si hay varios, pide cuál." },
      ...VOICE_CONFIRM_PROPERTY,
    },
    required: ["kind"],
    additionalProperties: false,
  },
},
{
  type: "function" as const,
  name: "list_consent_templates",
  strict: false,
  description: "Consulta el catálogo real de plantillas de consentimiento informado de SpeakDent, sin paciente ni pantalla. Filtra opcionalmente por procedimiento o especialidad (ej. exodoncia); si no encuentra, lista todo. Devuelve los IDs exactos para aplicar con fill_clinical_document. No modifica borradores ni folios.",
  parameters: { type: "object", properties: { query: { type: "string", description: "Procedimiento o especialidad, opcional" } }, additionalProperties: false },
}
];
