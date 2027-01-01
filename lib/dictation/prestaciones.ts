/**
 * Prestaciones del arancel (catálogo de isapre) sugeridas desde lo realizado hoy. Sin dinero: solo código y nombre.
 * Reglas determinísticas: una obturación se clasifica por material, tipo de diente (anterior/posterior) y número de
 * caras; el resto de los procedimientos se busca por palabras clave. Nada se guarda sin que el profesional lo acepte.
 */
import { isPmmaCrown } from "../../app/crown-evidence.ts";
import { PRESTACIONES, matchPrestacion, prestacionLabel } from "../prestaciones-catalog.ts";
import type { OdontogramChange, OdontogramSurface } from "./proposal.ts";
import { clinicalProcedureText } from "../clinical-procedure-text.ts";
import { actFamily, actForTooth, actIsInactivation, type ClinicalAct } from "./clinical-acts.ts";

export type PrestacionItem = { id: string; code: string; name: string; tooth: number | null; evidence: string; /** Objeción del revisor de coherencia: se propone desmarcada, con el motivo a la vista. */ advisory?: string };

/** Sección de la nota con lo realizado, en lenguaje clínico y sin códigos del arancel (Luis, dic-2026). */
export const PRESTACIONES_HEADER = "Prestaciones realizadas";
/** Encabezado de las notas guardadas antes de dic-2026 (líneas «5001030 · … (FDI 1.1)»): se sigue reconociendo. */
export const LEGACY_PRESTACIONES_HEADER = "Prestaciones (arancel)";
const isPrestacionesHeader = (line: string) => line.trim() === PRESTACIONES_HEADER || line.trim() === LEGACY_PRESTACIONES_HEADER;

const byCode = new Map(PRESTACIONES.map((item) => [item.code, item]));
const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Línea de la nota: «Restauración de resina compuesta en pieza 2.1». Sin código del arancel (queda en la revisión). */
export const prestacionText = (item: Pick<PrestacionItem, "code" | "name" | "tooth">): string =>
  `${clinicalProcedureText({ name: item.name, tooth: item.tooth })}.`;

/** Nombre de la prestación para mostrar en pantalla: sin código, con la pieza si la hay. */
export const prestacionName = (item: Pick<PrestacionItem, "name" | "tooth">): string =>
  `${prestacionLabel(item.name)}${item.tooth ? ` (FDI ${Math.floor(item.tooth / 10)}.${item.tooth % 10})` : ""}`;

function make(code: string, tooth: number | null, evidence: string, index: number): PrestacionItem | null {
  const found = byCode.get(code);
  return found ? { id: `pr-${index}`, code, name: found.name, tooth, evidence: evidence.slice(0, 300) } : null;
}

type Material = "composite" | "amalgama" | "ionomero";
const AMALGAM_CODES = new Set(["5005001", "5005002"]);
const IONOMER_CODES = new Set(["5005004"]);
const COMPOSITE_CODES = new Set(["5005005", "5005006", "5005017", "5005018", "5005040", "5005041"]);

function materialOf(text: string): Material | null {
  const plain = fold(text);
  // «Cambio de amalgama por resina»: vale el material nuevo.
  const replacement = plain.match(/\bpor\s+(?:una?\s+)?(?:restauracion\s+(?:de\s+)?)?(resina|composite|ionomero|amalgama)/);
  if (replacement && /\b(?:cambio|recambio|reemplazo|reposicion|reemplaz\w*)\b/.test(plain)) return replacement[1] === "amalgama" ? "amalgama" : replacement[1] === "ionomero" ? "ionomero" : "composite";
  // «Se retira la amalgama … se coloca vidrio ionómero»: vale el material que se coloca, nunca el que se saca.
  const placed = plain.match(/\b(?:se\s+)?(?:coloc|obtur|restaur|aplic|rellen|sell)\w*\s+(?:\S+\s+){0,5}?(resina|composite|composit|ionomero|\bciv\b|amalgama)/);
  if (placed) return /amalgama/.test(placed[1]) ? "amalgama" : /ionomero|civ/.test(placed[1]) ? "ionomero" : "composite";
  const removedOnly = (name: string) => new RegExp(`\\b(?:retir|remov|remueve|elimin|sac|desobtur)\\w*\\s+(?:\\S+\\s+){0,3}?${name}|${name}\\s+(?:\\S+\\s+){0,2}?(?:fracturad|filtrad|desadaptad)\\w*`).test(plain);
  const has = { amalgama: /amalgama/.test(plain) && !removedOnly("amalgama"), ionomero: /ionomero|\bciv\b/.test(plain), composite: /resina|composite|composit|fotocur/.test(plain) && !removedOnly("resina") };
  if (has.amalgama) return "amalgama";
  if (has.ionomero) return "ionomero";
  if (has.composite) return "composite";
  return null;
}

/** Código de arancel para una obturación según material, diente anterior/posterior y número de caras. */
export function restorationCode(material: Material, tooth: number, faces: number): string | null {
  const anterior = tooth % 10 <= 3;
  if (material === "amalgama") return faces >= 2 ? "5005002" : "5005001";
  if (material === "ionomero") return "5005004";
  if (anterior) return faces >= 3 ? "5005041" : faces === 2 ? "5005006" : "5005005";
  return faces >= 3 ? "5005040" : faces === 2 ? "5005018" : "5005017";
}

