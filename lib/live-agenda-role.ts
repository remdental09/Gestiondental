/** Agenda operations have the same team access as the manual agenda.
 * Clinical writes remain on the author-aware paths.
 */
const AGENDA_WRITES = new Set([
  "create_appointment", "move_app_appointment", "cancel_app_appointment",
  "cancel_agenda_event", "move_agenda_event", "set_appointment_status",
  "create_agenda_block", "remove_agenda_block", "set_agenda_block_reason",
]);
export function canUseLiveAgendaWrite(role: string, name: string): boolean {
  return (role === "titular" || role === "admin" || role === "dentista") && AGENDA_WRITES.has(name);
}
export function liveAgendaAuditKind(name: string, result: unknown): string | null {
  if (!AGENDA_WRITES.has(name) || !result || typeof result !== "object" || Array.isArray(result)) return null;
  const value = result as Record<string, unknown>;
  if (value.error || value.needsConfirmation || value.needsOverlapConfirmation || value.needsBoxSelection) return null;
  if(name==="create_agenda_block"&&value.edited===true&&value.verified===true&&value.saved===true)return "niza.agenda.edit_agenda_block";
  if (value.created === true || value.changed === true || value.done === true || value.saved === true || value.ok === true || value.removed === true) return "niza.agenda." + name;
  return null;
}
