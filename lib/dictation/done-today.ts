/**
 * Reconoce lo que se HIZO HOY dicho en una frase. Son listas cerradas a propósito: ante una redacción que no calza
 * (negación, plan, relato, antecedente, otra pieza en la misma frase) no se afirma nada y la ficha queda como estaba.
 */

/** Pieza o lista de piezas: «la pieza 1.2», «las piezas 1.1 y 2.1», «la 36». */
const TOOTH = String.raw`(?:(?:la|las|el|los)\s+)?(?:(?:piezas?|dientes?|pzas?\.?)\s+)?(?:fdi\s+)?[1-8]\.?[1-8](?![\d.,]?\d)`;
const TOOTH_LIST = String.raw`${TOOTH}(?:\s*(?:,|y|e)\s*${TOOTH})*`;
const LEAD = String.raw`^(?:(?:hoy|en\s+la\s+sesi[oó]n\s+de\s+hoy),?\s+)?(?:(?:en\s+)?${TOOTH_LIST}\s*[,:]?\s+)?`;

const bare = (sentence: string) => sentence.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");

/** Palabras que dicen que no se hizo, que no es de hoy o que quedó algo por hacer. */
const NOT_DONE = /(?<!\p{L})(?:no|sin|ni|falta\p{L}*|pendiente\p{L}*|pr[oó]xim\p{L}*|siguiente|parcial\p{L}*|provisori\p{L}*|temporal\p{L}*|prueba|previ[ao]\p{L}*|antes|retir\p{L}*|elimin\p{L}*|remo[cv]\p{L}*|desobtur\p{L}*|tercio|resto|difier\p{L}*|diferid\p{L}*|posterg\p{L}*|suspend\p{L}*|si|caso|plan\p{L}*|hace|años?|antecedente\p{L}*|refiere|relata|señala|preventiv\p{L}*|necesari\p{L}*|requiere|deriva\p{L}*|mañana|semana)(?!\p{L})/iu;

const GUTTA_MATERIAL = String.raw`(?:cemento(?:\s+(?:sellador|biocer[aá]mico|de\s+grossman))?|sellador(?:\s+biocer[aá]mico)?|total\s?fill|ah\s?plus|sealapex|bio-?c(?:\s+sealer)?)`;
const GUTTA_ACT = String.raw`(?:obturaci[oó]n(?:\s+definitiva)?(?:\s+(?:de\s+los\s+conductos|de\s+conductos?|del\s+conducto))?)\s+con\s+(?:conos?\s+de\s+)?gutapercha(?:\s*(?:,|y)\s*${GUTTA_MATERIAL})*(?:,?\s+seguid[ao]\s+de\s+sellado\s+con\s+[^,;]{3,50})?`;
const GUTTA_DONE = new RegExp(
  `${LEAD}(?:se\\s+(?:realiza|realiz[oó]|efect[uú]a|efectu[oó])\\s+(?:(?:la\\s+)?${GUTTA_ACT}|(?:irrigaci[oó]n|instrumentaci[oó]n)[^;]{0,140}?(?:,?\\s+seguid[ao]\\s+de|,?\\s+y)\\s+${GUTTA_ACT})`
  + `|se\\s+obtur(?:a|an|[oó]|aron)(?:\\s+definitivamente)?(?:\\s+(?:los\\s+)?conductos)?\\s+con\\s+(?:conos?\\s+de\\s+)?gutapercha(?:\\s*(?:,|y)\\s*${GUTTA_MATERIAL})*)`
  + `(?:\\s+(?:en|de)\\s+${TOOTH_LIST})?$`, "iu");

/** «Se realiza obturación con gutapercha»: solo la frase afirmativa y completa, sin nada que la ponga en duda. */
export function gutaperchaDone(sentence: string): boolean {
  const text = bare(sentence);
  return !NOT_DONE.test(text) && GUTTA_DONE.test(text);
}