/** Tratamiento de conductos según grupo dentario y vitalidad (necrosis / lesión apical → «con lesión apical»). Sin saber la vitalidad no se sugiere. */
export function endodonticCode(tooth: number, context: string): string | null {
  const unit = tooth % 10;
  if (tooth >= 50 || unit < 1 || unit > 8) return null;
  const lesion = /necrosis|necrotic|lesion\s+apical|periodontitis\s+apical|absceso|granuloma|fistula|quiste\s+(?:radicular|periapical)/.test(context);
  const vital = /pulpitis|vital|pulpectomia\s+de\s+urgencia|pulpitis\s+irreversible/.test(context);
  if (!lesion && !vital) return null;
  const upper = Math.floor(tooth / 10) <= 2;
  if (unit <= 3) return lesion ? "5006007" : "5006001";
  if (unit <= 5) return lesion ? "5006008" : "5006002";
  return upper ? (lesion ? "5006016" : "5006015") : (lesion ? "5006009" : "5006003");
}

const KEYWORDS: Array<{ test: RegExp; code: (text: string, teeth?: number[], context?: string) => string | null }> = [
  { test: /\btratamiento\s+(?:de\s+)?(?:conductos?|endodontic\w*)|\bendodoncia\b|\bpulpectomia\b|\bbiopulpectomia\b|\bnecropulpectomia\b/, code: (t, teeth = [], context = "") => (/retratamiento|desobtur|apertura\s+(?:cameral\s+)?y\s+medicacion|medicacion\s+intraconducto/.test(t) || teeth.length !== 1 ? null : endodonticCode(teeth[0], `${t} ${context}`)) },
  { test: /\bdestartraje\b|\bprofilaxis\b|\bhigiene\s+(?:oral|dental)\b|\blimpieza\s+(?:dental|coronaria)\b/, code: (t) => (/\buna\s+arcada\b|\bsolo\s+(?:la\s+)?(?:superior|inferior)\b/.test(t) ? "5001039" : /\bseis\s+grupos\b|\bgrupo\s+\d\b|\bsubgingival\b/.test(t) ? null : "5001030") },
  { test: /\bretratamiento\b|\bdesobturacion\b|\bretiro\s+de\s+(?:la\s+)?gutapercha\b|\bse\s+retira\s+(?:la\s+)?gutapercha\b/, code: () => "5006005" },
  { test: /\binactiv\w*\s+(?:de\s+)?(?:la\s+)?(?:\w+\s+){0,2}?caries\b|\binactivacion\b/, code: () => "5010029" },
  { test: /\bsellantes?\b/, code: () => "5005012" },
  // En el arancel, «pulido radicular» es el raspado y alisado por sextante: moderado a avanzado si hay bolsas profundas.
  { test: /\braspado\s+y\s+alisado\b|\balisado\s+radicular\b|\bpulido\s+radicular\b|\braspaje\b/, code: (t) => (/avanzad|bolsas?\s+profundas?|\b[6-9]\s*(?:mm|milimetros)\b/.test(t) ? "5009012" : "5009003") },
  { test: /\bdestartraje\s+subgingival\b/, code: () => "5009013" },
  // En el arancel hay dos «gingivectomía unitaria» (5006014 en endodoncia y 5009008 en periodoncia): se usa la de periodoncia.
  // Varias piezas o un sector (sextante, grupo, arcada) → por sextante. Con láser no se asigna (queda a elección).
  { test: /\bgingivectomia\b/, code: (t, teeth = []) => (/\blaser\b/.test(t) ? null : /\bsextante|\bgrupo\b|\bsector\b|\barcada\b|\banteriores?\b|\bposteriores?\b/.test(t) || teeth.length > 1 ? "5009023" : teeth.length === 1 ? "5009008" : null) },
  { test: /\bexodoncia\b|\bextraccion\b|\bse\s+extrae\b/, code: (t) => (/\b(?:post\s*-?\s*(?:exodoncia|extraccion)|donde\s+se\s+realizo\s+la\s+(?:exodoncia|extraccion)|zona\s+de\s+(?:la\s+)?(?:exodoncia|extraccion)|(?:deriva\w*|indica\w*)\s+(?:\w+\s+){0,4}para\s+(?:la\s+)?(?:exodoncia|extraccion))\b/.test(t) && !/\bse\s+(?:realiza|extrae|hace)\s+(?:la\s+)?(?:exodoncia|extraccion)\b|\bexodoncia\s+(?:simple|quirurgica)\b/.test(t) ? null : /\bresto\s+radicular\b/.test(t) ? "5001041" : /\bterce(?:r|ros)\s+molar|\bmuela\s+del\s+juicio\b|\bcordal/.test(t) ? "5003045" : "5003001") },
  { test: /\b(?:se\s+)?(?:instal|coloc)\w*\s+(?:un\s+|el\s+|los\s+|dos\s+)?implantes?\b|\binstalacion\s+de\s+(?:un\s+)?implante|\bimplantes?\s+(?:inmediato|unitario)\b/, code: (t) => (/corona|pilar\s+de\s+cicatrizacion|provisori|segunda\s+fase|control|\binstalar|\bcolocar|\bplan\b|\ben\s+\w+\s+meses|se\s+planifica|diferid/.test(t) ? null : "5011001") },
  { test: /\belevacion\s+(?:de\s+)?(?:del\s+)?seno|\bantrotomia\b|\bsinus\s+lift\b/, code: () => "5011005" },
  { test: /\bpreservacion\s+alveolar\b/, code: () => "5011020" },
  { test: /\bradiografia\s+retroalveolar\b/, code: () => "5002001" },
  { test: /\bradiografia\s+panoramica\b|\bortopantomografia\b/, code: () => "5002010" },
  { test: /\bbite\s?wing\b|\baleta\s+mordida\b/, code: () => "5002004" },
  // Actos diarios con código inequívoco en el arancel. Solo se sugieren; el profesional los acepta o quita.
  { test: /\brecubrimiento\s+(?:pulpar\s+)?directo\b/, code: () => "5001034" },
  { test: /\brecubrimiento\s+(?:pulpar\s+)?indirecto\b/, code: () => "5001038" },
  // Pulpotomía: solo en diente temporal (piezas 5.x–8.x); en permanente el arancel distingue «joven» y se deja a elección.
  { test: /\bpulpotomia\b/, code: (_t, teeth = []) => (teeth.length === 1 && teeth[0] >= 50 ? "5010042" : null) },
  { test: /\balveolitis\b/, code: () => "5001015" },
  // Trepanación o apertura cameral: «por urgencia» solo si se dicta la urgencia (con conductometría u obturación es la endodoncia).
  { test: /\btrepanacion\b|\bapertura\s+cameral\b/, code: (t) => (/\burgencia\b/.test(t) ? "5001019" : null) },
  { test: /\bfrenectomia\b/, code: () => "5009041" },
  { test: /\bbiopsia\b/, code: (t) => (/\bhueso|oseo|tejido\s+duro\b/.test(t) ? "5003019" : /\bmucosa|encia|labio|lengua|piso\s+de\s+boca|paladar|tejido\s+blando|carrillo\b/.test(t) ? "5003010" : null) },
  { test: /\bdrenaje\s+(?:de\s+)?(?:un\s+)?absceso/, code: (t) => (/periodont/.test(t) ? "5009014" : "5003022") },
  { test: /\bcorona\s+provisoria\s+adhesiva\b/, code: () => "5007029" },
  { test: /\bcorona\s+provisoria\b/, code: () => "5007005" },
  { test: /\bmantenedor\s+de\s+espacio\s+(?:fijo|banda\s+y\s+asa)|\bbanda\s+y\s+asa\b/, code: () => "5010005" },
  { test: /\bmantenedor\s+de\s+espacio\s+removible\b/, code: () => "5010037" },
  { test: /\bcorona\s+(?:de\s+)?acero(?:\s+cromo)?\b|\bcorona\s+metalica\s+(?:pediatrica|infantil)\b/, code: () => "5010036" },
  { test: /\bblanqueamiento\s+(?:dental\s+|profesional\s+)?(?:en\s+)?(?:clinica|consultorio)\b/, code: () => "5001011" },
  { test: /\brestauracion\s+provisoria\s+para\s+restauracion\s+indirecta\b/, code: () => "5005023" },
  { test: /\bfluor(?:uro)?\b/, code: () => "5005033" },
  { test: /\bpulido\s+de\s+restauraciones\b/, code: () => "5005034" },
];

