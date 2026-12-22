/**
 * Tareas de varios pasos de Niza (22-dic-2026, Luis: «un agente que observe, interprete, ejecute y vuelva a observar»).
 * Aquí está la parte pura: qué prestación se pidió, qué datos faltan y cuál es el paso siguiente según lo que se ve en
 * pantalla. No toca la página ni guarda nada; lib/live-task-agent.ts observa, ejecuta un paso y vuelve a preguntar aquí.
 * Un dato que el formulario trae puesto de fábrica (zirconio, overlay, cara oclusal) no cuenta como dicho: se pregunta.
 */
import { normalizeLabel } from "./live-labels.ts";
import { spokenTooth } from "./live-chart.ts";
import {
  BRIDGE_ROLES, CROWN_MATERIALS, EVOLVE_MATERIALS, EVOLVE_PRESETS, INLAY_MATERIALS, INLAY_SUBTYPES, ORTHO_ACTIONS, POST_SUBTYPES,
  REMOVABLE_KINDS, REMOVABLE_STAGES, VENEER_SUBTYPES, type EvolvePreset,
} from "./tooth-evolve.ts";

export type Face = "V" | "P" | "M" | "D" | "O";
const ALL_FACES: Face[] = ["V", "P", "M", "D", "O"];

// ——— Lo dicho ———
const FILLER = new Set(["a", "al", "con", "de", "del", "el", "en", "la", "las", "le", "lo", "los", "me", "para", "por", "su", "un", "una", "unos", "unas", "y", "agrega", "agregale", "agregar", "anade", "anota", "anotale", "evoluciona", "haz", "hazle", "pon", "ponle", "registra", "registrale", "suma", "pieza", "diente", "cara", "caras", "superficie", "superficies", "fdi", "numeracion", "chilena"]);
const words = (text: string) => normalizeLabel(text).split(" ").filter(word => word && !FILLER.has(word) && !/^\d+$/.test(word));

const FACE_WORDS: Array<[RegExp, Face]> = [
  [/^(vestibular(es)?|vestibulo|bucal|labial)$/, "V"], [/^(palatin[ao]s?|palato|lingual(es)?|linguo)$/, "P"],
  [/^(mesial(es)?|mesio)$/, "M"], [/^(distal(es)?|disto)$/, "D"], [/^(oclusal(es)?|ocluso|incisal(es)?|inciso)$/, "O"],
];
const LETTERS: Record<string, Face> = { v: "V", b: "V", p: "P", l: "P", m: "M", d: "D", o: "O", i: "O" };
const letters = (word: string) => [...word].map(letter => LETTERS[letter]);

/** «mesio oclusal», «MO», «oclusal y distal», «todas». null si hay una palabra que no es una cara. */
export function facesFrom(value: unknown): Face[] | null {
  const said = Array.isArray(value) ? value.join(" ") : typeof value === "string" ? value : "";
  const found: Face[] = [];
  const spoken = words(said.replace(/palatin[ao]\s+o\s+lingual|lingual\s+o\s+palatin[ao]/gi, "palatina"));
  // «mesial o distal» es una duda, no la cara oclusal.
  if (spoken.includes("o") && spoken.some(word => word.length > 3)) return null;
  for (const word of spoken) {
    if (/^tod[ao]s$/.test(word)) return [...ALL_FACES];
    const face = FACE_WORDS.find(([pattern]) => pattern.test(word));
    if (face) found.push(face[1]);
    else if (/^[vbplmdoi]{1,5}$/.test(word)) found.push(...letters(word));
    else return null;
  }
  return found.length ? [...new Set(found)] : null;
}
/** Caras nombradas dentro de la orden completa («resina mesio oclusal»); ignora el resto. */
export function facesInOrder(text: string): Face[] | null {
  const found = words(text).flatMap(word => {
    const face = FACE_WORDS.find(([pattern]) => pattern.test(word));
    return face ? [face[1]] : /^(mo|om|od|do|mod|dom)$/.test(word) ? letters(word) : [];
  });
  return found.length ? [...new Set(found)] : null;
}

