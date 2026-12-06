/**
 * Lectura del texto libre de la anamnesis: ¿esta mención es algo que el paciente tiene o toma?
 * Una negación, un familiar, una alergia o una suspensión solo valen si están pegados a la mención; cualquier palabra
 * que no se conoce corta su alcance. Ante la duda la mención cuenta: es preferible avisar de más que callar un fármaco.
 */
export type Mood = "afirmado" | "negado" | "familiar" | "alergia" | "suspendido";
/** `drug`: se puede suspender o ser alergia. `allergen`: se lista como alergia con comas (penicilinas, antiinflamatorios). */
export type TermKind = { drug?: boolean; allergen?: boolean; allergyList?: boolean };

export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Frases: se separan en puntos (no decimales), punto y coma, saltos de línea y antes de cada «¿». */
export const splitSentences = (text: string) => fold(text).split(/(?:\.(?!\d)|[;\n!])+|(?=¿)/).map(s => s.trim()).filter(Boolean);

type Token = { t: string; start: number; term?: boolean };
const words = (list: string) => new Set(list.split(" "));

const NEGATORS = words("no niega niegan negado sin nunca jamas ni descarta descartado descartada descarto tampoco ausencia libre negativo");
const VERBS = words("fallecio murio registra consigna reporta toma tomaba tomando usa usaba usando utiliza consume consumia tiene tenia presenta refiere es era esta estuvo padece sufre sufrio tuvo recibe mantiene sigue");
const ALLERGY_WORD = /^(alergi\w*|alergic\w*|intoleran\w*|hipersensib\w*|anafilaxi\w*)$/;
const CONNECTORS = words(", y e o / + :");
const FILLERS = words("materno materna paterno paterna directo directa importancia relevancia previa previo de del la el los las un una unos unas ningun ninguna ningunas ningunos otra otras otro otros a al le lo se me su ha han haber habido sido tener tenido tomar tomado usar usado uso consumir consumido consumo presentar presentado referir referido padecer padecido sufrir sufrido antecedente antecedentes historia enfermedad enfermedades morbido morbidos patologia patologias cronica cronico cronicas tipo diagnostico diagnosticado diagnosticada nunca jamas tampoco actualmente actual como drogas droga ser estar recibido recibio recibir puesto colocado instalado hecho con en conocido conocida i ii 1 2");
/** Sustantivos que solo dejan pasar una negación si no hay una coma de por medio («niega tratamiento anticoagulante»). */
const SOFT = words("tratamiento control controles medicamento medicamentos farmacos remedios medicacion");
/** «su» solo acompaña a la negación en estas formas: «no controla su diabetes» no niega la diabetes. */
const ADJECTIVE = /(ico|ica|oso|osa|tenso|tensa|ado|ada)s?$/;

const FAMILY_WORD = /^(madre|padre|padres|abuel[oa]s?|herman[oa]s?|ti[oa]s?|hij[oa]s?|espos[oa]|marido|pareja|prim[oa]s?|familia|familiar(es)?|heredofamiliar(es)?|materno|paterno)$/;
const FAMILY_SENTENCE = /^(antecedentes?( [a-z]+)? (heredo)?familiar(es)?\b|heredo ?familiar(es)?\b|familiar(es)?\s*:|a\.?f\.?m?\s*:|amf\b)/;
const REPORTER = words("refiere informa indica dice cuenta relata comenta senala");