/**
 * Prestaciones del arancel para un tramo dictado en un presupuesto rápido («exodoncia», «resina dos caras»), para una
 * pieza (FDI) o sin pieza. Mismas reglas que la nota clínica; si no hay regla clara, vacío (el profesional elige).
 */
export function prestacionCodesForSegment(text: string, tooth: number | null, faces: number): string[] {
  const plain = fold(text);
  const out: string[] = [];
  const add = (code: string | null | undefined) => { if (code && byCode.has(code) && !out.includes(code)) out.push(code); };
  if (/obturaci|restauraci|resina|composite|amalgama|ionomero|\bciv\b/.test(plain) && !/provisori|corona|incrustaci|carilla|puente|protesis/.test(plain)) {
    if (tooth !== null) add(restorationCode(materialOf(text) ?? "composite", tooth, Math.max(1, faces)));
    return out;
  }
  const teeth = tooth === null ? [] : [tooth];
  for (const rule of KEYWORDS) if (rule.test.test(plain)) add(rule.code(plain, teeth, plain));
  if (!out.length) add(matchPrestacion(text)?.code);
  return out;
}

function teethOf(text: string): number[] {
  const out: number[] = [];
  for (const match of text.matchAll(/(?<![\p{L}\d.,])([1-8])\.([1-8])(?![\d])/gu)) out.push(Number(match[1]) * 10 + Number(match[2]));
  return out;
}

/** Procedimiento realizado hoy, con el código que el modelo eligió del catálogo (si eligió alguno). */
export type CodedProcedure = { text: string; evidence?: string; code?: string };

/**
 * Sugiere prestaciones desde las obturaciones del odontograma, los procedimientos con código elegido por el modelo
 * (validado contra el catálogo) y las líneas de «Procedimientos realizados» (reglas y búsqueda por palabras).
 */
