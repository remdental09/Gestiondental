import { isFdiTooth } from "./tooth-numbering.ts";

export const CLINICAL_IMAGE_KINDS = ["Radiografía","Captura CBCT","Foto ortodoncia","RX ortodoncia","RX endodoncia","Producto biomédico","Foto clínica","Examen médico","Pase médico"] as const;
export function cleanImageMetadata(input: Record<string, unknown>): { kind: string; tooth: number | null; note: string } | null {
  if (typeof input.kind !== "string" || !(CLINICAL_IMAGE_KINDS as readonly string[]).includes(input.kind) ||
      input.kind === "Producto biomédico" || typeof input.note !== "string" || input.note.length > 2000 ||
      !(input.tooth === null || (typeof input.tooth === "number" && isFdiTooth(input.tooth)))) return null;
  return { kind: input.kind, tooth: input.tooth as number | null, note: input.note.trim() };
}
