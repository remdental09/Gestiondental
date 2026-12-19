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

export function isBudgetSaveRequest(text: string): boolean {
  const t = normalize(text);
  return !/\b(no|nunca|como|espera|todavia|cuando|despues|para guardar)\b/.test(t) &&
    /\b(?:guarda(?:me|lo|la|melo|mela)?|guardar|guarde|guardalo|guardala|guardamelo|guardamela)\b/.test(t);
}

export function isBudgetDiscardRequest(text: string): boolean {
  const t = normalize(text);
  return !/\b(no|nunca|como|espera|todavia|cuando|despues)\b/.test(t) &&
    /\b(?:descarta(?:r|lo|la|me)?|desecha(?:r|lo|la)?|cancela(?:r|lo|la)?|elimina(?:r|lo|la)?)\b/.test(t) &&
    /\b(?:borrador|descartalo|descartala|cancelalo|cancelala|desechalo|eliminalo)\b/.test(t);
}