export function suggestPrestaciones(odontogram: OdontogramChange[], procedureLines: string[], coded: CodedProcedure[] = [], dictated = "", acts: ClinicalAct[] = []): PrestacionItem[] {
  const out: PrestacionItem[] = [];
  const push = (item: PrestacionItem | null) => {
    if (!item) return;
    if (out.some((done) => done.code === item.code && done.tooth === item.tooth)) return;
    // La inactivación ya cobrada por pieza desde un acto comprendido no se repite «sin pieza» por la misma frase.
    if (item.code === "5010029" && item.tooth === null && out.some((done) => done.code === "5010029" && done.tooth !== null && acts.some((act) => act.tooth === done.tooth && actIsInactivation(act)))) return;
    out.push({ ...item, id: `pr-${out.length + 1}` });
  };
  const restored = new Map<number, { faces: Set<string>; text: string }>();
  for (const item of odontogram) {
    if (item.kind !== "surface" || item.finding?.condition !== "restored" || !item.surface) continue;
    const entry = restored.get(item.tooth) ?? { faces: new Set<string>(), text: "" };
    entry.faces.add(item.surface);
    entry.text = `${entry.text} ${item.sourceText ?? ""} ${item.material ?? ""}`;
    restored.set(item.tooth, entry);
  }
  const covered = new Set<number>();
  for (const [tooth, entry] of restored) {
    const line = procedureLines.find((text) => teethOf(text).includes(tooth)) ?? "";
    // Lo comprendido por la IA manda: inactivación → «Inactivación de caries»; obturación → el material colocado.
    const act = actForTooth(acts, tooth, [...entry.faces] as OdontogramSurface[]);
    if (act && actIsInactivation(act)) { push(make("5010029", tooth, act.evidence, out.length + 1)); covered.add(tooth); continue; }
    // Vidrio ionómero para inactivar caries: se cobra «Inactivación de caries», no una obturación aparte (salvo que el acto comprendido sea una obturación).
    if (act?.action !== "obturar" && /inactiv/.test(fold(`${line} ${entry.text}`))) { covered.add(tooth); continue; }
    const material = actFamily(act) ?? materialOf(`${line} ${entry.text}`);
    if (!material) continue;
    const code = restorationCode(material, tooth, entry.faces.size);
    if (code) { push(make(code, tooth, line || entry.text.trim(), out.length + 1)); covered.add(tooth); }
  }
  // Obturación hecha hoy y dictada sin cara (queda incompleta en el odontograma): la de una cara, desmarcada, para ajustar.
  for (const item of odontogram) {
    if (item.kind !== "surface" || item.surface || item.finding?.condition !== "restored" || covered.has(item.tooth)) continue;
    const said = `${procedureLines.find((text) => teethOf(text).includes(item.tooth)) ?? ""} ${item.sourceText ?? ""}`;
    const act = actForTooth(acts, item.tooth);
    if ((act && actIsInactivation(act)) || /inactiv/.test(fold(said))) continue;
    const material = actFamily(act) ?? materialOf(`${said} ${item.material ?? ""} ${item.finding.restorationMaterial ?? ""}`);
    const code = material ? restorationCode(material, item.tooth, 1) : null;
    const found = code ? make(code, item.tooth, said.trim(), out.length + 1) : null;
    if (found) { push({ ...found, advisory: "No se dictó la cara: se propone de una cara. Márcala o cámbiala según las caras restauradas." }); covered.add(item.tooth); }
  }
  const skipRestoration = (plain: string, teeth: number[]) => teeth.length > 0 && teeth.every((tooth) => covered.has(tooth)) && /obturaci|restauraci|composite|resina/.test(plain);
  // Acto de un procedimiento codificado: por su pieza o, si el texto no la nombra, por la cita que comparten.
  const codedAct = (proc: CodedProcedure, teeth: number[]): ClinicalAct | undefined => {
    if (teeth.length === 1) return actForTooth(acts, teeth[0]);
    if (teeth.length > 1) return undefined;
    const said = fold(`${proc.evidence ?? ""} ${proc.text}`);
    const sharing = acts.filter((act) => { const quote = fold(act.evidence).slice(0, 40); return quote.length >= 12 && (said.includes(quote) || fold(act.evidence).includes(fold(proc.evidence ?? "").slice(0, 40) || "\u0000")); });
    return sharing.length === 1 ? sharing[0] : undefined;
  };
  const dropped = new Set<CodedProcedure>();
  // Código elegido por el modelo: solo vale si existe en el catálogo; la pieza sale del texto del procedimiento.
  for (const proc of coded) {
    const code = (proc.code ?? "").trim();
    if (!code || !byCode.has(code)) continue;
    const teeth = teethOf(proc.text);
    if (skipRestoration(fold(proc.text), teeth)) continue;
    // Obturación elegida por el modelo que contradice el texto: material distinto al colocado, o una inactivación de caries.
    const family = AMALGAM_CODES.has(code) ? "amalgama" : IONOMER_CODES.has(code) ? "ionomero" : COMPOSITE_CODES.has(code) ? "composite" : null;
    if (family) {
      const said = `${proc.text} ${proc.evidence ?? ""}`;
      const material = materialOf(said);
      if (/inactiv/.test(fold(said)) || (material && material !== family)) continue;
      // Según el acto comprendido de ESA pieza: inactivación, o material colocado distinto al del código → no se cobra.
      const act = codedAct(proc, teeth);
      if (act && (actIsInactivation(act) || (actFamily(act) && actFamily(act) !== family))) { dropped.add(proc); continue; }
    }
    push(make(code, teeth.length === 1 ? teeth[0] : null, proc.evidence || proc.text, out.length + 1));
  }
  // Una oración que el modelo ya codificó no se vuelve a evaluar con reglas ni búsqueda: evita duplicados (p. ej. un
  // sellante por pieza del modelo más el sellante de la regla) cuando la nota reescribe la frase.
  const contentWords = (value: string) => new Set(fold(value).replace(/[^a-z0-9.\s]/g, " ").split(/\s+/).filter((word) => word.length > 3 || /^\d\.\d$/.test(word)).map((word) => word.slice(0, 6)));
  const modelWords = coded.filter((proc) => proc.code && byCode.has(proc.code.trim()) && !dropped.has(proc)).map((proc) => contentWords(proc.text));
  const modelCovers = (sentence: string) => {
    const words = contentWords(sentence);
    return words.size > 0 && modelWords.some((known) => known.size > 0 && [...words].filter((word) => known.has(word)).length / Math.min(words.size, known.size) >= 0.6);
  };
  // Cada inactivación comprendida en una pieza se cobra en esa pieza.
  for (const act of acts) if (act.tooth && actIsInactivation(act)) push(make("5010029", act.tooth, act.evidence, out.length + 1));
  const allPlain = fold(`${procedureLines.join(" ")} ${dictated}`);
  const implantTeeth = new Set(odontogram.filter((item) => item.kind === "status" && item.status === "Implante" && !item.advisory).map((item) => item.tooth));
  const sentencesOfLines = procedureLines.flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ])/u).map((part) => part.trim()).filter(Boolean));
  for (const line of sentencesOfLines) {
    if (modelCovers(line)) continue;
    const plain = fold(line);
    const teeth = [...new Set(teethOf(line))];
    if (skipRestoration(plain, teeth)) continue;
    let ruled = false;
    for (const rule of KEYWORDS) {
      if (!rule.test.test(plain)) continue;
      let code = rule.code(plain, teeth, allPlain);
      // Extracción de una pieza que queda con implante en la misma sesión: «extracción para implante inmediato».
      if (code === "5003001" && teeth.length === 1 && (implantTeeth.has(teeth[0]) || /implante\s+inmediato/.test(plain))) code = "5011018";
      if (code) { ruled = true; push(make(code, teeth.length === 1 ? teeth[0] : null, line, out.length + 1)); }
    }
    // Sin regla ni código del modelo: búsqueda por palabras, solo si la coincidencia es clara (si hay duda, no se asigna).
    if (!ruled) {
      const found = matchPrestacion(line.replace(/\b[1-8]\.[1-8]\b/g, " "));
      // «Ajuste oclusal» tras cementar/instalar/probar una restauración indirecta es parte de ese acto, no un ajuste de plano oclusal.
      const partOfCementation = found?.code === "5013035" && /cementa|instalacion|se\s+(?:coloca|instala|prueba)|prueba\s+de|corona|carilla|incrustacion|puente|protesis/.test(allPlain);
      if (found && !partOfCementation) push(make(found.code, teeth.length === 1 ? teeth[0] : null, line, out.length + 1));
    }
  }
  // Endodoncia terminada (obturación de conductos, gutapercha, TotalFill) en una sola pieza: es el tratamiento de conductos,
  // nunca una trepanación de urgencia. Sin vitalidad dictada se propone la variante sin lesión apical, desmarcada, para elegir.
  const endoTeeth = [...new Set(teethOf(`${procedureLines.join(" ")} ${dictated}`))];
  const finishedEndo = ENDO_FINISHED.test(allPlain);
  const endoInProgress = finishedEndo || ENDO_SESSION.test(allPlain);
  if (finishedEndo && endoTeeth.length >= 1 && endoTeeth.length <= 4) {
    // Cada pieza con SU tramo («Pza 2.1 … OBC … Pza 2.2 … OBC»): solo las que terminan la endodoncia en esta nota.
    const whole = `${procedureLines.join(" ")} ${dictated}`;
    for (const tooth of endoTeeth) {
      const clause = endoTeeth.length === 1 ? allPlain : fold(toothSpan(whole, tooth));
      if (!ENDO_FINISHED.test(clause) || /\b(?:retratamiento|desobtur\w*)\b/.test(clause)) continue;
      if (out.some((item) => ENDO_CODES.has(item.code) && item.tooth === tooth)) continue;
      // Sin vitalidad dictada no se adivina el código: queda la pregunta «¿estaba vital o con lesión apical?».
      const known = endodonticCode(tooth, clause);
      if (known) { const item = make(known, tooth, "obturación de conductos", out.length + 1); if (item) push(item); continue; }
      // Sin vitalidad: la variante «vital» del grupo dentario, desmarcada, para que el profesional la confirme o elija «con lesión apical».
      const guess = endodonticCode(tooth, "vital");
      const item = guess ? make(guess, tooth, "obturación de conductos", out.length + 1) : null;
      if (item) push({ ...item, advisory: "No se dictó si la pieza estaba vital o con lesión apical: márcala si estaba vital o cámbiala por la variante «con lesión apical»." });
    }
  }
  // Corona unitaria instalada o cementada hoy: sobre implante (atornillada con TiBase/chimenea o cementada) o sobre diente,
  // según el material dictado. Sin material, la variante libre de metal queda desmarcada para elegir.
  const crownWhole = `${procedureLines.join(" ")} ${dictated}`;
  const crownTeeth = [...new Set(teethOf(crownWhole))];
  if (crownTeeth.length >= 1 && crownTeeth.length <= 6) {
    for (const tooth of crownTeeth) {
      const fdi = `${Math.floor(tooth / 10)}.${tooth % 10}`;
      const clause = crownTeeth.length === 1 ? allPlain : fold(crownWhole.split(/(?<=[.;])\s+|\n+/).filter((sentence) => sentence.includes(fdi)).join(" ")) || fold(toothSpan(crownWhole, tooth));
      const placed = /\b(?:instalacion|cementacion|insercion)\s+de\s+(?:la\s+)?corona|\bcoronas?\b(?:[^.;]|\.(?=\d)){0,80}\b(?:cementad\w*|instalad\w*|duolink|u\s?200|relyx|choi[cs]e|ketac)|\b(?:se\s+)?(?:cementa|instala|cemento|instalo)\w*\s+(?:la\s+|una\s+)?corona/.test(clause);
      if (!placed || /\b(?:recem\w*|coronas?\s+provisi?o\w*|provisional\w*|provisori\w*\s+de\s+coronas?|retiro\s+de\s+coronas?|para\s+(?:la\s+)?coronas?|se\s+repite|control\s+de\s+(?:la\s+)?(?:instalacion|corona)\w*)\b/.test(clause)) continue;
      if (out.some((item) => item.tooth === tooth && /^(?:5007|5011045|5011046|5103|5015)/.test(item.code))) continue;
      const onImplant = /\b(?:implantes?|tibase|chimenea|atornillad\w*|pilar)\b/.test(clause) || odontogram.some((item) => item.tooth === tooth && (item.status === "Implante" || item.status === "Implante con pilar" || item.foundation === "implant"));
      if (onImplant) {
        const code = /\b(?:tibase|chimenea|atornillad\w*|torque)\b/.test(clause) ? "5011045" : "5011046";
        push(make(code, tooth, "corona sobre implante", out.length + 1));
        continue;
      }
      const material = /metal\s*-?\s*(?:ceramic|porcelana)/.test(clause) ? "5007002" : /ceromero/.test(clause) ? "5007020" : /resina\s+hibrida/.test(clause) ? "5007047" : /nucleo\s+ceramico/.test(clause) ? "5007013" : /cerec|e-?\s?max|enamic|disilicato|zirconi|circoni|libre\s+de\s+metal|ceramica|blocs/.test(clause) ? "5007041" : null;
      // PMMA suele ser el provisorio: no cuenta si se habla de retirarlo, y su cobro siempre queda por confirmar.
      const pmma = !material && isPmmaCrown(clause);
      const item = make(material ?? (pmma ? "5007005" : "5007041"), tooth, "instalación de corona", out.length + 1);
      if (item) push(material ? item : { ...item, advisory: pmma ? "Corona de PMMA: márcala si es la provisoria o cámbiala por la que corresponda." : "No se dictó el material de la corona: márcala si es libre de metal o cámbiala por la del material colocado." });
    }
  }
  // Cementación de una prótesis fija plural (PFP / puente): la inserción según el material dictado; el ajuste de oclusión es parte de ella.
  const pfpCementation = /\b(?:cementa\w*|insercion|instala\w*)\b[^.;]{0,40}\b(?:protesis\s+fija\s+plural|pfp|puente)\b|\b(?:protesis\s+fija\s+plural|pfp|puente)\b[^.;]{0,40}\bcementad\w*/.test(allPlain);
  if (pfpCementation) {
    const code = /metal\s*-?\s*(?:ceramic|porcelana)/.test(allPlain) ? "5007002" : /nucleo\s+ceramico/.test(allPlain) ? "5007013" : /ceromero/.test(allPlain) ? "5007020" : /resina\s+hibrida/.test(allPlain) ? "5007047" : /zirconi|circoni|disilicato|e-?max|libre\s+de\s+metal|ceramica\s+pura/.test(allPlain) ? "5007041" : null;
    if (code) push(make(code, null, "cementación de prótesis fija plural", out.length + 1));
  }
  // El código que eligió el modelo se contrasta con lo dictado (aunque exista en el catálogo).
  const said = fold(`${procedureLines.join("\n")}\n${dictated}`).split(/(?<=[.!?;])\s+|\n+/).filter(Boolean);
  const fdiOf = (tooth: number | null) => (tooth ? `${Math.floor(tooth / 10)}.${tooth % 10}` : "");
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const item = out[i];
    const evidence = fold(item.evidence);
    // «Instalación de implante» por una corona (definitiva o provisoria) o un pilar sobre un implante ya instalado.
    if (item.code === "5011001") {
      // Frases sobre el implante de esa pieza (con o sin punto: «3.6», «36»); si ninguna la nombra, todas las del implante.
      const implantSentences = said.filter((sentence) => /\bimplantes?\b/.test(sentence));
      const forTooth = item.tooth ? implantSentences.filter((sentence) => sentence.includes(fdiOf(item.tooth)) || new RegExp(`(?<![\\d.])${item.tooth}(?![\\d.])`).test(sentence)) : [];
      const about = forTooth.length ? forTooth : implantSentences;
      const installs = about.some((sentence) => !IMPLANT_PROSTHESIS.test(sentence) && /\b(?:instal|coloc)\w*\s+(?:en\s+(?:la\s+)?(?:pieza\s+)?\d(?:\.\d)?\s+)?(?:de\s+)?(?:un\s+|el\s+|los\s+|dos\s+)?implantes?\b|\bimplantes?\s+(?:inmediato|unitario)\b/.test(sentence));
      const crownSameTooth = out.some((other) => other !== item && other.tooth === item.tooth && /^(?:5011045|5011046|5007005|5007029)$/.test(other.code));
      // Sin ninguna frase del implante no hay con qué contradecir al modelo: el código se conserva.
      if (installs || !about.length || !(IMPLANT_PROSTHESIS.test(evidence) || crownSameTooth || about.every((sentence) => IMPLANT_PROSTHESIS.test(sentence)))) continue;
      // Corona provisoria sobre el implante: se cobra como corona provisoria, si no está ya.
      const provisional = /\bcorona\s+provisoria\s+adhesiva\b/.test(evidence) ? "5007029" : /\bcorona\s+provisori/.test(evidence) ? "5007005" : null;
      const replacement = provisional && !crownSameTooth ? make(provisional, item.tooth, item.evidence, i + 1) : null;
      if (replacement) out.splice(i, 1, replacement); else out.splice(i, 1);
    }
    // «Pulido de restauraciones antiguas» solo si se dictó; el pulido de una obturación nueva es parte de ella.
    else if (item.code === "5005034" && !said.some((sentence) => /\bpulido\s+(?:de\s+)?(?:las\s+|sus\s+)?(?:restauraciones|obturaciones|resinas|amalgamas)\b|\b(?:restauraciones|obturaciones|resinas|amalgamas)\s+antiguas\b|\brepulido\b/.test(sentence))) out.splice(i, 1);
    // Desobturación / retratamiento: no se cobra si en el dictado solo aparece como plan o para otra sesión.
    else if (item.code === "5006005") {
      const about = said.filter((sentence) => /\b(?:desobtur\w*|retratamiento|gutapercha)\b/.test(sentence));
      if (about.length && about.every((sentence) => PLANNED.test(sentence) && !PERFORMED_TODAY.test(sentence.replace(PLANNED_ALL, " ")))) out.splice(i, 1);
    }
  }
  const cementing = pfpCementation || /\b(?:cementa\w*|ketac|duolink|futurabond|relyx|u\s?200|choi[cs]e)\b/.test(allPlain);
  for (let i = out.length - 1; i >= 0; i -= 1) {
    const item = out[i];
    // Trepanación de urgencia solo si es una apertura de urgencia; no con conductometría, preparación u obturación de conductos.
    if (item.code === "5001019" && endoInProgress && !/\burgencia\b/.test(allPlain)) out.splice(i, 1);
    // El ajuste de oclusión tras cementar es parte de la cementación, no un «ajuste de plano oclusal».
    else if (item.code === "5013035" && cementing) out.splice(i, 1);
  }
  // Si las inactivaciones ya quedaron cobradas por pieza desde los actos, la versión «sin pieza» sobra (sería un doble cobro).
  const actInactivated = new Set(acts.filter((act) => act.tooth && actIsInactivation(act)).map((act) => act.tooth));
  const final = actInactivated.size && out.some((item) => item.code === "5010029" && item.tooth !== null && actInactivated.has(item.tooth))
    ? out.filter((item) => !(item.code === "5010029" && item.tooth === null))
    : out;
  return final.map((item, index) => ({ ...withoutPerformedEvidence(item, dictated), id: `pr-${index + 1}` }));
}

