/**
 * «Borrar todo en una pieza evolucionada»: si la pieza queda sin nada registrado, se puede quitar también su evolución.
 * Regla estricta, porque borra: solo salen las notas que la app creó PARA esa pieza (dictado de la pieza o «Evolucionar pieza»,
 * reconocidas por su título exacto) y que no nombran ni cambiaron otra. Cualquier nota escrita de otra forma se conserva.
 * Lógica pura, compartida por pantalla y servidor.
 */
import { KIND_LABEL } from "./tooth-evolve.ts";
import { teethInText } from "./dictation/proposal.ts";
import { fdiToChile } from "./tooth-numbering.ts";
import type { OdontogramData, ToothHistoryEvent } from "../app/clinical-data.ts";

export type ClearableNote = { id: number; title: string; body: string; status?: string | null; recordedAt?: string | null; diagnoses?: Array<{ tooth: number | null }> };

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

/**
 * ¿El texto puede estar hablando de otra pieza? Se descuenta lo que sí es de esta (su número) y lo que claramente no es una
 * pieza (montos, fechas, medidas). Cualquier otro número que quede —«la 23», «puente 23-25», «2,3»— hace que la nota se conserve.
 */
export function mayNameAnotherTooth(body: string, tooth: number): boolean {
  const fdi = `${Math.floor(tooth / 10)}\\.${tooth % 10}`, chile = fdiToChile(tooth);
  const rest = body
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, " ")
    .replace(/\$\s*\d[\d.]*|\b\d{1,3}(?:\.\d{3})+\b|\b\d+\s*(?:CLP|pesos)\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:(?:mm|cm|ml|mg|cc)\b|%)/gi, " ")
    .replace(new RegExp(`\\bpiezas?\\s+(?:chilena\\s+)?${chile}(?![\\d.,-])`, "gi"), " ")
    .replace(new RegExp(`(?:\\bFDI\\s*)?(?<![\\d.,-])${fdi}(?![\\d]|[.,-]\\d)`, "gi"), " ");
  return /(?<![A-Za-z\d])\d/.test(rest) || teethInText(rest).some(item => item !== tooth);
}

const namesTooth = (text: string, tooth: number) => new RegExp(`(?<![\\d.,])${Math.floor(tooth / 10)}\\.${tooth % 10}(?!\\d)`).test(text);

/** `own`: notas solo de esta pieza (se pueden quitar). `kept`: la nombran, pero se conservan. */
export function toothNotes<T extends ClearableNote>(notes: T[], tooth: number, history: ToothHistoryEvent[] = []): { own: T[]; kept: T[] } {
  const own: T[] = [], kept: T[] = [];
  for (const note of notes) {
    if (note.status === "anulada") continue;
    const tagged = (note.diagnoses ?? []).flatMap(item => item.tooth === null ? [] : [item.tooth]);
    const onlyThis = toothOfTitle(note.title) === tooth
      && tagged.every(item => item === tooth)
      && !mayNameAnotherTooth(note.body, tooth)
      && history.every(event => event.sourceEvolutionId !== note.id || event.tooth === tooth);
    if (onlyThis) own.push(note);
    else if (toothOfTitle(note.title) === tooth || tagged.includes(tooth) || namesTooth(`${note.title}\n${note.body}`, tooth)) kept.push(note);
  }
  return { own, kept };
}

/**
 * Hitos de la pieza que salen: los hechos a mano y los de las notas que se quitan. Se conservan los de otras evoluciones,
 * incluidos los del dictado de pieza, que se guardan sin vínculo unos instantes antes que su nota.
 */
export function removableEvents(chart: OdontogramData, tooth: number, ownNoteIds: number[], notes: ClearableNote[] = []): ToothHistoryEvent[] {
  const own = new Set(ownNoteIds);
  const stayed = notes.filter(note => !own.has(note.id) && note.recordedAt).map(note => Date.parse(note.recordedAt!));
  const dictatedWithStayed = (at: string) => stayed.some(noteAt => noteAt - Date.parse(at) >= 0 && noteAt - Date.parse(at) <= 10_000);
  return (chart.history ?? []).filter(event => event.tooth === tooth
    && (event.sourceEvolutionId === undefined ? !dictatedWithStayed(event.recordedAt) : own.has(event.sourceEvolutionId)));
}