/** Numeración que se nombró. La Universal estadounidense no se usa en la app y dos nombradas a la vez no se adivinan: «unclear». */
export type SaidNumbering = "fdi" | "chile" | "unclear" | null;
const FDI = String.raw`f\.?\s?d\.?\s?i\b\.?`, CHILE = "chilen[ao]|nacional", UNIVERSAL = String.raw`universal|estadounidense|american[ao]|ee\.?\s?uu\b\.?`;
const has = (pattern: string, text: string) => new RegExp(String.raw`\b(?:${pattern})`, "i").test(text);
export function numberingOf(value: unknown): SaidNumbering {
  const text = String(value ?? ""), fdi = has(FDI, text), chile = has(CHILE, text);
  if (has(UNIVERSAL, text) || fdi && chile) return "unclear";
  return fdi ? "fdi" : chile ? "chile" : null;
}

/** Piezas nombradas. Número suelto = numeración chilena; con punto o si se dijo FDI = FDI. Vacío si la numeración no está clara. */
export function teethFrom(value: unknown, numbering: SaidNumbering = numberingOf(value)): number[] {
  if (numbering === "unclear") return [];
  const text = String(value ?? "").toLowerCase().replace(/([1-8])\s*punto\s*([1-8])/g, "$1.$2").replace(/([1-8]),([1-8])(?!\d)/g, "$1.$2");
  const read = (token: string) => numbering === "fdi" ? spokenTooth(token, "fdi") : spokenTooth(token) ?? (numbering === "chile" ? null : spokenTooth(token, "fdi"));
  const found = [...text.matchAll(/\d+(?:\.\d+)?|\b[a-t]\b(?=\s*(?:$|,))/g)].map(match => read(match[0]));
  return [...new Set(found.filter((tooth): tooth is number => tooth !== null))];
}
const LABEL = `(?:${FDI}|${CHILE}|${UNIVERSAL})`, LINK = String.raw`(?:\s+(?:en|de|la|pieza|diente|numeraci[oó]n|sistema))*\s*`;
const IN_ORDER = new RegExp(String.raw`[1-8]\s*(?:\.|,|punto)\s*[1-8](?!\d)(?:${LINK}\b${LABEL})?|\b${LABEL}${LINK}\d{1,2}(?!\d|[.,]\d)|(?:(?:pieza|diente)\s+)?\b\d{1,2}${LINK}\b${LABEL}|(?:pieza|diente)\s+\d{1,2}`, "gi");
const inOrder = (text: string) => (text.match(IN_ORDER) ?? []).join(" ; ");
/** Numeración dicha junto a la pieza dentro de la orden («adhesivo universal» no cuenta). */
export const numberingInOrder = (text: string): SaidNumbering => numberingOf(inOrder(text));
/** Pieza dicha dentro de la orden: solo con punto, tras «pieza» o con su numeración, para no tomar una cantidad. */
export const teethInOrder = (text: string): number[] => teethFrom(inOrder(text));

// ——— Qué prestación ———
const presetById = new Map(EVOLVE_PRESETS.map(preset => [preset.id, preset]));
export const presetOf = (id: string): EvolvePreset | undefined => presetById.get(id);
const CORE = new Set(EVOLVE_PRESETS.filter(preset => !preset.id.startsWith("catalogo-")).map(preset => preset.id));

