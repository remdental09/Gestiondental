/**
 * Alertas clínicas de la anamnesis: qué cambia hoy y qué falta preguntar, con su fuente.
 * Reglas fijas (no hay IA): cada una tiene un disparador, una conducta resumida de una guía publicada y un caso en `tests/`.
 * La app propone y el cirujano dentista decide: no bloquea, no cambia la ficha ni la receta.
 * Nunca convierte algo negado, preguntado o de un familiar en antecedente del paciente.
 */
import { anamnesisAlerts, FOLLOW_UP_OPTIONS, type Anamnesis } from "./anamnesis.ts";
import { fold, moodOf, splitSentences, type TermKind } from "./clinical-text.ts";

export type AlertLevel = "rojo" | "ambar";
export type AlertSource = { label: string; url: string };
export type AlertQuestion = { id: string; text: string; basis: string; options: Array<[string, string]> };
export type ClinicalAlert = { id: string; level: AlertLevel; title: string; because: string; actions: string[]; sources: AlertSource[]; question?: AlertQuestion };
export type AnsweredQuestion = { id: string; text: string; answer: string };
export type ClinicalResult = {
  alerts: ClinicalAlert[];
  /** Respuestas vigentes de un toque, para poder corregirlas. */
  answered: AnsweredQuestion[];
  /** Alertas de siempre (alergias, condiciones marcadas…) que ninguna regla explica todavía. */
  others: string[];
};

/* ── Fuentes ───────────────────────────────────────────────────────────── */
const SDCEP_DOAC: AlertSource = { label: "SDCEP 2022 · anticoagulantes directos", url: "https://companion.sdcep.org.uk/management-of-dental-patients-taking-anticoagulants-or-antiplatelet-drugs/treatment-recommendations/direct-oral-anticoagulants-doacs/higher-risk-of-bleeding-complications" };
const SDCEP_QUICK: AlertSource = { label: "SDCEP 2022 · guía rápida", url: "https://www.sdcep.org.uk/media/imrflqss/sdcep-anticoagulants-quick-reference-guide-2nd-edition.pdf" };
const SDCEP_PLATELET: AlertSource = { label: "SDCEP 2022 · antiagregantes", url: "https://companion.sdcep.org.uk/management-of-dental-patients-taking-anticoagulants-or-antiplatelet-drugs/treatment-recommendations/antiplatelet-drugs/" };
const SDCEP_INTERACTIONS: AlertSource = { label: "SDCEP · interacciones al recetar", url: "https://sdcepdentalprescribing.nhs.scot/guidance/supporting-tools/drug-interactions/" };
const SDCEP_ANALGESIA: AlertSource = { label: "SDCEP 2021 · analgésicos", url: "https://sdcepdentalprescribing.nhs.scot/guidance/supporting-tools/contraindications-cautions/contraindications-cautions-analgesics/other/" };
const SDCEP_ACUTE: AlertSource = { label: "SDCEP · urgencias, interacciones", url: "https://www.acutedentalproblems.sdcep.org.uk/guidance/overarching-principles/drug-interactions/" };
const SDCEP_HYPERSENSITIVITY: AlertSource = { label: "SDCEP · dolor odontogénico", url: "https://www.sdcepdentalprescribing.nhs.scot/guidance/odontogenic-pain/" };
const SDCEP_RENAL: AlertSource = { label: "SDCEP · antiinflamatorios y riñón", url: "https://sdcepdentalprescribing.nhs.scot/guidance/supporting-tools/contraindications-cautions/contraindications-cautions-analgesics/renal-conditions/" };
const SDCEP_BLEEDING: AlertSource = { label: "SDCEP · antiinflamatorios y sangrado", url: "https://sdcepdentalprescribing.nhs.scot/guidance/supporting-tools/contraindications-cautions/contraindications-cautions-analgesics/bleeding-tendencies/" };
const SDCEP_GI: AlertSource = { label: "SDCEP · antiinflamatorios y estómago", url: "https://sdcepdentalprescribing.nhs.scot/guidance/supporting-tools/contraindications-cautions/contraindications-cautions-analgesics/gastrointestinal-conditions/" };
const BDJ_ALLERGY: AlertSource = { label: "Br Dent J 2008 · alergia a fármacos", url: "https://www.nature.com/articles/sj.bdj.2008.347.pdf" };
const AAFP: AlertSource = { label: "AAFP 2021 · pase médico dental", url: "https://www.aafp.org/afp/2021/1100/p476.html" };
const SPS_LA: AlertSource = { label: "SPS (NHS) · anestesia local", url: "https://sps.nhs.uk/articles/managing-interactions-with-local-anaesthetics-in-dentistry/" };
const SPS_STEROID: AlertSource = { label: "SPS (NHS) 2019 · insuficiencia suprarrenal", url: "https://sps.nhs.uk/articles/what-steroid-supplementation-is-required-for-a-patient-with-primary-adrenal-insufficiency-undergoing-a-dental-procedure/" };
const ADA_BP: AlertSource = { label: "ADA · hipertensión", url: "https://www.ada.org/resources/research/science-and-research-institute/oral-health-topics/hypertension" };
const ADA_PROPHYLAXIS: AlertSource = { label: "ADA · profilaxis antibiótica", url: "https://www.ada.org/en/resources/ada-library/oral-health-topics/antibiotic-prophylaxis" };
const AAOMS: AlertSource = { label: "AAOMS 2022 · osteonecrosis por fármacos", url: "https://aaoms.org/wp-content/uploads/2024/03/mronj_position_paper.pdf" };
const ORN: AlertSource = { label: "ISOO-MASCC-ASCO 2024 · osteorradionecrosis", url: "https://guidelinecentral.com/guideline/3565810" };
const MINSAL_DM: AlertSource = { label: "MINSAL 2023 · atención periodontal en diabetes", url: "https://www.uchile.cl/dam/jcr:9e16c548-f50a-4faa-b0cb-0d4bbfc4bb51/OTTT%20DM-Periodoncia_ECICEP_2023.pdf" };
const GLP1: AlertSource = { label: "Guía multisociedad 2024 · GLP-1", url: "https://www.eurekalert.org/news-releases/1063110" };