/** Tramo del texto que corresponde a una pieza: desde que se nombra hasta que se nombra otra pieza distinta. */
function toothSpan(text: string, tooth: number): string {
  const marks = [...text.matchAll(/(?<![\p{L}\d.,])([1-8])\.([1-8])(?![\d])/gu)].map((m) => ({ at: m.index ?? 0, tooth: Number(m[1]) * 10 + Number(m[2]) }));
  const parts: string[] = [];
  marks.forEach((mark, index) => {
    if (mark.tooth !== tooth) return;
    const next = marks.slice(index + 1).find((other) => other.tooth !== tooth);
    parts.push(text.slice(mark.at, next ? next.at : text.length));
  });
  return parts.join(" ");
}

const ENDO_FINISHED = /\b(?:obturacion\s+de\s+(?:los\s+)?conductos?|obc|gutapercha|guta|totalfill|total\s+fill|cono\s+unico)\b/;
const ENDO_SESSION = /\b(?:conductometria|preparacion\s+quimico|conductos?\s+(?:mv\d?|mb\d?|dv|db|ml|dl|p|u|v|l)\s*-?\s*\d|instrumentacion|irrigacion|naocl|hipoclorito|reciproc|protaper|limas?)\b/;
const ENDO_CODES = new Set(["5006001", "5006002", "5006003", "5006007", "5006008", "5006009", "5006015", "5006016", "5006005"]);

