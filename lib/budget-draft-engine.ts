/**
 * Motor único de borradores de presupuesto (voz, chat escrito, editor manual, celular y escritorio).
 *
 * El borrador vive en D1 (tabla budget_drafts), no en React ni en la conversación: sobrevive a cambios de pantalla,
 * de voz a texto, reinicios de GPT-Live, recargas y cortes de conexión. Cada borrador pertenece a un espacio (clínica),
 * a un profesional y a una ficha; nadie más lo ve. Cada modificación sube la revisión (control optimista) y el guardado
 * definitivo usa un identificador de operación persistente, así repetir «guárdalo» nunca crea dos folios.
 *
 * Este módulo no conoce HTTP ni el navegador: recibe la base y las dependencias de guardado. Así se prueba con D1 local.
 */
import { budgetItemsProblem, budgetTotals, normalizeBudgetItems, preservesBudgetClinicalHistory, sameBudgetContents, type BudgetItem } from "./budget-plans.ts";
import { applyVoiceProtocol, editVoiceBudget, prepareVoiceBudgetSave, type VoiceTariff } from "./live-budget.ts";
import { applyBudgetEdits } from "./budget-edit-batch.ts";
import type { CatalogTariff } from "./budget-one-step.ts";
import type { ToothNumbering } from "./tooth-numbering.ts";