/** Cómo se dice cada prestación. Se mira desde el comienzo: «corona de resina» es una corona, no una resina. */
const SPOKEN: Array<[RegExp, string[]]> = [
  [/^corona .*(provisori|temporal)/, ["corona_prov"]], [/^corona\b/, ["corona_pfu"]],
  [/^(overlay|onlay|inlay|endocrown|incrustacion)\b/, ["overlay"]], [/^carilla/, ["carilla"]], [/^(perno|munon|poste)\b/, ["perno"]],
  [/^pontico/, ["pontico"]], [/^puente .*(provisori|temporal)/, ["puente_provisorio"]], [/^puente\b/, ["puente"]],
  [/^protesis .*total/, ["pr_total"]], [/^protesis .*(parcial|removible)/, ["pr_parcial", "pr_total"]],
  [/^(exodoncia|extraccion)/, ["extraccion"]], [/^destartraje .*subgingival/, ["destartraje_sub"]], [/^(destartraje|limpieza)/, ["destartraje"]],
  [/^(resina|composite)/, ["resina"]], [/^amalgama/, ["amalgama"]], [/^(ionomero|vidrio)/, ["ionomero"]],
  [/^(obturacion|tapadura|restauracion|empaste) .*(resina|composite)/, ["resina"]], [/^(obturacion|tapadura|restauracion|empaste) .*amalgama/, ["amalgama"]],
  [/^(obturacion|tapadura|restauracion|empaste) .*ionomero/, ["ionomero"]], [/^(obturacion|tapadura|restauracion|empaste) .*(provisori|temporal)/, ["provisoria_op"]],
  [/^(obturacion|tapadura|restauracion|empaste)\b/, ["resina", "ionomero", "amalgama", "provisoria_op"]],
  [/^sellante/, ["sellante"]], [/^(fluor|barniz)/, ["fluor"]], [/^implante\b/, ["implante"]],
  [/^(endodoncia|conducto|tratamiento conducto).*(terminad|finaliz|complet)/, ["endo_terminada"]], [/^(endodoncia|conducto|tratamiento conducto).*(proceso|inici)/, ["endo_proceso"]],
  [/^(endodoncia|conducto|tratamiento conducto)/, ["endo_proceso", "endo_terminada"]], [/^retratamiento/, ["retratamiento"]],
];

export function pickPreset(said: string): { match?: EvolvePreset; options?: EvolvePreset[] } {
  const spoken = words(said).filter(word => !FACE_WORDS.some(([pattern]) => pattern.test(word)));
  if (!spoken.length) return {};
  const key = spoken.join(" "), sets = EVOLVE_PRESETS.map(preset => ({ preset, label: words(preset.label) }));
  const whole = words(said).join(" ");
  const exact = sets.find(item => [key, whole].includes(item.label.join(" ")));
  if (exact) return { match: exact.preset };
  // El nombre completo está dentro de lo dicho y empieza igual: «resina compuesta estética» → «Resina compuesta».
  const inside = sets.filter(item => item.label.length > 1 && item.label[0] === spoken[0] && item.label.every(word => spoken.includes(word)))
    .sort((a, b) => b.label.length - a.label.length || Number(CORE.has(b.preset.id)) - Number(CORE.has(a.preset.id)));
  if (inside.length) return { match: inside[0].preset };
  const alias = SPOKEN.find(([pattern]) => pattern.test(key));
  if (alias) { const found = alias[1].map(id => presetById.get(id)!); return found.length === 1 ? { match: found[0] } : { options: found }; }
  const partial = sets.filter(item => spoken.every(word => item.label.some(own => own === word || word.length >= 5 && own.startsWith(word)))).map(item => item.preset);
  const core = partial.filter(preset => CORE.has(preset.id));
  if (core.length === 1) return { match: core[0] };
  if (partial.length === 1) return { match: partial[0] };
  return partial.length ? { options: (core.length ? core : partial).slice(0, 6) } : {};
}