/** Corona, provisorio o pilar sobre un implante: prótesis, no la instalación del implante. */
const IMPLANT_PROSTHESIS = /\b(?:coronas?|provisori\w*|provisional\w*|pilar(?!\s+de\s+cicatrizacion)|tibase|ti\s?base|chimenea|atornillad\w*|segunda\s+fase)\b/;
/** Marcas de que el acto es un plan o queda para otra sesión. */
const PLANNED = /\b(?:plan|se\s+planifica\w*|planificad[oa]s?|se\s+debe(?:ra|n)?|debe\s+realizarse|proxim[oa]\s+(?:sesion|cita|control)|siguiente\s+sesion|se\s+indica|indicad[oa]s?|se\s+sugiere|sugerid[oa]s?|pendiente|por\s+realizar|a\s+realizar|se\s+programa|se\s+deriva|derivad[oa]s?|presupuest\w*)\b/;
const PLANNED_ALL = new RegExp(PLANNED.source, "g");

/** Verbos o marcas de que el acto se hizo en esta sesión (no un hallazgo existente). */
const PERFORMED_TODAY = /(?<![a-z])(?:se\s+(?:le\s+)?(?:realiza|realizan|realizo|obtura|obturan|obturo|restaura|restauran|restauro|coloca|colocan|coloco|aplica|aplican|aplico|sella|sellan|sello|hace|hizo|efectua|efectuo|trata|trato|instala|instalan|instalo)|realizad[oa]s?|colocad[oa]s?|aplicad[oa]s?|hoy|en\s+esta\s+sesion)(?![a-z])/;
const FINDING_ONLY_CODES = new Set([...AMALGAM_CODES, ...IONOMER_CODES, ...COMPOSITE_CODES, "5005012"]);

