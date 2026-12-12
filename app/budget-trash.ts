/**
 * Papelera de presupuestos (tabla `budget_trash`, migración 0047). El presupuesto sale de `budgets`, así nada más
 * (caja, PDF, copia en Drive…) tiene que saber de la papelera, y vuelve con el mismo número al restaurarlo.
 */
import { decodeBudgetData, encodeBudgetData } from "@/lib/budget-plans";
import { trashCutoff } from "@/lib/budget-trash";

type Stmt = { bind(...values: unknown[]): Stmt; run(): Promise<unknown>; all<T>(): Promise<{ results: T[] }> };
export type TrashDb = { prepare(sql: string): Stmt; batch(statements: Stmt[]): Promise<unknown> };
export type TrashRow = { budget_id: number; group_id: number; title: string; items: string; status: string; created_at: string; deleted_at: string; deleted_by: string };
type LiveRow = { id: number; title: string; items: string;status:string };
export class BudgetTrashConflict extends Error { constructor(){super("El presupuesto o sus abonos cambiaron; no se movió a la papelera. Actualiza la ficha.");} }

const TO_TRASH = "INSERT INTO budget_trash (owner_id, budget_id, patient_id, group_id, title, items, status, created_at, deleted_at, deleted_by) " +
  "SELECT owner_id, id, patient_id, ?, title, items, status, created_at, ?, ? FROM budgets WHERE owner_id = ? AND patient_id = ? AND id = ?";
const RESTORE = "INSERT INTO budgets (id, owner_id, patient_id, title, items, status, created_at) " +
  "SELECT budget_id, owner_id, patient_id, title, ?, status, created_at FROM budget_trash WHERE owner_id = ? AND patient_id = ? AND budget_id = ?";

/** Borra definitivamente lo que cumplió los 30 días, junto con la autoría que se había conservado. */
export async function purgeBudgetTrash(db: TrashDb, ownerId: string, now = new Date()): Promise<void> {
  const cutoff = trashCutoff(now);
  await db.prepare("DELETE FROM budget_authors WHERE owner_id = ? AND budget_id IN (SELECT budget_id FROM budget_trash WHERE owner_id = ? AND deleted_at <= ?)")
    .bind(ownerId, ownerId, cutoff).run().catch(() => undefined);
  await db.prepare("DELETE FROM budget_trash WHERE owner_id = ? AND deleted_at <= ?").bind(ownerId, cutoff).run();
}

const livePlans = async (db: TrashDb, ownerId: string, patientId: number) =>
  (await db.prepare("SELECT id, title, items, status FROM budgets WHERE owner_id = ? AND patient_id = ?").bind(ownerId, patientId).all<LiveRow>()).results;

/** Qué se va junto con un presupuesto: él y, si es principal, sus alternativas. */
export async function budgetGroup(db: TrashDb, ownerId: string, patientId: number, budgetId: number): Promise<number[]> {
  const rows = await livePlans(db, ownerId, patientId);
  if (!rows.some(row => row.id === budgetId)) return [];
  return [budgetId, ...rows.filter(row => { const data = decodeBudgetData(row.items); return data.isAlternative && data.parentBudgetId === budgetId; }).map(row => row.id)];
}

export async function hasPayments(db: TrashDb, ownerId: string, budgetIds: number[]): Promise<boolean> {
  const marks = budgetIds.map(() => "?").join(", ");
  const { results } = await db.prepare(`SELECT id FROM payments WHERE owner_id = ? AND budget_id IN (${marks}) LIMIT 1`).bind(ownerId, ...budgetIds).all<{ id: number }>();
  return results.length > 0;
}

/** Mueve a la papelera en un solo lote: o se mueve todo el grupo o nada. */
export async function trashBudgets(db: TrashDb, ownerId: string, patientId: number, ids: number[], deletedBy: string, now = new Date()): Promise<void> {
  if(!ids.length)throw new BudgetTrashConflict();
  const live=await livePlans(db,ownerId,patientId),chosen=live.find(row=>row.id===ids[0]);
  if(!chosen)throw new BudgetTrashConflict();
  const expected=[chosen.id,...live.filter(row=>{const d=decodeBudgetData(row.items);return d.isAlternative&&d.parentBudgetId===chosen.id;}).map(row=>row.id)];
  if(expected.length!==ids.length||expected.some(id=>!ids.includes(id)))throw new BudgetTrashConflict();
  const marks=ids.map(()=>"?").join(",");
  const guards=[db.prepare("SELECT CASE WHEN (SELECT COUNT(*) FROM budgets WHERE owner_id=? AND patient_id=?)=? AND NOT EXISTS(SELECT 1 FROM payments WHERE owner_id=? AND patient_id=? AND budget_id IN ("+marks+")) THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,live.length,ownerId,patientId,...ids),
    ...live.filter(row=>ids.includes(row.id)).map(row=>db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM budgets WHERE owner_id=? AND patient_id=? AND id=? AND title=? AND items=? AND status=?) THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,row.id,row.title,row.items,row.status))];
  try{await db.batch([...guards,...ids.flatMap(id => [
    db.prepare(TO_TRASH).bind(ids[0], now.toISOString(), deletedBy, ownerId, patientId, id),
    db.prepare("DELETE FROM budgets WHERE owner_id = ? AND patient_id = ? AND id = ?").bind(ownerId, patientId, id),
  ])]);}catch(e){if(String(e).includes("integer overflow"))throw new BudgetTrashConflict();throw e;}
}

