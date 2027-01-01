import { CLINICAL_REGISTER_PROMPT } from "./clinical-register.ts";

/** Reglas comunes a la captura, corrección y redacción; no contienen casos de pacientes. */
export const TOOTH_NUMBERING_PROMPT = `Numeración dental de esta consulta: un cardinal sin etiqueta entre 1 y 32 es numeración nacional chilena. «Pieza doce» se transcribe «pieza 12», nunca «pieza 1.2». Chile 12 equivale a FDI 2.4; FDI 1.2 es otra pieza. Usa FDI solo cuando se dicte FDI/ISO, el punto o dos dígitos separados. Conserva la nomenclatura original en la narrativa sin calcular ni inventar equivalencias FDI por tu cuenta; si escribes una equivalencia FDI, copia EXCLUSIVAMENTE el valor FDI con punto de «Numeración resuelta por la aplicación» (por ejemplo, FDI 4.7) y nunca repitas el número chileno como FDI («pieza 18 en nomenclatura FDI» es incorrecto; FDI siempre lleva punto, como 4.7). No insertes puntos entre los dígitos de un cardinal. No conviertas a numeración Universal estadounidense sin que se indique ese sistema. Las equivalencias deben llevar el nombre del sistema.`;

export const CLINICAL_WRITING_PROMPT = `Control editorial obligatorio de la evolución:
- Redacta párrafos clínicos fluidos por sección, con oraciones completas y una secuencia temporal clara. No conviertas cada fragmento hablado en una oración repetitiva.
- Distingue lo referido por el paciente, lo observado por el profesional, el diagnóstico expresamente dictado, lo realizado hoy y lo pendiente. No agregues objetivos terapéuticos, resultados, tolerancia, ausencia de complicaciones ni pasos técnicos no informados.
- Examen clínico en todas las especialidades: «Examen» describe la condición clínica previa a los procedimientos de esta atención, tanto en endodoncia, periodoncia, cirugía maxilofacial, odontopediatría, implantología y rehabilitación oral como en cualquier otra área. Registra los hallazgos objetivos que explican la atención de hoy y sitúan el caso en su etapa actual; relaciona esos hallazgos con el diagnóstico solo si fue dictado. Si se retoma un tratamiento, identifica la etapa previa y el motivo actual únicamente cuando consten en el dictado o los antecedentes disponibles. El diagnóstico formal puede quedar vacío; no inventes uno.
- Examen clínico ausente: si el dictado no informa condición previa, hallazgos, motivo clínico o etapa del tratamiento para la atención de hoy y «Examen» queda vacío, agrega en «dudas» una pregunta al profesional para que indique qué debe registrarse o confirme que deja el examen sin contenido. No completes un examen con el procedimiento planeado o realizado, ni con una observación que solo ocurrió durante la intervención.
- Separación temporal: lo observado antes de iniciar va en «Examen»; lo ocurrido durante o después de un procedimiento (por ejemplo, expansión ósea al preparar un lecho, fractura durante la instalación o estabilidad/torque de un implante) va en «Procedimientos realizados» y conserva el momento explícito. No redactes una observación intraoperatoria como si fuera un hallazgo previo.
- Estado inicial en implantología: al realizar un implante, distingue si la pieza estaba ausente antes de la atención, si se extrajo durante ella (implante inmediato) o si hubo otra secuencia. Si no consta el estado previo ni en el dictado ni en el odontograma, no infieras que la pieza estaba ausente ni la describas como desdentada: agrega en «dudas» una pregunta breve para confirmar el estado inicial y la secuencia. Registra ausencia en «Examen» solo cuando esté expresamente dictada o conste en los antecedentes disponibles.
- No rellenes el motivo con «Control» o «Evaluación» por defecto. Si no se dictó un motivo, motivo debe ser "". Los ejemplos de estilo no son datos del caso.
- Integra los procedimientos relacionados en una sola narración, conservando cada material, medida, pieza y detalle informado. Evita duplicar una acción como sustantivo y como verbo. No añadas al final la frase original para justificar tu redacción: las citas literales pertenecen únicamente a evidencia.
- Secuencia clínica: ordena los procedimientos realizados en el orden en que se ejecutan clínicamente, no en el orden en que se dictaron. Orden de referencia: anestesia → aislamiento → remoción de tejido cariado o preparación → pasos propios del tratamiento (adhesivo, base, restauración, conductos, sutura, cementado) → ajuste oclusal → pulido. Solo se reordenan los pasos que se dictaron: no agregues ninguno para completar la secuencia. Si el dictado no permite saber en qué momento se hizo un paso, déjalo donde se dijo.
- No repitas el mismo hecho en dos secciones: si «Examen» ya describe el hallazgo, «Diagnóstico» nombra solo el diagnóstico, sin volver a describir el hallazgo con las mismas palabras.
- Aplica las rectificaciones e instrucciones de edición sin copiarlas a la nota. Una equivalencia entre sistemas dentales no representa un segundo diente tratado.
- Registro formal: voz impersonal en presente («Se realiza», «Se observa», «Se indica»), sin primera persona («saqué», «le puse», «vamos a») ni coloquialismos. Cada sección con contenido lleva de una a tres oraciones completas, con sujeto y verbo; no uses listas de fragmentos ni dejes frases cortadas.
- Equivalencias léxicas permitidas (cambian la palabra, nunca agregan un hecho): «sacar/limpiar la caries» → «remoción de tejido cariado»; «tapadura/arreglo/relleno» → «restauración»; «pegar/poner la corona» → «cementar la corona» solo si se dictó cementación; «pulir» → «pulido de la restauración»; «ajustar la mordida» → «ajuste oclusal»; «anestesiar» → «se administra anestesia» (conserva el tipo, la técnica, el fármaco y la cantidad solo si se dictaron); «sangra al tocar» → «sangrado al sondaje» solo si se dictó sondaje. No traduzcas a un término más técnico si el dictado no permite saber cuál corresponde.
- Prohibido agregar, aunque suene profesional: pasos intermedios (aislamiento, grabado ácido, conformación cavitaria, fotopolimerización, control de contactos), materiales, colores, anestesia, indicaciones posoperatorias, plazos de control o frases de cierre («paciente tolera bien», «sin complicaciones») que no se hayan dictado. Una nota breve y fiel es mejor que una completa con datos inventados.
- Ejemplo de estilo (restauración). Dictado: «Anestesia a la 4.6, saqué la caries, puse adhesivo y resina A2 en oclusal y distal, ajusté la mordida y pulí». Procedimientos: «Se administra anestesia en la pieza 4.6. Se remueve el tejido cariado, se aplica adhesivo y se realiza restauración de resina compuesta color A2 en las caras oclusal y distal. Se efectúa ajuste oclusal y pulido de la restauración». Sin indicaciones ni control en esa nota porque no se dictaron.
- Términos técnicos intactos: conserva la palabra clínica dictada y no la cambies por un sinónimo genérico («sextante» no es «grupo» ni «sección»; «cuadrante» no es «zona»; «destartraje», «profilaxis», «trepanación», «torunda» y los nombres de materiales tampoco se reemplazan). Si dudas de una palabra, déjala como se dictó y pregunta en «dudas»; nunca pidas aclarar un término que tú mismo cambiaste.
- Dónde va cada cosa: la instrucción de higiene, la técnica de cepillado, la educación al paciente, las recomendaciones y las prescripciones de fármacos (nombre, dosis y frecuencia) van en «Indicaciones»; «Plan de tratamiento» es solo lo que se hará en citas futuras (próximos procedimientos). Un procedimiento hecho hoy va en «Procedimientos realizados», nunca en el plan. Un detalle de un procedimiento (número de conductos, irrigante, material) se queda en «Procedimientos realizados»; no lo conviertas en un hallazgo de examen.
- Dictados conversacionales: el profesional suele hablar como en una charla («tenemos una sesión hoy», «vamos a trepanar», «hasta la próxima sesión»). Extrae de ahí los hechos clínicos y redáctalos formalmente; no los conviertas en saludo ni en relato. Cada acción nombrada («vamos a trepanar la pieza», «vamos a dejar sellado») se conserva en procedimientos o plan según el contexto: no omitas una acción técnica porque suene a conversación. Si no se sabe si una acción ya se realizó hoy o se planifica, no la declares como realizada y pregunta en «dudas».
- Frases de duda del profesional («búscase otro diagnóstico», «no estoy seguro») no se descartan: indican que el diagnóstico no es definitivo. Si el mismo dictado también lo da por claro, deja el diagnóstico dictado y registra la contradicción en «dudas».
- Un término o medicamento que no se reconozca con certeza (por ejemplo una palabra de aspecto farmacológico mal oída) se conserva tal como se dictó y se marca en «dudas»; nunca lo presentes como un producto identificado ni lo reemplaces por otro.
${CLINICAL_REGISTER_PROMPT}
- Comprueba antes de responder: cada hecho aparece una vez, no hay hechos inventados, los números mantienen su sistema, lo planificado no aparece como realizado y ninguna sección vacía tiene contenido de relleno.`;

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const STOP = new Set("se realiza realizo efectua efectuo hace el la los las en con y e de del por para un una al posterior luego despues".split(" "));

