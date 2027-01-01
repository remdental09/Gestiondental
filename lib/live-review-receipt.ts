/** Comprobante efímero de revisión clínica, sin texto ni datos personales persistidos.
 * La UI y Niza comparten la misma relectura; un clic o un HTTP 200 no prueban guardado.
 */
export type ReviewStage = "correction_pending" | "processing" | "proposal" | "awaiting_review" | "saving" | "verified" | "partial" | "uncertain" | "failed";
export type ReviewReceipt = {
  checkedSteps?: ("odontograma"|"pago"|"cita"|"presupuesto")[];
  reviewId: string; stage: ReviewStage; saved: boolean; verified: boolean; partial?: boolean;
  evolutionId?: number; pendingCount?: number; noteOnly?: boolean; message: string;
};
type NoteIdentity = { id?: number; title: string; body: string; clinicalDate?: string };
export function exactReviewNote(note: NoteIdentity | null, expectedDate: string, patientId: number, notes: readonly (NoteIdentity & {patientId: number; status?: string})[]): number | undefined {
  if (!note?.id || !Number.isSafeInteger(note.id) || note.id <= 0) return undefined;
  const found = notes.find(row => row.id === note.id && row.patientId === patientId && row.status !== "anulada" && row.title === note.title && row.body === note.body && row.clinicalDate === expectedDate);
  return found?.id;
}
export function completeReviewReceipt(reviewId: string, evolutionId: number | undefined, allVerified: boolean, pendingCount: number): ReviewReceipt {
  if (!evolutionId) return {reviewId,stage:"uncertain",saved:false,verified:false,pendingCount,message:"No se pudo verificar la evolución por ID, ficha, fecha y texto. Revisa la ficha antes de reintentar; puede haber escrituras parciales."};
  if (!allVerified || pendingCount > 0) return {reviewId,stage:"partial",saved:true,verified:false,partial:true,evolutionId,pendingCount,message:"La evolución se guardó y se releyó. Hay datos estructurados pendientes o no verificados; no repitas el guardado sin revisar."};
  return {reviewId,stage:"verified",saved:true,verified:true,evolutionId,pendingCount:0,message:"Evolución y cambios aceptados guardados y verificados mediante relectura de la ficha."};
}
/** A deliberate note-only save is verified for its authorized scope; no structured write was attempted. */
export function completeNoteOnlyReceipt(reviewId: string, evolutionId: number | undefined): ReviewReceipt {
  if (!evolutionId) return completeReviewReceipt(reviewId,undefined,false,0);
  return {reviewId,stage:"verified",saved:true,verified:true,noteOnly:true,evolutionId,pendingCount:0,message:"Evolución guardada y releída (solo la nota; sin cambios en el odontograma ni campos estructurados)."};
}
export function reviewStatusOutput(receipt: ReviewReceipt): Record<string,unknown> {
  const {stage,...rest}=receipt;
  // Los pasos normales no deben aparecer como fallos de ejecución.
  if (stage==="processing" || stage==="saving" || stage==="awaiting_review") return {found:true,...rest,stage,inProgress:true};
  if (stage==="correction_pending") return {found:true,...rest,stage,prepared:false,transcriptPreserved:true};
  if (stage==="proposal") return {found:true,...rest,stage,prepared:true};
  if (stage==="uncertain" || stage==="failed") return {found:true,...rest,stage,verificationFailed:true};
  return {found:true,...rest,stage};
}

/** Tras guardar por voz, ¿se cierra sola la ventana del dictado? Solo si quedó guardada (verificada o con cambios pendientes):
 * si la escritura quedó dudosa o falló, la ventana sigue abierta para revisarla. */
export const voiceSavedClosesWindow = (stage: ReviewReceipt["stage"]): boolean => stage === "verified" || stage === "partial";
