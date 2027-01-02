/**
 * Operaciones del motor de borradores expuestas a la app (voz, chat escrito y editor manual usan exactamente esto).
 * La ruta /api/presupuesto/borradores solo agrega la sesión, los permisos y el acceso a D1.
 */
import { createDraft, discardDraft, draftChoice, isEmptyDraft, draftSummary, editDraft, getDraft, linkManualSave, listDrafts, operationStatus, readContext, reconcileDrafts, rememberContext, resolveDraft, saveDraft, validateDraft,
  type BudgetDraft, type RealityCheck, type DraftDb, type DraftOwner, type Result, type SaveDeps, type SavedBudget } from "./budget-draft-engine.ts";
import type { VoiceTariff } from "./live-budget.ts";
import type { ToothNumbering } from "./tooth-numbering.ts";
import { assignedTariff, tariffClarification, applyOneStep, oneStepSpeech, whereText, type CatalogTariff } from "./budget-one-step.ts";
import { budgetTotals } from "./budget-plans.ts";
import { BILLING_UNITS } from "./budget-pricing.ts";

export type DraftServiceContext = SaveDeps & {
  db: DraftDb;
  owner: DraftOwner;
  /** Ficha del espacio actual (null = no existe o es de otra clínica). */
  patient(patientId: number): Promise<{ id: number; name: string } | null>;
  /** Presupuesto guardado para editar, leído desde D1 con su versión exacta. */
  budgetSource(patientId: number, budgetId: number): Promise<(SavedBudget & { version: string; editable: boolean }) | null>;
  /** Arancel personal completo; lo usa el presupuesto en un paso. */
  requireTariff?: boolean;
  tariffs?(): Promise<CatalogTariff[]>;
  hasPayments(patientId: number, budgetId: number): Promise<boolean>;
};
export const DRAFT_OPS = new Set(["list", "get", "create", "compose", "edit", "protocol", "validate", "save", "discard", "link", "status", "remember"]);

const id = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined;
function tariffOf(v: unknown): VoiceTariff | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const t = v as Record<string, unknown>;
  if (typeof t.key !== "string" || typeof t.label !== "string" || !(t.price === null || typeof t.price === "number") || !BILLING_UNITS.includes(t.unit as never)) return undefined;
  return { key: t.key.slice(0, 40), label: t.label.slice(0, 180), price: t.price as number | null, unit: t.unit as VoiceTariff["unit"], favorite: t.favorite === true };
}
const numbering = (v: unknown): ToothNumbering | null => v === "chile" || v === "fdi" ? v as ToothNumbering : null;

async function withPatient(ctx: DraftServiceContext, draft: BudgetDraft) { return (await ctx.patient(draft.patientId))?.name; }

/** Contraste con D1 (fichas y folios reales), con caché por solicitud para no releer lo mismo. */
function realityOf(ctx: DraftServiceContext): RealityCheck {
  const patients = new Map<number, Promise<boolean>>(), budgets = new Map<number, Promise<{ patientId: number } | null>>();
  return {
    patient: id => { if (!patients.has(id)) patients.set(id, ctx.patient(id).then(Boolean, () => true)); return patients.get(id)!; },
    budget: async (id, patientId) => {
      // Ante un error de lectura no se declara inexistente: solo una respuesta vacía de D1 lo hace.
      if (!budgets.has(id)) budgets.set(id, ctx.readBudget(id).then(b => b ? { patientId: b.patientId } : null, () => ({ patientId: patientId ?? -1 })));
      const found = await budgets.get(id)!;
      return !!found && (patientId === undefined || found.patientId === patientId);
    },
  };
}
const orphanMessage = (draft: BudgetDraft) => draft.sourceBudgetId !== null || draft.parentBudgetId !== null
  ? "Ese borrador era del presupuesto " + (draft.sourceBudgetId ?? draft.parentBudgetId) + ", que ya no existe en la ficha (eliminado o en papelera). No está activo: no lo muestres ni lo menciones como presupuesto. Si el profesional quiere, se puede descartar."
  : "La ficha de ese borrador ya no está disponible en esta clínica.";

