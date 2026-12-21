import { patientRutLabel } from "./live-rut-field.ts";
import { fold } from "./dictation/spoken.ts";
import { digitsFromWords } from "./live-document.ts";
import { normalizeLabel, pickButton } from "./live-labels.ts";
import { NIZA_FORM_IDS, otherFieldNames, pickByFieldName } from "./niza-form-map.ts";

// Dictado guiado en cualquier formulario con varias cajas (feedback de un colega dentista, 9-dic-2026):
// «si hay distintas cajas que llenar, el dictado debe ser guiado; si es una caja da lo mismo; y si la caja tiene
// título, debe poder llenarse por voz diciendo el título». El profesional tiene guantes: todo es por voz.
//
// Aquí está la parte pura (sin pantalla): entender «en motivo pon…», decidir en qué caja va lo dictado, qué caja
// preguntar después (en el orden del formulario) y armar la lectura final. live-ui.ts lee las cajas visibles con su
// etiqueta y escribe en ellas. La receta y los documentos (fill_clinical_document), el nuevo ingreso
// (fill_new_patient_form) y el dictado de evolución (una sola caja) siguen con sus herramientas propias.

export type FormBoxKind = "texto" | "fecha" | "hora" | "lista" | "numero";
export type FormBox = { label: string; value: string; kind: FormBoxKind; required?: boolean; options?: string[] };
/** Lo que Niza recuerda del formulario abierto entre una llamada y otra: qué caja preguntó, qué cajas no llevan y el texto que espera caja. */
export type FormGuide = { form: string; asked?: string; skipped: string[]; pending?: string };
export type FormWrite = { label: string; text: string; append?: boolean };
export type FormArgs = {
  form?: unknown; section?: unknown; fields?: unknown; dictado?: unknown; respuesta?: unknown; target?: unknown; skip?: unknown; append?: unknown; finish?: unknown;
};
export type FormPlan = { writes: FormWrite[]; skipped: string[]; problems: string[]; askTarget?: { text: string; options: string[] }; guide: FormGuide };

// Saltar una caja es una orden explícita. «No», «nada», «ninguna» o «sin alergias» son respuestas clínicas (niega) y se
// escriben tal cual: un vacío significa «sin registrar», que es otra cosa (AGENTS.md).
const SKIP = /^(?:siguiente|la siguiente|pasa|pasa a la siguiente|salta(?:la|lo)?|omite(?:la|lo)?|no lleva|no lleva nada|no aplica|no corresponde|dejal[ao] (?:vaci[ao]|en blanco)|en blanco)$/;
/** ¿Pidió saltar la caja? («siguiente», «sáltala», «no lleva», «déjala en blanco»). */
export function isSkipPhrase(value: string): boolean {
  return SKIP.test(normalizeLabel(value));
}
const clip = (value: unknown, max = 4000) => typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max) : "";

/** Etiqueta como se dice: sin «(opcional)», asteriscos ni aclaraciones entre paréntesis. */
export const cleanLabel = (label: string) => label.replace(/\((?:[^()]*)\)/g, " ").replace(/[*:]/g, " ").replace(/\s+/g, " ").trim();
export const isOptionalLabel = (label: string) => /\(\s*opcional\s*\)/i.test(label);

/** Busca la caja por su nombre dicho («motivo» → «Motivo de consulta», «alergia» → «Alergias (fármacos…)»). */
export function pickBox(name: string, boxes: FormBox[]): { match?: FormBox; ambiguous?: string[] } {
  const items = boxes.map((box, index) => ({ label: cleanLabel(box.label), index }));
  if (patientRutLabel(cleanLabel(name))) {
    const hits = items.filter(item => patientRutLabel(item.label));
    if (hits.length === 1) return { match: boxes[hits[0].index] };
    return hits.length ? { ambiguous: hits.map(item => item.label) } : {};
  }
  const direct = pickButton(cleanLabel(name), items);
  if (direct.match) return { match: boxes[direct.match.index] };
  if (direct.ambiguous) return { ambiguous: direct.ambiguous };
  const byName = pickByFieldName(cleanLabel(name), items);
  if (byName.match) return { match: boxes[byName.match.index] };
  if (byName.ambiguous) return { ambiguous: byName.ambiguous };
  // Singular/plural y palabras sueltas: cada palabra dicha (≥ 4 letras) debe empezar una palabra de la etiqueta.
  const stem = (word: string) => word.replace(/(?:iones|es|s)$/, "");
  const said = normalizeLabel(name).split(" ").filter(word => word.length >= 4 && !["campo", "caja", "casilla"].includes(word)).map(stem);
  if (!said.length) return {};
  const hits = items.filter(item => { const words = normalizeLabel(item.label).split(" ").map(stem); return said.every(word => words.some(candidate => candidate.startsWith(word) || word.startsWith(candidate) && candidate.length >= 4)); });
  if (hits.length === 1) return { match: boxes[hits[0].index] };
  if (hits.length > 1) return { ambiguous: hits.slice(0, 6).map(hit => hit.label) };
  return {};
}