/** La nota deja la pieza abierta o con algo pendiente en los conductos: no se da por terminada sin preguntar. */
export const CANALS_LEFT_OPEN = /(?<!\p{L})(?:(?:medicaci[oó]n|curaci[oó]n)\s+intraconducto|pieza\s+abierta|dej\p{L}*\s+(?:la\s+pieza\s+)?abiert\p{L}*|(?:no\s+(?:se\s+)?(?:ha\s+)?(?:logra\p{L}*\s+)?(?:encontr\p{L}*|encuentr\p{L}*|localiz\p{L}*|ubic\p{L}*|permeabiliz\p{L}*|hall\p{L}*)|(?:falta|pendiente|sin\s+(?:encontrar|localizar|ubicar))\p{L}*)[^.;]{0,60}?(?:conductos?|canal(?:es)?|MV\s?2)|(?:conductos?|canal(?:es)?|MV\s?2)[^.;]{0,80}?(?:no\s+(?:se\s+)?(?:ha\s+)?(?:logra\p{L}*\s+)?(?:encontr|encuentr|localiz|ubic|permeabiliz|hall)\p{L}*|pendiente\p{L}*))(?!\p{L})/iu;

const CANAL_WORD = /(?<!\p{L})(?:conductos?|canal(?:es)?|M[VB]\s?[23]|mesial(?:es)?|distal(?:es)?|mesio\p{L}+|disto\p{L}+|palatin[ao]|ra[ií]z)(?!\p{L})/iu;
const LEFT_WORD = /(?<!\p{L})(?:no|sin|falta\p{L}*|resta\p{L}*|queda\p{L}*\s+(?:\p{L}+\s+){0,2}?(?:por|para|sin|pendiente\p{L}*)|por\s+(?:obturar|instrumentar|localizar|permeabilizar)|pr[oó]xim\p{L}*|siguiente|pendiente\p{L}*|obturar[aá]n?|hidr[oó]xido|calcificad\p{L}*|obliterad\p{L}*|medicaci[oó]n|completar[aá]n?|otra\s+(?:sesi[oó]n|cita|visita)|a[uú]n|todav[ií]a|s[oó]lo|tercio\s+(?:medio|coronal))(?!\p{L})/iu;
/** Frases habituales con «sin» o «no» que no dejan nada pendiente. */
const NOTHING_LEFT = /(?<!\p{L})(?:sin|no\s+(?:se\s+)?(?:refiere|presenta|hay|observa\p{L}*))\s+(?:extrusi[oó]n|sobreobturaci[oó]n|vac[ií]os|olor|complicaciones|incidentes|inconvenientes|novedad(?:es)?|observaciones|dolor|molestias|s[ií]ntomas|sintomatolog[ií]a|exudado|sangrado|mal\s+olor)(?!\p{L})/giu;

/** La nota deja la pieza abierta o algo pendiente en los conductos: ante la duda, la terminada queda sin marcar. */
export function canalsLeftOpen(text: string): boolean {
  return CANALS_LEFT_OPEN.test(text) || noteSentences(text).some((sentence) => {
    const rest = sentence.replace(NOTHING_LEFT, " ");
    return CANAL_WORD.test(rest) && LEFT_WORD.test(rest);
  });
}

const ENDO_PLAIN = new RegExp(
  `${LEAD}se\\s+(?:realiza|realizan|realiz[oó]|efect[uú]a|efectu[oó]|inicia|inici[oó]|contin[uú]a|continu[oó])\\s+(?:(?:el|un|la)\\s+)?`
  + `(?:(?:re-?)?tratamientos?\\s+(?:endod[oó]nticos?|de\\s+(?:conductos?|canales|endodoncia))|(?:re-?)?endodoncias?)`
  + `(?:\\s+(?:en|de)\\s+${TOOTH_LIST})?(?<tail>\\s*(?:[,:]|(?<!\\p{L})(?:con|mediante)(?!\\p{L})).*)?$`, "iu");

/** «Se realiza endodoncia en la pieza 3.6»: hecho hoy, sin decir la etapa y sin otra pieza en la frase. */
export function endoDoneWithoutStage(sentence: string, mentionsTooth: (text: string) => boolean): boolean {
  const match = ENDO_PLAIN.exec(bare(sentence));
  if (!match) return false;
  const tail = match.groups?.tail ?? "";
  const whole = bare(sentence).slice(0, bare(sentence).length - tail.length);
  return !NOT_DONE.test(whole) && !NOT_DONE.test(tail) && !mentionsTooth(tail);
}