/** Resuelve el borrador y comprueba que su ficha y su presupuesto de origen siguen existiendo. */
async function target(ctx: DraftServiceContext, body: Record<string, unknown>, anyPatient = false): Promise<{ draft: BudgetDraft; name: string } | { error: Result }> {
  const reality = realityOf(ctx);
  // Sin draftId, los huérfanos no compiten: ni se eligen ni se ofrecen como opción.
  const found = await resolveDraft(ctx.db, ctx.owner, { draftId: body.draftId, patientId: body.patientId }, async d => (await reconcileDrafts([d], reality)).live.length === 1);
  if ("error" in found) {
    if (Array.isArray(found.error.drafts)) {
      const named = await Promise.all((found.error.drafts as Array<Record<string, unknown>>).map(async d => ({ ...d, patientName: (await ctx.patient(Number(d.patientId)))?.name })));
      return { error: { ...found.error, drafts: named } };
    }
    return found;
  }
  const patient = await ctx.patient(found.draft.patientId);
  // Descartar sigue permitido aunque la ficha o el folio ya no estén: es la única salida para ese borrador.
  if (!patient && anyPatient) return { draft: found.draft, name: "" };
  if (!patient) return { error: { ok: false, reason: "patient_unavailable", message: "La ficha de ese borrador ya no está disponible en esta clínica." } };
  const open = found.draft.status !== "saved" && found.draft.status !== "discarded";
  if (open && !anyPatient && (await reconcileDrafts([found.draft], reality)).orphaned.length)
    return { error: { ok: false, reason: "budget_gone", orphaned: true, draftId: found.draft.id, patientId: found.draft.patientId, status: found.draft.status, budgetId: found.draft.sourceBudgetId ?? found.draft.parentBudgetId, message: orphanMessage(found.draft) } };
  return { draft: found.draft, name: patient.name };
}