// Texto sin tildes ni mayúsculas que conserva la posición de cada letra, para cortar el original (con tildes).
function foldKeepingPositions(text: string): string {
  return Array.from(text).map(ch => { const plain = fold(ch); return plain.length === 1 && /[a-z0-9.,;:]/.test(plain) ? plain : " "; }).join("");
}
const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function labelPattern(label: string): string {
  const words = normalizeLabel(cleanLabel(label)).split(" ").filter(Boolean);
  if (!words.length) return "";
  const last = words.at(-1)!;
  const tail = /iones$/.test(last) ? escape(last.slice(0, -5)) + "ion(?:es)?" : /ion$/.test(last) ? escape(last) + "(?:es)?" : /s$/.test(last) ? escape(last.slice(0, -1)) + "s?" : escape(last) + "(?:es|s)?";
  return [...words.slice(0, -1).map(escape), tail].join("\\s+");
}

/** Nombres con que se puede llamar a cada caja: la etiqueta completa y, si no se repite, su primera palabra («motivo»). */
function spokenNames(boxes: FormBox[]): Array<{ pattern: string; box: FormBox }> {
  const firstWords = boxes.map(box => normalizeLabel(cleanLabel(box.label)).split(" ")[0] ?? "");
  const out: Array<{ pattern: string; box: FormBox }> = [];
  const labels = boxes.map(box => box.label);
  boxes.forEach((box, index) => {
    const full = labelPattern(box.label);
    if (full) out.push({ pattern: full, box });
    const first = firstWords[index];
    if (first.length >= 4 && firstWords.filter(word => word === first).length === 1 && full !== labelPattern(first)) out.push({ pattern: labelPattern(first), box });
    // «dirección», «celular», «sexo»: como lo dice la persona, aunque la caja tenga otro título.
    for (const said of otherFieldNames(box.label, labels)) if (said !== first) out.push({ pattern: labelPattern(said), box });
  });
  return out.sort((a, b) => b.pattern.length - a.pattern.length);
}

const LEAD = "(?:(?:en|para)\\s+(?:el\\s+|la\\s+)?(?:(?:campo|caja|casilla|recuadro)\\s+(?:de\\s+(?:la\\s+|el\\s+)?)?)?)";
const VERB = "(?:pon|ponle|ponga|pone|escribe|escribele|escriba|anota|anotale|anote|coloca|agrega|agregale|va|dice|que\\s+diga|es)";

/**
 * Corta un dictado por los títulos de las cajas: «en motivo pon dolor en el 3.6, en observaciones paciente ansioso»,
 * «Motivo: control. Observaciones: sin novedades». Un título cuenta solo si va con «en …», con «:» o con un verbo
 * («pon», «escribe», «anota»), o al comienzo, para no cortar un texto que por casualidad contiene esa palabra.
 * Lo dicho antes del primer título queda en `rest` (sin caja).
 */
