import { explicitMobileDisplay } from "./live-show-phrase.ts";

// La intención de presentar una vista se obtiene del turno del profesional.
const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export const budgetDraftTools = new Set(["open_budget_draft", "get_budget_draft", "edit_budget_draft", "apply_budget_protocol", "save_budget_draft", "show_budget_draft", "discard_budget_draft", "list_budget_drafts", "resume_budget_draft", "validate_budget_draft", "get_budget_operation_status"]);

export function isBudgetCreationRequest(text: string): boolean {
  const t = normalize(text);
  if (/\b(no|nunca|como|explicame|explicar|muestra|muestrame|muestralo|ver|previsualiza)\b/.test(t)) return false;
  return /\b(presupuestos?|cotizacion(?:es)?|cotizaciones)\b/.test(t) &&
    /\b(?:hacer|haz(?:me|lo|la)?|hace(?:me|rle)?|crea(?:r|me|le)?|prepara(?:r|me|le)?|arma(?:r|me|le)?|nuevo|nueva|necesito|quiero)\b/.test(t);
}

export function isBudgetDisplayRequest(text: string, hasBudgetContext = false): boolean {
  const t = normalize(text);
  if (!explicitMobileDisplay(text) || !t || /\b(no|nunca|todavia|espera|como|explicame|cuando|para que)\b/.test(t)) return false;
  const display = /\b(?:llevame a|muestra(?:me|lo|la|melo|mela|selo|sela)?|mostrar(?:me|lo|la|melo|mela)?|ensena(?:me|lo|la|melo|mela)?|ver|abre(?:me|lo|la)?|abrir|previsualiza(?:r|me|lo|la)?)\b/.test(t);
  const budget = /\b(presupuesto|cotizacion|vista previa|pdf)\b/.test(t);
  const pronoun = /\b(?:muestrame|muestralo|muestrala|muestramelo|muestramela|ensena(?:melo|mela|lo|la)|abrelo|abrela)\b/.test(t);
  const other = /\b(?:agenda|pagos?|ficha|documentos?|receta|imagenes|evolucion|odontograma|certificado)\b/.test(t);
  return display && (budget || hasBudgetContext && !other && (pronoun || /\b(?:pantalla|resultado|borrador)\b/.test(t)));
}

/** Orden expresa de imprimir (no «cómo imprimo», ni negada). */
export function isBudgetPrintRequest(text: string): boolean {
  const t = normalize(text);
  return !/\b(no|nunca|como|espera|todavia|cuando|despues)\b/.test(t) && /\b(?:imprime(?:lo|la|me|melo|mela)?|imprimir(?:lo|la)?|imprima(?:lo|la)?|impresion)\b/.test(t);
}

/**
 * Orden de guardar un presupuesto, dicha como la dice el profesional: «guárdalo», «déjalo listo», «termínalo»,
 * «confirma el presupuesto» o un «sí» a la pregunta de Niza. Solo la rechazan una negación o un aplazamiento
 * explícitos (no se exige que la frase no contenga la palabra «no», porque «guárdalo, no lleva descuento» es una orden).
 * Los duplicados no dependen de esta frase: el motor guarda con clave persistente y nunca crea dos folios.
 */
export function isBudgetSaveRequest(text: string): boolean {
  const t = normalize(text);
  if (!t) return false;
  const denied = /\b(?:no|nunca|jamas)\s+(?:lo\s+|la\s+|me\s+|se\s+)?(?:guardes?|guardar|guardemos|termines?|confirmes?|dejes?|cierres?)\b/.test(t) ||
    /\b(?:todavia|aun|ahora)\s+no\b/.test(t) || /^(?:no|espera|esperate|alto|para|detente)\b/.test(t) || /\b(?:espera|esperate)\b/.test(t) ||
    /\b(?:como|cuando|para|antes de|despues de)\s+(?:\w+\s+){0,3}?(?:guard|termin|confirm)/.test(t) ||
    /\b(?:guard|termin|confirm|dej)\w*\s+(?:despues|luego|mas tarde|manana)\b/.test(t) ||
    /\b(?:presupuesto|cotizacion)\s+nuevo\b|\b(?:hacer|haz|hazme|crea|crear|prepara|preparar|muestra|muestrame|mostrar|ver)\b/.test(t);
  if (denied) return false;
  if (/\b(?:guarda(?:me|lo|la|melo|mela|r)?|guarde|guardalo|guardala|guardamelo|guardamela|guardemos|guardelo)\b/.test(t)) return true;
  if (/\b(?:terminalo|terminala|termina(?:r)?\s+(?:el\s+|la\s+)?(?:presupuesto|borrador)|deja(?:lo|la|melo|mela)\s+(?:listo|lista)|dejalo\s+asi|confirma(?:lo|la|melo|mela)?(?:\s+(?:el\s+)?presupuesto)?|confirmar\s+(?:el\s+)?presupuesto|finaliza(?:lo|la|r)?|cierra(?:lo|la)\s+(?:el\s+)?presupuesto)\b/.test(t)) return true;
  // «Sí» a la pregunta de Niza («¿lo guardo?»): una afirmación breve, sin otra intención.
  return /^(?:(?:si|sii|dale|ok|okey|oka|claro|correcto|perfecto|listo|adelante|hazlo|de acuerdo|confirmo|confirmado|procede|procedan?|por favor)\b[\s,]*){1,3}$/.test(t);
}

export function isBudgetDiscardRequest(text: string): boolean {
  const t = normalize(text);
  return !/\b(no|nunca|como|espera|todavia|cuando|despues)\b/.test(t) &&
    /\b(?:descarta(?:r|lo|la|me)?|desecha(?:r|lo|la)?|cancela(?:r|lo|la)?|elimina(?:r|lo|la)?)\b/.test(t) &&
    /\b(?:borrador|descartalo|descartala|cancelalo|cancelala|desechalo|eliminalo)\b/.test(t);
}