export async function runDraftOperation(op: string, body: Record<string, unknown>, ctx: DraftServiceContext): Promise<Result> {
  const patientId = id(body.patientId);
  if (body.patientId !== undefined && body.patientId !== null && patientId === undefined) return { ok: false, message: "Ficha inválida." };
  if (patientId !== undefined && !(await ctx.patient(patientId))) return { ok: false, reason: "patient_unavailable", message: "Esa ficha no existe en esta clínica o no tienes acceso." };
  if (op === "list") {
    const listed = await listDrafts(ctx.db, ctx.owner, { patientId, open: body.includeClosed !== true });
    // Abiertos: solo los que todavía tienen ficha y folio de origen. Los huérfanos se cuentan, no se ofrecen.
    const { live, orphaned } = await reconcileDrafts(listed.filter(d => d.status !== "saved" && d.status !== "discarded"), realityOf(ctx));
    const drafts = listed.filter(d => live.includes(d) || d.status === "saved" || d.status === "discarded");
    return { ok: true, count: drafts.length, drafts: await Promise.all(drafts.map(async d => draftChoice(d, await withPatient(ctx, d)))),
      ...(orphaned.length ? { orphanedDrafts: orphaned.length, message: orphaned.length + " borrador(es) viejo(s) quedaron sin su presupuesto o ficha: no están activos y no se ofrecen." } : {}) };
  }
  if (op === "status") return operationStatus(ctx.db, ctx.owner, patientId, realityOf(ctx));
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
  if (op === "compose") return composeOperation(ctx, body, patientId);
  if (op === "discard") return discardOperation(ctx, body, patientId);
  const found = await target(ctx, body);
  if ("error" in found) return found.error;
  const { draft, name } = found;
  if (op === "get") {
    await rememberContext(ctx.db, ctx.owner, { patientId: draft.patientId, draftId: draft.id, operation: "get_budget_draft", result: "ok" });
    return { ok: true, prepared: true, saved: draft.status === "saved", ...draftSummary(draft, name), message: "Borrador conservado en SpeakDent (" + draft.status + "). " + (draft.status === "saved" ? "Ya está guardado como presupuesto " + draft.savedBudgetId + "." : "Todavía no es un presupuesto guardado.") };
  }
  if (op === "validate") return validateDraft(draft, body.allowUndefinedValues === true);
  if (op === "edit" || op === "protocol") {
    if(body.operation==="batch"&&(op!=="edit"||body.draftId!==draft.id||body.patientId!==draft.patientId||
      body.save||body.confirmationId||body.priceReview))
      return {ok:false,changed:false,saved:false,message:"Indica la ficha y el borrador exactos para editar el conjunto."};
    const hasPayments = draft.sourceBudgetId ? await ctx.hasPayments(draft.patientId, draft.sourceBudgetId) : false;
    let tariff=ctx.requireTariff?undefined:tariffOf(body.tariff);
    const reject=()=>({ok:false,changed:false,saved:false,needsClarification:true,message:tariffClarification});
    if(ctx.requireTariff){
      if(body.channel==="niza"&&["rows","replace","protocol"].includes(String(body.operation))&&op!=="protocol")return reject();
      const row=body.row as Record<string,unknown>|undefined;
      if(op==="protocol"&&Array.isArray(body.protocolRows)){
        const all=await ctx.tariffs!();
        for(const entry of body.protocolRows){
          if(!entry||typeof entry.label!=="string")return reject();
          const t=assignedTariff(entry.label,all,entry.code?"catalog:"+entry.code:entry.customTariffId?"custom:"+entry.customTariffId:undefined);
          if(!t||entry.label!==t.label||entry.unitPrice!==(t.price??0))return reject();
        }
      }else if(body.operation==="add"||body.operation==="update"&&row&&typeof row==="object"&&("label" in row||"tariffKey" in row)){
        if(!row||typeof row!=="object")return reject();
        tariff=assignedTariff(typeof row.label==="string"?row.label:"",await ctx.tariffs!(),row.tariffKey);
        if(!tariff)return reject();
        body={...body,row:{...row,tariffKey:tariff.key,billingUnit:tariff.unit}};
      }
    }
    return editDraft(ctx.db, ctx.owner, draft, op === "protocol" ? { ...body, operation: "protocol" } : body,
      { tariff, catalogs:body.operation==="batch"&&Array.isArray(body.changes)&&body.changes.some(c=>c?.row?.label!==undefined||c?.row?.tariffKey!==undefined)
          ?await ctx.tariffs?.():undefined, numbering: numbering(body.numbering), hasPayments, protocolRows: body.protocolRows });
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
  if (op === "link") {
    const budgetId = id(body.budgetId);
    return budgetId ? linkManualSave(ctx.db, ctx.owner, draft, budgetId, ctx) : { ok: false, message: "Folio inválido." };
  }
  return { ok: false, message: "Operación de borrador no disponible." };
}

const COMPOSE_RETRY_MS = 120_000;
/**
 * Presupuesto en un paso (make_budget): elige el borrador, resuelve todas las prestaciones, las escribe juntas y, si se pidió, guarda.
 * Repetir la misma llamada nunca duplica: ni filas, ni borradores, ni folios.
 */
async function composeOperation(ctx: DraftServiceContext, body: Record<string, unknown>, patientId: number | undefined): Promise<Result> {
  if (!patientId) return { ok: false, message: "Identifica al paciente antes de preparar el presupuesto." };
  const incoming = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
  const byIndex = incoming.some(row => row && typeof row === "object" && (row as Record<string, unknown>).index !== undefined);
  const tariffs = incoming.length ? await ctx.tariffs?.() ?? [] : [];
  const apply = (items: BudgetDraft["items"]) => applyOneStep(items, incoming, { tariffs, requireTariff:ctx.requireTariff, numbering: numbering(body.numbering), discountPercent: body.discountPercent });
  if(ctx.requireTariff&&incoming.length){
    const preview=apply([]);
    if(preview.problems.some(p=>p.reason.startsWith(tariffClarification))){
      return {ok:false,changed:false,saved:false,needsClarification:true,notAdded:preview.problems,question:preview.problems.map(p=>p.treatment+" — "+p.reason).join(" "),message:"No se cambió el borrador. Consulta el arancel y conserva el resto de la orden para aplicarlo junto con la aclaración."};
    }
  }
  const create = (extra: Record<string, unknown>) => runDraftOperation("create", { patientId, title: body.title, channel: body.channel, ...extra }, ctx);
  const byDraft = (draftId: unknown) => target(ctx, { draftId, patientId });
  const isNew = body.target !== "en_curso" && !byIndex && body.draftId === undefined && body.budgetId === undefined;

  let found: Awaited<ReturnType<typeof target>>;
  if (body.draftId !== undefined) found = await byDraft(body.draftId);
  else if (body.budgetId !== undefined) {
    const opened = await create({ budgetId: body.budgetId });
    if (opened.ok !== true) return opened;
    found = await byDraft(opened.draftId);
  } else if (isNew) {
    // La misma orden repetida (reintento, eco, corte): se reconoce por su contenido reciente y se continúa, no se crea otro.
    const recent = (await listDrafts(ctx.db, ctx.owner, { patientId, open: false, limit: 10 }))
      .filter(d => d.sourceBudgetId === null && d.status !== "discarded" && Date.now() - Date.parse(d.updatedAt) < COMPOSE_RETRY_MS);
    const fresh = apply([]);
    const total = budgetTotals(fresh.items).total;
    // Uno ya guardado solo cuenta como repetición si la orden también pedía guardar y suma exactamente lo mismo.
    const again = fresh.items.length ? recent.find(d => {
      if (d.status === "saved" && (body.save !== true || d.totals.total !== total)) return false;
      const r = apply(d.items);
      return !r.added && !r.updated && d.items.length === fresh.items.length;
    }) : undefined;
    if (again) found = await byDraft(again.id);
    else {
      const opened = await create({ newDraft: true });
      if (opened.ok !== true) return opened;
      found = await byDraft(opened.draftId);
    }
  } else {
    found = await target(ctx, { patientId });
    if ("error" in found && found.error.noDraft === true && !byIndex) {
      // «Agrégale una corona» justo después de guardar: se refiere al presupuesto recién guardado de esta ficha.
      const last = await readContext(ctx.db, ctx.owner);
      const recent = last.patientId === patientId && last.savedBudgetId && Date.now() - Date.parse(last.at ?? "") < 30 * 60_000 ? await create({ budgetId: last.savedBudgetId }) : null;
      const opened = recent?.ok === true ? recent : await create({ newDraft: true });
      if (opened.ok !== true) return opened;
      found = await byDraft(opened.draftId);
    }
  }
  if ("error" in found) return found.error;
  let draft = found.draft;
  const name = found.name;
  if ((byIndex || body.priceReview===true) && String(body.revision ?? "") !== draft.revision)
    return { ok: false, changed: false, conflict: true, reason: "stale_revision", revisionIssue: body.revision == null || body.revision === "" ? "missing" : "different", ...composeView(draft, name), message: "El borrador cambió. No se modificó nada: ubica la fila en rows y repite con esta revision." };

  // Al seguir dictando, conservar los pendientes sin volver a interrumpir por ellos.
  // El guardado siempre revisa la lista completa, incluso tras una edición concurrente.
  const previousMissing = new Set(body.save === true ? [] : draft.items.filter(i=>i.label.trim()&&!i.amount).map(i=>i.label));
  let step = apply(draft.items);
  // La misma orden recién guardada: se responde con ese folio, verificado, sin crear otro.
  if (draft.status === "saved" && !step.problems.length && !step.added && !step.updated) return { ...composeView(draft, name), ...(await runDraftOperation("save", { draftId: draft.id, patientId }, ctx)), question: undefined };
  const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 180) : undefined;
  const pending = () => step.added > 0 || step.updated > 0 || title !== undefined && title !== draft.title;
  // Sin index, un cruce con otra edición se resuelve solo: se relee y se aplica sobre lo vigente.
  for (let attempt = 0; pending(); attempt++) {
    const written:Result = await editDraft(ctx.db, ctx.owner, draft, { revision: draft.revision, operation: step.added || step.updated ? "rows" : "title", items: step.items, title }, {}).catch(async error=>{
      // Si se cortó el acuse de una edición, comprobar la revisión sin repetir la escritura.
      if(body.save===true||!byIndex||step.added||!step.updated||step.problems.length)throw error;
      const receipt=await getDraft(ctx.db,ctx.owner,draft.id);
      if(!receipt||Number(receipt.revision)!==Number(draft.revision)+1||receipt.title!==(title??draft.title)||
         JSON.stringify(receipt.items)!==JSON.stringify(step.items))throw error;
      return {ok:true,revision:receipt.revision};
    });
    if (written.ok !== true && (written.conflict !== true || byIndex || body.priceReview===true || attempt >= 2)) return { ...written, patientId, patientName: name, saved: false };
    const now = await getDraft(ctx.db, ctx.owner, draft.id);
    if (!now) return { ok: false, message: "No se pudo releer el borrador." };
    if (written.ok === true && (now.revision !== written.revision || Number(now.revision)!==Number(draft.revision)+1 || now.patientId !== patientId ||
        now.items.length !== step.items.length || step.items.some((row,i) => {
          const actual = now.items[i];
          return actual.label !== row.label || actual.amount !== row.amount ||
            (actual.unitPrice ?? actual.amount) !== (row.unitPrice ?? row.amount) ||
            (actual.quantity ?? 1) !== (row.quantity ?? 1);
        }))) return {ok:false, saved:false, uncertain:true, verificationFailed:true, reason:"draft_readback",
          message:"La revisión leída no coincide con la edición. Revisa el borrador antes de continuar. No repitas la orden."};
    draft = now;
    if (written.ok === true) break;
    step = apply(draft.items);
  }

  const view = composeView(draft, name, step, previousMissing);
  const done = { ok: true, prepared: true, saved: false, shown: false, targetsByInput:step.targetsByInput,
    priceVerified: !step.problems.length && incoming.some((r,i)=>r?.price!=null && step.targetsByInput[i]?.length && step.targetsByInput[i].every(index=>draft.items[index]?.amount>0)),
    added: step.added, updated: step.updated, ...view };
  if (!step.problems.length && body.save === true) {
    const saved = await runDraftOperation("save", { draftId: draft.id, patientId, revision: draft.revision, allowUndefinedValues: body.allowUndefinedValues }, ctx);
    if (saved.saved === true) return { ...view, ...saved, question: undefined };
    return { ...done, ...saved, ok: saved.needsPriceDecision === true, question: saved.needsPriceDecision === true ? view.question : undefined };
  }
  return { ...done, message: view.question ? "Anotado en el borrador. Haz solo esa pregunta y vuelve a llamar make_budget con target=en_curso."
    : "Borrador listo, sin guardar. Di summary y espera «guárdalo» (save_budget_draft)." };
}
/** Lo justo para hablar: filas cortas, total, resumen y la única pregunta. `items` es para el editor abierto; Niza no lo recibe. */
function composeView(draft: BudgetDraft, name: string, step?: Pick<ReturnType<typeof applyOneStep>, "problems" | "options">, previousMissing?: ReadonlySet<string>): Result {
  const full = draftSummary(draft, name), totals = full.totals as { total: number };
  const speech = oneStepSpeech(draft.items, totals.total, step?.problems ?? [], step?.options ?? {}, previousMissing);
  return { draftId: draft.id, patientId: draft.patientId, patientName: name, budgetId: draft.sourceBudgetId, title: draft.title, revision: draft.revision, status: draft.status, items: full.items, totals,
    rows: draft.items.flatMap((item, index) => item.label.trim() ? [{ index, treatment: item.label, ...(whereText(item) ? { where: (item.zone ? "" : "FDI ") + whereText(item) } : {}), amount: item.amount || null }] : []),
    summary: speech.summary, ...(speech.question ? { question: speech.question } : {}), ...(step?.problems.length ? { notAdded: step.problems } : {}) };
}

