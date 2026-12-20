import { isActiveBudgetSaveRequest, isBudgetEditorSaveOrder, isBudgetUndefinedValueAuthorization } from "./niza-budget-presentation.ts";

/** Solo las órdenes referenciales del editor abierto se vinculan a su clave. */
export function budgetEditorSaveKey(key:string|null,clickedSave:boolean,text:string):string|null {
  return key&&(clickedSave||isActiveBudgetSaveRequest(text)||isBudgetUndefinedValueAuthorization(text)||isBudgetEditorSaveOrder(text))?key:null;
}

/** Reconoce únicamente el botón Guardar del editor de presupuesto activo. */
export function isBudgetEditorSaveControl(
  name: string, args: Record<string, unknown>, dialog: Element | null | undefined,
  resolve: (ref: string) => HTMLElement | null,
): boolean {
  if (!["click", "press_button"].includes(name) || args.hover || args.double || !dialog?.hasAttribute("data-niza-budget-editor")) return false;
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const isSave = (s: string) => /^(?:guardar|guardar (?:el )?(?:presupuesto|plan))$/.test(normalize(s));
  if (typeof args.ref === "string" && args.ref.trim()) {
    const el = resolve(args.ref);
    if (!el || !dialog.contains(el) || !el.matches('button, [role="button"], input[type="submit"], input[type="button"]')) return false;
    return isSave(el.getAttribute("aria-label") || el.textContent || (el as HTMLInputElement).value || "");
  }
  return typeof args.label === "string" && isSave(args.label);
}
