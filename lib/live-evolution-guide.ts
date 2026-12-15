/** Cómo funciona una evolución en SpeakDent, explicado a Niza en un solo lugar (14-dic-2026, pedido de Luis:
 * «Niza no sabe cuándo usar el motor de dictado, no sabe qué debe añadir, desconoce cómo funciona la evolución»).
 * Antes las reglas estaban repartidas en cinco textos que se contradecían (look_at_screen vs get_clinical_review_plan,
 * «entrevista» en vez de dictado, el botón «Corregir texto» como paso de voz) y nada decía qué partes tiene una
 * evolución ni qué pone SpeakDent solo. Aquí van: el instructivo del motor clínico (una sola vez), la versión corta
 * para la voz y la guía que devuelve get_evolution_guide.
 */

/** Secciones de la nota, en el orden en que el motor de dictado las escribe (NOTE_SECTIONS de lib/dictation/proposal.ts). */
export const EVOLUTION_SECTIONS = [
  { label: "Motivo de consulta", lleva: "lo que trae al paciente hoy, con sus palabras" },
  { label: "Anamnesis y antecedentes", lleva: "lo referido por el paciente y antecedentes relevantes dictados" },
  { label: "Alergias", lleva: "solo si se dictan" },
  { label: "Medicamentos", lleva: "solo si se dictan" },
  { label: "Examen", lleva: "lo observado antes de intervenir: hallazgos por pieza, condición previa, etapa del tratamiento" },
  { label: "Diagnóstico", lleva: "solo el diagnóstico dictado; nunca uno deducido" },
  { label: "Procedimientos realizados", lleva: "lo hecho hoy por pieza: anestesia (tipo y cantidad si se dijo), aislamiento, técnica, material y marca, lo ocurrido durante el procedimiento" },
  { label: "Plan de tratamiento", lleva: "lo que queda pendiente y lo no realizado" },
  { label: "Indicaciones", lleva: "indicaciones al paciente y próximo control, si se dictan" },
  { label: "Presupuesto", lleva: "lo dicho sobre el presupuesto; sin valores ni códigos" },
] as const;

/** Lo que SpeakDent agrega solo; Niza no lo pregunta ni lo dicta. */
export const EVOLUTION_AUTOMATIC = [
  "título y tipo de evolución",
  "redacción clínica en tercera persona, sin códigos de arancel ni CIE en el texto",
  "numeración de piezas (número suelto = chilena; con punto = FDI) y su equivalencia",
  "propuestas de odontograma y periodontograma (no se aplican sin el sí)",
  "diagnósticos CIE para revisar (se dicen en palabras, nunca el código)",
  "profesional autor (el de la sesión) y hora de registro",
] as const;

/** Lo que Niza sí pone en la llamada al motor. */
export const EVOLUTION_NIZA_ADDS = [
  "patientId y fullName de la ficha identificada y abierta",
  "clinicalDate solo si la atención no fue hoy (AAAA-MM-DD; nunca futura)",
  "transcript: el relato literal completo, todos sus turnos en orden, sin resumir ni corregir",
  "si pide «lo del presupuesto»: las clinicalSentence elegidas de list_budget_treatments, al final y tal cual",
] as const;

/** Pasos del dictado de evolución con Niza, en orden. */
export const EVOLUTION_FLOW = [
  "Identifica la ficha (find_patient) y ábrela (open_patient_record).",
  "Escucha el dictado completo sin interrumpir; termina con «listo», «eso es todo», «guárdala» o si pide prepararla.",
  "structure_clinical_evolution una sola vez → devuelve reviewId y, casi siempre, la propuesta lista con saveOffer; queda en la ventana de la ficha, sin guardar.",
  "Solo si no trajo saveOffer: get_clinical_review_plan con ese reviewId; si inProgress=true el motor sigue trabajando: vuelve a leerlo.",
  "Con ready=true: «Así quedó tu evolución» en una o dos frases y la pregunta saveOffer.question (trae los avisos). Sin preguntar las dudas ni sugerencias del motor una por una.",
  "Con su «sí»: save_clinical_review con la revision y el saveOffer.confirmationId, de una vez. Con «no»: pregunta qué cambia.",
  "Si agrega o corrige algo: amend_clinical_review con el relato íntegro (todo lo dictado + lo nuevo); el motor lo vuelve a ordenar. Vuelve a leer el plan (get_clinical_review_plan) y ofrece guardar otra vez.",
  "Di «guardada y verificada» solo con saved=true y verified=true; si no hay comprobante, get_clinical_review_status.",
] as const;