/* ── Fármacos: principio activo, marcas y grupos ───────────────────────── */
type Tag = "doac" | "vka" | "hbpm" | "antiagregante" | "aspirina" | "aine" | "isrs" | "litio" | "metotrexato" | "antihipertensivo" | "corticoide"
  | "epi-limitada" | "estatina" | "calcioantagonista" | "carbamazepina" | "ciclosporina" | "domperidona" | "teofilina" | "antirresortivo" | "glp1";
type Drug = { name: string; words: string[]; tags: Tag[] };

const d = (name: string, tags: Tag[], ...brands: string[]): Drug => ({ name, tags, words: [name, ...brands] });
const DRUGS: Drug[] = [
  d("Rivaroxabán", ["doac"], "xarelto"), d("Apixabán", ["doac"], "eliquis"), d("Dabigatrán", ["doac"], "pradaxa"), d("Edoxabán", ["doac"], "lixiana"),
  d("Acenocumarol", ["vka"], "neosintrom", "sintrom"), d("Warfarina", ["vka"], "coumadin"),
  d("Enoxaparina", ["hbpm"], "clexane"), d("Dalteparina", ["hbpm"], "fragmin"), d("Heparina", ["hbpm"]),
  d("Clopidogrel", ["antiagregante"], "plavix"), d("Prasugrel", ["antiagregante"], "effient"), d("Ticagrelor", ["antiagregante"], "brilinta"), d("Dipiridamol", ["antiagregante"]),
  d("Aspirina", ["aspirina"], "acido acetilsalicilico", "cardioaspirina", "aas", "aspirinetas", "aspirineta"),
  d("Ibuprofeno", ["aine"]), d("Naproxeno", ["aine"]), d("Diclofenaco", ["aine"]), d("Ketoprofeno", ["aine"]), d("Ketorolaco", ["aine"]), d("Meloxicam", ["aine"]), d("Piroxicam", ["aine"]), d("Nimesulida", ["aine"]), d("Celecoxib", ["aine"]), d("Etoricoxib", ["aine"]),
  d("Sertralina", ["isrs"], "zoloft", "altruline"), d("Fluoxetina", ["isrs"], "prozac"), d("Escitalopram", ["isrs"], "lexapro"), d("Citalopram", ["isrs"]), d("Paroxetina", ["isrs"], "paxil"), d("Fluvoxamina", ["isrs"]),
  d("Litio", ["litio"]), d("Metotrexato", ["metotrexato"], "metrotexato", "metotrexate"),
  d("Losartán", ["antihipertensivo"]), d("Valsartán", ["antihipertensivo"], "diovan"), d("Candesartán", ["antihipertensivo"]), d("Telmisartán", ["antihipertensivo"]), d("Irbesartán", ["antihipertensivo"]),
  d("Enalapril", ["antihipertensivo"]), d("Ramipril", ["antihipertensivo"]), d("Lisinopril", ["antihipertensivo"]), d("Captopril", ["antihipertensivo"]),
  d("Hidroclorotiazida", ["antihipertensivo"]), d("Furosemida", ["antihipertensivo"]), d("Espironolactona", ["antihipertensivo"]),
  d("Atenolol", ["antihipertensivo"]), d("Bisoprolol", ["antihipertensivo"]), d("Metoprolol", ["antihipertensivo"]), d("Carvedilol", ["antihipertensivo"]),
  d("Propranolol", ["antihipertensivo", "epi-limitada"]), d("Nadolol", ["antihipertensivo", "epi-limitada"]), d("Pindolol", ["antihipertensivo", "epi-limitada"]), d("Sotalol", ["epi-limitada"]), d("Timolol", ["epi-limitada"]),
  d("Amlodipino", ["antihipertensivo", "calcioantagonista"]), d("Nifedipino", ["antihipertensivo", "calcioantagonista"]), d("Nitrendipino", ["antihipertensivo", "calcioantagonista"]), d("Verapamilo", ["calcioantagonista"]), d("Diltiazem", ["calcioantagonista"]),
  d("Prednisona", ["corticoide"]), d("Prednisolona", ["corticoide"]), d("Deflazacort", ["corticoide"]), d("Dexametasona", ["corticoide"]), d("Hidrocortisona", ["corticoide"]), d("Metilprednisolona", ["corticoide"]), d("Betametasona", ["corticoide"]),
  d("Amitriptilina", ["epi-limitada"]), d("Nortriptilina", ["epi-limitada"]), d("Imipramina", ["epi-limitada"], "tofranil"), d("Clomipramina", ["epi-limitada"], "anafranil"), d("Doxepina", ["epi-limitada"]), d("Trimipramina", ["epi-limitada"]),
  d("Venlafaxina", ["epi-limitada"]), d("Duloxetina", ["epi-limitada"]), d("Bupropión", ["epi-limitada"]), d("Haloperidol", ["epi-limitada"]), d("Clorpromazina", ["epi-limitada"]), d("Trifluoperazina", ["epi-limitada"]), d("Entacapona", ["epi-limitada"]),
  d("Atorvastatina", ["estatina"], "lipitor"), d("Rosuvastatina", ["estatina"], "crestor"), d("Simvastatina", ["estatina"]), d("Pravastatina", ["estatina"]), d("Lovastatina", ["estatina"]),
  d("Carbamazepina", ["carbamazepina"]), d("Ciclosporina", ["ciclosporina"]), d("Domperidona", ["domperidona"]), d("Teofilina", ["teofilina"]),
  d("Alendronato", ["antirresortivo"], "fosamax", "alendronico"), d("Risedronato", ["antirresortivo"], "actonel", "risedronico"), d("Ibandronato", ["antirresortivo"], "bonviva", "ibandronico"), d("Pamidronato", ["antirresortivo"]),
  d("Ácido zoledrónico", ["antirresortivo"], "zoledronato", "zoledronico", "zometa", "aclasta"), d("Denosumab", ["antirresortivo"], "prolia", "xgeva"), d("Bisfosfonatos", ["antirresortivo"], "bisfosfonato", "bifosfonato", "bifosfonatos"),
  d("Semaglutida", ["glp1"], "ozempic", "wegovy", "rybelsus"), d("Liraglutida", ["glp1"], "victoza", "saxenda"), d("Dulaglutida", ["glp1"], "trulicity"), d("Tirzepatida", ["glp1"], "mounjaro"),
  d("Metformina", []), d("Sitagliptina", []), d("Vildagliptina", []),
];
/** Productos con dos principios activos (sirven para detectar el mismo fármaco dos veces). */
const COMBOS: Array<[string[], string[]]> = [
  [["janumet", "janomet"], ["Sitagliptina", "Metformina"]],
  [["galvus met"], ["Vildagliptina", "Metformina"]],
];
const SAME_DRUG_CHECK = new Set(["Metformina", "Sitagliptina", "Vildagliptina"]);