/**
 * «Obturación de resina en oclusal» o «sellante en palatino» sin verbo puede ser algo que la pieza ya tenía:
 * la prestación se propone desmarcada, con el motivo, hasta que el profesional confirme que se hizo hoy.
 */
function withoutPerformedEvidence(item: PrestacionItem, dictated: string): PrestacionItem {
  if (!dictated.trim() || item.advisory || !FINDING_ONLY_CODES.has(item.code)) return item;
  const keyword = item.code === "5005012" ? /sellant/ : /obtura|restaura|resina|composite|amalgama|ionomero/;
  const said = fold(dictated).split(/(?<=[.!?;])\s+|\n+/).filter((sentence) => keyword.test(sentence));
  if (!said.length || said.some((sentence) => PERFORMED_TODAY.test(sentence))) return item;
  return { ...item, advisory: "El dictado no dice que se haya hecho hoy (puede ser algo que la pieza ya tenía). Márcala solo si se realizó en esta sesión." };
}

/** Líneas de la sección «Procedimientos realizados» de una nota. */
export function procedureLinesOf(body: string): string[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((line) => line.trim() === "Procedimientos realizados");
  if (start < 0) return [];
  const out: string[] = [];
  for (let index = start + 1; index < lines.length && lines[index].trim() !== ""; index++) out.push(lines[index].trim());
  return out;
}