type Value = string | number | null;
type Statement = {
  bind(...values: Value[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
};
export type DraftDb = { prepare(sql: string): Statement };
/** space = espacio clínico (ownerId de budgets); user = profesional autenticado (personalId). */
export type DraftOwner = { space: string; user: string };

export const DRAFT_STATUSES = ["draft", "editing", "ready", "saving", "saved", "error", "uncertain", "discarded"] as const;
export type DraftStatus = typeof DRAFT_STATUSES[number];
/** Estados que todavía se pueden continuar. saved y discarded quedan como constancia. */
export const OPEN_STATUSES: readonly DraftStatus[] = ["draft", "editing", "ready", "saving", "error", "uncertain"];
const EDITABLE: readonly DraftStatus[] = ["draft", "editing", "ready", "error"];
export const STATUS_LABEL: Record<DraftStatus, string> = {
  draft: "borrador", editing: "en edición", ready: "listo para guardar", saving: "guardado en proceso",
  saved: "guardado y verificado", error: "error recuperable", uncertain: "resultado pendiente de verificar", discarded: "descartado",
};

export const BUDGET_DRAFTS_DDL = [
  `CREATE TABLE IF NOT EXISTS budget_drafts (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL,
  source_budget_id INTEGER,
  source_version TEXT,
  parent_budget_id INTEGER,
  title TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','editing','ready','saving','saved','error','uncertain','discarded')),
  revision INTEGER NOT NULL DEFAULT 1,
  operation_id TEXT,
  saved_budget_id INTEGER,
  last_error TEXT,
  channel TEXT NOT NULL DEFAULT 'voz',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  saved_at TEXT
);`,
  `CREATE INDEX IF NOT EXISTS budget_drafts_owner_idx ON budget_drafts(space_id,user_id,status,updated_at);`,
  `CREATE INDEX IF NOT EXISTS budget_drafts_patient_idx ON budget_drafts(space_id,patient_id,status);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS budget_drafts_operation_idx ON budget_drafts(space_id,operation_id);`,
  `CREATE TABLE IF NOT EXISTS budget_operation_context (
  space_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(space_id,user_id)
);`,
] as const;

const initialized = new WeakMap<object, Promise<void>>();
/** La migración 0079 crea las tablas en producción; esto cubre bases locales y despliegues sin migrar. */
export function ensureBudgetDrafts(db: DraftDb) {
  let ready = initialized.get(db);
  if (!ready) {
    ready = (async () => { for (const statement of BUDGET_DRAFTS_DDL) await db.prepare(statement).run(); })();
    initialized.set(db, ready);
    void ready.catch(() => initialized.delete(db));
  }
  return ready;
}

type Row = {
  id: string; space_id: string; user_id: string; patient_id: number; source_budget_id: number | null; source_version: string | null;
  parent_budget_id: number | null; title: string; items: string; notes: string; subtotal: number; discount: number; total: number;
  status: DraftStatus; revision: number; operation_id: string | null; saved_budget_id: number | null; last_error: string | null;
  channel: string; created_at: string; updated_at: string; saved_at: string | null;
};
export type BudgetDraft = {
  id: string; patientId: number; sourceBudgetId: number | null; sourceVersion: string | null; parentBudgetId: number | null;
  title: string; items: BudgetItem[]; notes: string; totals: { subtotal: number; discount: number; total: number };
  status: DraftStatus; revision: string; operationId: string | null; savedBudgetId: number | null; lastError: string | null;
  channel: string; createdAt: string; updatedAt: string; savedAt: string | null;
};
export type Result = Record<string, unknown>;

const stamp = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const changed = (r: { meta?: { changes?: number } }) => (r.meta?.changes ?? 0) > 0;
export const validDraftId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const blankRow = (): BudgetItem => ({ label: "", amount: 0, phase: "Fase 1", discountPercent: 0 });
const parseItems = (value: string): BudgetItem[] => { try { const v = JSON.parse(value); return Array.isArray(v) ? v as BudgetItem[] : []; } catch { return []; } };
const revisionOf = (n: number) => String(n);
const revisionNumber = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,9}$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

function view(row: Row): BudgetDraft {
  const items = parseItems(row.items);
  return {
    id: row.id, patientId: row.patient_id, sourceBudgetId: row.source_budget_id, sourceVersion: row.source_version, parentBudgetId: row.parent_budget_id,
    title: row.title, items, notes: row.notes, totals: { subtotal: row.subtotal, discount: row.discount, total: row.total },
    status: row.status, revision: revisionOf(row.revision), operationId: row.operation_id, savedBudgetId: row.saved_budget_id, lastError: row.last_error,
    channel: row.channel, createdAt: row.created_at, updatedAt: row.updated_at, savedAt: row.saved_at,
  };
}

/** Lo que Niza necesita para conversar: filas con índice, totales y precios faltantes; sin datos de otros pacientes. */
export function draftSummary(draft: BudgetDraft, patientName?: string): Result {
  const rows = draft.items.filter(item => item.label.trim() || item.amount);
  return {
    draftId: draft.id, patientId: draft.patientId, ...(patientName ? { patientName } : {}), budgetId: draft.sourceBudgetId,
    title: draft.title, status: draft.status, statusLabel: STATUS_LABEL[draft.status], revision: draft.revision,
    items: draft.items.map((item, index) => ({ ...item, index })), totals: budgetTotals(rows),
    undefinedPrices: rows.filter(item => item.amount === 0).length,
    missingPrices: draft.items.flatMap((item, index) => item.label.trim() && item.amount === 0 ? [{ index, label: item.label }] : []),
    notes: draft.notes || undefined, savedBudgetId: draft.savedBudgetId, updatedAt: draft.updatedAt,
    ...(draft.lastError ? { lastError: draft.lastError } : {}),
  };
}
/**
 * Borrador nuevo sin nada que perder: sin folio de origen, sin título propio, sin prestaciones, sin montos ni observaciones,
 * y sin un guardado por comprobar. Se reutiliza en vez de crear otro vacío y se descarta sin pedir un «sí» (20-dic-2026).
 */
export const DEFAULT_DRAFT_TITLE = "Presupuesto de tratamiento";
export function isEmptyDraft(draft: BudgetDraft): boolean {
  return draft.sourceBudgetId === null && draft.parentBudgetId === null && EDITABLE.includes(draft.status) && !draft.notes.trim() &&
    (!draft.title.trim() || draft.title.trim() === DEFAULT_DRAFT_TITLE) &&
    draft.items.every(item => !item.label.trim() && !item.amount);
}
/** Versión corta para elegir entre varios borradores. */
export function draftChoice(draft: BudgetDraft, patientName?: string) {
  const rows = draft.items.filter(item => item.label.trim());
  return { draftId: draft.id, revision: draft.revision, patientId: draft.patientId, ...(patientName ? { patientName } : {}), title: draft.title, budgetId: draft.sourceBudgetId,
    status: draft.status, statusLabel: STATUS_LABEL[draft.status], items: rows.length, firstItems: rows.slice(0, 3).map(item => item.label),
    total: budgetTotals(rows).total, ...(isEmptyDraft(draft) ? { empty: true } : {}), updatedAt: draft.updatedAt };
}

const SELECT = "SELECT * FROM budget_drafts WHERE space_id=? AND user_id=?";
export async function getDraft(db: DraftDb, o: DraftOwner, id: string): Promise<BudgetDraft | null> {
  if (!validDraftId(id)) return null;
  const row = await db.prepare(SELECT + " AND id=?").bind(o.space, o.user, id).first<Row>();
  return row ? view(row) : null;
}
export async function listDrafts(db: DraftDb, o: DraftOwner, filter: { patientId?: number; open?: boolean; limit?: number } = {}): Promise<BudgetDraft[]> {
  const open = filter.open !== false;
  const sql = SELECT + (filter.patientId !== undefined ? " AND patient_id=?" : "") +
    (open ? " AND status IN ('draft','editing','ready','saving','error','uncertain')" : "") + " ORDER BY updated_at DESC, id DESC LIMIT ?";
  const values: Value[] = [o.space, o.user, ...(filter.patientId !== undefined ? [filter.patientId] : []), Math.min(50, Math.max(1, filter.limit ?? 20))];
  return (await db.prepare(sql).bind(...values).all<Row>()).results.map(view);
}

/**
 * Busca el borrador al que se refiere una orden. Con draftId, solo ese. Sin él: el único abierto del paciente,
 * o el único abierto del profesional si no se indicó paciente. Nunca elige entre varios: devuelve las opciones.
 */
export async function resolveDraft(db: DraftDb, o: DraftOwner, args: { draftId?: unknown; patientId?: unknown }, keep: (draft: BudgetDraft) => Promise<boolean> = async () => true):
  Promise<{ draft: BudgetDraft } | { error: Result }> {
  const patientId = typeof args.patientId === "number" && Number.isSafeInteger(args.patientId) && args.patientId > 0 ? args.patientId : undefined;
  if (args.draftId !== undefined && args.draftId !== null && args.draftId !== "") {
    const draft = typeof args.draftId === "string" ? await getDraft(db, o, args.draftId) : null;
    if (!draft) return { error: { ok: false, reason: "draft_not_found", message: "Ese borrador no existe o no pertenece a tu cuenta en esta clínica." } };
    if (patientId !== undefined && draft.patientId !== patientId) return { error: { ok: false, reason: "patient_mismatch", message: "Ese borrador pertenece a otra ficha. No se cambió nada." } };
    return { draft };
  }
  // Borradores cuya ficha ya no está (eliminada o en papelera) no compiten al elegir sin draftId.
  const listed = await listDrafts(db, o, { patientId, limit: 10 });
  const kept = await Promise.all(listed.map(keep));
  const open = listed.filter((_, i) => kept[i]);
  if (open.length === 1) return { draft: open[0] };
  if (!open.length) return { error: { ok: false, reason: "no_open_draft", noDraft: true, message: patientId !== undefined
    ? "Esta ficha no tiene borradores de presupuesto sin guardar. Para uno nuevo usa open_budget_draft."
    : "No tienes borradores de presupuesto sin guardar." } };
  return { error: { ok: false, reason: "several_drafts", needsChoice: true, drafts: open.map(d => draftChoice(d)),
    message: "Hay " + open.length + " borradores sin guardar. Pregunta cuál continuar (por paciente, título o prestaciones) y usa su draftId." } };
}

type CreateInput = {
  patientId: number; title?: string; channel?: string; forceNew?: boolean;
  /** Presupuesto guardado que se edita: la versión la calcula el servidor desde D1, no el navegador. */
  source?: { budgetId: number; version: string; title: string; items: BudgetItem[]; parentBudgetId?: number | null } | null;
  parentBudgetId?: number | null;
};
/**
 * Crea un borrador o recupera el pertinente. Para editar un folio, si ya hay un borrador abierto de ese folio se reanuda.
 * Para uno nuevo, si la ficha ya tiene borradores nuevos sin guardar y no se pidió expresamente otro, se ofrece elegir.
 */
export async function createDraft(db: DraftDb, o: DraftOwner, input: CreateInput): Promise<Result> {
  const open = await listDrafts(db, o, { patientId: input.patientId, limit: 10 });
  if (input.source) {
    const source = input.source;
    const same = open.find(d => d.sourceBudgetId === source.budgetId);
    if (same && same.sourceVersion !== source.version) {
      // El folio cambió en otra parte después de preparar el borrador.
      if (same.revision === "1" && (same.status === "draft" || same.status === "editing" || same.status === "ready" || same.status === "error")) {
        // Sin ediciones propias: se actualiza a la versión vigente sin perder nada.
        const items = source.items.map(item => ({ ...item, phase: item.phase || "Fase 1", discountPercent: item.discountPercent ?? 0 }));
        const totals = budgetTotals(items.filter(item => item.label.trim()));
        const upd = await db.prepare("UPDATE budget_drafts SET title=?,items=?,subtotal=?,discount=?,total=?,source_version=?,status='editing',last_error=NULL,operation_id=NULL,revision=revision+1,updated_at=? WHERE space_id=? AND user_id=? AND id=? AND revision=1")
          .bind(source.title.slice(0, 180) || "Presupuesto de tratamiento", JSON.stringify(items), totals.subtotal, totals.discount, totals.total, source.version, stamp(), o.space, o.user, same.id).run();
        const now = changed(upd) ? await getDraft(db, o, same.id) : null;
        if (now) return { ok: true, resumed: true, refreshed: true, prepared: true, saved: false, shown: false, ...draftSummary(now), message: "Retomé el borrador de ese presupuesto, actualizado a su versión vigente." };
      }
      return { ok: true, resumed: true, sourceChanged: true, prepared: true, saved: false, shown: false, ...draftSummary(same),
        message: "Hay un borrador de ese presupuesto, pero el folio cambió en otra parte después de prepararlo. Guardarlo pisaría esos cambios, así que no se podrá guardar. Pregunta si descartarlo (discard_budget_draft) y volver a abrir el folio con su versión vigente." };
    }
    if (same) return { ok: true, resumed: true, prepared: true, saved: false, shown: false, ...draftSummary(same), message: "Retomé el borrador abierto de ese presupuesto. Sigue donde quedó." };
  } else {
    // Presupuesto nuevo: nunca se acumulan borradores vacíos. El vacío más reciente se reutiliza y los demás vacíos se cierran.
    const fresh = open.filter(d => d.sourceBudgetId === null);
    const empty = fresh.filter(isEmptyDraft), full = fresh.filter(d => !isEmptyDraft(d));
    const reuse = empty[0];
    for (const extra of empty.slice(1)) await discardDraft(db, o, extra);
    if (input.forceNew || !full.length) {
      if (reuse) {
        const title = input.title?.trim().slice(0, 180);
        const now = title && title !== reuse.title ? await writeRevision(db, o, reuse, { title }) : reuse;
        const draft = now ?? (await getDraft(db, o, reuse.id)) ?? reuse;
        await rememberContext(db, o, { patientId: input.patientId, draftId: draft.id, operation: "create_budget_draft", result: "ok" });
        return { ok: true, resumed: true, reusedEmpty: true, prepared: true, saved: false, shown: false, ...draftSummary(draft),
          message: "Esta ficha ya tenía un borrador nuevo vacío; lo uso en vez de crear otro. Pregunta los datos faltantes." };
      }
    } else if (full.length === 1) return { ok: true, resumed: true, prepared: true, saved: false, shown: false, ...draftSummary(full[0]),
      message: "Esta ficha ya tenía un borrador sin guardar; lo retomé. Si el profesional quiere otro distinto, usa open_budget_draft con newDraft=true." };
    else return { ok: false, needsChoice: true, reason: "several_drafts", drafts: full.map(d => draftChoice(d)),
      message: "Esta ficha tiene varios borradores con prestaciones sin guardar. Pregunta cuál continuar o si quiere uno nuevo (newDraft=true; si hay uno vacío se reutiliza)." + (reuse ? " Además tiene uno vacío, que no se ofrece como opción." : "") };
  }
  const id = uuid(), now = stamp();
  const items = input.source ? input.source.items.map(item => ({ ...item, phase: item.phase || "Fase 1", discountPercent: item.discountPercent ?? 0 })) : [blankRow()];
  const title = (input.source?.title ?? input.title?.trim() ?? "").slice(0, 180) || "Presupuesto de tratamiento";
  const totals = budgetTotals(items.filter(item => item.label.trim()));
  await db.prepare("INSERT INTO budget_drafts(id,space_id,user_id,patient_id,source_budget_id,source_version,parent_budget_id,title,items,notes,subtotal,discount,total,status,revision,channel,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'',?,?,?,?,1,?,?,?)")
    .bind(id, o.space, o.user, input.patientId, input.source?.budgetId ?? null, input.source?.version ?? null, input.source ? input.source.parentBudgetId ?? null : input.parentBudgetId ?? null,
      title, JSON.stringify(items), totals.subtotal, totals.discount, totals.total, input.source ? "editing" : "draft", (input.channel ?? "voz").slice(0, 20), now, now).run();
  const draft = await getDraft(db, o, id);
  if (!draft) return { ok: false, message: "No se pudo crear el borrador." };
  await rememberContext(db, o, { patientId: input.patientId, draftId: id, operation: "create_budget_draft", result: "ok" });
  return { ok: true, created: true, prepared: true, saved: false, shown: false, ...draftSummary(draft),
    message: input.source ? "Presupuesto " + input.source.budgetId + " preparado para editar, sin abrir ventanas." : "Borrador nuevo guardado en SpeakDent, sin abrir ventanas. Pregunta los datos faltantes." };
}

/** Escribe una revisión nueva solo si nadie cambió el borrador desde la revisión leída. */
async function writeRevision(db: DraftDb, o: DraftOwner, draft: BudgetDraft, next: { title?: string; items?: BudgetItem[]; notes?: string; status?: DraftStatus }): Promise<BudgetDraft | null> {
  const items = next.items ?? draft.items, title = next.title ?? draft.title, notes = next.notes ?? draft.notes;
  const totals = budgetTotals(items.filter(item => item.label.trim()));
  const ready = prepareVoiceBudgetSave(title, items, true).ok;
  const status: DraftStatus = next.status ?? (draft.sourceBudgetId ? "editing" : ready ? "ready" : "draft");
  const result = await db.prepare("UPDATE budget_drafts SET title=?,items=?,notes=?,subtotal=?,discount=?,total=?,status=?,revision=revision+1,last_error=NULL,operation_id=NULL,updated_at=? WHERE space_id=? AND user_id=? AND id=? AND revision=? AND status IN ('draft','editing','ready','error')")
    .bind(title, JSON.stringify(items), notes.slice(0, 2000), totals.subtotal, totals.discount, totals.total, status, stamp(), o.space, o.user, draft.id, Number(draft.revision)).run();
  return changed(result) ? getDraft(db, o, draft.id) : null;
}

const conflict = async (db: DraftDb, o: DraftOwner, id: string): Promise<Result> => {
  const fresh = await getDraft(db, o, id);
  return { ok: false, changed: false, conflict: true, reason: "stale_revision", ...(fresh ? { current: draftSummary(fresh), revision: fresh.revision } : {}),
    message: "El borrador cambió desde la revisión que usaste (otra edición, otro canal o el editor). No se aplicó el cambio: usa la revisión actual y repite solo lo pendiente." };
};

export type EditInput = { changes?: unknown; revision?: unknown; operation?: unknown; title?: unknown; index?: unknown; row?: unknown; notes?: unknown; items?: unknown };
/**
 * Una edición por llamada: título, agregar, actualizar o quitar una prestación, notas, o reemplazar todo (editor manual).
 * La revisión es obligatoria: una orden repetida o antigua no duplica filas ni pisa cambios más nuevos.
 */
export async function editDraft(db: DraftDb, o: DraftOwner, draft: BudgetDraft, input: EditInput, ctx: { tariff?: VoiceTariff; numbering?: ToothNumbering | null; hasPayments?: boolean; catalogs?:readonly CatalogTariff[]; protocolRows?: unknown } = {}): Promise<Result> {
  if (!EDITABLE.includes(draft.status)) return { ok: false, changed: false, reason: "locked_" + draft.status,
    message: draft.status === "saving" || draft.status === "uncertain" ? "Hay un guardado de este borrador por verificar. Usa save_budget_draft o get_budget_operation_status para comprobarlo antes de editar." : "Este borrador ya está " + STATUS_LABEL[draft.status] + "." };
  const expected = revisionNumber(input.revision);
  if (expected === null) return { ok: false, changed: false, reason: "missing_revision", revision: draft.revision, message: "Falta la revisión. La actual es " + draft.revision + "; repite con ella." };
  if (String(expected) !== draft.revision) return conflict(db, o, draft.id);
  let title = draft.title, items = draft.items, notes = draft.notes;
  const op = input.operation;
  let batch;
  if(op==="batch"){
    batch=applyBudgetEdits(draft,input,ctx.catalogs??[],ctx.numbering);
    if(!batch.ok)return batch;
    ({title,items,notes}=batch);
  } else if (op === "notes") {
    if (typeof input.notes !== "string") return { ok: false, changed: false, message: "Faltan las observaciones." };
    notes = input.notes.trim().slice(0, 2000);
  } else if (op === "replace") {
    const t = typeof input.title === "string" ? input.title.trim().slice(0, 180) : "";
    const rows = normalizeBudgetItems(input.items, true);
    if (!t || !rows) return { ok: false, changed: false, message: budgetItemsProblem(Array.isArray(input.items) ? input.items as BudgetItem[] : [], true)?.message ?? "Revisa el título y las prestaciones." };
    if (!preservesBudgetClinicalHistory(draft.items, rows)) return { ok: false, changed: false, message: "No se puede cambiar el historial clínico de una prestación iniciada o realizada." };
    title = t; items = rows.length ? rows : [blankRow()];
  } else if (op === "rows") {
    // Filas ya resueltas por el servidor (presupuesto en un paso); conservan el historial como cualquier edición.
    const rows = Array.isArray(input.items) ? normalizeBudgetItems(input.items, true) : null;
    if (!rows || !preservesBudgetClinicalHistory(draft.items, rows)) return { ok: false, changed: false, message: rows ? "No se puede cambiar el historial clínico de una prestación iniciada o realizada." : budgetItemsProblem(input.items, true)?.message ?? "Revisa las prestaciones." };
    items = rows;
    if (typeof input.title === "string" && input.title.trim()) title = input.title.trim().slice(0, 180);
  } else if (op === "protocol") {
    const result = applyVoiceProtocol(items, ctx.protocolRows);
    if (!result.ok) return { ...result, changed: false };
    items = result.items;
  } else {
    if (op === "remove" && draft.sourceBudgetId && ctx.hasPayments) return { ok: false, changed: false, reason: "has_payments", message: "Este presupuesto tiene abonos. Conserva las filas originales para proteger sus asignaciones." };
    const result = editVoiceBudget(title, items, { operation: op, title: input.title, index: input.index, row: input.row }, ctx.tariff, ctx.numbering);
    if (!result.ok) return { ...result, changed: false };
    title = result.title; items = result.items;
  }
  const saved = await writeRevision(db, o, draft, { title, items, notes });
  if (!saved) return conflict(db, o, draft.id);
  const valueChange=op==="update"&&input.row&&typeof input.row==="object"&&
    ("unitPrice" in input.row||"priceInput" in input.row||"useTariffPrice" in input.row&&input.row.useTariffPrice===true);
  if(batch&&(Number(saved.revision)!==Number(draft.revision)+1||saved.title!==title||saved.notes!==notes||
      JSON.stringify(saved.items)!==JSON.stringify(items)))
    return {ok:false,saved:false,uncertain:true,verificationFailed:true,reason:"draft_readback",
      message:"No pude verificar el plan completo. Relee el borrador antes de continuar sin repetir la edición."};
  if(valueChange){
    const expected=items[Number(input.index)], actual=saved.items[Number(input.index)];
    if(Number(saved.revision)!==Number(draft.revision)+1||!actual||!expected||actual.label!==expected.label||
      actual.unitPrice!==expected.unitPrice||actual.amount!==expected.amount)
      return {ok:false,saved:false,uncertain:true,verificationFailed:true,reason:"draft_readback",
        message:"No pude verificar el valor en la revisión esperada. Relee el borrador antes de continuar."};
  }
  await rememberContext(db, o, { patientId: saved.patientId, draftId: saved.id, operation: "edit_budget_draft", result: "ok" });
  const activeIndex = op === "add" ? saved.items.length - 1 : op === "update" ? Number(input.index) : null;
  return { ok: true, changed: true, prepared: true, saved: false, ...draftSummary(saved), ...(valueChange||batch?.priceChanged?{priceVerified:true}:{}), activeIndex,
    ...(batch?{batchVerified:true,updated:batch.count}:{}),
    activeRow: activeIndex === null ? null : saved.items[activeIndex] ?? null,
    message: "Borrador actualizado y conservado en SpeakDent (revisión " + saved.revision + "). No está guardado como presupuesto todavía." };
}

/** Validación determinista: lo que falta para guardar, sin escribir nada. */
export function validateDraft(draft: BudgetDraft, allowUndefinedValues = false): Result {
  const ready = prepareVoiceBudgetSave(draft.title, draft.items, allowUndefinedValues);
  if (!ready.ok) return { ...ready, valid: false, draftId: draft.id, revision: draft.revision, missingPrices: draftSummary(draft).missingPrices };
  return { ok: true, valid: true, draftId: draft.id, revision: draft.revision, title: ready.title, items: ready.items.length, totals: ready.totals, undefinedPrices: ready.undefinedPrices };
}

export async function discardDraft(db: DraftDb, o: DraftOwner, draft: BudgetDraft): Promise<Result> {
  if (draft.status === "saving" && Date.now() - Date.parse(draft.updatedAt) < SAVE_LEASE_MS) return { ok: false, discarded: false, message: "Hay un guardado en curso. Comprueba su resultado antes de descartar el borrador." };
  if (draft.status === "saved" || draft.status === "discarded") return { ok: true, discarded: draft.status === "discarded", alreadyClosed: true, message: "Ese borrador ya está " + STATUS_LABEL[draft.status] + "." };
  const result = await db.prepare("UPDATE budget_drafts SET status='discarded',updated_at=?,revision=revision+1 WHERE space_id=? AND user_id=? AND id=? AND revision=? AND status IN ('draft','editing','ready','error','uncertain','saving')")
    .bind(stamp(), o.space, o.user, draft.id, Number(draft.revision)).run();
  if (!changed(result)) return conflict(db, o, draft.id);
  await rememberContext(db, o, { patientId: draft.patientId, draftId: null, operation: "discard_budget_draft", result: "ok" });
  const pendingSave = draft.status === "uncertain" || draft.status === "saving";
  return { ok: true, discarded: true, draftId: draft.id, patientId: draft.patientId, message: "Borrador descartado. Los presupuestos guardados se conservan." +
    (pendingSave ? " Su último guardado no se pudo comprobar: si alcanzó a crear un folio, ese folio sigue en la ficha." : "") };
}

/** Lo que el servidor clínico responde al guardar (la misma ruta que usa el editor manual). */
export type PersistResponse = { status: number; body: { budget?: { id?: number; patientId?: number }; error?: string; replayed?: boolean; creationStatus?: string; budgetId?: number } };
export type SavedBudget = { id: number; patientId: number; title: string; items: BudgetItem[]; parentBudgetId: number | null };
export type SaveDeps = {
  /** addBudget / updateBudget / resolveBudgetCreation de /api/clinical, con permisos, autoría, abonos e idempotencia. */
  persist(input: Record<string, unknown>): Promise<PersistResponse>;
  /** Relectura directa desde D1 (no desde la memoria del navegador). */
  readBudget(budgetId: number): Promise<SavedBudget | null>;
};

/**
 * Cambia el estado del borrador. Con `operation`, solo si ese guardado sigue siendo el dueño del borrador
 * (estado saving/uncertain con la misma clave): así un intento atrasado nunca pisa un resultado más reciente.
 */
async function setStatus(db: DraftDb, o: DraftOwner, id: string, status: DraftStatus, extra: { error?: string | null; budgetId?: number | null; clearOperation?: boolean; operation?: string | null } = {}) {
  const guard = extra.operation ? " AND operation_id=? AND status IN ('saving','uncertain')" : "";
  const values: unknown[] = [status, extra.error ?? null, extra.budgetId ?? null, extra.clearOperation ? 1 : 0, status, stamp(), stamp(), o.space, o.user, id];
  if (extra.operation) values.push(extra.operation);
  return changed(await db.prepare("UPDATE budget_drafts SET status=?,last_error=?,saved_budget_id=COALESCE(?,saved_budget_id),operation_id=CASE WHEN ? THEN NULL ELSE operation_id END,saved_at=CASE WHEN ?='saved' THEN ? ELSE saved_at END,updated_at=? WHERE space_id=? AND user_id=? AND id=?" + guard)
    .bind(...(values as never[])).run());
}

/** Tiempo tras el cual un guardado «en proceso» sin respuesta se considera interrumpido y se puede comprobar. */
export const SAVE_LEASE_MS = 60_000;

/** Compara lo guardado con lo autorizado: título, prestaciones (piezas, caras, zonas, valores, descuentos, fases) y ficha. */
function matchesSaved(saved: SavedBudget | null, draft: BudgetDraft, title: string, items: BudgetItem[]) {
  return !!saved && saved.patientId === draft.patientId && saved.title === title && sameBudgetContents(saved.items, items) &&
    (draft.sourceBudgetId !== null || saved.parentBudgetId === (draft.parentBudgetId ?? null));
}

async function finishVerified(db: DraftDb, o: DraftOwner, draft: BudgetDraft, saved: SavedBudget, replayed: boolean, operation?: string | null): Promise<Result> {
  if (draft.status !== "saved") await setStatus(db, o, draft.id, "saved", { budgetId: saved.id, operation });
  await rememberContext(db, o, { patientId: draft.patientId, draftId: null, savedBudgetId: saved.id, viewedBudgetId: saved.id, operation: "save_budget_draft", result: "verified" });
  const totals = budgetTotals(saved.items);
  return { ok: true, saved: true, verified: true, replayed, draftId: draft.id, budgetId: saved.id, patientId: draft.patientId, totals,
    message: replayed
      ? "Ese guardado ya estaba hecho y se verificó en la ficha (total " + totals.total.toLocaleString("es-CL") + " pesos)."
      : "Presupuesto número " + saved.id + " guardado y verificado en la ficha (total " + totals.total.toLocaleString("es-CL") + " pesos)." };
}

/**
 * Guardado definitivo, idempotente y verificado:
 * 1) borrador exacto, 2) permisos y ficha (en persist), 3) revisión vigente, 4) prestaciones y totales,
 * 5) operación con clave persistente, 6) folio, 7) relectura desde D1, 8) comparación, 9) confirmación solo tras verificar.
 * Si la conexión se pierde después de enviar, el próximo intento consulta primero si el folio ya existe.
 */
export async function saveDraft(db: DraftDb, o: DraftOwner, start: BudgetDraft, input: { revision?: unknown; allowUndefinedValues?: boolean }, deps: SaveDeps): Promise<Result> {
  let draft = start;
  if (draft.status === "discarded") return { ok: false, saved: false, reason: "discarded", message: "Ese borrador fue descartado. No se guardó nada." };
  if (draft.status === "saved" && draft.savedBudgetId) {
    const saved = await deps.readBudget(draft.savedBudgetId);
    if (saved && saved.patientId === draft.patientId) {
      const prepared = prepareVoiceBudgetSave(draft.title, draft.items, true);
      if (prepared.ok && matchesSaved(saved, draft, prepared.title, prepared.items))
        return { ...(await finishVerified(db, o, draft, saved, true)), alreadySaved: true };
      return { ok: true, saved: true, verified: false, modifiedAfterSave: true, alreadySaved: true,
        draftId: draft.id, patientId: draft.patientId, budgetId: saved.id,
        message: "El presupuesto ya se guardó, pero su contenido actual no coincide con ese borrador. Revisa la ficha antes de continuar." };
    }
    return { ok: false, saved: true, verified: false, budgetId: draft.savedBudgetId, message: "El presupuesto se guardó, pero ya no está en la ficha (¿papelera?). No se creó otro." };
  }
  const expected = input.revision === undefined || input.revision === null || input.revision === "" ? null : revisionNumber(input.revision);
  if (input.revision !== undefined && input.revision !== null && input.revision !== "" && expected === null) return { ok: false, saved: false, message: "Revisión inválida." };
  // Un guardado en curso (dentro de su plazo) no se pisa: se espera su resultado.
  const fresh = Date.now() - Date.parse(draft.updatedAt) < SAVE_LEASE_MS;
  if (draft.status === "saving" && fresh) return { ok: false, saved: false, pending: true, draftId: draft.id, message: "Ya hay un guardado de este borrador en curso. No lo repitas; consulta el estado en unos segundos." };
  // Un intento anterior quedó incierto o interrumpido: primero se averigua qué pasó, con la misma clave.
  const resuming = (draft.status === "saving" || draft.status === "uncertain") && !!draft.operationId;
  if (!resuming && expected !== null && String(expected) !== draft.revision) return { ...(await conflict(db, o, draft.id)), saved: false };
  const prepared = prepareVoiceBudgetSave(draft.title, draft.items, input.allowUndefinedValues === true);
  if (!prepared.ok) {
    return { ...prepared, saved: false, draftId: draft.id, revision: draft.revision,
      ...(prepared.undefinedPrices ? { needsPriceDecision: true, missingPrices: draftSummary(draft).missingPrices,
        message: "Hay " + prepared.undefinedPrices + " prestaciones sin precio. Pregunta si quiere definirlas o guardarlas expresamente sin precio (allowUndefinedValues=true)." } : {}) };
  }
  let operationId = draft.operationId;
  if (resuming) {
    // Se toma el turno de comprobación de forma atómica: dos «guárdalo» seguidos no reanudan a la vez.
    const take = await db.prepare("UPDATE budget_drafts SET status='saving',updated_at=? WHERE space_id=? AND user_id=? AND id=? AND operation_id=? AND status=? AND updated_at=?")
      .bind(stamp(), o.space, o.user, draft.id, operationId, draft.status, draft.updatedAt).run();
    if (!changed(take)) return { ok: false, saved: false, pending: true, draftId: draft.id, message: "Ya hay un guardado de este borrador en curso. No lo repitas; consulta el estado en unos segundos." };
    draft = (await getDraft(db, o, draft.id)) ?? draft;
  } else {
    operationId = uuid();
    const claim = await db.prepare("UPDATE budget_drafts SET status='saving',operation_id=?,last_error=NULL,updated_at=? WHERE space_id=? AND user_id=? AND id=? AND revision=? AND status IN ('draft','editing','ready','error')")
      .bind(operationId, stamp(), o.space, o.user, draft.id, Number(draft.revision)).run();
    if (!changed(claim)) {
      const fresh = await getDraft(db, o, draft.id);
      if (fresh && (fresh.status === "saving" || fresh.status === "uncertain")) return { ok: false, saved: false, pending: true, uncertain: fresh.status === "uncertain", message: "Ya hay un guardado de este borrador en curso. No lo repitas; consulta el estado en unos segundos." };
      return { ...(await conflict(db, o, draft.id)), saved: false };
    }
    draft = (await getDraft(db, o, draft.id)) ?? draft;
  }
  const editing = draft.sourceBudgetId !== null;
  // Reanudación de un alta: ¿la clave ya creó un folio?
  if (resuming && !editing) {
    let check: PersistResponse | null = null;
    try { check = await deps.persist({ action: "resolveBudgetCreation", patientId: draft.patientId, creationRequestId: operationId }); } catch { check = null; }
    if (!check || check.status >= 500) return { ok: false, saved: false, uncertain: true, draftId: draft.id, message: "Todavía no puedo comprobar el guardado anterior. No lo repitas; vuelve a consultar en un momento." };
    if (check.body.creationStatus === "committed" && check.body.budget?.id) {
      const saved = await deps.readBudget(check.body.budget.id);
      if (matchesSaved(saved, draft, prepared.title, prepared.items)) return finishVerified(db, o, draft, saved!, true, operationId);
      // El folio existe y salió de este borrador, pero después cambió: el borrador se cierra enlazado a él (nunca se crea otro).
      const folio = check.body.budget.id;
      await setStatus(db, o, draft.id, "saved", { error: "El folio " + folio + " cambió después de guardarse.", budgetId: folio, operation: operationId });
      await rememberContext(db, o, { patientId: draft.patientId, draftId: null, savedBudgetId: folio, viewedBudgetId: folio, operation: "save_budget_draft", result: "modified" });
      return { ok: true, saved: true, verified: false, modifiedAfterSave: true, draftId: draft.id, budgetId: folio,
        message: "El guardado anterior creó el presupuesto, pero después cambió y ya no coincide con el borrador. No se creó otro. Revisa la ficha." };
    }
    if (check.body.creationStatus === "archived") {
      // Queda «guardado» con ese folio: un nuevo «guárdalo» responde que está en la papelera y nunca crea otro.
      await setStatus(db, o, draft.id, "saved", { error: "Folio archivado", budgetId: check.body.budgetId ?? null, operation: operationId });
      return { ok: false, saved: true, verified: false, budgetId: check.body.budgetId, message: "Ese guardado ya creó el presupuesto y luego se archivó o eliminó. No se creó otro. Revisa la papelera." };
    }
    if (check.body.creationStatus === "cancelled") { await setStatus(db, o, draft.id, "error", { error: "Solicitud cancelada", clearOperation: true, operation: operationId }); return { ok: false, saved: false, message: "La solicitud anterior fue cancelada. Pide guardar otra vez." }; }
    // missing: el servidor nunca la recibió. Se envía con la MISMA clave: si llega dos veces, crea un solo folio.
  }
  if (resuming && editing && draft.sourceBudgetId) {
    const current = await deps.readBudget(draft.sourceBudgetId);
    if (matchesSaved(current, draft, prepared.title, prepared.items)) return finishVerified(db, o, draft, current!, true, operationId);
  }
  const body = editing
    ? { action: "updateBudget", patientId: draft.patientId, budgetId: draft.sourceBudgetId, expectedBudgetVersion: draft.sourceVersion, title: prepared.title, items: prepared.items, allowUndefinedValues: input.allowUndefinedValues === true }
    : { action: "addBudget", patientId: draft.patientId, title: prepared.title, items: prepared.items, creationRequestId: operationId, allowUndefinedValues: input.allowUndefinedValues === true, ...(draft.parentBudgetId ? { parentBudgetId: draft.parentBudgetId } : {}) };
  let response: PersistResponse;
  try { response = await deps.persist(body); }
  catch {
    await setStatus(db, o, draft.id, "uncertain", { error: "Se perdió la conexión al guardar.", operation: operationId });
    await rememberContext(db, o, { patientId: draft.patientId, draftId: draft.id, operation: "save_budget_draft", result: "uncertain" });
    return { ok: false, saved: false, verified: false, uncertain: true, draftId: draft.id, message: "Se perdió la conexión durante el guardado. El borrador se conserva; al pedir guardar de nuevo compruebo primero si el folio ya existe, sin duplicarlo." };
  }
  if (response.status >= 500) {
    await setStatus(db, o, draft.id, "uncertain", { error: response.body.error ?? "Error del servidor", operation: operationId });
    return { ok: false, saved: false, verified: false, uncertain: true, draftId: draft.id, message: "SpeakDent no confirmó el guardado. El borrador se conserva; vuelve a pedir guardar para comprobarlo sin duplicar." };
  }
  if (response.status >= 400 || !response.body.budget?.id) {
    const message = response.body.error ?? "No se pudo guardar el presupuesto.";
    if (!(await setStatus(db, o, draft.id, "error", { error: message, clearOperation: true, operation: operationId }))) {
      // Otro intento ya cerró este guardado (p. ej. lo verificó): se informa ese resultado, no el rechazo atrasado.
      const now = await getDraft(db, o, draft.id);
      if (now?.status === "saved" && now.savedBudgetId) return saveDraft(db, o, now, {}, deps);
    }
    await rememberContext(db, o, { patientId: draft.patientId, draftId: draft.id, operation: "save_budget_draft", result: "error" });
    return { ok: false, saved: false, verified: false, recoverable: true, draftId: draft.id, status: response.status, message: message + " El borrador se conserva sin cambios." };
  }
  const id = response.body.budget.id;
  if (editing && id !== draft.sourceBudgetId) { await setStatus(db, o, draft.id, "uncertain", { error: "Folio inesperado", operation: operationId }); return { ok: false, saved: false, uncertain: true, message: "El servidor devolvió otro folio. Revisa la ficha antes de continuar." }; }
  const saved = await deps.readBudget(id).catch(() => null);
  if (!matchesSaved(saved, draft, prepared.title, prepared.items)) {
    await setStatus(db, o, draft.id, "uncertain", { error: "No se pudo comprobar la versión guardada.", budgetId: id, operation: operationId });
    return { ok: false, saved: false, verified: false, uncertain: true, budgetId: id, draftId: draft.id, message: "El servidor devolvió un folio, pero no pude comprobar su contenido. No se creó otro. Vuelve a pedir guardar para verificarlo." };
  }
  return finishVerified(db, o, draft, saved!, response.body.replayed === true, operationId);
}

/** El editor manual guardó el borrador mostrado: se enlaza el folio solo si coincide con lo guardado en D1. */
export async function linkManualSave(db: DraftDb, o: DraftOwner, draft: BudgetDraft, budgetId: number, deps: Pick<SaveDeps, "readBudget">): Promise<Result> {
  const saved = await deps.readBudget(budgetId);
  if (!saved || saved.patientId !== draft.patientId || (draft.sourceBudgetId !== null && draft.sourceBudgetId !== budgetId))
    return { ok: false, linked: false, message: "El folio no corresponde a este borrador." };
  await setStatus(db, o, draft.id, "saved", { budgetId });
  await rememberContext(db, o, { patientId: draft.patientId, draftId: null, savedBudgetId: budgetId, viewedBudgetId: budgetId, operation: "save_budget_draft", result: "verified" });
  return { ok: true, linked: true, budgetId, draftId: draft.id };
}

export type OperationContext = {
  patientId?: number | null; draftId?: string | null; viewedBudgetId?: number | null; savedBudgetId?: number | null;
  operation?: string; result?: string; pdf?: string; delivery?: string; at?: string;
};
/** Memoria operativa compartida por voz y texto: qué paciente, borrador y folio se trabajaron por última vez. */
export async function rememberContext(db: DraftDb, o: DraftOwner, patch: OperationContext) {
  try {
    const prior = await readContext(db, o);
    const next = { ...prior, ...patch, at: stamp() };
    await db.prepare("INSERT INTO budget_operation_context(space_id,user_id,state,updated_at) VALUES(?,?,?,?) ON CONFLICT(space_id,user_id) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at")
      .bind(o.space, o.user, JSON.stringify(next), next.at).run();
  } catch { /* la memoria operativa ayuda, pero nunca bloquea el trabajo clínico */ }
}
export async function readContext(db: DraftDb, o: DraftOwner): Promise<OperationContext> {
  const row = await db.prepare("SELECT state FROM budget_operation_context WHERE space_id=? AND user_id=?").bind(o.space, o.user).first<{ state: string }>();
  try { const v = row ? JSON.parse(row.state) : {}; return v && typeof v === "object" ? v as OperationContext : {}; } catch { return {}; }
}
/** Lo que de verdad existe hoy en la clínica, leído de D1 (fichas y presupuestos), no de la memoria de Niza. */
export type RealityCheck = {
  patient(patientId: number): Promise<boolean>;
  /** Con patientId, además exige que el folio sea de esa ficha. */
  budget(budgetId: number, patientId?: number): Promise<boolean>;
};
/** Todo existe: para usos sin acceso a la clínica (pruebas del motor puro). */
const TRUST_ALL: RealityCheck = { patient: async () => true, budget: async () => true };

/**
 * Separa los borradores que se pueden continuar de los que quedaron huérfanos: su ficha ya no está o el presupuesto
 * que editaban (o del que eran alternativa) ya no existe (eliminado, en papelera o borrado con «Limpiar ficha»).
 * No escribe nada: un huérfano no se descarta sin orden; solo deja de presentarse como activo. Si el folio vuelve
 * de la papelera, el borrador reaparece.
 */
export async function reconcileDrafts(drafts: BudgetDraft[], check: RealityCheck): Promise<{ live: BudgetDraft[]; orphaned: Array<{ draft: BudgetDraft; reason: "patient_gone" | "budget_gone"; budgetId?: number }> }> {
  const live: BudgetDraft[] = [], orphaned: Array<{ draft: BudgetDraft; reason: "patient_gone" | "budget_gone"; budgetId?: number }> = [];
  for (const draft of drafts) {
    if (!(await check.patient(draft.patientId))) { orphaned.push({ draft, reason: "patient_gone" }); continue; }
    const ref = draft.sourceBudgetId ?? draft.parentBudgetId;
    if (ref !== null && !(await check.budget(ref, draft.patientId))) { orphaned.push({ draft, reason: "budget_gone", budgetId: ref }); continue; }
    live.push(draft);
  }
  return { live, orphaned };
}

/**
 * Quita de la memoria operativa lo que ya no existe: un folio eliminado, un borrador cerrado o huérfano, una ficha
 * que ya no está. Devuelve el contexto limpio y lo que se olvidó; si cambió algo, lo deja escrito limpio.
 */
export async function verifiedContext(db: DraftDb, o: DraftOwner, check: RealityCheck, liveDraftIds: ReadonlySet<string>): Promise<{ context: OperationContext; forgotten: string[] }> {
  const stored = await readContext(db, o);
  const context: OperationContext = { ...stored }, forgotten: string[] = [];
  const patientId = typeof context.patientId === "number" ? context.patientId : null;
  if (patientId !== null && !(await check.patient(patientId))) {
    forgotten.push("ficha " + patientId);
    for (const key of ["patientId", "draftId", "viewedBudgetId", "savedBudgetId", "pdf", "delivery"] as const) delete context[key];
  }
  if (typeof context.draftId === "string" && !liveDraftIds.has(context.draftId)) { forgotten.push("borrador " + context.draftId); delete context.draftId; }
  for (const key of ["viewedBudgetId", "savedBudgetId"] as const) {
    const budgetId = context[key];
    if (typeof budgetId === "number" && !(await check.budget(budgetId))) {
      forgotten.push("presupuesto " + budgetId);
      delete context[key];
      if (key === "viewedBudgetId") { delete context.pdf; delete context.delivery; }
    }
  }
  if (forgotten.length) {
    try {
      await db.prepare("UPDATE budget_operation_context SET state=?,updated_at=? WHERE space_id=? AND user_id=?").bind(JSON.stringify(context), stamp(), o.space, o.user).run();
    } catch { /* se vuelve a limpiar en la próxima consulta */ }
  }
  return { context, forgotten: [...new Set(forgotten)] };
}

/** Estado real antes de afirmar que algo existe, se guardó o se envió: todo contrastado con la ficha actual. */
export async function operationStatus(db: DraftDb, o: DraftOwner, patientId?: number, check: RealityCheck = TRUST_ALL): Promise<Result> {
  const listed = await listDrafts(db, o, { patientId, limit: 20 });
  const { live, orphaned } = await reconcileDrafts(listed, check);
  const { context, forgotten } = await verifiedContext(db, o, check, new Set(live.map(d => d.id)));
  const closed = (await listDrafts(db, o, { patientId, open: false, limit: 10 })).filter(d => d.status === "saved" && d.savedBudgetId !== null);
  const kept = await Promise.all(closed.map(d => check.budget(d.savedBudgetId!, d.patientId)));
  const recent = closed.filter((_, i) => kept[i]).slice(0, 5);
  const notes = [
    live.length ? live.length + " borrador(es) sin guardar." : "No hay borradores sin guardar" + (patientId !== undefined ? " en esta ficha." : "."),
    orphaned.length ? orphaned.length + " borrador(es) viejo(s) quedaron sin su presupuesto o ficha (eliminados): no existen como presupuesto, no los menciones como activos ni intentes mostrarlos." : "",
    forgotten.length ? "Olvidé referencias que ya no existen (" + forgotten.join(", ") + "); no las menciones." : "",
  ].filter(Boolean);
  return { ok: true, context, openDrafts: live.map(d => draftChoice(d)), recentlySaved: recent.map(d => ({ draftId: d.id, budgetId: d.savedBudgetId, patientId: d.patientId, title: d.title, savedAt: d.savedAt })),
    ...(orphaned.length ? { orphanedDrafts: orphaned.length } : {}), ...(forgotten.length ? { forgotten } : {}), message: notes.join(" ") };
}