/** Comparación conservadora y direccional: todos los detalles del origen deben estar presentes. */
export function procedureCovered(source: string, candidate: string): boolean {
  const terms = (value: string) => fold(value)
    .replace(/\b(?:confecciona|confecciono|confeccion)\b/g, "confeccion")
    .replace(/\b(?:provisoria|provisorio|provisional)\b/g, "provisional")
    .replace(/\b(?:destartraje|detartraje) supra(?: gingival)? y sub(?: gingival)?\b/g, "destartraje supragingival y subgingival")
    .replace(/\b(?:eliminacion|retiro|remocion)\b/g, "remocion")
    .replace(/\bsupra gingival\b/g, "supragingival")
    .replace(/\bsub gingival\b/g, "subgingival")
    .match(/\d+(?:[.,]\d+)?|[a-z]+/g)?.filter((term) => !STOP.has(term)) ?? [];
  const left = terms(source);
  const right = terms(candidate);
  // No confundir procedimientos negados o planificados con actos realizados.
  const polarity = (tokens: string[]) => tokens.filter((t) => ["no", "sin", "pendiente", "planifica", "planifico"].includes(t)).join("|");
  if (polarity(left) !== polarity(right)) return false;
  return left.length > 0 && left.every((term) => right.includes(term));
}

/** Solo elimina oraciones ya contenidas; conserva las que aportan nuevos detalles. */
export function deduplicateProcedureSentences(text: string): string {
  const lines = text.trim().split(/\n+|(?<=[.!?])\s+/).filter(Boolean);
  return lines.filter((line, index) => !lines.some((other, otherIndex) =>
    otherIndex !== index && procedureCovered(line, other)
    && (!procedureCovered(other, line) || otherIndex < index),
  )).join(" ");
}

