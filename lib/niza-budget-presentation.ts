import { directDraftView, explicitMobileDisplay } from "./live-show-phrase.ts";

// La intención de presentar una vista se obtiene del turno del profesional.
const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const budgetDraftTools = new Set(["make_budget", "open_budget_draft", "get_budget_draft", "edit_budget_draft", "apply_budget_protocol", "save_budget_draft", "show_budget_draft", "discard_budget_draft", "list_budget_drafts", "resume_budget_draft", "validate_budget_draft", "get_budget_operation_status"]);

export function isBudgetCreationRequest(text: string): boolean {
  const t = normalize(text);
  if (/\b(no|nunca|como|explicame|explicar|muestra|muestrame|muestralo|ver|previsualiza)\b/.test(t)) return false;
  return /\b(presupuestos?|cotizacion(?:es)?|cotizaciones)\b/.test(t) &&
    /\b(?:hacer|haz(?:me|lo|la)?|hace(?:me|rle)?|crea(?:r|me|le)?|prepara(?:r|me|le)?|arma(?:r|me|le)?|nuevo|nueva|necesito|quiero)\b/.test(t);
}

export function isBudgetDisplayRequest(text: string, hasBudgetContext = false): boolean {
  const t = normalize(text);
  if (directDraftView(text, hasBudgetContext)) return true;
  if (!explicitMobileDisplay(text) || !t || /\b(no|nunca|todavia|espera|como|explicame|cuando|para que)\b/.test(t)) return false;
  const display = /\b(?:llevame a|muestra(?:me|lo|la|melo|mela|selo|sela)?|mostrar(?:me|lo|la|melo|mela)?|ensena(?:me|lo|la|melo|mela)?|ver|abre(?:me|lo|la)?|abrir(?:lo|la)?|previsualiza(?:r|me|lo|la)?)\b/.test(t);
  const budget = /\b(presupuesto|cotizacion|vista previa|pdf)\b/.test(t);
  const pronoun = /\b(?:muestrame|muestralo|muestrala|muestramelo|muestramela|ensena(?:melo|mela|lo|la)|abrelo|abrela|abrirlo|abrirla)\b/.test(t);
  const other = /\b(?:agenda|pagos?|ficha|documentos?|receta|imagenes|evolucion|odontograma|certificado)\b/.test(t);
  return display && (budget || hasBudgetContext && !other && (pronoun || /\b(?:pantalla|resultado|borrador)\b/.test(t)));
}

/** Crear o guardar un presupuesto no pide abrir una ficha o sección por iniciativa propia. */
export function isBudgetPatientNavigationRequest(text:string):boolean {
  const t=normalize(text);
  if(/\b(no|nunca|espera|todavia|cuando|despues)\b/.test(t))return false;
  return /\b(?:abre|abrir|abreme|muestra|muestrame|ir|ve|entra|entrar)\b.*\b(?:ficha|pacientes|agenda|inicio)\b/.test(t);
}

/** Orden expresa de imprimir (no «cómo imprimo», ni negada). */
export function isBudgetPrintRequest(text: string): boolean {
  const t = normalize(text);
  return !/\b(no|nunca|como|espera|todavia|cuando|despues)\b/.test(t) && /\b(?:imprime(?:lo|la|me|melo|mela)?|imprimir(?:lo|la)?|imprima(?:lo|la)?|impresion)\b/.test(t);
}

/** Solo apartar asentimientos delante de un imperativo, conservando negaciones y condicionales. */
export function budgetSaveOrder(text:string):string {
  return text.normalize("NFC").replace(/^\s*(?:(?:niza|por favor|ok|ya|dale|bueno|exacto|ah[ií] sí|bien|perfecto|correcto|sí)[,;.! \t\r\n]+)+(?=gu[aá]rda(?:lo|la)?\b)/iu,"");
}

