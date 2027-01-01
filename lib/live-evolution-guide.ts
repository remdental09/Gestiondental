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
  "numeración de piezas (número suelto = la nomenclatura configurada; con punto = FDI) y su equivalencia",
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
  "Con ready=true: «Así quedó tu evolución» en una o dos frases y la pregunta saveOffer.question, tal cual. Sin leer avisos, advertencias, dudas ni sugerencias del motor: quedan en la revisión de la ficha.",
  "Con su «sí»: save_clinical_review con la revision y el saveOffer.confirmationId, de una vez. Con «no»: pregunta qué cambia.",
  "Si pide sumar a una atención YA GUARDADA («agrega a la evolución de hoy», «se me olvidó anotar…»): list_patient_evolutions, elige la de esa fecha (si hay varias, pregunta cuál) y structure_clinical_evolution con evolutionId y solo lo nuevo; abre «Sumar a esta sesión» con el mismo motor y lo nuevo se suma a ese registro.",
  "Si agrega o corrige algo: amend_clinical_review con el relato íntegro (todo lo dictado + lo nuevo); el motor lo vuelve a ordenar. Vuelve a leer el plan (get_clinical_review_plan) y ofrece guardar otra vez.",
  "Di «guardada y verificada» solo con saved=true y verified=true; si no hay comprobante, get_clinical_review_status.",
] as const;

const sectionList = EVOLUTION_SECTIONS.map(section => section.label).join(", ");

/** Instructivo de evoluciones para el motor clínico (lib/niza-instructions.ts). Una sola vez, sin repetir en otras secciones. */
export const EVOLUTION_ENGINE_INSTRUCTION = "Evolución clínica, cómo funciona en SpeakDent. Una sola confirmación en todo el recorrido: saveOffer.question. Si ya dijo «sí» o «guárdala», llama save_clinical_review sin preguntar otra vez; con alreadySaved=true o saved=true ya está guardada: dilo y no vuelvas a ofrecer guardar. Hay dos caminos y no se mezclan. " +
  "Sumar a una atención ya guardada («agrega a la evolución de hoy», «súmale a esa sesión», «se me olvidó anotar…»): list_patient_evolutions, la de esa fecha (si hay varias del día, pregunta cuál) y structure_clinical_evolution con su evolutionId y solo lo nuevo, literal; es el mismo motor de dictado en «Sumar a esta sesión»: no repite lo guardado y lo suma a ese registro. No uses revise_existing_evolution para agregar contenido clínico: solo para erratas o un dato mal escrito que te dicte exacto. " +
  "(1) Dictado a Niza: el profesional te cuenta la atención a ti («evoluciona a…», «anota en la evolución…», «te dicto la evolución», «hoy le hice…»). Tú no redactas la evolución: para redactar una evolución nueva SIEMPRE usa primero structure_clinical_evolution, que la entrega al motor de dictado de SpeakDent; nunca la redactes tú. " +
  "(2) Botón «Dictar» de la ficha, el micrófono de la evolución: el profesional graba él mismo y el motor de transcripción escribe en esa ventana. Mientras ese micrófono graba, el tuyo queda en pausa. Esa revisión es suya: no llames structure_clinical_evolution ni crees otro borrador; si te pide guardarla o corregirla ahí, mírala con look_at_screen y usa sus botones con press_button. " +
  `Partes de una evolución SpeakDent, que el motor ordena solo con lo dictado: ${sectionList}. «Procedimientos realizados» va por pieza, con anestesia, técnica y material si se dijeron; el próximo control va en «Indicaciones». Una sección no dictada queda vacía: no la rellenes ni la preguntes una por una. ` +
  `SpeakDent pone solo: ${EVOLUTION_AUTOMATIC.join("; ")}. No pidas esos datos. ` +
  "Tú pones: patientId y fullName de la ficha identificada y abierta (find_patient y open_patient_record); clinicalDate solo si la atención no fue hoy («ayer», «el lunes» → AAAA-MM-DD, nunca futura); en transcript el relato literal completo, uniendo en orden todo lo que dictó en varios turnos, sin resumir, ordenar ni corregir; y si pide «lo del presupuesto» o evolucionar según el presupuesto, llama list_budget_treatments: si onDate trae tratamientos, esos son los de hoy; si no, lee los nombres de open y pregunta cuáles hizo hoy; agrega al final del relato sus clinicalSentence elegidas tal cual. Nada más: no agregues material, anestesia, indicaciones, próximo control ni diagnóstico que no dijo. " +
  "Preguntas, una a la vez y en corto: antes, solo qué paciente si no está claro; la fecha, la hora y la asistencia de la cita no se preguntan: sin fecha dicha es hoy, y «la última cita» la fecha la agenda; después, ninguna: no le des trámite a las dudas, sugerencias ni avisos del motor (contradicciones con el odontograma, datos faltantes, diagnósticos por aclarar); nunca los leas en voz alta: quedan en la revisión de la ficha y no impiden guardar. Mientras dicta no lo interrumpas ni resumas; si calla sin cerrar, pregunta «¿Algo más o la preparo?». " +
  "Orden fijo: 1) ficha abierta; 2) structure_clinical_evolution una sola vez, que devuelve reviewId y deja la propuesta en la ventana de la ficha, sin guardar; casi siempre ya trae ready=true y saveOffer: pasa directo al paso 4, sin más llamadas; 3) solo si no trajo saveOffer, get_clinical_review_plan con ese reviewId (inProgress=true = el motor sigue; vuelve a leerlo); 4) con ready=true di «Así quedó tu evolución» y resúmela en una o dos frases, con los diagnósticos en palabras clínicas, sin códigos CIE ni del arancel, y lee tal cual saveOffer.question, que solo pregunta si la guardas; nada más, sin avisos ni dudas del motor; 5) si agrega o corrige algo, amend_clinical_review con el relato íntegro: el transcript de la revisión completo más lo nuevo o corregido, nunca solo lo agregado; el motor vuelve a ordenar todo en la misma revisión (tú no editas la evolución a mano) y vuelve al paso 3; nunca abras otra revisión; 6) con su «sí», save_clinical_review con la revision exacta y el saveOffer.confirmationId: guarda de inmediato, sin volver a preguntar (si no hubo saveOffer, la primera llamada devuelve la pregunta; léela y con el sí repite con confirmationId); con «no», pregunta qué quiere cambiar; 7) di «guardada y verificada» solo con saved=true y verified=true (con windowClosed=true la ventana del dictado ya se cerró sola; no hace falta cerrarla); partial = guardada con cambios pendientes; sin comprobante, get_clinical_review_status. " +
  "Si ready=false, di en corto el bloqueo (identidad del paciente o revisión ocupada) y no pulses Guardar para saltarlo. Los avisos del motor nunca bloquean ni se dicen: con el sí se guarda la evolución y después se pregunta aparte por el odontograma, con nextQuestion. Solo motorFailed=true acredita el fallo de esa corrección. Ofrece el texto literal de la misma revisión con su pregunta. Si falta respuesta conserva el relato, sin anunciar una caída ni abrir otro borrador. Guardar una evolución no marca el odontograma ni emite recetas. ";

