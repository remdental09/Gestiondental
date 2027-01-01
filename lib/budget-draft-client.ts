/** Cliente del motor de borradores (/api/presupuesto/borradores). Lo usan voz, chat escrito y el editor manual. */
import type { BudgetItem } from "./budget-plans.ts";

export type DraftResponse = Record<string, unknown> & { ok?: boolean; draftId?: string; patientId?: number; revision?: string; title?: string; items?: Array<BudgetItem & { index?: number }> };

/** Niza por voz y por texto llaman a lo mismo: el nombre de la herramienta se traduce a una operación del motor. */
export const DRAFT_TOOL_OPS: Record<string, string> = {
  make_budget: "compose",
  open_budget_draft: "create", resume_budget_draft: "get", get_budget_draft: "get", list_budget_drafts: "list",
  edit_budget_draft: "edit", apply_budget_protocol: "protocol", validate_budget_draft: "validate",
  save_budget_draft: "save", discard_budget_draft: "discard", get_budget_operation_status: "status",
};

export async function draftRequest(op: string, body: Record<string, unknown>, request: typeof fetch = fetch, timeoutMs = 20000): Promise<DraftResponse> {
  try {
    const response = await request("/api/presupuesto/borradores", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, op }), signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await response.json().catch(() => null) as DraftResponse | null;
    if (data && typeof data === "object") {
      if (!response.ok) return { ...data, ok: false, httpStatus: response.status, message: typeof data.message === "string" ? data.message : typeof data.error === "string" ? data.error : "Error de SpeakDent (" + response.status + ")." };
      return data;
    }
    return { ok: false, uncertain: op === "save" || op === "compose" && body.save === true, message: "SpeakDent no respondió como se esperaba (" + response.status + ")." };
  } catch {
    // Sin conexión: el borrador sigue en el servidor. Un guardado queda por verificar, nunca se da por perdido ni por hecho.
    return { ok: false, offline: true, uncertain: op === "save" || op === "compose" && body.save === true, reason: "offline",
      message: op === "save" ? "Se perdió la conexión al guardar. El borrador se conserva; al volver la conexión pide guardar de nuevo y compruebo si el folio ya existe." : "Sin conexión con SpeakDent. El borrador se conserva en el servidor; repite cuando vuelva la conexión." };
  }
}

/** Filas del borrador sin el índice que se agrega para Niza. */
export const draftItems = (items: DraftResponse["items"]): BudgetItem[] => (items ?? []).map(({ index: _index, ...item }) => item as BudgetItem);