/** Reemplaza la sección «Prestaciones (arancel)» de la nota por las prestaciones aceptadas. */
export function withPrestacionesSection(body: string, items: Pick<PrestacionItem, "code" | "name" | "tooth">[]): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  for (let at = lines.findIndex(isPrestacionesHeader); at >= 0; at = lines.findIndex(isPrestacionesHeader)) {
    let stop = at + 1;
    while (stop < lines.length && lines[stop].trim() !== "") stop += 1;
    lines.splice(at, stop - at + (stop < lines.length ? 1 : 0));
  }
  // Sin repetir: dos prestaciones iguales en la misma pieza se dicen una vez.
  const texts = [...new Set(items.map(prestacionText))];
  if (!items.length) return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const cut = lines.findIndex((line) => line.trim() === "Transcripción completa");
  const end = cut >= 0 ? cut : lines.length;
  lines.splice(end, 0, ...(end > 0 && lines[end - 1].trim() !== "" ? [""] : []), PRESTACIONES_HEADER, ...texts, "");
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Tratamiento de conductos de una pieza sin saber si estaba vital o con lesión apical: el arancel distingue ambos,
 * así que se pregunta en vez de adivinar. Solo cuando ninguna prestación de conductos quedó asignada a esa pieza.
 */
export function endodonticQuestions(procedureLines: string[], prestaciones: (Pick<PrestacionItem, "code" | "tooth"> & { advisory?: string })[]): string[] {
  const out: string[] = [];
  for (const line of procedureLines.flatMap((item) => item.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ])/u))) {
    const plain = fold(line);
    if (!/\btratamiento\s+(?:de\s+)?(?:conductos?|endodontic\w*)|\bendodoncia\b|\bpulpectomia\b|\bbiopulpectomia\b|\bnecropulpectomia\b|\bobturacion\s+de\s+(?:los\s+)?conductos?\b/.test(plain)) continue;
    if (/retratamiento|desobtur|apertura\s+(?:cameral\s+)?y\s+medicacion|medicacion\s+intraconducto|\bno\s+se\s+realiz/.test(plain)) continue;
    // «Pieza 1.7 Trepanación… / OBC gutapercha»: la obturación de conductos suele ir en su propia frase, sin la pieza.
    const own = [...new Set(teethOf(line))];
    const all = [...new Set(teethOf(procedureLines.join(" ")))];
    const teeth = own.length ? own : all;
    if (teeth.length !== 1) continue;
    const tooth = teeth[0];
    // La variante «vital» propuesta desmarcada (sin vitalidad dictada) no responde la pregunta: se sigue preguntando.
    if (prestaciones.some((item) => item.tooth === tooth && !item.advisory && /^50060(?:01|02|03|07|08|09|15|16)$/.test(item.code))) continue;
    out.push(`¿La pieza ${Math.floor(tooth / 10)}.${tooth % 10} estaba vital o con lesión apical (necrosis, absceso)? El arancel tiene un código distinto para cada caso: quedó propuesta la variante vital, sin marcar.`);
  }
  return [...new Set(out)];
}