const money = (n: number) => "$" + Math.round(n).toLocaleString("es-CL");
/** Cómo se nombra un borrador con contenido en la única pregunta de confirmación. */
function describeDraft(draft: BudgetDraft): string {
  const choice = draftChoice(draft);
  const what = choice.firstItems.length ? "«" + choice.firstItems.join("», «") + "»" + (choice.items > choice.firstItems.length ? " y " + (choice.items - choice.firstItems.length) + " más" : "") : "«" + draft.title + "»";
  return what + (choice.total ? " por " + money(choice.total) : "") + (draft.sourceBudgetId ? " (cambios sin guardar del presupuesto " + draft.sourceBudgetId + ")" : "");
}

/**
 * Descartar uno o varios borradores sin guardar (20-dic-2026, Luis: «Elimina los otros 3» + «Sí» no descartaba nada).
 * - Todos los draftId deben existir, ser del profesional y de la misma ficha (patientId): si uno no calza, no se toca ninguno.
 * - Los vacíos se descartan con la orden. Con contentNeedsConfirmation (Niza), los que tienen prestaciones no se tocan:
 *   vuelven en pendingConfirmation con una pregunta que los nombra; con confirmed=true (el «sí» vinculado) se descartan.
 * - Sin esas marcas (botón «Descartar» en pantalla) se descarta lo pedido, como siempre.
 */