export function splitByBoxNames(dictado: string, boxes: FormBox[]): { parts: FormWrite[]; rest: string } {
  const text = clip(dictado);
  const names = spokenNames(boxes);
  if (!text || !names.length) return { parts: [], rest: text };
  const folded = foldKeepingPositions(text);
  const alternation = names.map(name => `(${name.pattern})`).join("|");
  const marker = new RegExp(`(^|[.,;:]\\s*|\\s(?:y\\s+)?)(${LEAD})?(?:${alternation})(?![a-z0-9])\\s*([:,]|-\\s)?\\s*(${VERB}(?![a-z0-9])\\s*(?:que\\s+)?:?)?\\s*`, "g");
  const found: Array<{ start: number; end: number; box: FormBox }> = [];
  for (const match of folded.matchAll(marker)) {
    // Un título vale al comienzo o tras una pausa («, fecha 15 de diciembre»), con «:» o un verbo («pon», «escribe»),
    // o con «y en …»; «dolor en la observación del colega» no corta la frase.
    const boundary = !folded.slice(0, match.index + match[1].length).trim() || /[.,;:]/.test(match[1]);
    const afterY = /\sy\s+$/.test(match[1]);
    const lead = Boolean(match[2]) && (boundary || afterY);
    const groups = match.slice(3, 3 + names.length);
    const which = groups.findIndex(Boolean);
    const connector = Boolean(match[3 + names.length] || match[4 + names.length]);
    // «… y duración una hora»: tras «y» vale si ya se nombró otra caja antes (se está dictando caja por caja).
    if (which < 0 || !(lead || connector || boundary || afterY && found.length > 0)) continue;
    found.push({ start: match.index + match[1].length, end: match.index + match[0].length, box: names[which].box });
  }
  if (!found.length) return { parts: [], rest: text };
  const tidy = (value: string) => value.replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "").replace(/\s+y$/i, "").trim();
  const parts: FormWrite[] = [];
  found.forEach((item, index) => {
    const value = tidy(text.slice(item.end, found[index + 1]?.start ?? text.length));
    if (value) parts.push({ label: item.box.label, text: value });
  });
  return { parts, rest: tidy(text.slice(0, found[0].start)) };
}

const isEmpty = (box: FormBox) => !box.value.trim();

/** Clave del formulario abierto: si cambia (otro diálogo, otras cajas), la guía empieza de nuevo. */
export const formKey = (dialog: string, boxes: FormBox[]) => normalizeLabel(dialog + " " + boxes.slice(0, 4).map(box => box.label).join(" ")).slice(0, 200);
export const newGuide = (form: string): FormGuide => ({ form, skipped: [] });

/**
 * Decide qué escribir y dónde. Orden: cajas nombradas en `fields`, títulos dentro de `dictado`, y lo dicho sin caja
 * (`respuesta` o el resto del dictado): va a la caja que Niza acaba de preguntar, a la única caja si hay una sola,
 * o a `target`; si no, se guarda en `pending` y se pregunta «¿en qué caja lo pongo?» en vez de adivinar.
 */
export function planForm(boxes: FormBox[], args: FormArgs, guide: FormGuide): FormPlan {
  const writes: FormWrite[] = [];
  const problems: string[] = [];
  const skipped = new Set(guide.skipped);
  const next: FormGuide = { ...guide, skipped: [] };
  const all = boxes;
  const append = args.append === true;
  const labels = () => all.map(box => cleanLabel(box.label));
  const resolve = (name: string) => {
    const picked = pickBox(name, all);
    if (picked.ambiguous) problems.push(`Hay varias cajas parecidas a «${name}»: ${picked.ambiguous.join(", ")}. Pregunta cuál.`);
    else if (!picked.match) problems.push(`No veo una caja «${name}». Las cajas son: ${labels().join(", ")}.`);
    return picked.match;
  };
  const write = (box: FormBox, value: string) => {
    if (isSkipPhrase(value)) {
      if (box.required) { problems.push(`«${cleanLabel(box.label)}» es obligatoria. Pregúntala.`); return; }
      skipped.add(box.label);
      if (!isEmpty(box)) writes.push({ label: box.label, text: "" });
      return;
    }
    skipped.delete(box.label);
    writes.push({ label: box.label, text: value, ...(append ? { append: true } : {}) });
  };

  if (Array.isArray(args.fields)) for (const raw of args.fields.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const box = resolve(clip(item.label, 120));
    if (!box) continue;
    const value = clip(item.text);
    if (value) write(box, value);
    else if (next.pending) { write(box, next.pending); next.pending = undefined; }
  }
  if (Array.isArray(args.skip)) for (const name of args.skip.slice(0, 40)) {
    const box = typeof name === "string" ? resolve(name.slice(0, 120)) : undefined;
    if (box?.required) problems.push(`«${cleanLabel(box.label)}» es obligatoria. Pregúntala.`);
    else if (box) skipped.add(box.label);
  }

  let loose = clip(args.respuesta);
  const dictado = clip(args.dictado);
  if (dictado) {
    const split = splitByBoxNames(dictado, all);
    for (const part of split.parts) { const box = all.find(item => item.label === part.label); if (box) write(box, part.text); }
    loose = [loose, split.rest].filter(Boolean).join(" ");
  }
  const targetName = clip(args.target, 120);
  if (!loose && targetName && next.pending) { loose = next.pending; next.pending = undefined; }
  if (loose) {
    const target = targetName ? resolve(targetName)
      : all.length === 1 ? all[0]
      : next.asked ? all.find(box => box.label === next.asked) : undefined;
    if (target) { write(target, loose); next.pending = undefined; }
    else if (!targetName) {
      next.pending = loose;
      const empty = all.filter(box => isEmpty(box) && !skipped.has(box.label));
      const options = (empty.length ? empty : all).slice(0, 8).map(box => cleanLabel(box.label));
      next.skipped = [...skipped];
      return { writes, skipped: next.skipped, problems, askTarget: { text: loose, options }, guide: next };
    }
  }
  next.skipped = [...skipped];
  return { writes, skipped: next.skipped, problems, guide: next };
}