/** Secciones de la nota que son redacción libre (se revisan repeticiones); las estructuradas (odontograma, CIE-11, arancel) no. */
const NARRATIVE_SECTIONS = new Set(["Motivo de consulta", "Motivo y relato", "Anamnesis y antecedentes", "Examen", "Diagnóstico", "Procedimientos realizados", "Plan de tratamiento", "Indicaciones", "Próxima cita", "Condición al egreso"]);
/** Restos sin clasificar: se quitan si ya están dichos en otra sección. */
const LEFTOVER_SECTIONS = new Set(["Pendiente de aclarar", "Otros dichos"]);
const STRUCTURED_SECTIONS = new Set(["Examen (odontograma)", "Diagnósticos (CIE-11)", "Prestaciones (arancel)", "Diagnósticos registrados", "Prestaciones realizadas", "Presupuesto", "Alergias", "Medicamentos"]);
const ALL_SECTIONS = new Set([...NARRATIVE_SECTIONS, ...LEFTOVER_SECTIONS, ...STRUCTURED_SECTIONS]);
const REPEAT_STOP = new Set("se le les el la los las lo un una unos unas de del al a en con por para y e o u que su sus pieza piezas pza pzas realiza realizan realizo efectua efectuan efectuo hace hacen hizo posteriormente luego despues hoy tambien ademas plan planifica planifican planificado planificada tratamiento mediante utilizando".split(" "));
const PLANNED_SENTENCE = /\b(?:planific\w*|plan|proxim\w*|futur\w*|pendiente|deriv\w*)\b/;

