/**
 * «Borrar todo en una pieza evolucionada»: si la pieza queda sin nada registrado, se puede quitar también su evolución.
 * Regla estricta, porque borra: solo salen las notas que la app creó PARA esa pieza (dictado de la pieza o «Evolucionar pieza»,
 * reconocidas por su título exacto) y que no nombran ni cambiaron otra. Cualquier nota escrita de otra forma se conserva.
 * Lógica pura, compartida por pantalla y servidor.
 */
import { KIND_LABEL } from "./tooth-evolve.ts";
import type { OdontogramData, ToothHistoryEvent } from "../app/clinical-data.ts";

export type ClearableNote = { id: number; title: string; body: string; status?: string | null; diagnoses?: Array<{ tooth: number | null }> };

/** Sin estado, lesión, corona, causa de ausencia ni hallazgo en ninguna cara («sin lesión visible» es un hallazgo). */
export function isToothBlank(chart: OdontogramData, tooth: number): boolean {
  const status = chart.teeth[tooth];
  return (!status || status === "Sin hallazgos")
    && !chart.extras?.[tooth]?.length
    && !chart.crowns?.[tooth]
    && !chart.missingReason?.[tooth]
    && Object.values(chart.surfaces[tooth] ?? {}).every(face => !face || face.condition === "not_examined");
}

const TOOTH_TITLE = [
  /^(?:Procedimiento realizado|Evolución clínica) · pieza chilena \d{1,2} \(FDI ([1-8])\.([1-8])\)$/,
  new RegExp(`^Pieza FDI ([1-8])\\.([1-8]) · (?:Evolución|${Object.values(KIND_LABEL).map(label => label.replace(/[()]/g, "\\$&")).join("|")})$`),
];

/** La pieza para la que la app creó la nota, o null si no es una nota de pieza. */
export function toothOfTitle(title: string): number | null {
  for (const pattern of TOOTH_TITLE) {
    const found = pattern.exec(title.trim());
    if (found) return Number(found[1]) * 10 + Number(found[2]);
  }
  return null;
}

/** Cualquier cosa del texto que pueda ser otra pieza: «2.3», «FDI 23», «pieza 23», «diente 23». Ante la duda, la nota se conserva. */
const mentioned = (text: string) => [
  ...text.matchAll(/(?<![\d.,])([1-8])\.([1-8])(?!\d)/g),
  ...text.matchAll(/\b(?:FDI|piezas?(?!\s+chilena)|dientes?)\s*:?\s*([1-8])([1-8])(?![\d.,])/gi),
].map(found => Number(found[1]) * 10 + Number(found[2]));

/** `own`: notas solo de esta pieza (se pueden quitar). `kept`: la nombran, pero se conservan. */
export function toothNotes<T extends ClearableNote>(notes: T[], tooth: number, history: ToothHistoryEvent[] = []): { own: T[]; kept: T[] } {
  const own: T[] = [], kept: T[] = [];
  for (const note of notes) {
    if (note.status === "anulada") continue;
    const named = [...mentioned(`${note.title}\n${note.body}`), ...(note.diagnoses ?? []).flatMap(item => item.tooth === null ? [] : [item.tooth])];
    const onlyThis = toothOfTitle(note.title) === tooth
      && named.every(item => item === tooth)
      && history.every(event => event.sourceEvolutionId !== note.id || event.tooth === tooth);
    if (onlyThis) own.push(note);
    else if (named.includes(tooth)) kept.push(note);
  }
  return { own, kept };
}

/** Hitos de la pieza que salen: los hechos a mano y los de las notas que se quitan. Los de otras evoluciones se conservan. */
export function removableEvents(chart: OdontogramData, tooth: number, ownNoteIds: number[]): ToothHistoryEvent[] {
  const own = new Set(ownNoteIds);
  return (chart.history ?? []).filter(event => event.tooth === tooth && (event.sourceEvolutionId === undefined || own.has(event.sourceEvolutionId)));
}