const sectionList = EVOLUTION_SECTIONS.map(section => section.label).join(", ");

/** Instructivo de evoluciones para el motor clínico (lib/niza-instructions.ts). Una sola vez, sin repetir en otras secciones. */
export const EVOLUTION_ENGINE_INSTRUCTION = "Evolución clínica, cómo funciona en SpeakDent. Hay dos caminos y no se mezclan. " +
  "(1) Dictado a Niza: el profesional te cuenta la atención a ti («evoluciona a…», «anota en la evolución…», «te dicto la evolución», «hoy le hice…»). Tú no redactas la evolución: para redactar una evolución nueva SIEMPRE usa primero structure_clinical_evolution, que la entrega al motor de dictado de SpeakDent; nunca la escribas tú ni llames antes a append_clinical_evolution. " +
  "(2) Botón «Dictar» de la ficha, el micrófono de la evolución: el profesional graba él mismo y el motor de transcripción escribe en esa ventana. Mientras ese micrófono graba, el tuyo queda en pausa. Esa revisión es suya: no llames structure_clinical_evolution ni crees otro borrador; si te pide guardarla o corregirla ahí, mírala con look_at_screen y usa sus botones con press_button. " +
  `Partes de una evolución SpeakDent, que el motor ordena solo con lo dictado: ${sectionList}. «Procedimientos realizados» va por pieza, con anestesia, técnica y material si se dijeron; el próximo control va en «Indicaciones». Una sección no dictada queda vacía: no la rellenes ni la preguntes una por una. ` +
  `SpeakDent pone solo: ${EVOLUTION_AUTOMATIC.join("; ")}. No pidas esos datos. ` +
  "Tú pones: patientId y fullName de la ficha identificada y abierta (find_patient y open_patient_record); clinicalDate solo si la atención no fue hoy («ayer», «el lunes» → AAAA-MM-DD, nunca futura); en transcript el relato literal completo, uniendo en orden todo lo que dictó en varios turnos, sin resumir, ordenar ni corregir; y si pide «lo del presupuesto» o evolucionar según el presupuesto, llama list_budget_treatments: si onDate trae tratamientos, esos son los de hoy; si no, lee los nombres de open y pregunta cuáles hizo hoy; agrega al final del relato sus clinicalSentence elegidas tal cual. Nada más: no agregues material, anestesia, indicaciones, próximo control ni diagnóstico que no dijo. " +
  "Preguntas, una a la vez y en corto: antes, solo qué paciente si no está claro y la fecha si la dijo ambigua; después, ninguna: no le des trámite a las dudas ni sugerencias del motor (clarifications, warnings); van dentro de la única pregunta de guardar, como avisos. Mientras dicta no lo interrumpas ni resumas; si calla sin cerrar, pregunta «¿Algo más o la preparo?». " +
  "Orden fijo: 1) ficha abierta; 2) structure_clinical_evolution una sola vez, que devuelve reviewId y deja la propuesta en la ventana de la ficha, sin guardar; casi siempre ya trae ready=true y saveOffer: pasa directo al paso 4, sin más llamadas; 3) solo si no trajo saveOffer, get_clinical_review_plan con ese reviewId (inProgress=true = el motor sigue; vuelve a leerlo); 4) con ready=true di «Así quedó tu evolución» y resúmela en una o dos frases, con los diagnósticos en palabras clínicas, sin códigos CIE ni del arancel, y lee tal cual saveOffer.question, que ya nombra los avisos y pregunta si la guardas; nada más, no preguntes las dudas del motor una por una; 5) si agrega o corrige algo, amend_clinical_review con el relato íntegro: el transcript de la revisión completo más lo nuevo o corregido, nunca solo lo agregado; el motor vuelve a ordenar todo en la misma revisión (tú no editas la evolución a mano) y vuelve al paso 3; nunca abras otra revisión; 6) con su «sí», save_clinical_review con la revision exacta y el saveOffer.confirmationId: guarda de inmediato, sin volver a preguntar (si no hubo saveOffer, la primera llamada devuelve la pregunta; léela y con el sí repite con confirmationId); con «no», pregunta qué quiere cambiar; 7) di «guardada y verificada» solo con saved=true y verified=true (con windowClosed=true la ventana del dictado ya se cerró sola; no hace falta cerrarla); partial = guardada con cambios pendientes; sin comprobante, get_clinical_review_status. " +
  "Si ready=false, explica el bloqueo (identidad, odontograma, contradicción) y no pulses Guardar para saltarlo. Si noteOnly=true o hay avisos, van en saveOffer.question: se guarda solo la nota con constancia de los avisos. Si el motor falla (motorFailed=true), la ventana muestra el dictado literal: lee el plan y ofrece guardarlo así con su sí o volver a dictar. append_clinical_evolution es solo un respaldo cuando no queda ninguna revisión abierta y el motor falló de verdad. Guardar una evolución no aplica el odontograma por fuera de la revisión ni emite recetas. ";