// ——— Qué dato falta ———
/** `label` es el título visible de la lista. strict: no se acepta un parecido («cerámica» no es «metal cerámica»). */
export type TaskNeed = { key: string; label: string; question: string; options: readonly string[]; strict?: boolean };
const need = (key: string, label: string, question: string, options: readonly string[], strict = false): TaskNeed => ({ key, label, question, options, strict });
const NEEDS: Partial<Record<EvolvePreset["kind"], TaskNeed[]>> = {
  obturacion: [need("material", "Material", "¿Con qué material?", EVOLVE_MATERIALS, true)],
  corona: [need("material", "Material de la corona", "¿De qué material es la corona?", CROWN_MATERIALS, true)],
  incrustacion: [need("tipo", "Tipo", "¿Es overlay, onlay, inlay o endocrown?", INLAY_SUBTYPES), need("material", "Material", "¿De qué material?", INLAY_MATERIALS, true)],
  carilla: [need("tipo", "Tipo de carilla (vestibular)", "¿Carilla indirecta de cerámica o directa de resina?", VENEER_SUBTYPES)],
  perno: [need("tipo", "Tipo de perno / muñón", "¿Perno de fibra, perno-muñón colado o reconstrucción de muñón?", POST_SUBTYPES)],
  puente: [need("rol", "Rol en el puente", "¿La pieza es pilar o póntico?", BRIDGE_ROLES), need("material", "Material", "¿De qué material es el puente?", CROWN_MATERIALS, true)],
  protesis_removible: [need("tipo", "Tipo de prótesis", "¿Qué tipo de prótesis: parcial metálica, acrílica, flexible o total?", REMOVABLE_KINDS), need("etapa", "Etapa", "¿Es la instalación, la impresión o una reparación?", REMOVABLE_STAGES)],
  ortodoncia: [need("tipo", "Actividad de ortodoncia / plano", "¿Control de brackets, contención o plano de relajación?", ORTHO_ACTIONS)],
};
/** Lo que el nombre de la prestación ya dice. */
const IMPLIED: Record<string, string[]> = {
  resina: ["material"], ionomero: ["material"], amalgama: ["material"], pr_total: ["tipo"], pontico: ["rol"],
};
export const needsOf = (preset: EvolvePreset): TaskNeed[] => NEEDS[preset.kind] ?? [];
export const isImplied = (preset: EvolvePreset, key: string) => !!IMPLIED[preset.id]?.includes(key);
export const needsFaces = (preset: EvolvePreset) => preset.kind === "obturacion" || preset.kind === "sellante";

const ALIASES: Array<[RegExp, string]> = [
  [/\b(circoni[oa]|zirconia)\b/, "zirconio"], [/\bionomer/, "vidrio ionomero"], [/\bcomposite\b/, "resina compuesta"],
  [/\b(metalo ?ceramica|metal porcelana|porcelana sobre metal)\b/, "metal ceramica"], [/\b(e ?max|disilicato)\b/, "disilicato"],
];
/** Opción de la lista que se nombró; null si ninguna o si hay más de una posible. */
export function saidOption(item: TaskNeed, texts: unknown[]): string | null {
  let said = " " + texts.filter(text => typeof text === "string").map(text => normalizeLabel(text as string)).join(" ") + " ";
  for (const [pattern, extra] of ALIASES) if (pattern.test(said)) said += extra + " ";
  const has = (word: string) => said.includes(" " + word + " ");
  // «Cerámica / porcelana»: basta una de las alternativas separadas por «/».
  const full = item.options.map(option => ({ option, size: Math.max(0, ...option.split("/").map(words).map(part => part.length && part.every(has) ? part.length : 0)) })).filter(hit => hit.size);
  const best = Math.max(0, ...full.map(hit => hit.size)), top = full.filter(hit => hit.size === best);
  if (top.length === 1) return top[0].option;
  if (top.length) return null;
  if (has("resina") && item.options.includes("Resina compuesta")) return "Resina compuesta";
  if (item.strict) return null;
  const own = item.options.map(option => words(option));
  const hits = item.options.filter((_, index) => own[index].some(word => word.length >= 4 && has(word) && own.every((others, other) => other === index || !others.includes(word))));
  return hits.length === 1 ? hits[0] : null;
}

// ——— Paso siguiente ———
export type TaskGoal = {
  /** null = usa la prestación que ya está elegida en la ventana. */
  preset: EvolvePreset | null; tooth: number | null; faces: Face[] | null; texts: string[]; date: string | null; note: string | null;
};
/** Lo que se ve ahora mismo. */
export type TaskView = {
  chart: boolean; chartTab: boolean; tooth: number | null; canEvolve: boolean;
  form: { tooth: number; preset: string; faces: Face[]; values: Record<string, string>; date: string; note: string; problem: string } | null;
  review: { text: string } | null;
  /** Otra ventana encima que no es de esta tarea. */
  other: string;
};
export type TaskStep =
  | { do: "open_chart" } | { do: "pick_tooth"; tooth: number } | { do: "open_form" } | { do: "pick_preset"; preset: string }
  | { do: "faces"; faces: Face[] } | { do: "choose"; label: string; option: string } | { do: "date"; text: string } | { do: "note"; text: string }
  | { do: "back" } | { do: "review" } | { do: "confirm" }
  | { do: "ask"; key: string; question: string; options?: string[] } | { do: "stop"; message: string };

