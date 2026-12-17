import { addBlock, getActiveBlock, listBlocks, removeBlock, skipBlockOccurrence } from "@/app/agenda-box-db";
import { listBoxes } from "@/app/box-db";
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
  return block.boxId === null ? "Toda la agenda" : (await listBoxes(ownerId)).find(b => b.id === block.boxId)?.name ?? "Box " + block.boxId;
}
export async function listAgendaBlocks(ownerId: string, input: Record<string, unknown>) {
  const { from, to } = input;
  const offset = input.offset ?? 0;
  if (!date(from) || !date(to) || to < from || to > addDays(from, 365) || typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) return { error: "Indica un rango válido de hasta 366 días y una página válida." };
  const [blocks, boxes] = await Promise.all([listBlocks(ownerId, from, to), listBoxes(ownerId)]);
  if (blocks.length >= 500) return { error: "Demasiados bloqueos para certificar el rango completo. Consulta un intervalo menor." };
  const matching = blocks.filter(b => {
    for (let d = from; d <= to; d = addDays(d, 1)) if (blockOccursOn(b, d)) return true;
    return false;
  });
  const page = await Promise.all(matching.slice(offset, offset + 8).map(async block => {
    const boxName = block.boxId === null ? "Toda la agenda" : boxes.find(b => b.id === block.boxId)?.name ?? "Box " + block.boxId;
    return { ...block, boxName, revision: await revisionOf(block, boxName) };
  }));
  return { blocks: page, boxes: boxes.filter(b => b.enabled).map(({ id, name }) => ({ id, name })), total: matching.length, nextOffset: offset + 8 < matching.length ? offset + 8 : null, truncated: offset + 8 < matching.length };
}

export async function previewAgendaBlock(ownerId: string, input: Record<string, unknown>) {
  if (!date(input.day) || input.day < todayInChile()) return { error: "Indica hoy o una fecha futura en Chile." };
  if (input.repeat !== undefined && !["none", "daily", "weekly"].includes(String(input.repeat))) return { error: "Repetición inválida." };
  if (input.repeat !== undefined && input.repeat !== "none" && !date(input.until)) return { error: "Indica hasta qué día se repite el bloqueo." };
  const checked = checkBlock({ day: input.day, start: input.start, end: input.end, repeat: input.repeat, until: input.until });
  if (!checked.ok) return { error: checked.error };
  if (input.scope !== "all" && input.scope !== "box") return { error: "Confirma si es para toda la agenda o un box concreto." };
  if (input.scope === "all" && input.boxId !== undefined) return { error: "No combines toda la agenda con un box." };
  if (input.scope === "box" && !id(input.boxId)) return { error: "Elige un box válido." };
  const boxId = input.scope === "box" ? input.boxId as number : null;
  const box = boxId === null ? null : (await listBoxes(ownerId)).find(b => b.id === boxId && b.enabled);
  if (boxId !== null && !box) return { error: "Ese box no está habilitado." };
  const reason = clean(input.reason, 120), note = clean(input.note, 500);
  if (!reason) return { error: "Falta el motivo del bloqueo." };
  const block: AgendaBlock = { id: 0, boxId, day: checked.day, start: checked.start, end: checked.end, repeat: checked.repeat, until: checked.until, reason, note };
  const boxName = box?.name ?? "Toda la agenda";
  const agenda = await loadAgendaRange(ownerId, addDays(block.day, -1), block.until ?? block.day);
  const affected = agenda.rows.filter(row => row.status !== "cancelada" && row.status !== "reagendada" &&
    Boolean(appointmentBlockingBlock([block], { day: row.day, time: row.start, minutes: row.minutes, boxId: row.boxId ?? boxId })))
    .map(row => ({ ref: row.key, day: row.day, time: row.start, minutes: row.minutes, name: row.patientName.slice(0, 180), possible: boxId !== null && row.boxId === null }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time) || a.ref.localeCompare(b.ref));
  const googleCheck = agenda.googleChecked ? "live_enabled_calendars" : "imported_only";
  const normalized = { day: block.day, start: block.start, end: block.end, scope: input.scope, ...(boxId === null ? {} : { boxId }), reason, note, repeat: block.repeat, ...(block.until ? { until: block.until } : {}), boxName };
  const previewToken = await fingerprint([ownerId, normalized, affected, googleCheck]);
  return { ready: true as const, normalized, previewToken, affectedCount: affected.length, affected: affected.slice(0, 10), affectedTruncated: affected.length > 10, googleCheck, note: "Las citas existentes se mantienen. Los eventos sin box conocido se consideran posibles afectados. No se crea un bloqueo en Google Calendar." };
}