/** Versión corta para la voz (gpt-live): cuándo escuchar, qué entregar y qué decir. Sin nombres de botones. */
export const EVOLUTION_VOICE_INSTRUCTION = "Evoluciones: si el profesional te dicta una atención, escúchalo sin interrumpir (a lo más «te escucho») hasta que diga que terminó («listo», «eso es todo», «guárdala»); si calla sin cerrar, pregunta «¿algo más o la preparo?». Entonces delega una sola vez con su relato literal completo, todo lo que dijo en sus turnos y en su orden, sin resumir ni redactarlo tú, junto con el paciente y la fecha si no fue hoy. SpeakDent lo ordena en sus secciones (motivo, examen, diagnóstico, procedimientos por pieza, plan, indicaciones), propone diagnósticos y odontograma y lo deja en la ficha sin guardar. Después, sin trámite: «Así quedó tu evolución» en una o dos frases, con los diagnósticos en palabras clínicas, sin códigos CIE ni del arancel, y pregunta de una vez si la guardas, nombrando los avisos de SpeakDent si los hay; no repases sus dudas ni sugerencias una por una. Guarda solo con su «sí» y apenas lo diga. Si agrega o corrige algo antes de guardar, delega a la misma revisión el relato completo con lo nuevo, para que SpeakDent lo vuelva a ordenar entero; no lo edites tú ni empieces otra. No agregues datos que no dictó (material, anestesia, control). Si el profesional graba con el botón «Dictar» de la ficha, ese dictado no es para ti: tu micrófono se pausa mientras graba; no lo repitas ni lo proceses.";

/** Guía que devuelve get_evolution_guide: la estructura en datos, para consultar en medio de una tarea. */
export function evolutionGuide() {
  return {
    sections: EVOLUTION_SECTIONS,
    speakdentAdds: EVOLUTION_AUTOMATIC,
    nizaAdds: EVOLUTION_NIZA_ADDS,
    flow: EVOLUTION_FLOW,
    paths: {
      dictadoANiza: "El profesional te dicta: structure_clinical_evolution con su relato literal.",
      botonDictarDeLaFicha: "El profesional graba con el micrófono de la evolución: es su revisión; tu micrófono se pausa; solo ayudas con press_button si lo pide.",
      corregirGuardada: "Evolución ya guardada: list_patient_evolutions + get_evolution y revise_existing_evolution con el texto íntegro.",
    },
    ask: "Antes: paciente si no está claro y fecha si es ambigua. Después: una sola pregunta, si la guarda, con los avisos del motor dentro. Nunca las dudas del motor ni secciones vacías una por una.",
  };
}

