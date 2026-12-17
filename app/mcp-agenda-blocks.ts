import { addBlock, getActiveBlock, listBlocks, removeBlock } from "@/app/agenda-box-db";
import { listBoxes } from "@/app/box-db";
import { loadAgendaRange, todayInChile } from "@/app/mcp-agenda";
import { addDays, appointmentBlockingBlock, blockOccursOn, checkBlock, type AgendaBlock } from "@/lib/agenda-box";

const date = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + "T12:00:00Z")) && new Date(v + "T12:00:00Z").toISOString().slice(0, 10) === v;
const id = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const clean = (v: unknown, max: number) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const readAnnotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const writeAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
const rangeProps = { from: { type: "string", description: "Fecha inicial AAAA-MM-DD, Chile" }, to: { type: "string", description: "Fecha final AAAA-MM-DD, inclusive" }, offset: { type: "integer", minimum: 0 } };
const blockProps = {
  day: { type: "string", description: "Primer día AAAA-MM-DD, Chile" },
  start: { type: "string", description: "Hora inicial HH:MM. Día completo: 00:00" },
  end: { type: "string", description: "Hora final HH:MM. Día completo: 24:00" },
  scope: { type: "string", enum: ["all", "box"], description: "all solo si el profesional pide bloquear toda la agenda de la clínica; box para un box concreto. No adivinar." },
  boxId: { type: "integer", description: "ID real del box cuando scope=box; consulta list_agenda_blocks para conocer los boxes" },
  reason: { type: "string", description: "Motivo explícito dictado por el profesional, obligatorio" },
  note: { type: "string" },
  repeat: { type: "string", enum: ["none", "daily", "weekly"], description: "daily para varios días consecutivos; weekly cada semana" },
  until: { type: "string", description: "Último día de la repetición AAAA-MM-DD" },
};
const required = ["day", "start", "end", "scope", "reason"];
export const agendaBlockTools = [
  { name: "list_agenda_blocks", title: "Consultar bloqueos de agenda", description: "Lista bloqueos activos que ocurren en el rango y los boxes del espacio. Cada bloqueo incluye su revisión y el alcance exacto. Sigue nextOffset. No modifica agenda.", inputSchema: { type: "object", properties: rangeProps, required: ["from", "to"], additionalProperties: false }, annotations: readAnnotations },
  { name: "preview_agenda_block", title: "Revisar bloqueo y citas afectadas", description: "Antes de bloquear, valida motivo, fechas, horas y alcance. Muestra cantidad de citas o eventos afectados sin cancelarlos y devuelve previewToken. Informa si Google solo se comprobó por copia importada. No escribe.", inputSchema: { type: "object", properties: blockProps, required, additionalProperties: false }, annotations: readAnnotations },
  { name: "create_agenda_block", title: "Bloquear agenda", description: "Usa exactamente los datos normalizados de preview_agenda_block, su previewToken y boxName. Informa antes si hay citas afectadas y que ninguna se cancela ni se mueve. Pide autorización expresa; si cambió la agenda, vuelve a revisar y confirmar. No crea eventos Google.", inputSchema: { type: "object", properties: { ...blockProps, boxName: { type: "string" }, previewToken: { type: "string" }, confirmed: { type: "boolean" } }, required: [...required, "boxName", "previewToken", "confirmed"], additionalProperties: false }, annotations: writeAnnotations },
  { name: "remove_agenda_block", title: "Desbloquear agenda", description: "Primero lista bloqueos. Selecciona el ID y revisión exactos; copia fecha, horas, motivo, nombre del box, repetición y término del bloqueo listado. Si es recurrente solo permite retirar toda la serie con autorización expresa; no uses esta herramienta para retirar una sola ocurrencia o un tramo. No cambia citas ni Google.", inputSchema: { type: "object", properties: { blockId: { type: "integer" }, revision: { type: "string" }, removeScope: { type: "string", enum: ["single", "series"] }, day: blockProps.day, start: blockProps.start, end: blockProps.end, reason: blockProps.reason, repeat: blockProps.repeat, until: blockProps.until, boxName: { type: "string" }, confirmed: { type: "boolean" } }, required: ["blockId", "revision", "removeScope", "day", "start", "end", "reason", "repeat", "boxName", "confirmed"], additionalProperties: false }, annotations: writeAnnotations },
];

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
  if (input.removeScope !== (actual.repeat === "none" ? "single" : "series")) return { removed: false, error: "Confirma el alcance. Esta función solo puede retirar toda una serie recurrente, no una ocurrencia." };
  if (input.confirmed !== true) return { removed: false, needsConfirmation: true, message: "Confirma el desbloqueo exacto." };
  const removed = await removeBlock(ownerId, actual.id);
  const verified = removed && !(await getActiveBlock(ownerId, actual.id));
  return { removed, saved: removed, verified, blockId: actual.id, googleSync: "not_supported", ...(removed && !verified ? { verificationFailed: true } : {}) };
}