/** Opción dicha → como se escribe en las listas: «una hora» → «1 h», «media hora» → «30 min», «quince minutos» → «15 min». */
export function spokenOption(text: string): string {
  return digitsFromWords(text).replace(/\bmedia hora\b|\b0\.5 horas?\b/g, "30 min").replace(/\b(\d+) horas?\b/g, "$1 h").replace(/\b(\d+) minutos?\b/g, "$1 min").replace(/\s+/g, " ").trim();
}

/** Pregunta de una caja, lista para decirla. Las opcionales recuerdan cómo saltarlas. */
export function boxQuestion(box: FormBox): string {
  const name = cleanLabel(box.label);
  const skip = box.required ? "" : " Si no lleva, di «siguiente».";
  if (box.kind === "lista") return `${name}: ¿cuál? ${box.options?.length ? "Opciones: " + box.options.filter(Boolean).slice(0, 8).join(", ") + "." : ""}${skip}`.trim();
  if (box.kind === "fecha") return `${name}: ¿qué fecha?${skip}`;
  if (box.kind === "hora") return `${name}: ¿a qué hora?${skip}`;
  return `${name}: ¿qué escribo?${skip}`;
}

export type FormProgress = { nextQuestion?: string; asked?: string; done: boolean; summary: string; boxes: Array<{ label: string; filled: boolean; required?: boolean }>; guide: FormGuide };

/**
 * Después de escribir: la próxima caja vacía en el orden del formulario (sin las que no llevan) y la lectura de lo que
 * quedó. Con `finish` (el profesional dijo «listo», «eso es todo») no pregunta más y solo lee.
 */
export function formProgress(boxes: FormBox[], guide: FormGuide, finish = false): FormProgress {
  const all = boxes;
  const skipped = new Set(guide.skipped);
  const waiting = finish ? all.find(box => box.required && isEmpty(box)) : all.find(box => isEmpty(box) && !skipped.has(box.label));
  const summary = all.map(box => {
    const raw = box.value.trim().replace(/\s+/g, " ");
    const iso = box.kind === "fecha" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null;
    const value = iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : raw;
    return `${cleanLabel(box.label)}: ${value ? (value.length > 220 ? value.slice(0, 217) + "…" : value) : skipped.has(box.label) ? "no lleva" : "vacío"}.`;
  }).join(" ").replace(/\.\./g, ".");
  return {
    ...(waiting ? { nextQuestion: boxQuestion(waiting), asked: waiting.label } : {}),
    done: !waiting,
    summary,
    boxes: all.slice(0, 40).map(box => ({ label: cleanLabel(box.label), filled: !isEmpty(box), ...(box.required ? { required: true } : {}) })),
    guide: { ...guide, asked: waiting?.label },
  };
}

const squash = (value: string) => fold(value).replace(/\s+/g, " ").replace(/[.!?;,\s]+$/, "").trim();
const digitsOf = (value: string) => value.replace(/\D+/g, "");

/** ¿La caja quedó con el valor completo que se escribió? Sin aceptar un valor anterior que solo lo contenga. */
function sameValue(kind: FormBoxKind, expected: string, actual: string): boolean {
  if (kind === "numero") { const a = Number(expected.replace(",", ".")), b = Number(actual.replace(",", ".")); return expected.trim() === "" ? actual.trim() === "" : Number.isFinite(a) && a === b; }
  if (kind === "fecha" || kind === "hora") return expected.trim() === actual.trim();
  const a = squash(expected), b = squash(actual);
  if (a === b) return true;
  // Teléfonos, RUT y otros códigos: la máscara puede cambiar guiones, puntos o el prefijo del país, nunca los dígitos.
  const da = digitsOf(a), db = digitsOf(b);
  const code = /^[\d\s().+\-kK]+$/.test(a) && /^[\d\s().+\-kK]+$/.test(b);
  return code && da.length >= 6 && (db === da || (db.endsWith(da) && db.length - da.length <= 3)) && a.replace(/[^kK]/g, "").toLowerCase() === b.replace(/[^kK]/g, "").toLowerCase();
}