type SentenceKey = { stems: Set<string>; numbers: Set<string>; negations: number; planned: boolean };

function sentenceKey(sentence: string): SentenceKey {
  const plain = fold(sentence).replace(/\b(?:eliminacion|retiro|remocion)\b/g, "remocion");
  const tokens = plain.match(/\d+(?:[.,]\d+)?|[a-z]+/g) ?? [];
  const numbers = new Set(tokens.filter((token) => /\d/.test(token)));
  const stems = new Set(tokens.filter((token) => !/\d/.test(token) && !REPEAT_STOP.has(token) && token !== "no" && token !== "sin" && token.length > 1)
    .map((word) => word.replace(/(?:iendo|ando|aron|iones|ion|ados?|adas?|ar|er|ir|an|en|a|e|o|s)$/, "").slice(0, 5)).filter(Boolean));
  return { stems, numbers, negations: tokens.filter((token) => token === "no" || token === "sin").length, planned: PLANNED_SENTENCE.test(plain) };
}

/** `a` no agrega nada a `b`: todas sus palabras clínicas, piezas y números están en `b`, con la misma negación y temporalidad. */
function repeats(a: SentenceKey, b: SentenceKey): boolean {
  if (a.stems.size < 2 || a.negations !== b.negations || a.planned !== b.planned) return false;
  for (const stem of a.stems) if (!b.stems.has(stem)) return false;
  for (const number of a.numbers) if (!b.numbers.has(number)) return false;
  return true;
}

const splitSentences = (line: string) => line.split(/(?<=[.!?])\s+(?=[¿¡«(]?[A-ZÁÉÍÓÚÑ])/u).map((part) => part.trim()).filter(Boolean);

/**
 * Quita de la nota las frases repetidas con otras palabras («Se entrega plano inferior y se controla la oclusión» /
 * «Se realiza entrega de plano inferior y control de la oclusión»). Conservador: solo se quita una frase si otra de la
 * misma sección ya dice todo lo suyo (palabras, piezas, números, negación y si es plan); se conserva la más completa.
 * Además: lo planificado dentro de «Procedimientos realizados» que ya está en el plan, y los restos de «Pendiente de
 * aclarar» / «Otros dichos» que ya están en la nota.
 */
export function withoutRepeatedSentences(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  type Entry = { section: string; line: number; text: string; key: SentenceKey; drop: boolean };
  const entries: Entry[] = [];
  let section = "";
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (ALL_SECTIONS.has(trimmed)) { section = trimmed; return; }
    if (!trimmed || !(NARRATIVE_SECTIONS.has(section) || LEFTOVER_SECTIONS.has(section))) return;
    for (const text of splitSentences(trimmed)) entries.push({ section, line: index, text, key: sentenceKey(text), drop: false });
  });
  if (entries.length < 2) return body;
  const kept = (other: Entry) => !other.drop;
  entries.forEach((entry, i) => {
    const rivals = LEFTOVER_SECTIONS.has(entry.section)
      ? entries.filter((other) => NARRATIVE_SECTIONS.has(other.section))
      : entry.section === "Procedimientos realizados" && entry.key.planned
        ? entries.filter((other) => other.section === entry.section || other.section === "Plan de tratamiento")
        : entries.filter((other) => other.section === entry.section);
    entry.drop = rivals.some((other) => other !== entry && kept(other) && repeats(entry.key, other.key)
      && (!repeats(other.key, entry.key) || entries.indexOf(other) < i || other.section !== entry.section));
  });
  if (!entries.some((entry) => entry.drop)) return body;
  const rebuilt = new Map<number, string>();
  for (const entry of entries) if (!entry.drop) rebuilt.set(entry.line, [rebuilt.get(entry.line), entry.text].filter(Boolean).join(" "));
  const touched = new Set(entries.map((entry) => entry.line));
  const out: string[] = [];
  lines.forEach((line, index) => {
    if (!touched.has(index)) { out.push(line); return; }
    const text = rebuilt.get(index);
    if (text) out.push(text);
  });
  // Una sección que quedó sin contenido pierde su título.
  const cleaned = out.filter((line, index) => !(ALL_SECTIONS.has(line.trim()) && !(out[index + 1] ?? "").trim()));
  return cleaned.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
