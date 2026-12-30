import { editBlock, addBlock, getActiveBlock, listBlocks, removeBlock, skipBlockOccurrence } from "@/app/agenda-box-db";
import { syncAgendaBlock } from "@/app/agenda-block-google";
import { listBoxes } from "@/app/box-db";
import { database as professionalDatabase, getProfessional } from "@/app/professionals-db";
import { loadAgendaRange, todayInChile } from "@/app/mcp-agenda";
import { addDays, appointmentBlockingBlock, blockOccursOn, checkBlock, type AgendaBlock } from "@/lib/agenda-box";

const date = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + "T12:00:00Z")) && new Date(v + "T12:00:00Z").toISOString().slice(0, 10) === v;
const id = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
async function fingerprint(value: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
const revisionOf = (block: AgendaBlock, boxName: string) => fingerprint([block, boxName]);
async function blockLabel(ownerId: string, block: AgendaBlock) {
  if (block.professionalId != null) return "Profesional: " + ((await getProfessional(ownerId, block.professionalId))?.name ?? String(block.professionalId));
  return block.boxId === null ? "Toda la agenda" : (await listBoxes(ownerId)).find(b => b.id === block.boxId)?.name ?? "Box " + block.boxId;
}
export async function listAgendaBlocks(ownerId: string, input: Record<string, unknown>) {
  const { from, to } = input;
  const offset = input.offset ?? 0;
  if (!date(from) || !date(to) || to < from || to > addDays(from, 365) || typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return { error: "Indica un rango válido de hasta 366 días y una página válida." };
  const [blocks, boxes, professionals] = await Promise.all([listBlocks(ownerId, from, to), listBoxes(ownerId), professionalDatabase().then(db => db.prepare("SELECT id, name, active FROM professionals WHERE owner_id = ? ORDER BY name").bind(ownerId).all<{ id: number; name: string; active: number }>()).then(r => r.results)]);
  if (blocks.length >= 500) return { error: "Demasiados bloqueos para certificar el rango completo. Consulta un intervalo menor." };
  const matching = blocks.filter(b => {
    for (let d = from; d <= to; d = addDays(d, 1)) if (blockOccursOn(b, d)) return true;
    return false;
  });
  const page = await Promise.all(matching.slice(offset, offset + 8).map(async block => {
    const boxName = block.professionalId != null ? "Profesional: " + (professionals.find(p => p.id === block.professionalId)?.name ?? String(block.professionalId)) : block.boxId === null ? "Toda la agenda" : boxes.find(b => b.id === block.boxId)?.name ?? "Box " + block.boxId;
    return { ...block, boxName, revision: await revisionOf(block, boxName) };
  }));
  return { blocks: page, boxes: boxes.filter(b => b.enabled).map(({ id, name }) => ({ id, name })), professionals: professionals.filter(p => p.active === 1).map(({ id, name }) => ({ id, name })), total: matching.length, nextOffset: offset + 8 < matching.length ? offset + 8 : null, truncated: offset + 8 < matching.length };
}

export async function previewAgendaBlock(ownerId: string, input: Record<string, unknown>) {
  if (!date(input.day) || input.day < todayInChile()) return { error: "Indica hoy o una fecha futura en Chile." };
  if (input.repeat !== undefined && !["none", "daily", "weekly"].includes(String(input.repeat))) return { error: "Repetición inválida." };
  if (input.repeat !== undefined && input.repeat !== "none" && !date(input.until)) return { error: "Indica hasta qué día se repite el bloqueo." };
  const checked = checkBlock({ day: input.day, start: input.start, end: input.end, repeat: input.repeat, until: input.until });
  if (!checked.ok) return { error: checked.error };
  if (input.scope !== "all" && input.scope !== "box" && input.scope !== "professional") return { error: "Confirma si es para toda la agenda, un box o un profesional concreto." };
  if ((input.scope !== "box" && input.boxId !== undefined) || (input.scope !== "professional" && input.professionalId !== undefined)) return { error: "No combines alcances distintos." };
  if (input.scope === "box" && !id(input.boxId)) return { error: "Elige un box válido." };
  const boxId = input.scope === "box" ? input.boxId as number : null;
  const box = boxId === null ? null : (await listBoxes(ownerId)).find(b => b.id === boxId && b.enabled);
  if (boxId !== null && !box) return { error: "Ese box no está habilitado." };
  if (input.scope === "professional" && !id(input.professionalId)) return { error: "Elige un profesional válido." };
  const professionalId = input.scope === "professional" ? input.professionalId as number : null;
  const professional = professionalId === null ? null : await getProfessional(ownerId, professionalId);
  if (professionalId !== null && !professional?.active) return { error: "Ese profesional no está activo en la clínica." };
  // Misma etiqueta neutra que addBlock para que coincidan la vista previa y la relectura.
  let edit: {editBlockId:number;editRevision:string}|undefined;
  let original:AgendaBlock|null=null;
  if(input.editBlockId!==undefined||input.editRevision!==undefined){
    if(!id(input.editBlockId)||typeof input.editRevision!=="string")return {error:"Consulta el bloqueo antes de editar."};
    original=await getActiveBlock(ownerId,input.editBlockId);
    if(!original||original.day!==checked.day||original.repeat!=="none"||checked.repeat!=="none"||
      original.boxId!==boxId||(original.professionalId??null)!==professionalId||
      await revisionOf(original,await blockLabel(ownerId,original))!==input.editRevision)
      return {error:"El bloqueo cambió o no corresponde al día y alcance. Consulta nuevamente."};
    edit={editBlockId:original.id,editRevision:input.editRevision};
  }
  const reason = clean(input.reason===undefined?original?.reason:input.reason, 120) || "Bloqueado", note = clean(input.note===undefined?original?.note:input.note, 500);
  const block: AgendaBlock = { id: 0, boxId, ...(professionalId === null ? {} : { professionalId }), day: checked.day, start: checked.start, end: checked.end, repeat: checked.repeat, until: checked.until, reason, note };
  const boxName = professional ? "Profesional: " + professional.name : box?.name ?? "Toda la agenda";
  const agenda = await loadAgendaRange(ownerId, addDays(block.day, -1), block.until ?? block.day);
  const affected = agenda.rows.filter(row => row.status !== "cancelada" && row.status !== "reagendada" &&
    Boolean(appointmentBlockingBlock([block], { day: row.day, time: row.start, minutes: row.minutes, boxId: row.boxId ?? boxId, professionalId: row.professionalId })))
    .map(row => ({ ref: row.key, day: row.day, time: row.start, minutes: row.minutes, name: row.patientName.slice(0, 180), possible: (boxId !== null && row.boxId === null) || (professionalId !== null && row.professionalId == null) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time) || a.ref.localeCompare(b.ref));
  const googleCheck = agenda.googleChecked ? "live_enabled_calendars" : "imported_only";
  const normalized = { ...edit, day: block.day, start: block.start, end: block.end, scope: input.scope, ...(boxId === null ? {} : { boxId }), ...(professionalId === null ? {} : { professionalId }), reason, note, repeat: block.repeat, ...(block.until ? { until: block.until } : {}), boxName };
  const previewToken = await fingerprint([ownerId, normalized, affected, googleCheck]);
  return { ready: true as const, normalized, previewToken, affectedCount: affected.length, affected: affected.slice(0, 10), affectedTruncated: affected.length > 10, googleCheck, note: "Las citas existentes se mantienen. Los eventos sin box o profesional conocido se consideran posibles afectados cuando corresponde. El bloqueo se sincroniza con Google Calendar si hay una cuenta con permiso de escritura." };
}

type Retain = (task:Promise<unknown>)=>void;
// La cola persistente de agenda_block_google_sync conserva los reintentos.
// El recibo acredita solo la lectura local. Nunca publicar «sincronizado» por anticipado.
export function afterVerification(owner:string,id:number,verified:boolean,retain?:Retain){
  if(verified){
    const job=syncAgendaBlock(owner,id).catch(()=>"pendiente" as const);
    try{retain?.(job);}catch{/* El cambio local ya se verificó. La cola sigue pendiente. */}
  }
  return "pendiente" as const;
}
export async function createAgendaBlock(ownerId: string, input: Record<string, unknown>, retain?:Retain) {
  if (input.confirmed !== true) return { saved: false, needsConfirmation: true, message: "Confirma el bloqueo después de revisar su impacto." };
  const preview = await previewAgendaBlock(ownerId, input);
  if (!("ready" in preview) || preview.ready !== true) return { saved: false, ...preview };
  if (input.previewToken !== preview.previewToken || input.boxName !== preview.normalized.boxName) return { saved: false, needsReview: true, nextQuestion: "La agenda cambió. ¿Confirmas la nueva propuesta después de revisarla?", message: "La propuesta o la agenda cambió. Revisa de nuevo y pide una nueva confirmación.", preview };
  let previous:AgendaBlock|null=null;
  if(preview.normalized.editBlockId){
    previous=await getActiveBlock(ownerId,preview.normalized.editBlockId);
    if(!previous||await revisionOf(previous,preview.normalized.boxName)!==preview.normalized.editRevision)
      return {saved:false,error:"El bloqueo cambió. Actualiza la agenda."};
  }
  const result = previous ? await editBlock(ownerId,previous,preview.normalized) : await addBlock(ownerId, { ...preview.normalized, boxId: preview.normalized.boxId ?? null }, true);
  if (!result.ok) return { saved: false, error: result.error };
  const actual = await getActiveBlock(ownerId, result.block.id);
  const verified = Boolean(actual && JSON.stringify(actual) === JSON.stringify(result.block));
  const googleSync = afterVerification(ownerId,result.block.id,verified,retain);
  return { saved: true, verified, ...(previous?{edited:true}:{}), block: actual ?? result.block, affectedCount: preview.affectedCount, googleSync, ...(verified ? {} : { verificationFailed: true }) };
}

export async function removeAgendaBlock(ownerId: string, input: Record<string, unknown>, retain?:Retain) {
  if (!id(input.blockId)) return { removed: false, reason: "unlock_identity", error: "Elige un bloqueo concreto de list_agenda_blocks." };
  const actual = await getActiveBlock(ownerId, input.blockId);
  if (!actual) return { removed: false, reason: "unlock_absent", error: "No se encontró ese bloqueo activo. Consulta la agenda." };
  const boxName = await blockLabel(ownerId, actual);
  if (input.revision !== await revisionOf(actual, boxName) || input.day !== actual.day || input.start !== actual.start || input.end !== actual.end || input.reason !== actual.reason || input.repeat !== actual.repeat || (input.until ?? null) !== actual.until || input.boxName !== boxName) return { removed: false, reason: "unlock_revision", error: "El bloqueo cambió o no coincide. Vuelve a listarlo." };
  const occurrence = input.removeScope === "occurrence";
  if (occurrence) {
    if (actual.repeat === "none" || !date(input.occurrenceDay) || input.occurrenceDay < todayInChile() || !blockOccursOn(actual, input.occurrenceDay)) return { removed: false, reason: "unlock_date", error: "Selecciona una fecha futura que pertenezca a la serie activa y aún esté bloqueada." };
  } else if (input.removeScope !== (actual.repeat === "none" ? "single" : "series") || input.occurrenceDay !== undefined) return { removed: false, reason: "unlock_scope", error: "Confirma el alcance exacto del desbloqueo." };
  if (input.confirmed !== true) return { removed: false, needsConfirmation: true, message: "Confirma el desbloqueo exacto." };
  if (occurrence && date(input.occurrenceDay)) {
    const day = input.occurrenceDay;
    const removed = await skipBlockOccurrence(ownerId, actual, day);
    if (!removed) return { removed: false, reason: "unlock_revision", error: "El bloqueo cambió. Consulta de nuevo la serie." };
    const after = await getActiveBlock(ownerId, actual.id);
    const verified = Boolean(after && after.excludedDays?.includes(day) && !blockOccursOn(after, day));
    const googleSync = afterVerification(ownerId,actual.id,verified,retain);
    return { removed, saved: removed, verified, blockId: actual.id, occurrenceDay: day, seriesPreserved: Boolean(after), googleSync, ...(verified ? {} : { verificationFailed: true, reason: "unlock_receipt" }) };
  }
  const removed = await removeBlock(ownerId, actual.id);
  const verified = removed && !(await getActiveBlock(ownerId, actual.id));
  const googleSync = afterVerification(ownerId,actual.id,verified,retain);
  return { removed, saved: removed, verified, blockId: actual.id, googleSync, ...(!removed ? {reason:"unlock_revision",error:"El bloqueo cambió. Consulta su estado."} : {}), ...(removed && !verified ? { verificationFailed: true, reason: "unlock_receipt" } : {}) };
}