/** La orden expresada en el turno vigente autoriza el guardado, no la elección de herramienta del modelo. */
const saveWords = (text: string) => {
  text=budgetSaveOrder(text);
  const t=normalize(text).replace(/\bpor favor\b/g, " ").replace(/ +/g, " ").trim().replace(/^(?:(?:niza|ya|ok|dale|bueno) )+/, "");
  // Un «si guarda…» condicional no se vuelve un «sí, guarda…» al quitar acentos y puntuación.
  const affirmative=/^\s*(?:(?:niza|por favor|ya|ok|dale|bueno)[,\s]+)*(?:sí(?=[\s,;.!])|si\s*[,;.!])/iu.test(text);
  return affirmative?t.replace(/^si (?:ya )?/, ""):t;
};
// Una orden compuesta puede pedir guardar y luego preparar el envío del mismo presupuesto.
// El envío conserva su propia revisión y confirmación.
const saveCommandWords = (text: string) => saveWords(text).replace(/ y (?:envialo|enviala|enviarlo|enviarla|enviaselo|enviasela|mandalo|mandala|mandarlo|mandarla)$/, "");
const budgetTarget = /^(?:(?:el|este|ese|la|esta|esa|mi|un|una) )?(?:presupuesto|borrador|cotizacion)\b/;
const saveStart = /^(?:(?:puedes|podrias|quiero|necesito|quiero que|necesito que|te pido que|me gustaria que) )?(guarda(?:me|lo|la|melo|mela)?|guardar(?:me|lo|la|melo|mela)?|guarde(?:lo|la)?|guardes|termina(?:r|lo|la|me)?|finaliza(?:r|lo|la)?|confirma(?:r|me)?|dejalo listo|dejala lista)(?: (.*))?$/;
const priceClause = /^(?:sin (?:los )?(?:precios?|valores?)|sin definir (?:los )?(?:precios?|valores?)|aunque falten (?:los )?(?:precios?|valores?)|dejando (?:las )?prestaciones sin (?:precio|valor))$/;
const deferAndSave=(text:string)=>!/[¿?]/.test(text)&&/^deja(?:lo|la|los|las)? (?:los (?:precios|valores) )?(?:por definir|sin definir|sin (?:precio|valor|precios|valores)) y guarda(?:lo|la|me|melo|mela)?(?: (?:el |este )?(?:presupuesto|borrador))?$/.test(saveWords(text));

export function isBudgetSaveRequest(text: string): boolean {
  if(deferAndSave(text))return true;
  const t = saveCommandWords(text);
  if (/\b(no|nunca|como|espera|todavia|cuando|despues|para guardar|sin guardar|antes|se puede guardar|puedo guardar|es posible guardar|quiero saber|si|pero|primero|luego|hasta|por que|que pasa|es necesario|es obligatorio|es correcto|es recomendable|funciona|falla|problema|sirve|significa|implica|revisa|dime|comprueba|verifica|al terminar|una vez|en cuanto|mas tarde|en borrador|sin finalizar|sin confirmar|sin emitir)\b/.test(t)) return false;
  if (/\b(?:receta|evolucion|documento|odontograma|periodontograma|cita|agenda|certificado|pago|abono)\b/.test(t) && !/\b(?:presupuesto|borrador|cotizacion)\b/.test(t)) return false;
  // Una pregunta informativa no es una orden. Las peticiones corteses «¿puedes guardarlo?» sí lo son.
  if (/[¿?]/.test(text) && !/^(?:puedes|podrias)\b/.test(t)) return false;
  const match=saveStart.exec(t);
  if (!match) return false;
  const [,verb,tail=""]=match;
  const rest=tail.replace(/^(?:ahora|ya)\b\s*/, "");
  if (budgetTarget.test(rest)) return true;
  const attached=/(?:lo|la|melo|mela)$/.test(verb)||/^dej[ae](?:lo listo|la lista)$/.test(verb);
  if (attached) return !rest||priceClause.test(rest)||/^(?:en |y |con )/.test(rest);
  return /^guard/.test(verb)&&(!rest||priceClause.test(rest));
}