async function discardOperation(ctx: DraftServiceContext, body: Record<string, unknown>, patientId: number | undefined): Promise<Result> {
  const many = Array.isArray(body.draftIds);
  const ids = many ? [...new Set((body.draftIds as unknown[]).filter((v): v is string => typeof v === "string"))] : [];
  if (many && (!ids.length || ids.length > 10 || ids.length !== (body.draftIds as unknown[]).length)) return { ok: false, discarded: false, reason: "invalid_drafts", message: "Indica entre 1 y 10 draftId exactos, sin repetir. No se descartó nada." };
  if (many && patientId === undefined) return { ok: false, discarded: false, reason: "patient_required", message: "Para descartar varios borradores indica la ficha (patientId). No se descartó nada." };
  const drafts: BudgetDraft[] = [];
  let name = "";
  for (const draftId of many ? ids : [body.draftId]) {
    const found = await target(ctx, { draftId, patientId }, true);
    if ("error" in found) return { ...found.error, discarded: false, ...(many ? { draftId, message: String(found.error.message ?? "") + " No se descartó ninguno de los indicados." } : {}) };
    drafts.push(found.draft); name = name || found.name;
  }
  // Comprobar el grupo completo antes de descartar el primero. La escritura de cada
  // borrador también compara su revisión en D1 por si cambia después de esta lectura.
  if (body.contentNeedsConfirmation === true && body.confirmed === true &&
      body.expectedDiscardVersions !== JSON.stringify(drafts.map(d => [d.id, d.revision]))) {
    return { ok: false, discarded: false, conflict: true, reason: "draft_changed",
      message: "No se pudo confirmar la versión de los borradores. Vuelve a leerlos antes de pedir otro descarte." };
  }
  const needsYes = body.contentNeedsConfirmation === true && body.confirmed !== true;
  const open = drafts.filter(d => d.status !== "saved" && d.status !== "discarded");
  const pending = needsYes ? open.filter(d => !isEmptyDraft(d)) : [];
  const done: Result[] = [], failed: Result[] = [];
  for (const draft of drafts) {
    if (pending.includes(draft)) continue;
    const result = await discardDraft(ctx.db, ctx.owner, draft);
    (result.ok === true ? done : failed).push({ ...result, draftId: draft.id, empty: isEmptyDraft(draft) });
  }
  if (!many && !pending.length) return { ...(done[0] ?? failed[0]), patientId: drafts[0].patientId };
  // Repetir la llamada tras el «sí» no vuelve a contar los que ya se descartaron con la orden.
  const fresh = done.filter(r => r.discarded === true && r.alreadyClosed !== true);
  const discardedIds = fresh.map(r => r.draftId as string);
  const emptyCount = fresh.filter(r => r.empty === true).length;
  const who = name ? " de " + name : "";
  const question = pending.length ? (pending.length === 1 ? "¿Confirmas descartar el borrador " + describeDraft(pending[0]) + who + "?"
    : "¿Confirmas descartar estos " + pending.length + " borradores" + who + ": " + pending.map(describeDraft).join("; ") + "?") + " Los presupuestos guardados no se tocan." : undefined;
  const parts = [discardedIds.length ? "Descarté " + discardedIds.length + " borrador(es)" + (emptyCount ? " (" + emptyCount + " vacío(s), sin pedir confirmación)" : "") + "." : "",
    failed.length ? failed.length + " no se pudo(ieron) descartar: " + failed.map(r => String(r.message ?? "")).join(" ") : "",
    question ? "Falta el «sí» para los que tienen prestaciones: " + question : ""].filter(Boolean);
  return { ok: !failed.length, discarded: (discardedIds.length > 0 || done.length > 0) && !pending.length && !failed.length, patientId: drafts[0].patientId, discardedDraftIds: discardedIds,
    ...(failed.length ? { failedDraftIds: failed.map(r => r.draftId) } : {}),
    ...(pending.length ? { needsConfirmation: true, pendingConfirmation: pending.map(d => draftChoice(d, name || undefined)), question } : {}),
    message: parts.join(" ") || "Esos borradores ya estaban cerrados." };
}

export { getDraft };
