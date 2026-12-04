/**
 * «Borrar todo en una pieza evolucionada»: si la pieza queda sin nada registrado, se quita también su evolución.
 * Solo se quitan las evoluciones de la ficha que tratan únicamente esa pieza (su título la nombra y no nombra otra);
 * las que además tratan otras piezas, o son notas generales, se conservan. Lógica pura, compartida por pantalla y servidor.
 */
import { procedureSessions, teethOfNote } from "./tooth-evolution-milestones.ts";
import type { OdontogramData } from "../app/clinical-data.ts";

export type ClearableNote = { id: number; title: string; body: string; status?: string; diagnoses?: Array<{ tooth: number | null }> };

/** Sin estado, lesión, corona, causa de ausencia ni hallazgo en ninguna cara. */
export function isToothBlank(chart: OdontogramData, tooth: number): boolean {
  const status = chart.teeth[tooth];
  return (!status || status === "Sin hallazgos")
    && !chart.extras?.[tooth]?.length
    && !chart.crowns?.[tooth]
    && !chart.missingReason?.[tooth]
    && Object.values(chart.surfaces[tooth] ?? {}).every(face => !face || face.condition === "sound" || face.condition === "not_examined");
}

/** `own`: evoluciones solo de esta pieza (se pueden quitar). `shared`: la nombran junto a otras o de paso (se conservan). */
export function toothNotes<T extends ClearableNote>(notes: T[], tooth: number): { own: T[]; shared: T[] } {
  const own: T[] = [], shared: T[] = [];
  for (const note of notes) {
    if (note.status === "anulada") continue;
    const titled = teethOfNote({ title: note.title, body: "" });
    const others = [...procedureSessions(note.body).map(session => session.tooth), ...(note.diagnoses ?? []).flatMap(item => item.tooth === null ? [] : [item.tooth])];
    if (titled.length === 1 && titled[0] === tooth && others.every(item => item === tooth)) own.push(note);
    else if (others.includes(tooth) || teethOfNote(note).includes(tooth)) shared.push(note);
  }
  return { own, shared };
}

/** El odontograma sin los hitos de esa pieza; se conservan los que vienen de una evolución que no se quita. */
export function withoutToothHistory(chart: OdontogramData, tooth: number, keptNoteIds: number[]): OdontogramData {
  const kept = new Set(keptNoteIds);
  return { ...chart, history: (chart.history ?? []).filter(event => event.tooth !== tooth || (event.sourceEvolutionId !== undefined && kept.has(event.sourceEvolutionId))) };
}