function tokenize(sentence: string, terms: RegExp): Token[] {
  const spans = [...sentence.matchAll(terms)].map(m => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const out: Token[] = [];
  let skipUntil = 0;
  for (const m of sentence.matchAll(/[a-z0-9]+|\(-\)|[,;:/()?¿=+-]/g)) {
    const start = m.index ?? 0;
    if (start < skipUntil) continue;
    const span = spans.find(s => s.start <= start && start < s.end);
    if (span) { out.push({ t: sentence.slice(span.start, span.end), start: span.start, term: true }); skipUntil = span.end; }
    else out.push({ t: m[0], start });
  }
  return out.filter(t => t.t !== "¿");
}

const isFamily = (tokens: Token[], i: number) => {
  const t = tokens[i].t, previous = tokens[i - 1]?.t ?? "";
  if (t === "madre" && /^celulas?$/.test(previous)) return false;
  // «Mama» y «papa» también son glándula y alimento: cuentan como familiar con posesivo o abriendo la frase.
  if (t === "mama" || t === "papa") return i === 0 || (/^(su|mi|la|el)$/.test(previous) && !/^(de|en)$/.test(tokens[i - 2]?.t ?? ""));
  return FAMILY_WORD.test(t);
};

function negatedBefore(tokens: Token[], at: number, term: string, allergen: boolean): boolean {
  let verb = false, joined = false, comma = false;
  for (let i = at - 1; i >= 0; i--) {
    const t = tokens[i].t;
    if (NEGATORS.has(t)) {
      if (t.startsWith("descart") && /^(no|se)$/.test(tokens[i - 1]?.t ?? "") && tokens.slice(Math.max(0, i - 2), i).some(x => x.t === "no")) return false;
      // «No, toma…» responde otra cosa; «diabetes no, hipertensión» niega lo anterior.
      if (t === "no" && (tokens[i + 1]?.t === "," || (tokens[i - 1]?.term && tokens[i + 1] && CONNECTORS.has(tokens[i + 1].t)))) return false;
      // «Niega alergias, hipertenso»: un adjetivo tras una coma describe al paciente.
      return !(joined && t !== "ni" && ADJECTIVE.test(term));
    }
    if (CONNECTORS.has(t)) {
      if (t === ":") continue;
      if (verb) return false;
      joined = true;
      if (t === ",") comma = true;
      continue;
    }
    // «Sin alergias usa X» o «Niega alergias, X» niegan la alergia, no X. «Niega alergia a A, B» sí es una lista.
    if (ALLERGY_WORD.test(t)) {
      if (verb || (comma && !(allergen && tokens[i + 1]?.t === "a"))) return false;
      verb = true;
      continue;
    }
    if (VERBS.has(t)) { verb = true; continue; }
    if (SOFT.has(t)) { if (joined) return false; continue; }
    if (t === "su" && !/^(toma|usa|tiene|presenta|refiere|a|de|con)$/.test(tokens[i - 1]?.t ?? "")) return false;
    if (tokens[i].term || FILLERS.has(t)) continue;
    return false;
  }
  return false;
}

function familyBefore(tokens: Token[], at: number): boolean {
  let verb = false;
  for (let i = at - 1; i >= 0; i--) {
    const t = tokens[i].t;
    if (isFamily(tokens, i)) {
      // «Vive con su hermana», «igual que su mamá» o «la madre refiere que…» no hablan de la familia.
      let j = i - 1;
      while (j >= 0 && /^(su|la|el|mi)$/.test(tokens[j].t)) j--;
      if (/^(con|que|a|por)$/.test(tokens[j]?.t ?? "")) return false;
      return !REPORTER.has(tokens[i + 1]?.t ?? "");
    }
    if (t === "paciente" || t === "pero" || t === "aunque") return false;
    if (CONNECTORS.has(t)) { if (t !== ":" && verb) return false; continue; }
    if (VERBS.has(t)) { verb = true; continue; }
    if (tokens[i].term || FILLERS.has(t) || ALLERGY_WORD.test(t)) continue;
    return false;
  }
  return false;
}

function allergyBefore(tokens: Token[], at: number, allergen: boolean): boolean {
  for (let i = at - 1; i >= 0; i--) {
    const t = tokens[i].t;
    if (ALLERGY_WORD.test(t) || t === "reaccion") return true;
    if ((t === "tolera" || t === "tolerar") && tokens[i - 1]?.t === "no") return true;
    if (t === ",") { if (allergen) continue; return false; }
    if (CONNECTORS.has(t) || t === "ni" || tokens[i].term || /^(a|al|la|el|los|las|de|del|tipo|medicamentos?|farmacos?|como|con)$/.test(t)) {
      // «Alergia…, en tratamiento con X»: «con» solo une una alergia si va pegado a «reacción».
      if (t === "con" && tokens[i - 1]?.t !== "reaccion") return false;
      continue;
    }
    return false;
  }
  return false;
}

/** Suspensión por un rato o ya revertida: el paciente sigue con el fármaco. */
const TEMPORARY = /\b(reinici\w*|retom\w*|volvio a|antes de(l)?\b|por \d+ (dias?|horas?|h)\b|hace \d+ dias?|temporalmente)/;
const STOP_VERB = /^(suspendi|suspendio|suspendido|suspendida|suspendimos|suspendieron|suspende|suspendiendo|suspension)$/;
function stoppedBefore(tokens: Token[], at: number): boolean {
  for (let i = at - 1; i >= 0; i--) {
    const t = tokens[i].t;
    const negatedStop = () => tokens.slice(Math.max(0, i - 2), i).some(x => /^(no|nunca|sin|jamas)$/.test(x.t));
    if (STOP_VERB.test(t)) return !negatedStop();
    // «Dejó el Xarelto» es suspender; «el médico le dejó el Xarelto» es indicarlo.
    if (t === "dejo") return /^(de|el|la)$/.test(tokens[i + 1]?.t ?? "") && !/^(le|me|les)$/.test(tokens[i - 1]?.t ?? "") && !negatedStop();
    if (/^(cambio|cambiaron|cambiado)$/.test(t)) return true;
    if (/^(el|la|los|las|de|del|su|tomar|usar|consumir|uso|tratamiento|con|ha|han|habia|y|e)$/.test(t) || tokens[i].term) continue;
    return false;
  }
  return false;
}

const DOSE = /^\s*(\d+([.,]\d+)?\s*(mg|mcg|ug|g|ui|ml)\b|cada\b|al dia\b|diari|semanal|mensual)/;
const NEGATIVE = String.raw`(?:no|niega|negativ[oa]|nunca|ningun[oa]|\(-\))\s*(?=$|,|\)|nunca\b)`;

/** Cómo se dice la mención que va de `index` a `index + length` dentro de su frase. `terms` son las palabras clínicas conocidas. */
export function moodOf(sentence: string, index: number, length: number, terms: RegExp, kind: TermKind = {}): Mood {
  const tokens = tokenize(sentence, terms);
  let at = tokens.findIndex((t, i) => t.start <= index && (i + 1 >= tokens.length || tokens[i + 1].start > index));
  if (at < 0) at = tokens.length;
  const after = sentence.slice(index + length);
  const term = tokens[at]?.t ?? "";

  if (FAMILY_SENTENCE.test(sentence) && !/\b(paciente|personales)\b/.test(sentence.slice(0, index))) return "familiar";
  if (/^\s*(en la familia\b|por (linea|rama) (materna|paterna)\b)/.test(after) || /^\s*(\(\s*|:\s*|en (la|su|el) |de (la|su|el) )(?:su |la |el )?(madre|padre|abuel\w+|herman\w+)\b/.test(after) || familyBefore(tokens, at)) return "familiar";

  // Pregunta contestada que no, o «dato: no», «dato (-)», «dato descartado».
  const question = after.indexOf("?");
  if (question >= 0 && new RegExp(`^\\s*(${NEGATIVE}|descartad[oa])`).test(after.slice(question + 1))) return "negado";
  if (new RegExp(`^(\\s*tipo\\s*(\\d|i+))?\\s*(?:[:=-]\\s*)?(${NEGATIVE}|(descartad[oa]|negad[oa])\\b)`).test(after)) return "negado";
  if (/\bpregunt\w* (si|por|sobre)\b(?![^,:]*\b(refiere|toma|usa)\b)[^,:]*$/.test(sentence.slice(0, index))) return "negado";
  if (negatedBefore(tokens, at, term, !!(kind.allergen || kind.allergyList))) return "negado";

  if (kind.drug || kind.allergen) {
    if (!DOSE.test(after) && allergyBefore(tokens, at, !!kind.allergen)) return "alergia";
  }
  if (kind.drug) {
    if (/^\s*[(:]?\s*suspendid[oa]\b(?!\s*(temporalmente|hoy|ayer|por (el|la) (cirugia|procedimiento|exodoncia)))/.test(after)) return "suspendido";
    if (stoppedBefore(tokens, at) && !TEMPORARY.test(sentence)) return "suspendido";
  }
  return "afirmado";
}