/** Secciones de una nota que no son lo hecho hoy, y las que vuelven a serlo. */
const NOT_TODAY_SECTION = /^(?:examen(?: \(odontograma\))?|otros hallazgos del examen|prestaciones \(arancel\)|diagn[oó]sticos?(?: \(cie-11\))?|plan(?: de tratamiento)?|(?:(?:plan(?: de| para)?|en|para)(?: la)? )?(?:pr[oó]xim[ao]|siguiente) (?:sesi[oó]n|cita|visita)|pr[oó]ximos pasos|pendientes?(?: por hacer)?|tratamiento pendiente|plan a seguir|en otr[ao] (?:cl[ií]nica|centro|consulta)|transcripci[oó]n completa|anamnesis(?: y antecedentes)?|antecedentes(?: [^:]{0,40})?|alergias|medicamentos|motivo(?: y relato| de consulta)|indicaciones|presupuesto|sondaje|pagos|pr[oó]xima cita)\s*[:.]?$/iu;
/** Rótulo de relato en la misma línea: se salta su primera frase; lo que sigue puede ser de hoy. */
const STORY_INLINE = /^(?:anamnesis|antecedentes|motivo(?: de consulta)?)\s*:/iu;
/** Rótulo de plan en la misma línea: se salta la línea entera. */
const PLAN_INLINE = /^(?:plan(?: de tratamiento| a seguir)?|tratamiento pendiente|(?:pr[oó]xim[ao]|siguiente) (?:sesi[oó]n|cita|visita)|pr[oó]ximos pasos|pendientes?)\s*:/iu;
const TODAY_SECTION = /^(?:hoy|sesi[oó]n de hoy|procedimientos?(?: realizados?)?(?: hoy)?|tratamiento realizado|otros dichos|aclaraciones del profesional|pendiente de aclarar|evoluci[oó]n)\s*:?$/iu;

export function doneTodayText(body: string): string {
  let skipping = false;
  return body.split("\n").flatMap((line) => {
    const header = line.trim();
    if (NOT_TODAY_SECTION.test(header)) skipping = true;
    else if (TODAY_SECTION.test(header)) skipping = false;
    else if (!skipping && !PLAN_INLINE.test(header)) return [STORY_INLINE.test(header) ? noteSentences(header).slice(1).join(" ") : line];
    return [];
  }).join("\n");
}

/** Frases de una nota; el punto de «3.6» o de «pza.» no corta. */
export function noteSentences(text: string): string[] {
  return text.split(/\n+|(?<=[.;])(?<!(?<!\p{L})pzas?\.)\s+/iu).map((sentence) => sentence.trim()).filter(Boolean);
}

const GAP = String.raw`(?:[^.;]|\.(?=\d))*?`;
const FILLING_NOUN = String.raw`(?:restauraci\p{L}*|obturaci[oó]n(?:es)?|reconstrucci[oó]n(?:es)?|resinas?|amalgamas?|ion[oó]mero|IRM)(?!\p{L})`;
const FILLING_PATTERNS = [
  new RegExp(String.raw`(?<!\p{L})(?:se\s+(?:ha\s+)?(?:(?:re)?(?:realiz(?:a|an|[oó]|aron|ado)|efect(?:[uú]a|u[oó]|uado)|coloc(?:a|an|[oó]|aron|ado))|dej(?:a|an|[oó]|ado))|realizo|coloco|dejo|realizad[ao])\s${GAP}(?<!\p{L})${FILLING_NOUN}`, "iu"),
  /(?<!\p{L})(?:se\s+(?:ha\s+)?(?:(?:re)?obtur(?:a|an|[oó]|aron|ado)|restaur(?:a|an|[oó]|aron|ado)|reconstru(?:ye|yen|y[oó]))|obturo|restauro)(?!\p{L})/iu,
  /^(?:restauraci[oó]n|obturaci[oó]n|reconstrucci[oó]n)(?:es)?(?!\p{L})/iu,
];
const SEALANT_PATTERNS = [
  /(?<!\p{L})(?:se\s+(?:ha\s+)?(?:realiz|aplic|coloc)(?:a|an|[oó]|aron|ado)\s+(?:(?:el|un|los|unos)\s+)?|aplicaci[oó]n\s+de\s+)sellantes?(?!\p{L})/iu,
  /^sellantes?\s+(?:en|de)(?!\p{L})/iu,
];
/** Todo el relato o la frase habla de otro momento o de otra persona. */
const OTHER_TIME = /(?<!\p{L})(?:refiere|relata|comenta|señala|indica\s+que|antecedente\p{L}*|hace\s+(?:\d+|un[oa]?|varios|algunos)\s+(?:d[ií]as|semanas?|mes(?:es)?|años?)|presupuesto|cotizaci[oó]n|rechaza|en\s+otr[ao]\s+(?:cl[ií]nica|centro|consulta|dentista|profesional)|en\s+(?:19|20)\d\d)(?!\p{L})|^(?:plan|pendiente)(?!\p{L})/iu;
/** Junto al acto: todavía no se hace, no se hizo, o lo que se hizo es otra cosa sobre la restauración. */
const NOT_THIS_ACT = /(?<!\p{L})(?:no|sin|planific\p{L}*|pr[oó]xim\p{L}*|program\p{L}*|pendiente\p{L}*|recomienda|sugiere|requiere|difiere|descarta|indica|control|pulido|evaluar|radiograf\p{L}*|retir\p{L}*|remo[cv]\p{L}*|antigu\p{L}*|deficiente|filtrad\p{L}*|fracturad\p{L}*|(?:restauraci[oó]n|obturaci[oó]n|resina)(?:es)?\s+(?:\p{L}+\s+)?(?:con\s+filtraci[oó]n|en\s+buen\s+estado)|defectuos\p{L}*|desalojo|observa|presenta|conductos?|canales|gutapercha)(?!\p{L})/iu;