/** `answered`: datos que ya se dijeron en llamadas anteriores para esta misma ventana. `asked`: revisión que se leyó en voz alta. */
export function nextTaskStep(view: TaskView, goal: TaskGoal, answered: ReadonlySet<string>, asked: string, approved: boolean): TaskStep {
  if (view.other) return { do: "stop", message: `Está abierta «${view.other}». Termina o cierra esa ventana (close_window) antes de seguir; si tiene datos sin guardar, pregunta.` };
  if (view.review) return approved && !!asked && asked === view.review.text ? { do: "confirm" } : { do: "back" };
  const form = view.form;
  const tooth = goal.tooth ?? form?.tooth ?? view.tooth;
  if (!form || form.tooth !== tooth) {
    if (!view.chart) return view.chartTab ? { do: "open_chart" } : { do: "stop", message: "No hay una ficha abierta. Identifica al paciente, abre su ficha con open_patient_record tab odontograma y repite la llamada." };
    if (!tooth) return { do: "ask", key: "pieza", question: "¿En qué pieza?" };
    if (!goal.preset) return { do: "ask", key: "prestacion", question: "¿Qué prestación agrego?" };
    if (view.tooth !== tooth || form) return { do: "pick_tooth", tooth };
    return view.canEvolve ? { do: "open_form" } : { do: "stop", message: "En esta vista no está disponible «Evolucionar por prestaciones preconfiguradas» (por ejemplo, si se ve el odontograma de una fecha anterior)." };
  }
  const preset = goal.preset ?? presetOf(form.preset);
  if (!preset) return { do: "ask", key: "prestacion", question: "¿Qué prestación agrego?" };
  if (form.preset !== preset.id) return { do: "pick_preset", preset: preset.id };
  const same = (a: Face[], b: Face[]) => a.length === b.length && b.every(face => a.includes(face));
  if (goal.faces && (needsFaces(preset) || preset.kind === "incrustacion") && !same(form.faces, goal.faces)) return { do: "faces", faces: goal.faces };
  // En una incrustación las caras son opcionales: las que vienen marcadas de fábrica no se dan por dichas.
  if (preset.kind === "incrustacion" && !goal.faces && !answered.has("caras") && form.faces.length) return { do: "faces", faces: [] };
  const missing: Array<{ key: string; question: string; options?: string[] }> = [];
  // En una obturación las caras con caries ya registrada vienen propuestas: se leen en la pregunta final. En un sellante, no.
  if (needsFaces(preset) && !goal.faces && !answered.has("caras") && (preset.kind === "sellante" || !form.faces.length)) missing.push({ key: "caras", question: "¿En qué caras?" });
  for (const item of needsOf(preset)) {
    const said = saidOption(item, goal.texts);
    if (said) { if (form.values[item.label] !== said) return { do: "choose", label: item.label, option: said }; }
    else if (!isImplied(preset, item.key) && !answered.has(item.key)) missing.push({ key: item.key, question: item.question, options: [...item.options] });
  }
  if (goal.date && form.date !== goal.date) return { do: "date", text: goal.date };
  if (goal.note && form.note !== goal.note) return { do: "note", text: goal.note };
  // Una sola pregunta con todo lo que falta.
  if (missing.length) return { do: "ask", key: missing.map(item => item.key).join(","), question: missing.map(item => item.question).join(" "), ...(missing.length === 1 && missing[0].options ? { options: missing[0].options } : {}) };
  return { do: "review" };
}

/** Datos que esta llamada dejó respondidos. */
export function answeredBy(preset: EvolvePreset | null | undefined, goal: TaskGoal): string[] {
  return [...(goal.faces ? ["caras"] : []), ...(preset ? needsOf(preset).filter(item => saidOption(item, goal.texts)).map(item => item.key) : [])];
}

/** Botones que dejan algo hecho (guardar, enviar, emitir): una tarea por pasos se detiene ahí y pide autorización. */
export const isCommitLabel = (label: string) => /^(si\b|guarda|confirma|envia|reenvia|emit|registra|crea|agendar(la)?\b|acepta|aplica|importa|paga|cobra|finaliza|revisar y guardar)/.test(normalizeLabel(label));