type SaveOfferPlan = { patientName?: string; clinicalDate?: string; noteOnly?: boolean; warnings?: string[] };
/** Tope de la pregunta hablada (askVoiceConfirmation recorta a 400). */
const VOICE_QUESTION_MAX = 400;
const clip = (text: string, max: number) => text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;

/** La única pregunta para guardar una evolución dictada (14-dic-2026, Luis: «Niza no tiene que darle tanto trámite [a lo que
 * propone el motor]… que le pida al dentista si quiere guardar o no con las objeciones. Nada más»). Los avisos van dentro,
 * resumidos (a lo más tres), y la pregunta queda al final para que el «sí» sea a guardar. */
export function evolutionSaveQuestion(plan: SaveOfferPlan): string {
  const who = plan.patientName ? ` de ${clip(plan.patientName, 80)}` : "";
  const when = plan.clinicalDate ? `, fecha ${plan.clinicalDate}` : "";
  const scope = plan.noteOnly ? ", solo la nota, sin aplicar el odontograma ni los diagnósticos propuestos" : "";
  const ask = `¿Guardo la evolución${who}${when}${scope}?`;
  // La pregunta y lo que se guarda nunca se recortan: los avisos ocupan solo lo que queda de las 400 letras de la pregunta hablada.
  const budget = VOICE_QUESTION_MAX - ask.length - 1;
  const warnings = (plan.warnings ?? []).map(item => item.replace(/\s+/g, " ").trim()).filter(Boolean);
  for (let count = Math.min(3, warnings.length); count > 0; count--) {
    const more = warnings.length > count ? ` y ${warnings.length - count} más` : "";
    const room = Math.floor((budget - "Ojo: ".length - more.length - 1 - 2 * (count - 1)) / count);
    if (room < 40) continue;
    return `Ojo: ${warnings.slice(0, count).map(item => clip(item, Math.min(110, room))).join("; ")}${more}. ${ask}`;
  }
  return warnings.length && budget >= 40 ? `Hay ${warnings.length} avisos. ${ask}` : ask;
}

/** Lo que Niza hace con el plan listo: resumir corto, una pregunta y, con el sí, guardar sin volver a preguntar. */
export const EVOLUTION_SAVE_OFFER_MESSAGE = "Lista para guardar. Di «Así quedó tu evolución» y resúmela en una o dos frases; luego lee tal cual saveOffer.question (ya trae los avisos) y espera. No preguntes las dudas ni sugerencias del motor una por una. Si dice que sí: save_clinical_review con esta revision y confirmationId=saveOffer.confirmationId, sin volver a preguntar. Si dice que no, pregunta qué cambia y corrige con amend_clinical_review.";

export const evolutionGuideFunction = {
  type: "function" as const, name: "get_evolution_guide", strict: false,
  description: "Guía de la evolución SpeakDent: secciones y qué lleva cada una, qué pone SpeakDent solo, qué pones tú, qué preguntar y el orden del dictado (dictar → estructurar → leer el plan → corregir → guardar con su sí). Úsala si dudas de cómo evolucionar. No lee fichas ni escribe.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

export const amendClinicalReviewFunction = {
  type: "function" as const, name: "amend_clinical_review", strict: false,
  description: "Corrige el relato de la revisión de evolución abierta en la ficha (la que creó structure_clinical_evolution) antes de guardarla: reemplaza su transcript por el íntegro (todo lo dictado + lo que agregó o corrigió, nunca solo lo nuevo) y el motor la vuelve a ordenar entera en la misma revisión. Usa el transcript de get_clinical_review_plan y cambia o agrega solo lo que dijo el profesional. No guarda ni abre otra revisión; después lee get_clinical_review_plan del mismo reviewId.",
  parameters: { type: "object", properties: {
    patientId: { type: "integer", minimum: 1 },
    reviewId: { type: "string" },
    transcript: { type: "string", description: "Relato literal íntegro ya corregido" },
  }, required: ["patientId", "reviewId", "transcript"], additionalProperties: false },
};