/**
 * Relectura de la pantalla tras escribir: cada caja escrita debe quedar con el valor completo dictado (la app puede
 * reformatear —mayúsculas, máscara de teléfono o RUT, punto final—, pero no revertir, recortar ni dejar un valor anterior).
 */
export function confirmFormWrites(intended: Array<{ label: string; value: string }>, after: FormBox[]): { confirmed: string[]; unconfirmed: Array<{ label: string; expected: string; actual: string }> } {
  const confirmed: string[] = [], unconfirmed: Array<{ label: string; expected: string; actual: string }> = [];
  for (const item of intended) {
    const box = after.find(candidate => candidate.label === item.label);
    if (box && sameValue(box.kind, item.value, box.value)) confirmed.push(cleanLabel(item.label));
    else unconfirmed.push({ label: cleanLabel(item.label), expected: item.value, actual: box?.value ?? "" });
  }
  return { confirmed, unconfirmed };
}

export const liveFormFunctions = [{
  type: "function" as const,
  name: "fill_form",
  strict: false,
  description: "Dictado guiado en el formulario ABIERTO con varias cajas (anamnesis, agendar o editar cita, editar datos, endodoncia, ortodoncia, implantes, controles, notas…), 100% por voz: el profesional tiene guantes, nunca le pidas tocar la pantalla. Lee las cajas visibles con su título, en el orden del formulario. Si dice el título («en motivo pon dolor», «observaciones: sin novedades»), pasa lo que dijo tal cual en dictado: la app lo corta por título. Si dicta sin decir la caja, pásalo en respuesta: va a la caja que preguntaste (nextQuestion) o, si no preguntaste ninguna, la app devuelve askTarget y debes preguntar «¿en qué caja lo pongo?» con sus opciones; luego llama con target. Sin nada dictado, empieza la guía: pregunta SOLO nextQuestion, una caja a la vez. «Siguiente» o «no lleva» saltan una caja opcional (queda sin registrar); «no», «nada», «ninguna» o «sin alergias» son respuestas y se escriben tal cual. Con «listo» o «eso es todo» llama finish=true. Tras escribir, SpeakDent relee la pantalla: con verified=true las cajas quedaron como se dictaron; con unconfirmed, esa caja no quedó y debes volver a dictarla, sin decir que está lista. Cuando done=true, lee summary en voz alta y pregunta si guarda; con su sí pulsa el botón de guardar con press_button. Una sola caja (como el dictado de evolución) no necesita guía. No la uses para receta y documentos (fill_clinical_document), nuevo ingreso (fill_new_patient_form) ni presupuestos.",
  parameters: {
    type: "object",
    properties: {
      form: { type: "string", enum: NIZA_FORM_IDS, description: "Formulario a llenar. Si no está abierto, la app lo abre sola y escribe en la misma llamada: editar_datos y anamnesis en la ficha abierta, nuevo_material en Inventario. Si solo pidió cambiar datos puntuales, agrega finish=true." },
      section: { type: "string", enum: ["datos_adicionales", "todo"], description: "datos_adicionales: solo las cinco cajas de identificación ampliada en Editar datos. Mantén esta sección durante la guía; todo vuelve al formulario completo." },
      dictado: { type: "string", description: "Lo que dijo el profesional, tal cual, con los títulos de las cajas si los nombró" },
      respuesta: { type: "string", description: "Respuesta a la caja que preguntaste (nextQuestion), o texto sin caja" },
      target: { type: "string", description: "Título de la caja donde va respuesta (o el texto que quedó esperando caja)" },
      fields: { type: "array", maxItems: 40, items: { type: "object", properties: { label: { type: "string", description: "Título de la caja como se ve o como lo dijo" }, text: { type: "string" } }, required: ["label"], additionalProperties: false }, description: "Cajas y textos ya separados, si prefieres darlos así" },
      skip: { type: "array", items: { type: "string" }, description: "Cajas opcionales que dijo que no llevan" },
      append: { type: "boolean", description: "true si pidió agregar al texto que ya tiene la caja en vez de reemplazarlo" },
      finish: { type: "boolean", description: "true si dijo «listo», «eso es todo» o «no más»: deja de preguntar y entrega summary" },
    },
    additionalProperties: false,
  },
}];