const escape = (w: string) => fold(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (words: string[]) => new RegExp(`\\b(?:${words.map(escape).join("|")})\\b`, "g");

/* ── Lo que se busca en el texto libre ─────────────────────────────────── */
const PENICILLIN = /\b(penicilin\w*|amoxicilin\w*|ampicilin\w*|cloxacilin\w*|flucloxacilin\w*|betalactamic\w*|beta-lactam\w*|pnc|augmentin|clavinex|amoval)\b/;
const NSAID = /\b(aines?|antiinflamatori\w*|ibuprofeno|ketoprofeno|ketorolaco|diclofenaco|naproxeno|meloxicam|piroxicam|nimesulida|celecoxib|etoricoxib|aspirina|aas|acido acetilsalicilico)\b/;
const CONDITION = {
  hipertension: /\bhipertens(?!\w* ocular)\w*|\bpresion alta\b|\bhta\b/,
  diabetes: /\bdiabet\w*|(?<!resisten(cia|te) a la )\binsulina\b|\bdm ?(1|2|ii|i|tipo)\b|\binsulinorequir\w*|\bdmni?r\b|\bdm\b/,
  anticoagulado: /\banticoagula\w*|\bantiagrega\w*|\btaco\b/,
  coronario: /\b(infartos?\b(?! cerebral)|iam\b|stents?\b(?! (ureteral|biliar|carotideo|esofagico))|angioplastias?\b)/,
  bypass: /\bby[- ]?pass (coronario|cardiaco|aortocoronario)\b|\brevascularizacion (coronaria|miocardica)\b/,
  endocarditis: /\bendocarditis\b|\bprotesis (valvular|mitral|aortica|tricuspide)\w*|\bvalvula (\w+ )?(mecanica|protesica|biologica)\b|\bprotesis de (la )?valvula\b|\breemplazo valvular\b|\btavi\b/,
  corazon: /\bvalvul\w*|\banuloplastia\b|\bsoplo\b|\bcardiopatia congenita\b|\btrasplante (cardiaco|de corazon)\b/,
  cancer: /\bcancer\b|\bmieloma\b|\bmetastasis\b|\bleucemia\b|\blinfoma\b|\b(adeno)?carcinoma\b|\bneoplasia\b(?! benigna)|\btumor maligno\b|\bca (de )?(mama|prostata|boca|lengua|pulmon|colon|gastrico|tiroides|laringe|faringe)\b/,
  osteoporosis: /\bosteoporosis\b/,
  radioterapia: /\bradioterapia\b|\bradiacion\b|\birradiad[oa]\b|\bcobaltoterapia\b|\brt (en )?(cervical|cuello|cabeza)\b/,
  suprarrenal: /\baddison\b|\binsuficiencia (suprarr|adr)enal\b/,
  cocaina: /\bcocaina\b|\bpasta base\b/,
  renal: /\berc\b|\birc\b|\binsuficiencia renal\b|\benfermedad renal\b|\bhemodialisis\b|\bdialisis\b/,
  digestivo: /\bulcera (gastrica|peptica|duodenal)\b|\bhemorragia digestiva\b|\bgastritis\b/,
  coagulacion: /\bhemofili(a|co|ca)\b|\bvon willebrand\b/,
  articulacion: /\bprotesis (total )?(de |en )?(la )?(cadera|rodilla|hombro)\b|\bprotesis articular\b|\bartroplastia\b/,
} as const;
/** Palabras clínicas conocidas: una lista («niega hipertensión, diabetes y asma») se lee a través de ellas. */
const TERMS = new RegExp([
  ...Object.values(CONDITION).map(re => re.source), PENICILLIN.source, NSAID.source,
  `\\b(?:${[...DRUGS.flatMap(drug => drug.words), ...COMBOS.flatMap(([w]) => w)].map(escape).join("|")})\\b`,
  "\\b(?:alta|asma\\w*|diabetic\\w*|hipertens\\w*|anemia|epilepsia|hepatitis|gastric\\w*|reflujo|tiroides|hipotiroidismo|hipertiroidismo|artritis|lupus|vih|cardiac\\w*|renal|sangrado|coagulacion|quimioterapia|latex|yodo|mariscos?|sulfas?|anestesi\\w*|lidocaina|metales|niquel|polen|polvo|acaros|alcohol|bisfosfonat\\w*)\\b",
].join("|"), "g");

type Mention = { sentence: string };
/** Frases donde `re` aparece como algo del paciente. */
function mentions(sentences: string[], re: RegExp, options: { keepStopped?: boolean; kind?: TermKind } = {}): Mention[] {
  const out: Mention[] = [];
  for (const sentence of sentences) {
    for (const match of sentence.matchAll(new RegExp(re.source, "g"))) {
      const mood = moodOf(sentence, match.index ?? 0, match[0].length, TERMS, options.kind);
      if (mood === "afirmado" || (mood === "suspendido" && options.keepStopped)) { out.push({ sentence }); break; }
    }
  }
  return out;
}
/** ¿Hay alergia a esto? En el campo de alergias basta con nombrarlo; en el resto del texto tiene que decir que es alergia. */
function allergic(re: RegExp, field: string[], free: string[]): boolean {
  const says = (sentences: string[], wanted: (mood: string) => boolean, kind: TermKind) => sentences.some(sentence =>
    [...sentence.matchAll(new RegExp(re.source, "g"))].some(m => wanted(moodOf(sentence, m.index ?? 0, m[0].length, TERMS, kind))));
  return says(field, mood => mood === "afirmado", { allergyList: true }) || says(free, mood => mood === "alergia", { allergen: true });
}

/* ── Respuestas de un toque ────────────────────────────────────────────── */
const dayNumber = (iso: string) => { const t = Date.parse(`${iso}T00:00:00Z`); return Number.isFinite(t) ? Math.floor(t / 86_400_000) : null; };
/** Antigüedad mínima de cada tramo, en días. Se le suma el tiempo pasado desde que se respondió. */
const SINCE: Record<string, number> = { "menos-6-semanas": 0, "6-semanas-6-meses": 42, "mas-6-meses": 183 };

export type ClinicalContext = { history?: string; allergies?: string; today: string };

export function clinicalAlerts(a: Anamnesis, context: ClinicalContext): ClinicalResult {
  const alerts: ClinicalAlert[] = [];
  const answered: AnsweredQuestion[] = [];
  const covered = new Set<string>();

  const free = [a.medications, a.otherConditions, a.surgeries, a.hospitalizations, a.observations, a.dentalHistory, context.history ?? ""];
  const sentences = free.flatMap(splitSentences);
  const legacyAllergies = context.allergies && !/^sin registrar$/i.test(context.allergies.trim()) ? context.allergies : "";
  const allergyField = splitSentences(`${a.allergies}. ${legacyAllergies}`);
  const has = (re: RegExp, options?: { keepStopped?: boolean; kind?: TermKind }) => mentions(sentences, re, options);
  const condition = (id: Anamnesis["conditions"][number]) => a.conditions.includes(id);
  /**
   * Huella de todo lo escrito y de las casillas marcadas: si algo cambia, la respuesta que apagaba o bajaba una alerta
   * deja de valer y se vuelve a preguntar. No depende de reconocer las palabras nuevas.
   */
  const basisOf = () => {
    const key = [...[...a.conditions].sort(), a.allergies, legacyAllergies, ...free].join("|");
    let hash = 2166136261;
    for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
    return `${(hash >>> 0).toString(16)}-${key.length}`;
  };

  const found = new Map<string, Drug>();
  for (const drug of DRUGS) {
    const re = wordRe(drug.words);
    if (has(re, { keepStopped: drug.tags.includes("antirresortivo"), kind: { drug: true, allergen: drug.tags.includes("aine") || drug.tags.includes("aspirina") } }).length) found.set(drug.name, drug);
  }
  const names = (...tags: Tag[]) => [...found.values()].filter(drug => tags.some(t => drug.tags.includes(t))).map(drug => drug.name);
  const list = (items: string[]) => items.join(", ");

  /** Respuesta vigente: si apaga o baja una alerta, solo vale mientras no cambie lo que la motivó; si agrega cuidado (`keep`), se mantiene. */
  const ask = (id: string, text: string, basis: string, values: string[], keep: string[] = []) => {
    const options = values.map((v): [string, string] => [v, FOLLOW_UP_OPTIONS[v]]);
    const saved = a.followUps?.[id];
    const valid = saved && values.includes(saved.v) && (saved.basis === basis || keep.includes(saved.v)) ? saved : undefined;
    if (valid) answered.push({ id, text, answer: FOLLOW_UP_OPTIONS[valid.v] });
    return { value: valid?.v ?? "", on: valid?.on ?? "", question: valid ? undefined : { id, text, basis, options } };
  };
  const push = (alert: ClinicalAlert, ...covers: string[]) => { alerts.push(alert); covers.forEach(c => covered.add(c)); };

  /* Alergia a penicilina */
  if (allergic(PENICILLIN, allergyField, sentences))
    push({ id: "alergia-penicilina", level: "rojo", title: "No indicar amoxicilina ni penicilinas", because: "Alergia a penicilina registrada.", actions: ["Elegir un antibiótico de otra familia y confirmar qué reacción tuvo."], sources: [BDJ_ALLERGY] });

  /* Anticoagulantes y antiagregantes */
  const ANTICOAG = "Usa anticoagulantes / antiagregantes";
  for (const name of names("doac")) {
    const daily = name === "Rivaroxabán" || name === "Edoxabán";
    const time = daily ? ask(`hora-${fold(name)}`, `¿A qué hora toma ${name.toLowerCase()}?`, basisOf(), ["manana", "noche"]) : null;
    const higher = !daily ? "Mayor riesgo de sangrado: omitir la dosis de la mañana; la de la noche, a su hora y no antes de 4 h de lograda la hemostasia."
      : time?.value === "noche" ? "Mayor riesgo de sangrado: no cambiar la toma de la noche; que sea no antes de 4 h de lograda la hemostasia."
        : time?.value === "manana" ? "Mayor riesgo de sangrado: retrasar la dosis de la mañana y tomarla 4 h después de la hemostasia."
          : "Mayor riesgo de sangrado: si la toma en la mañana, retrasarla hasta 4 h después de la hemostasia; si es en la noche, no cambia.";
    push({ id: `doac-${fold(name)}`, level: "rojo", title: `Anticoagulado con ${name.toLowerCase()}`, because: `Toma ${name.toLowerCase()}.`,
      actions: ["Bajo riesgo de sangrado (obturaciones, endodoncia, exodoncia simple de 1 a 3 piezas): no suspender.", higher,
        "Es de mayor riesgo: exodoncia compleja o de piezas vecinas con herida amplia, más de 3 exodoncias, colgajo u otra cirugía, implante, remodelado gingival o biopsia.",
        "Atender temprano y usar medidas locales de hemostasia."], sources: [SDCEP_DOAC, SDCEP_QUICK], question: time?.question }, ANTICOAG);
  }
  if (names("vka").length)
    push({ id: "avk", level: "rojo", title: "Pedir INR antes de sangrar", because: `Toma ${list(names("vka"))}.`,
      actions: ["INR idealmente de las últimas 24 h (hasta 72 h si es estable).", "INR menor de 4: tratar sin suspender; suturar y compactar.", "INR de 4 o más: postergar lo invasivo o derivar si es urgente."], sources: [SDCEP_QUICK] }, ANTICOAG);
  if (names("hbpm").length)
    push({ id: "hbpm", level: "ambar", title: "Heparina: confirmar la dosis", because: `Usa ${list(names("hbpm"))}.`,
      actions: ["Dosis profiláctica: no suspender; suturar y compactar.", "Dosis de tratamiento o duda: consultar al médico que la indicó."], sources: [SDCEP_QUICK] }, ANTICOAG);
  const strong = names("antiagregante"), aspirin = names("aspirina");
  if (strong.length)
    push({ id: "antiagregante", level: "rojo", title: "Antiagregado: sangrará más", because: `Toma ${list([...strong, ...aspirin])}.`,
      actions: ["No suspender el antiagregante para atenderlo.", "El sangrado puede durar hasta 1 h: dar más tiempo, limitar la zona inicial y considerar sutura y compactación.", "Con stent coronario, no cambiar nada sin indicación escrita de cardiología."], sources: [SDCEP_PLATELET, AAFP] }, ANTICOAG);
  else if (aspirin.length)
    push({ id: "aspirina", level: "ambar", title: "Toma aspirina: no suspender", because: "Antiagregante registrado.",
      actions: ["Limitar la zona inicial (por ejemplo una exodoncia) y revisar el sangrado antes de seguir.", "Usar medidas locales de hemostasia."], sources: [SDCEP_PLATELET] }, ANTICOAG);
  if (!names("doac", "vka", "hbpm", "antiagregante", "aspirina").length && (a.anticoagulants === "si" || has(CONDITION.anticoagulado).length))
    push({ id: "anticoagulante-sin-nombre", level: "rojo", title: "Anticoagulado: falta saber con qué", because: "Refiere anticoagulantes o antiagregantes sin nombre.",
      actions: ["Anotar el fármaco y la dosis en «Medicamentos» antes de un procedimiento con sangrado."], sources: [SDCEP_QUICK] }, ANTICOAG);

  /* Analgesia: todo lo que pesa sobre un AINE en una sola alerta */
  const red: string[] = [], amber: string[] = [], analgesiaSources = new Set<AlertSource>();
  const reason = (target: string[], text: string, source: AlertSource) => { target.push(text); analgesiaSources.add(source); };
  const anticoagulated = names("doac", "vka", "hbpm").length > 0 || ((a.anticoagulants === "si" || has(/\banticoagula\w*|\btaco\b/).length > 0) && !aspirin.length && !strong.length);
  if (anticoagulated) reason(red, "anticoagulante", SDCEP_INTERACTIONS);
  if (aspirin.length || strong.length) reason(red, "antiagregante", SDCEP_INTERACTIONS);
  if (names("isrs").length) reason(red, `${list(names("isrs")).toLowerCase()} (sangrado digestivo)`, SDCEP_INTERACTIONS);
  if (names("litio").length) reason(red, "litio", SDCEP_INTERACTIONS);
  if (names("metotrexato").length) reason(red, "metotrexato", SDCEP_INTERACTIONS);
  if (allergic(NSAID, allergyField, sentences)) reason(red, "alergia a antiinflamatorios", SDCEP_HYPERSENSITIVITY);
  const pregnant = a.pregnancy === "embarazada";
  if (pregnant) { reason(red, "embarazo (nunca desde la semana 30 sin especialista)", SDCEP_ANALGESIA); }
  if (a.pregnancy === "lactancia") reason(amber, "lactancia (si hace falta, ibuprofeno en dosis mínima y por poco tiempo)", SDCEP_ANALGESIA);
  if (names("antihipertensivo").length) reason(amber, `${list(names("antihipertensivo")).toLowerCase()} (evitar o máximo 5 días)`, SDCEP_INTERACTIONS);
  if (names("corticoide").length) reason(amber, "corticoide (solo con protector gástrico)", SDCEP_INTERACTIONS);
  if (condition("renal") || has(CONDITION.renal).length) reason(red, "enfermedad renal (con daño grave, nunca)", SDCEP_RENAL);
  if (condition("coagulacion") || has(CONDITION.coagulacion).length) reason(amber, "trastorno de la coagulación (consultar antes con su médico o hematólogo)", SDCEP_BLEEDING);
  if (condition("gastrica") || has(CONDITION.digestivo).length) reason(amber, "gastritis, reflujo o úlcera (con úlcera o sangrado previo, solo con protector gástrico)", SDCEP_GI);
  if (condition("hepatitis")) reason(amber, "enfermedad hepática (ajustar paracetamol si es severa)", AAFP);
  const tolerance = condition("asma") ? ask("asma-aine", "¿Ha tomado antiinflamatorios sin problemas respiratorios?", basisOf(), ["tolera", "no-tolera"], ["no-tolera"]) : null;
  if (tolerance?.value === "no-tolera") reason(red, "asma que empeora con AINE", SDCEP_ACUTE);
  else if (tolerance && !tolerance.value) reason(amber, "enfermedad respiratoria (el asma puede agravarse)", SDCEP_ACUTE);
  if (names("aine").length) reason(amber, `ya toma ${list(names("aine")).toLowerCase()}: no sumar otro`, SDCEP_ANALGESIA);
  if (red.length || amber.length)
    push({ id: "analgesia", level: red.length ? "rojo" : "ambar", title: red.length ? "No indicar AINE" : "AINE con precaución", because: `Por: ${[...red, ...amber].join("; ")}.`,
      actions: ["Paracetamol como primera elección."], sources: [...analgesiaSources], question: tolerance?.question });

  /* Antibióticos y antimicóticos */
  const warfarin = found.has("Warfarina") || found.has("Acenocumarol");
  const statin = names("estatina");
  const macrolide = [...statin, ...names("calcioantagonista", "carbamazepina", "ciclosporina", "domperidona", "teofilina"), ...(warfarin ? names("vka") : [])];
  const azole = [...statin, ...names("teofilina"), ...(warfarin ? names("vka") : [])];
  const antibiotic: string[] = [];
  if (macrolide.length) antibiotic.push(`No indicar claritromicina ni eritromicina (toma ${list(macrolide).toLowerCase()}).`);
  if (azole.length) antibiotic.push(`No indicar antimicóticos azólicos, ni miconazol en gel (toma ${list(azole).toLowerCase()}).`);
  if (warfarin) antibiotic.push("No indicar metronidazol.");
  if (antibiotic.length)
    push({ id: "antimicrobianos", level: "ambar", title: "Revisar antibiótico o antimicótico", because: "Interacciones con lo que ya toma.", actions: antibiotic, sources: [SDCEP_INTERACTIONS] });

  /* Anestesia con epinefrina */
  if (has(CONDITION.cocaina).length)
    push({ id: "cocaina", level: "rojo", title: "Preguntar último consumo antes de anestesiar", because: "Consumo de cocaína registrado.", actions: ["Sin anestesia con epinefrina hasta al menos 24 h después del último consumo."], sources: [SPS_LA] });
  if (names("epi-limitada").length)
    push({ id: "epinefrina", level: "ambar", title: "Máximo 2 tubos con epinefrina", because: `Toma ${list(names("epi-limitada"))}.`, actions: ["Aspirar e inyectar lento. Elegir un anestésico sin contraindicación en su ficha técnica."], sources: [SPS_LA] });

  /* Presión arterial */
  if (condition("hipertension") || has(CONDITION.hipertension).length)
    push({ id: "hipertension", level: "ambar", title: "Hipertensión: medir la presión antes", because: "Hipertensión registrada.",
      actions: ["Confirmada sobre 160/100: sin tratamiento electivo y con consulta médica.", "Si la historia pide precaución, no más de 0,04 mg de epinefrina (2 tubos 1:100.000).", "Con hipertensión no controlada, sin hilo retractor con epinefrina."], sources: [ADA_BP] }, "Hipertensión arterial");

  /* Infarto y stent */
  const coronary = has(CONDITION.coronario);
  if (coronary.length) {
    const basis = basisOf();
    const stent = coronary.some(m => /stent|angioplastia/.test(m.sentence));
    const since = ask("coronario-fecha", stent ? "¿Hace cuánto fue el infarto o el stent?" : "¿Hace cuánto fue el infarto?", basis, ["menos-6-semanas", "6-semanas-6-meses", "mas-6-meses"]);
    const answeredOn = dayNumber(since.on), now = dayNumber(context.today);
    const age = since.value ? SINCE[since.value] + (answeredOn !== null && now !== null ? Math.max(0, now - answeredOn) : 0) : null;
    const type = stent && age !== null && age >= 42 && age < 183
      ? ask("stent-tipo", "¿Qué stent tiene?", basis, ["metalico", "farmacoactivo", "no-sabe"], ["farmacoactivo", "no-sabe"]) : null;
    const wait = !stent || type?.value === "metalico" ? 42 : 183;
    const clear = age !== null && age >= wait;
    if (!clear)
      push({ id: "coronario", level: age === null || type?.question ? "ambar" : "rojo", title: age === null ? "Infarto o stent: falta la fecha" : "Considerar diferir lo electivo", because: "Antecedente coronario registrado.",
        actions: ["Evitar lo electivo 6 semanas tras un infarto o stent metálico, y 6 meses tras un stent con fármaco.", "La urgencia se atiende, idealmente coordinada con su cardiólogo."], sources: [AAFP], question: since.question ?? type?.question }, "Enfermedad cardíaca");
  }

  /* Endocarditis */
  const highRiskText = has(CONDITION.endocarditis);
  const cardiacText = has(CONDITION.corazon);
  const prophylaxis = ["Dar profilaxis antibiótica en procedimientos que manipulen la encía o el periápice, o perforen la mucosa."];
  if (highRiskText.length) {
    push({ id: "endocarditis", level: "rojo", title: "Requiere profilaxis de endocarditis", because: "Endocarditis previa o válvula protésica registrada.", actions: prophylaxis, sources: [ADA_PROPHYLAXIS] }, "Prótesis valvular / endocarditis / fiebre reumática", "Enfermedad cardíaca");
  } else if (condition("valvular") || condition("cardiopatia") || cardiacText.length) {
    const kind = ask("cardiopatia-cual", "¿Tiene alguna de estas?", basisOf(), ["protesis", "endocarditis", "congenita", "trasplante", "ninguna"], ["protesis", "endocarditis", "congenita", "trasplante"]);
    if (kind.value && kind.value !== "ninguna")
      push({ id: "endocarditis", level: "rojo", title: "Requiere profilaxis de endocarditis", because: "Cardiopatía de máximo riesgo confirmada.", actions: prophylaxis, sources: [ADA_PROPHYLAXIS] }, "Prótesis valvular / endocarditis / fiebre reumática", "Enfermedad cardíaca");
    else if (!kind.value)
      push({ id: "endocarditis", level: "ambar", title: "Cardiopatía: ¿necesita profilaxis?", because: "Enfermedad cardíaca o valvular registrada.", actions: ["Solo las de máximo riesgo. La congénita de riesgo es la cianótica sin reparar o la reparada con defecto residual."], sources: [ADA_PROPHYLAXIS], question: kind.question }, "Prótesis valvular / endocarditis / fiebre reumática", "Enfermedad cardíaca");
  }

  /* Antirresortivos */
  const antiresorptive = names("antirresortivo");
  const cancer = condition("cancer") || has(CONDITION.cancer).length > 0;
  const osteoporosis = condition("osteoporosis") || has(CONDITION.osteoporosis).length > 0;
  const BONE = ["Osteoporosis / bifosfonatos", "Cáncer / quimio o radioterapia"] as const;
  const bonesCovered = [...(osteoporosis || antiresorptive.length ? [BONE[0]] : []), ...(cancer ? [BONE[1]] : [])];
  const oncologic = ["Riesgo de osteonecrosis: evitar la cirugía dentoalveolar si es posible (mantener raíces en vez de extraer).", "Implantes contraindicados."];
  const lowRisk = ["Riesgo de osteonecrosis bajo: la cirugía electiva no está contraindicada.", "Informarlo en el consentimiento y controlar en el tiempo."];
  const who = [cancer ? "cáncer" : "", osteoporosis ? "osteoporosis" : ""].filter(Boolean).join(" y ");
  const label = who ? `${who[0].toUpperCase()}${who.slice(1)}: ` : "";
  const boneBasis = basisOf();
  if (antiresorptive.length) {
    const forCancerDrug = has(/\b(zometa|xgeva)\b/, { keepStopped: true, kind: { drug: true } }).length > 0;
    const use = forCancerDrug ? null : ask("antirresortivo-motivo", "¿Se lo indicaron por cáncer o por osteoporosis?", boneBasis, ["cancer", "osteoporosis"], ["cancer"]);
    const onco = forCancerDrug || use?.value === "cancer";
    push({ id: "antirresortivo", level: onco || (!use?.value && cancer) ? "rojo" : "ambar", title: onco ? "Evitar exodoncias e implantes" : "Antirresortivo: riesgo de osteonecrosis", because: `Usa o usó ${list(antiresorptive).toLowerCase()}.${who ? ` Registra ${who}.` : ""}`,
      actions: onco ? oncologic : use?.value === "osteoporosis" ? lowRisk : [`Por cáncer: ${oncologic[0].toLowerCase()} ${oncologic[1]}`, `Por osteoporosis: ${lowRisk[0].toLowerCase()}`], sources: [AAOMS], question: use?.question }, ...bonesCovered);
  } else if (cancer || osteoporosis) {
    const taken = ask("antirresortivo-uso", "¿Ha recibido zoledronato, denosumab o bifosfonatos?", boneBasis, ["si", "no"], ["si"]);
    if (taken.value !== "no")
      push({ id: "antirresortivo", level: taken.value === "si" && cancer ? "rojo" : "ambar", title: `${label}${taken.value === "si" ? "anotar cuál antirresortivo" : "preguntar por antirresortivos"}`, because: `Registra ${who}.`,
        actions: ["Antes de extraer o poner implantes: define el riesgo de osteonecrosis de los maxilares."], sources: [AAOMS], question: taken.question }, ...bonesCovered);
  }

  /* Radioterapia */
  const radiation = has(CONDITION.radioterapia);
  if (radiation.length || cancer) {
    const area = ask("radioterapia-zona", "¿Tuvo radioterapia en cabeza o cuello?", basisOf(), ["si", "no"], ["si"]);
    if (area.value !== "no")
      push({ id: "radioterapia", level: area.value === "si" ? "rojo" : "ambar", title: area.value === "si" ? "Irradiado en cabeza y cuello" : cancer ? "Cáncer: confirmar zona irradiada" : "Confirmar zona irradiada", because: radiation.length ? "Radioterapia registrada." : "Antecedente de cáncer.",
        actions: ["Antes de planificar, revisar el plan de radioterapia: con 50 Gy o más en el hueso hay riesgo de osteorradionecrosis de por vida.", "En zonas de alto riesgo: preferir endodoncia u obturación a la exodoncia y evitar implantes."], sources: [ORN], question: area.question }, ...(cancer ? [BONE[1]] : []));
  }

  /* Endocrino y otros */
  if (has(CONDITION.suprarrenal).length)
    push({ id: "suprarrenal", level: "rojo", title: "Puede necesitar corticoide extra", because: "Insuficiencia suprarrenal registrada.",
      actions: ["Procedimiento menor: dosis oral adicional 1 h antes.", "Cirugía menor o endodoncia: suplementar antes y por 24 h. Exodoncias: derivar.", "Coordinar con su médico y que traiga su hidrocortisona de rescate."], sources: [SPS_STEROID] });
  if (condition("diabetes") || has(CONDITION.diabetes).length)
    push({ id: "diabetes", level: "ambar", title: "Diabetes: control y periodonto", because: "Diabetes registrada.", actions: ["Anotar la última HbA1c y evaluar el periodonto."], sources: [MINSAL_DM] }, "Diabetes");
  if (names("glp1").length)
    push({ id: "glp1", level: "ambar", title: "Si habrá sedación, avisar el GLP-1", because: `Usa ${list(names("glp1")).toLowerCase()}.`, actions: ["Importa con sedación profunda o anestesia general: coordinar con el anestesista. No cambia la anestesia local de rutina."], sources: [GLP1] });
  if (has(CONDITION.articulacion).length)
    push({ id: "protesis-articular", level: "ambar", title: "Prótesis articular: sin profilaxis de rutina", because: "Prótesis articular registrada.", actions: ["En general no se indica antibiótico preventivo.", "Con complicaciones de la prótesis, decidir junto al traumatólogo y el paciente."], sources: [ADA_PROPHYLAXIS] });

  /* El mismo principio activo dos veces */
  const medicationSentences = splitSentences(a.medications);
  for (const ingredient of SAME_DRUG_CHECK) {
    const entries = medicationSentences.flatMap(s => s.split(/,|\+|\by\b/)).filter(part => {
      const combo = COMBOS.some(([words, ingredients]) => ingredients.includes(ingredient) && wordRe(words).test(part));
      return (combo || wordRe([ingredient]).test(part)) && !/\b(no|niega|sin|suspendi\w*|alergi\w*)\b/.test(part);
    });
    if (entries.length > 1)
      push({ id: `duplicado-${fold(ingredient)}`, level: "ambar", title: `Confirmar: ${ingredient.toLowerCase()} aparece dos veces`, because: "Puede ser una duplicidad o un error de registro.", actions: ["Revisar con el paciente qué toma realmente."], sources: [] });
  }

  alerts.sort((x, y) => (x.level === y.level ? 0 : x.level === "rojo" ? -1 : 1));
  const others = anamnesisAlerts(a).filter(label => !covered.has(label));
  // Sin una conducta con fuente, igual se muestra.
  if (has(CONDITION.bypass).length) others.push("Antecedente: bypass coronario");
  return { alerts, answered, others };
}
