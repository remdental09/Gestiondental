import { isActiveBudgetSaveRequest, isBudgetDiscardRequest, isBudgetEditorSaveOrder, isBudgetUndefinedValueAuthorization } from "./niza-budget-presentation.ts";

export type ListedBudgetDraft = { draftId:string; patientId:number; label:string };
export type ListedBudgetOrder = { action:"save"|"discard"; drafts:ListedBudgetDraft[] };

/** Solo una referencia singular, sin otro paciente, condición ni negación. */
export function isActiveBudgetDiscardRequest(text:string):boolean {
  if(!isBudgetDiscardRequest(text) || (/[¿?]/.test(text) && !/^\s*¿?\s*(?:puedes|podr[ií]as)\b/i.test(text)))return false;
  const t=text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/[^a-z0-9]+/g," ").trim().replace(/\bpor favor\b/g," ").replace(/ +/g," ").trim()
    .replace(/^(?:(?:niza|ya|ok|dale|bueno|puedes|podrias|quiero que|necesito que) )+/,"");
  return /^(?:(?:descart(?:a|ar|alo|ala|arlo|arla|es|eslo)|elimin(?:a|ar|alo|ala|arlo|arla|es)|borr(?:a|ar|alo|ala|arlo|arla|es))(?: (?:el|este|ese|la|esta|esa) (?:borrador|presupuesto|cotizacion)| (?:este|ese|esta|esa))?|(?:pulsa|presiona|toca|haz clic en|haz click en|hacer clic en) (?:(?:el )?boton )?descartar)(?: ahora| ya)?$/.test(t);
}

/** Lee los identificadores que renderiza la lista de la ficha activa. No infiere por título. */
export function visibleListedBudgetDrafts(root:Pick<Document,"querySelectorAll">,patientId:number|undefined):ListedBudgetDraft[] {
  if(!Number.isSafeInteger(patientId)||!patientId||patientId<1)return [];
  const lists=Array.from(root.querySelectorAll<HTMLElement>("[data-niza-budget-draft-list]"))
    .filter(el=>el.dataset.nizaBudgetDraftList===String(patientId)&&!el.closest('[hidden],[inert],[aria-hidden="true"]')&&!!el.getClientRects().length);
  if(lists.length!==1)return [];
  const rows=Array.from(lists[0].querySelectorAll<HTMLElement>("[data-niza-budget-draft-id]"));
  const result=rows.map(el=>({draftId:el.dataset.nizaBudgetDraftId??"",patientId,label:el.dataset.nizaBudgetDraftLabel??"Borrador"}));
  if(result.some(d=>!d.draftId)||new Set(result.map(d=>d.draftId)).size!==result.length)return [];
  return result;
}

/** Una orden referencial opera sobre la lista visible; si hay varios se pide elegir. */
export function listedBudgetOrder(text:string,drafts:ListedBudgetDraft[]):ListedBudgetOrder|null {
  if(!drafts.length)return null;
  const action=(isActiveBudgetSaveRequest(text)||isBudgetUndefinedValueAuthorization(text)||isBudgetEditorSaveOrder(text))?"save":isActiveBudgetDiscardRequest(text)?"discard":null;
  return action?{action,drafts}:null;
}

export function sameListedBudgetDrafts(a:ListedBudgetDraft[],b:ListedBudgetDraft[]):boolean {
  return a.length===b.length&&a.every(x=>b.some(y=>x.draftId===y.draftId&&x.patientId===y.patientId));
}

/** No confundir un botón homónimo de otra sección con el de esta lista. */
export function isListedBudgetControl(args:Record<string,unknown>,resolve:(ref:string)=>HTMLElement|null):boolean {
  if(typeof args.ref==="string"&&args.ref.trim()){
    const el=resolve(args.ref);
    if(!el||!el.matches('button,[role="button"],input[type="button"],input[type="submit"]')||!el.closest("[data-niza-budget-draft-id]"))return false;
    return /^(?:abrir|descartar|guardar)$/i.test((el.getAttribute("aria-label")||el.textContent||(el as HTMLInputElement).value||"").trim());
  }
  return typeof args.label==="string"&&/^(?:abrir|descartar|guardar|guardar (?:el )?presupuesto)$/i.test(args.label.trim());
}