/** Solo una orden referencial inequívoca puede convertir una consulta de estado en escritura. */
export function isActiveBudgetSaveRequest(text:string):boolean {
  if(!isBudgetSaveRequest(text))return false;
  const t=saveCommandWords(text).replace(/^(?:puedes|podrias|quiero que|necesito que|quiero|necesito) /, "");
  return /^(?:guarda(?:me|lo|la|melo|mela)?|guardar(?:me|lo|la|melo|mela)?|guarde(?:lo|la)?|guardes|terminalo|terminala|finalizalo|finalizala|dejalo listo|dejala lista)(?: ahora| ya)?$/.test(t)||
    /^(?:guarda(?:me)?|guardar(?:me)?|guarde|guardes|termina|terminar|finaliza|finalizar|confirma|confirmar) (?:(?:el|este|ese|la|esta|esa|mi) )?(?:presupuesto|borrador|cotizacion)(?: actual| ahora| ya)?$/.test(t);
}

/** La mención de un precio ausente no equivale a aceptar guardarlo sin precio. */
export function isBudgetUndefinedValueAuthorization(text:string):boolean {
  if(deferAndSave(text))return true;
  if(!isBudgetSaveRequest(text))return false;
  const match=saveStart.exec(saveCommandWords(text));
  if(!match)return false;
  const tail=(match[2]??"").replace(budgetTarget, "").trim();
  return priceClause.test(tail);
}

/** Respuesta o encargo de dejar los valores para después: «déjalos por definir», «guárdalo sin precio». */
export function acceptsUndefinedValues(text:string):boolean {
  const t=normalize(text);
  return isBudgetUndefinedValueAuthorization(text)||!/\b(?:no|nunca|que|cual|cuales|cuanto)\b/.test(t)&&/\b(?:por definir|sin definir|sin (?:los )?(?:precios?|valor(?:es)?))\b/.test(t);
}

/** Orden explícita de pulsar Guardar en el editor de presupuesto identificado. */
export function isBudgetEditorSaveOrder(text:string):boolean {
  const t=saveWords(text).replace(/^(?:puedes|podrias) /,"");
  if(/[¿?]/.test(text)&&!/^\s*(?:¿\s*)?(?:puedes|podrias)\b/i.test(text))return false;
  return /^(?:pulsa|pulsar|presiona|presionar|toca|tocar|oprime|haz clic en|haz click en|haz un clic en|hacer clic en|hacer click en|hacer un clic en) (?:(?:el )?(?:boton|control) )?guardar(?: ahora| ya)?$/.test(t);
}

/** Un sí aislado nunca es una orden de guardado; requiere confirmación vinculada al borrador exacto. */
export function isBudgetSaveAffirmation(text: string): boolean {
  const t = normalize(text);
  return /^(?:niza )?(?:si|dale|hazlo|confirmo|de acuerdo|correcto|adelante|ok|okay|vale)(?: (?:si|dale|hazlo|confirmo|por favor))*$/.test(t);
}

/**
 * Orden de descartar borradores sin guardar (20-dic-2026, Luis en el chat: «Elimina los otros 3» y luego «Sí»; antes se exigía
 * la palabra «borrador» y la herramienta se negaba aunque la orden fuera clara). El verbo basta: discard_budget_draft solo
 * toca borradores sin guardar, y los que tienen prestaciones igual piden un «sí» vinculado a esos borradores exactos.
 * No cuenta si niega, pregunta cómo, difiere, o apunta a un presupuesto guardado u otra cosa (cita, receta, pago…).
 */
export function isBudgetDiscardRequest(text: string): boolean {
  const t = normalize(text);
  if (!t || /\b(no|nunca|como|espera|todavia|cuando|despues|antes|por que|se puede|puedo)\b/.test(t)) return false;
  if (/\b(?:guardados?|folios?|emitidos?|pagos?|abonos?|citas?|recetas?|evolucion(?:es)?|documentos?|certificados?|recordatorios?|pacientes?|fichas?|chats?|conversacion(?:es)?)\b/.test(t)) return false;
  return /\b(?:descart(?:a|ar|es?|alo|ala|alos|alas|ame|amelo|amelos|arlo|arla)|desech(?:a|ar|alo|ala|alos|alas)|elimin(?:a|ar|es?|alo|ala|alos|alas|arlo|arla)|borr(?:a|ar|es?|alo|ala|alos|alas|arlo|arla)|cancel(?:a|ar|alo|ala|alos|alas)|bota(?:lo|la|los|las)?)\b/.test(t);
}