function actIn(sentence: string, patterns: RegExp[]): boolean {
  if (OTHER_TIME.test(sentence)) return false;
  return patterns.some((pattern) => {
    const match = pattern.exec(sentence);
    if (!match) return false;
    // Se mira solo el tramo del acto: «…, se indica control en 6 meses» no anula lo hecho.
    const cut = /,\s+|\s+y\s+(?=se\s)/giu;
    let from = 0;
    let to = sentence.length;
    for (const found of sentence.matchAll(cut)) {
      if (found.index + found[0].length <= match.index) from = found.index + found[0].length;
      else if (found.index >= match.index + match[0].length) { to = found.index; break; }
    }
    return !NOT_THIS_ACT.test(sentence.slice(from, to));
  });
}

/** Sellado de endodoncia, blanqueamiento, muñón, chimenea…: no son una restauración a la que le falte la cara. */
const NO_FACE_ACT = /(?<!\p{L})(?:algod[oó]n|blanqueamiento|intracameral|intracoronari\p{L}*|intraconducto|sellado|mu[ñn][oó]n\p{L}*|chimenea|cantil[eé]ver|alargamiento|retr[oó]grada|obturaci[oó]n\s+radicular|f[ií]stula|feruli\p{L}*|carillas?|provisorio\s+de|corona\s+provisoria|cementaci[oó]n\s+(?:de|con)|bandas?\s+(?:de|con)|[oó]sea|papila)(?!\p{L})/iu;
export const fillingDone = (sentence: string) => !NO_FACE_ACT.test(sentence) && actIn(sentence, FILLING_PATTERNS);
export const sealantDone = (sentence: string) => actIn(sentence, SEALANT_PATTERNS);

export const PROVISIONAL = /(?<!\p{L})(?:provisori[ao]|temporal|IRM|cavit|eugenato)(?!\p{L})/iu;
/** Acto de endodoncia: una obturación provisoria junto a esto es el sellado entre sesiones. */
export const ENDO_ACT = /(?<!\p{L})(?:conductos?|canales|endod\p{L}*|cameral|algod[oó]n|(?:bio|necro)?pulpectom\p{L}*|pulpotom\p{L}*|trepanaci\p{L}*|intraconducto|conductometr\p{L}*|gutapercha)(?!\p{L})/iu;
export const FACE_WORD = /(?<!\p{L})(?:oclusal\p{L}*|ocluso\p{L}*|mesi(?:al|o)\p{L}*|dist(?:al|o)\p{L}*|vestibular\p{L}*|bucal\p{L}*|palatin\p{L}*|lingual\p{L}*|incisal\p{L}*|cervical\p{L}*|fosas\s+y\s+fisuras)(?!\p{L})|(?<!\p{L})(?:MOD|MO|OD|OM|DO|OV|OP)(?!\p{L})|(?<!\p{L})(?:en|restauraci[oó]n|resina)\s+[OMDVPL](?![\p{L}\d]|\.[\p{L}\d])/u;
