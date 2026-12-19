/**
 * Operaciones del motor de borradores expuestas a la app (voz, chat escrito y editor manual usan exactamente esto).
 * La ruta /api/presupuesto/borradores solo agrega la sesión, los permisos y el acceso a D1.
 */
import { createDraft, discardDraft, draftChoice, draftSummary, editDraft, getDraft, linkManualSave, listDrafts, operationStatus, rememberContext, resolveDraft, saveDraft, validateDraft,
  type BudgetDraft, type DraftDb, type DraftOwner, type Result, type SaveDeps, type SavedBudget } from "./budget-draft-engine.ts";
import type { VoiceTariff } from "./live-budget.ts";
import type { ToothNumbering } from "./tooth-numbering.ts";
import { BILLING_UNITS } from "./budget-pricing.ts";

export type DraftServiceContext = SaveDeps & {
  db: DraftDb;
  owner: DraftOwner;
  /** Ficha del espacio actual (null = no existe o es de otra clínica). */
  patient(patientId: number): Promise<{ id: number; name: string } | null>;
  /** Presupuesto guardado para editar, leído desde D1 con su versión exacta. */
  budgetSource(patientId: number, budgetId: number): Promise<(SavedBudget & { version: string; editable: boolean }) | null>;
  hasPayments(patientId: number, budgetId: number): Promise<boolean>;
};
export const DRAFT_OPS = new Set(["list", "get", "create", "edit", "protocol", "validate", "save", "discard", "link", "status", "remember"]);

const id = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined;
function tariffOf(v: unknown): VoiceTariff | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const t = v as Record<string, unknown>;
  if (typeof t.key !== "string" || typeof t.label !== "string" || !(t.price === null || typeof t.price === "number") || !BILLING_UNITS.includes(t.unit as never)) return undefined;
  return { key: t.key.slice(0, 40), label: t.label.slice(0, 180), price: t.price as number | null, unit: t.unit as VoiceTariff["unit"], favorite: t.favorite === true };
}
const numbering = (v: unknown): ToothNumbering | null => v === "chile" || v === "fdi" ? v as ToothNumbering : null;

async function withPatient(ctx: DraftServiceContext, draft: BudgetDraft) { return (await ctx.patient(draft.patientId))?.name; }

/** Resuelve el borrador y comprueba que su ficha sigue siendo de esta clínica. */
async function target(ctx: DraftServiceContext, body: Record<string, unknown>, anyPatient = false): Promise<{ draft: BudgetDraft; name: string } | { error: Result }> {
  const found = await resolveDraft(ctx.db, ctx.owner, { draftId: body.draftId, patientId: body.patientId }, async d => !!(await ctx.patient(d.patientId)));
  if ("error" in found) {
    if (Array.isArray(found.error.drafts)) {
      const named = await Promise.all((found.error.drafts as Array<Record<string, unknown>>).map(async d => ({ ...d, patientName: (await ctx.patient(Number(d.patientId)))?.name })));
      return { error: { ...found.error, drafts: named } };
    }
    return found;
  }
  const patient = await ctx.patient(found.draft.patientId);
  // Descartar sigue permitido aunque la ficha ya no esté: es la única salida para ese borrador.
  if (!patient && anyPatient) return { draft: found.draft, name: "" };
  if (!patient) return { error: { ok: false, reason: "patient_unavailable", message: "La ficha de ese borrador ya no está disponible en esta clínica." } };
  return { draft: found.draft, name: patient.name };
}