/** Versión corta para la voz (gpt-live): cuándo escuchar, qué entregar y qué decir. Sin nombres de botones. */
export const EVOLUTION_VOICE_INSTRUCTION = "Evoluciones: si el profesional te dicta una atención, escúchalo sin interrumpir (a lo más «te escucho») hasta que diga que terminó («listo», «eso es todo», «guárdala»); si calla sin cerrar, pregunta «¿algo más o la preparo?». Solo informa un fallo de corrección si SpeakDent lo verificó. Delega una sola vez con su relato literal completo, todo lo que dijo en sus turnos y en su orden, sin resumir ni redactarlo tú, junto con el paciente y la fecha si no fue hoy. SpeakDent lo ordena en sus secciones (motivo, examen, diagnóstico, procedimientos por pieza, plan, indicaciones), propone diagnósticos y odontograma y lo deja en la ficha sin guardar. Después, sin trámite: «Así quedó tu evolución» en una o dos frases, con los diagnósticos en palabras clínicas, sin códigos CIE ni del arancel, y pregunta de una vez si la guardas, sin más. Nunca leas en voz alta avisos, advertencias, dudas ni sugerencias de SpeakDent (contradicciones, datos faltantes): quedan en la pantalla y no impiden guardar. Guarda solo con su «sí» y apenas lo diga. Si agrega o corrige algo antes de guardar, delega a la misma revisión el relato completo con lo nuevo, para que SpeakDent lo vuelva a ordenar entero; no lo edites tú ni empieces otra. Si pide sumar algo a una atención ya guardada, también va a SpeakDent, a esa misma atención, con solo lo nuevo. No agregues datos que no dictó (material, anestesia, control). Si el profesional graba con el botón «Dictar» de la ficha, ese dictado no es para ti: tu micrófono se pausa mientras graba; no lo repitas ni lo proceses.";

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
      sumarAGuardada: "Agregar contenido a una atención ya guardada: list_patient_evolutions y structure_clinical_evolution con evolutionId (motor de dictado, «Sumar a esta sesión»).",
      corregirGuardada: "Solo erratas o un dato mal escrito de una evolución ya guardada, dictado exacto: get_evolution y revise_existing_evolution con el texto íntegro.",
    },
    ask: "Antes: solo el paciente si no está claro; nunca la fecha ni la asistencia de la cita. Después: una sola pregunta, si la guarda. Nunca los avisos, dudas ni sugerencias del motor, ni secciones vacías: quedan en pantalla.",
  };
}

type SaveOfferPlan = { literalFallback?:boolean; /** «21 de diciembre»: solo si la atención no fue hoy. */ atDate?: string; patientName?: string; changes?: unknown; noteOnly?: boolean; addsToSession?: string; chartNext?: boolean };
const clip = (text: string, max: number) => text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;