export async function createAgendaBlock(ownerId: string, input: Record<string, unknown>) {
  if (input.confirmed !== true) return { saved: false, needsConfirmation: true, message: "Confirma el bloqueo después de revisar su impacto." };
  const preview = await previewAgendaBlock(ownerId, input);
  if (!("ready" in preview) || preview.ready !== true) return { saved: false, ...preview };
  if (input.previewToken !== preview.previewToken || input.boxName !== preview.normalized.boxName) return { saved: false, needsReview: true, nextQuestion: "La agenda cambió. ¿Confirmas la nueva propuesta después de revisarla?", message: "La propuesta o la agenda cambió. Revisa de nuevo y pide una nueva confirmación.", preview };
  const result = await addBlock(ownerId, { ...preview.normalized, boxId: preview.normalized.boxId ?? null }, true);
  if (!result.ok) return { saved: false, error: result.error };
  const actual = await getActiveBlock(ownerId, result.block.id);
  const verified = Boolean(actual && JSON.stringify(actual) === JSON.stringify(result.block));
  return { saved: true, verified, block: actual ?? result.block, affectedCount: preview.affectedCount, googleSync: "not_supported", ...(verified ? {} : { verificationFailed: true }) };
}

export async function removeAgendaBlock(ownerId: string, input: Record<string, unknown>) {
  if (!id(input.blockId)) return { removed: false, error: "Elige un bloqueo concreto de list_agenda_blocks." };
  const actual = await getActiveBlock(ownerId, input.blockId);
  if (!actual) return { removed: false, error: "No se encontró ese bloqueo activo. Consulta la agenda." };
  const boxName = await blockLabel(ownerId, actual);
  if (input.revision !== await revisionOf(actual, boxName) || input.day !== actual.day || input.start !== actual.start || input.end !== actual.end || input.reason !== actual.reason || input.repeat !== actual.repeat || (input.until ?? null) !== actual.until || input.boxName !== boxName) return { removed: false, error: "El bloqueo cambió o no coincide. Vuelve a listarlo." };
  const occurrence = input.removeScope === "occurrence";
  if (occurrence) {
    if (actual.repeat === "none" || !date(input.occurrenceDay) || input.occurrenceDay < todayInChile() || !blockOccursOn(actual, input.occurrenceDay)) return { removed: false, error: "Selecciona una fecha futura que pertenezca a la serie activa y aún esté bloqueada." };
  } else if (input.removeScope !== (actual.repeat === "none" ? "single" : "series") || input.occurrenceDay !== undefined) return { removed: false, error: "Confirma el alcance exacto del desbloqueo." };
  if (input.confirmed !== true) return { removed: false, needsConfirmation: true, message: "Confirma el desbloqueo exacto." };
  if (occurrence && date(input.occurrenceDay)) {
    const day = input.occurrenceDay;
    const removed = await skipBlockOccurrence(ownerId, actual, day);
    if (!removed) return { removed: false, error: "El bloqueo cambió. Consulta de nuevo la serie." };
    const after = await getActiveBlock(ownerId, actual.id);
    const verified = Boolean(after && after.excludedDays?.includes(day) && !blockOccursOn(after, day));
    return { removed, saved: removed, verified, blockId: actual.id, occurrenceDay: day, seriesPreserved: Boolean(after), googleSync: "not_supported", ...(verified ? {} : { verificationFailed: true }) };
  }
  const removed = await removeBlock(ownerId, actual.id);
  const verified = removed && !(await getActiveBlock(ownerId, actual.id));
  return { removed, saved: removed, verified, blockId: actual.id, googleSync: "not_supported", ...(removed && !verified ? { verificationFailed: true } : {}) };
}