export async function runDraftOperation(op: string, body: Record<string, unknown>, ctx: DraftServiceContext): Promise<Result> {
  const patientId = id(body.patientId);
  if (body.patientId !== undefined && body.patientId !== null && patientId === undefined) return { ok: false, message: "Ficha inválida." };
  if (patientId !== undefined && !(await ctx.patient(patientId))) return { ok: false, reason: "patient_unavailable", message: "Esa ficha no existe en esta clínica o no tienes acceso." };
  if (op === "list") {
    const drafts = await listDrafts(ctx.db, ctx.owner, { patientId, open: body.includeClosed !== true });
    return { ok: true, count: drafts.length, drafts: await Promise.all(drafts.map(async d => draftChoice(d, await withPatient(ctx, d)))) };
  }
  if (op === "status") return operationStatus(ctx.db, ctx.owner, patientId);
  if (op === "remember") {
    const pick = (k: string) => typeof body[k] === "string" ? String(body[k]).slice(0, 60) : undefined;
    await rememberContext(ctx.db, ctx.owner, { ...(patientId ? { patientId } : {}), ...(id(body.budgetId) ? { viewedBudgetId: id(body.budgetId) } : {}),
      ...(pick("operation") ? { operation: pick("operation") } : {}), ...(pick("result") ? { result: pick("result") } : {}), ...(pick("pdf") ? { pdf: pick("pdf") } : {}), ...(pick("delivery") ? { delivery: pick("delivery") } : {}) });
    return { ok: true };
  }
  if (op === "create") {
    if (!patientId) return { ok: false, message: "Identifica al paciente antes de preparar el presupuesto." };
    const budgetId = id(body.budgetId);
    let source: Awaited<ReturnType<DraftServiceContext["budgetSource"]>> = null;
    if (body.budgetId !== undefined) {
      source = budgetId ? await ctx.budgetSource(patientId, budgetId) : null;
      if (!source) return { ok: false, reason: "budget_not_found", message: "Ese presupuesto no existe en esta ficha." };
      if (!source.editable) return { ok: false, reason: "permission", message: "Solo quien armó ese presupuesto, o el titular o administrador, puede modificarlo." };
    }
    const result = await createDraft(ctx.db, ctx.owner, { patientId, title: typeof body.title === "string" ? body.title : undefined,
      channel: typeof body.channel === "string" ? body.channel : undefined, forceNew: body.newDraft === true,
      source: source ? { budgetId: source.id, version: source.version, title: source.title, items: source.items, parentBudgetId: source.parentBudgetId } : null });
    if (Array.isArray(result.drafts)) result.drafts = await Promise.all((result.drafts as Array<Record<string, unknown>>).map(async d => ({ ...d, patientName: (await ctx.patient(Number(d.patientId)))?.name })));
    return result;
  }
  const found = await target(ctx, body, op === "discard");
  if ("error" in found) return found.error;
  const { draft, name } = found;
  if (op === "get") {
    await rememberContext(ctx.db, ctx.owner, { patientId: draft.patientId, draftId: draft.id, operation: "get_budget_draft", result: "ok" });
    return { ok: true, prepared: true, saved: draft.status === "saved", ...draftSummary(draft, name), message: "Borrador conservado en SpeakDent (" + draft.status + "). " + (draft.status === "saved" ? "Ya está guardado como presupuesto " + draft.savedBudgetId + "." : "Todavía no es un presupuesto guardado.") };
  }
  if (op === "validate") return validateDraft(draft, body.allowUndefinedValues === true);
  if (op === "edit" || op === "protocol") {
    const hasPayments = draft.sourceBudgetId ? await ctx.hasPayments(draft.patientId, draft.sourceBudgetId) : false;
    return editDraft(ctx.db, ctx.owner, draft, op === "protocol" ? { ...body, operation: "protocol" } : body,
      { tariff: tariffOf(body.tariff), numbering: numbering(body.numbering), hasPayments, protocolRows: body.protocolRows });
  }
  if (op === "save") {
    // Editar un folio: si cambió en otra parte desde que se preparó el borrador, no se pisa (se informa sin tocar el borrador).
    if (draft.sourceBudgetId !== null && draft.status !== "saved" && draft.status !== "uncertain" && draft.status !== "saving") {
      const source = await ctx.budgetSource(draft.patientId, draft.sourceBudgetId);
      if (!source) return { ok: false, saved: false, reason: "budget_not_found", draftId: draft.id, message: "El presupuesto " + draft.sourceBudgetId + " ya no está en la ficha. El borrador se conserva; puedes descartarlo." };
      if (source.version !== draft.sourceVersion) return { ok: false, saved: false, reason: "source_changed", draftId: draft.id, budgetId: draft.sourceBudgetId,
        message: "El presupuesto " + draft.sourceBudgetId + " cambió en otra parte después de preparar este borrador. No lo guardé para no pisar esos cambios. Ofrece descartar el borrador y volver a abrir el folio con su versión vigente." };
    }
    const result = await saveDraft(ctx.db, ctx.owner, draft, { revision: body.revision, allowUndefinedValues: body.allowUndefinedValues === true }, ctx);
    return { ...result, patientName: name };
  }
  if (op === "discard") return discardDraft(ctx.db, ctx.owner, draft);
  if (op === "link") {
    const budgetId = id(body.budgetId);
    return budgetId ? linkManualSave(ctx.db, ctx.owner, draft, budgetId, ctx) : { ok: false, message: "Folio inválido." };
  }
  return { ok: false, message: "Operación de borrador no disponible." };
}

export { getDraft };