/**
 * Quién autoriza discard_budget_draft en este turno:
 * - "confirmed": el «sí» vinculado (confirmationId de la pregunta que hizo la herramienta para esos borradores exactos).
 * - "order": la orden del profesional en este turno, o un «sí» suelto justo después de esa orden (si Niza preguntó por su
 *   cuenta). Con "order" se descartan solo los vacíos; los que tienen prestaciones vuelven con una única pregunta vinculada.
 * - null: nadie pidió descartar; no se toca nada.
 */
export function budgetDiscardAuthorization(input: { text: string; approved: boolean; orderTurn: number | null; turn: number }): "confirmed" | "order" | null {
  if (input.approved) return "confirmed";
  // La llamada de Niza basta; solo una negativa explícita la frena. Con contenido, la herramienta sigue pidiendo el «sí» hablado.
  if (isBudgetActionDenied(input.text)) return null;
  return "order";
}

/**
 * Negación o aplazamiento explícito de guardar. Guardar por voz o chat sigue la técnica de la receta: la llamada de Niza basta
 * y solo una negativa clara del profesional la frena (el motor nunca duplica folios).
 */
export function isBudgetSaveDenied(text: string): boolean {
  const t = normalize(text);
  if (!t) return false;
  return /\b(?:no|nunca|jamas)\s+(?:lo\s+|la\s+|me\s+|se\s+)?(?:guardes?|guardar|guardemos|guarde|guardalo|guardala)\b/.test(t) ||
    /\b(?:todavia|aun|ahora)\s+no\b/.test(t) || /^(?:espera|esperate|alto|detente|cancela|cancelalo)\b/.test(t) || /^\s*no\s*(?:[,.;!]|$)/i.test(text) || /\b(?:espera|esperate)\b/.test(t) ||
    /\bguard\w*\s+(?:despues|luego|mas tarde|manana)\b/.test(t) || /\b(?:no\s+quiero|no\s+deseo)\s+guardar/.test(t);
}

/**
 * Negativa o aplazamiento explícito de cualquier acción de presupuesto (mostrar, imprimir, descartar, enviar).
 * Como en la receta, la llamada de Niza basta; solo «no lo muestres», «espera», «todavía no», «después» la frenan.
 */
export function isBudgetActionDenied(text: string): boolean {
  if (!normalize(text)) return false;
  const verbs = "guard\\w*|muestr\\w*|mostr\\w*|ensen\\w*|ver|abr\\w*|imprim\\w*|descart\\w*|desech\\w*|borr\\w*|elimin\\w*|envi\\w*|mand\\w*|cancel\\w*";
  // Una negativa vale dentro de su propia cláusula («Niza, no quiero ver el presupuesto»); «no hay problema, guárdalo» no la frena.
  const clauseDenial = new RegExp("^(?:niza\\s+)?(?:no|nunca|jamas)\\s+(?:\\w+\\s+){0,3}?(?:" + verbs + ")\\b");
  for (const clause of text.split(/[,;.!?¿¡:]+/)) {
    const t = normalize(clause);
    if (t && clauseDenial.test(t)) return true;
  }
  const t = normalize(text);
  return /\b(?:todavia|aun|ahora)\s+no\b/.test(t) || /^(?:niza\s+)?(?:espera|esperate|alto|detente)\b/.test(t) || /^\s*(?:niza[,\s]+)?no\s*(?:[,.;!]|$)/i.test(text) || /\b(?:espera|esperate|detente)\b/.test(t) ||
    new RegExp("\\b(?:" + verbs + ")\\s+(?:despues|luego|mas tarde|manana)\\b").test(t);
}