export async function listBudgetTrash(db: TrashDb, ownerId: string, patientId: number): Promise<TrashRow[]> {
  return (await db.prepare("SELECT budget_id, group_id, title, items, status, created_at, deleted_at, deleted_by FROM budget_trash WHERE owner_id = ? AND patient_id = ? ORDER BY deleted_at DESC, budget_id")
    .bind(ownerId, patientId).all<TrashRow>()).results;
}

/** Los números que vuelven juntos al restaurar `budgetId` (vacío si no está en la papelera de esa ficha). */
export async function trashGroup(db: TrashDb, ownerId: string, patientId: number, budgetId: number): Promise<number[]> {
  const trash = await listBudgetTrash(db, ownerId, patientId);
  const chosen = trash.find(row => row.budget_id === budgetId);
  return chosen ? trash.filter(row => row.group_id === chosen.group_id).map(row => row.budget_id) : [];
}

/**
 * Restaura el presupuesto con lo que se eliminó junto a él. Una alternativa eliminada sola vuelve bajo su plan
 * principal: si ese plan está en la papelera hay que restaurarlo primero; si entretanto pasó a ser alternativa, se
 * cuelga del principal actual. Devuelve los números restaurados o el motivo por el que no se puede.
 */
export async function restoreBudgets(db: TrashDb, ownerId: string, patientId: number, budgetId: number): Promise<{ ids: number[] } | { reason: string }> {
  const trash = await listBudgetTrash(db, ownerId, patientId);
  const chosen = trash.find(row => row.budget_id === budgetId);
  if (!chosen) return { reason: "Ese presupuesto ya no está en la papelera." };
  const rows = trash.filter(row => row.group_id === chosen.group_id);
  const restored = new Set(rows.map(row => row.budget_id));
  const live = await livePlans(db, ownerId, patientId);
  const statements: Stmt[] = [];
  const guards: Stmt[] = [db.prepare("SELECT CASE WHEN (SELECT COUNT(*) FROM budget_trash WHERE owner_id=? AND patient_id=? AND group_id=?)=? THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,chosen.group_id,rows.length)];
  const pendingByPrimary = new Map<number,number>();
  const liveGuard=(plan:LiveRow)=>db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM budgets WHERE owner_id=? AND patient_id=? AND id=? AND title=? AND items=? AND status=?) THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,plan.id,plan.title,plan.items,plan.status);
  for (const row of rows) {
    guards.push(db.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM budget_trash WHERE owner_id=? AND patient_id=? AND budget_id=? AND group_id=? AND title=? AND items=? AND status=? AND deleted_at=?) THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,row.budget_id,row.group_id,row.title,row.items,row.status,row.deleted_at));
    const data = decodeBudgetData(row.items);
    let items = row.items;
    if (data.isAlternative && data.parentBudgetId !== null && !restored.has(data.parentBudgetId)) {
      const parent = live.find(plan => plan.id === data.parentBudgetId);
      if (!parent) return { reason: "Es una alternativa de un plan que ya no está: restaura primero el plan principal." };
      const parentData = decodeBudgetData(parent.items);
      const primaryId = parentData.isAlternative ? parentData.parentBudgetId! : parent.id;
      // Las mismas reglas que al crear una alternativa.
      if (await hasPayments(db, ownerId, [primaryId])) return { reason: "El plan principal ya tiene abonos: no se pueden sumar alternativas." };
      const alternatives = live.filter(plan => { const other = decodeBudgetData(plan.items); return other.isAlternative && other.parentBudgetId === primaryId; }).length;
      const primary = live.find(plan => plan.id === primaryId);
      if (!primary || decodeBudgetData(primary.items).isAlternative) return {reason:"El plan principal cambió; revisa el grupo antes de restaurar."};
      const pending = (pendingByPrimary.get(primaryId)??0)+1;
      pendingByPrimary.set(primaryId,pending);
      if (alternatives + pending > 12) return { reason: "El plan principal ya tiene el máximo de 12 alternativas." };
      guards.push(liveGuard(parent),liveGuard(primary));
      if (parentData.isAlternative) items = encodeBudgetData(data.items, { isAlternative: true, parentBudgetId: primaryId });
    }
    statements.push(db.prepare(RESTORE).bind(items, ownerId, patientId, row.budget_id));
    statements.push(db.prepare("DELETE FROM budget_trash WHERE owner_id = ? AND patient_id = ? AND budget_id = ?").bind(ownerId, patientId, row.budget_id));
  }
  for (const [primaryId,pending] of pendingByPrimary) {
    guards.push(db.prepare("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=?) AND (SELECT COUNT(*) FROM budgets WHERE owner_id=? AND patient_id=? AND json_extract(items,'$.version')=1 AND json_type(items,'$.isAlternative')='true' AND CAST(json_extract(items,'$.parentBudgetId') AS INTEGER)=?)+?<=12 THEN 1 ELSE abs(-9223372036854775808) END").bind(ownerId,patientId,primaryId,ownerId,patientId,primaryId,pending));
  }
  try { await db.batch([...guards,...statements]); }
  catch(e){if(String(e).includes("integer overflow"))return {reason:"El grupo, sus abonos o la papelera cambiaron; actualiza la ficha antes de restaurar."};throw e;}
  return { ids: [...restored] };
}