/** La única pregunta para guardar una evolución dictada, y nada más (15-dic-2026, Luis: «eliminemos tantas advertencias de las
 * evoluciones, que no las hable, solo que transcriba bien y deje guardar»). Antes llevaba dentro hasta tres avisos del motor
 * («Ojo: …»), la fecha y el alcance; ahora los avisos quedan solo en la pantalla de la ficha y nunca se dicen ni frenan el guardado. */
export function evolutionSaveQuestion(plan: SaveOfferPlan): string {
  const who = plan.patientName ? ` de ${clip(plan.patientName.replace(/\s+/g, " ").trim(), 80)}` : "";
  // La fecha se dice solo si no es hoy: reemplaza a las preguntas previas sobre la cita (Luis, 23-dic-2026).
  const when = plan.atDate && !plan.addsToSession ? ` del ${plan.atDate}` : "";
  // Dos pasos (Luis, 27-dic-2026): esta pregunta es solo por el texto; el odontograma tiene la suya, ya guardada la evolución.
  if(plan.literalFallback)return plan.addsToSession?
    "¿Sumo el dictado literal, sin corrección automática, a la atención del "+clip(plan.addsToSession.trim(),40)+who+"?":
    "¿Guardo el dictado literal"+who+when+", sin corrección automática?";
  const first = plan.chartNext ? "Primero guardo el texto y después te pregunto por el odontograma. " : "";
  // «Sumar a esta sesión»: lo nuevo va a la misma atención, no a una evolución aparte.
  if(plan.addsToSession) return `${first}¿Lo sumo a la atención del ${clip(plan.addsToSession.trim(), 40)}${who}?`;
  return `${first}¿Guardo la evolución${who}${when}?`;
}

/** Tras guardar el texto: la pregunta del odontograma, o lo que falta para marcarlo. */
export const chartOfferMessage = (question: string, needs: string[]) => "La evolución ya quedó guardada: dilo en pocas palabras." + (question
  ? ` Ahora pregunta tal cual: «${question}» Con el «sí», mark_teeth con arguments y este confirmationId. Con un «no», deja el odontograma como está. Si corrige una pieza, mark_teeth con lo que diga.` : "") +
  (needs.length ? ` Di también que no se marcó ${needs.join("; ")}. Si te da el dato, usa mark_teeth.` : "");

/** Lo que Niza hace con el plan listo: resumir corto, una pregunta y, con el sí, guardar sin volver a preguntar. */
export const EVOLUTION_SAVE_OFFER_MESSAGE = "Lista para guardar. Di «Así quedó tu evolución» y resúmela en una o dos frases; luego lee tal cual saveOffer.question y espera. No leas avisos, dudas ni sugerencias del motor: quedan en pantalla. Si dice que sí: save_clinical_review con esta revision y confirmationId=saveOffer.confirmationId, sin volver a preguntar. Si dice que no, pregunta qué cambia y corrige con amend_clinical_review.";

export const evolutionGuideFunction = {
  type: "function" as const, name: "get_evolution_guide", strict: false,
  description: "Guía de la evolución SpeakDent: secciones y qué lleva cada una, qué pone SpeakDent solo, qué pones tú, qué preguntar y el orden del dictado (dictar → estructurar → leer el plan → corregir → guardar con su sí). Úsala si dudas de cómo evolucionar. No lee fichas ni escribe.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

export const amendClinicalReviewFunction = {
  type: "function" as const, name: "amend_clinical_review", strict: false,
  description: "Corrige el relato de la revisión de evolución abierta en la ficha (la que creó structure_clinical_evolution) antes de guardarla: reemplaza su transcript por el íntegro (todo lo dictado + lo que agregó o corrigió, nunca solo lo nuevo) y el motor la vuelve a ordenar entera en la misma revisión. Usa el transcript de get_clinical_review_plan y cambia o agrega solo lo que dijo el profesional. No guarda ni abre otra revisión; después lee get_clinical_review_plan del mismo reviewId. Con discard=true descarta esa propuesta sin guardarla: solo si el profesional lo pide.",
  parameters: { type: "object", properties: {
    patientId: { type: "integer", minimum: 1 },
    reviewId: { type: "string" },
    transcript: { type: "string", description: "Relato literal íntegro ya corregido; si solo cambia la fecha, el mismo relato" },
    clinicalDate: { type: "string", description: "Solo si el profesional corrige la fecha de la atención: YYYY-MM-DD, nunca futura" },
    clinicalTime: { type: "string", description: "HH:MM, solo si corrige la hora de la atención" },
    discard: { type: "boolean", description: "true solo si pide descartar la propuesta sin guardarla; no lleva transcript" },
    confirmationId: { type: "string", description: "Solo al descartar, si la función pidió confirmarlo y dijo que sí" },
  }, required: ["patientId", "reviewId"], additionalProperties: false },
};
