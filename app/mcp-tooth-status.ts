import { and, eq } from "drizzle-orm";
import { applyStatusToChart, isEruptionStatus, isLesionStatus, lesionBlockedError, lesionBlocker, pruneChartExtras, removeLesionFromChart } from "@/lib/tooth-status";
import { formatFdi, type OdontogramData } from "@/app/clinical-data";
import { appendToothHistory, toothHistorySnapshot } from "@/app/odontogram-history";
import { getDb } from "@/db";
import { toothStatuses } from "@/db/schema";

/** Call only after the patient and owner identity have been verified. */
export type ToothStatusDetails = { remove?: boolean; crownMaterial?: string; crownShade?: string; missingReason?: "caries" | "other" | "unknown" };
const CROWNED = new Set(["Corona", "Implante", "Implante con pilar"]);
const LOST = new Set(["Ausente", "Indicación de exodoncia", "Implante", "Implante con pilar"]);

export async function persistMcpToothStatus(ownerId: string, patientId: number, tooth: number, status: string, details: ToothStatusDetails = {}, expectedVersion?: unknown) {
  const db = getDb();
  const [old] = await db.select().from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
  if (expectedVersion !== undefined && expectedVersion !== (old?.updatedAt ?? null))
    return { saved:false, concurrentChange:true, message:"El odontograma cambió. Relee la ficha antes de continuar." };
  let raw: unknown;
  try { raw = old ? JSON.parse(old.data) : {}; }
  catch { return { saved: false, error: "El odontograma existente no se pudo leer con seguridad; no se modificó." }; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { saved: false, error: "El odontograma existente no tiene un formato válido; no se modificó." };
  const source = raw as Record<string, unknown>;
  for (const key of ["teeth", "surfaces", "missingReason", "crowns"]) {
    const value = source[key];
    if (value != null && (typeof value !== "object" || Array.isArray(value))) return { saved: false, error: "El odontograma existente tiene datos inválidos; no se modificó." };
  }
  if (source.history != null && !Array.isArray(source.history)) return { saved: false, error: "El historial del odontograma no se pudo leer; no se modificó." };
  const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const teeth = { ...record(source.teeth) } as Record<number, string>;
  // Fichas antiguas pueden guardar los estados en claves FDI directamente en la raíz.
  for (const [key, value] of Object.entries(source)) if (/^\d{2}$/.test(key) && typeof value === "string" && !(key in teeth)) teeth[Number(key)] = value;
  const data: OdontogramData = {
    teeth,
    surfaces: { ...record(source.surfaces) } as OdontogramData["surfaces"],
    missingReason: { ...record(source.missingReason) } as OdontogramData["missingReason"],
    crowns: { ...record(source.crowns) } as NonNullable<OdontogramData["crowns"]>,
    ...(source.extras != null ? { extras: { ...record(source.extras) } as NonNullable<OdontogramData["extras"]> } : {}),
    history: Array.isArray(source.history) ? [...source.history] as NonNullable<OdontogramData["history"]> : [],
  };
  const crown = data.crowns?.[tooth];
  if (crown != null && (typeof crown !== "object" || Array.isArray(crown))) return { saved: false, error: "El detalle de corona no se pudo leer; no se modificó." };
  if (details.remove) {
    // Quitar un estado o lesión: solo si la pieza lo tiene (principal o adicional); el «antes» queda en el historial.
    const has = data.teeth[tooth] === status || (data.extras?.[tooth] ?? []).includes(status);
    if (!has) return { saved: false, error: `La pieza ${formatFdi(tooth)} no tiene «${status}»; relee el odontograma.` };
  } else if (details.crownMaterial && !CROWNED.has(status)) return { saved: false, invalidFields: ["Material de la corona"], error: "El material va con Corona, Implante o Implante con pilar." };
  else if (details.missingReason && !LOST.has(status)) return { saved: false, invalidFields: ["Causa de la ausencia"], error: "La causa va con Ausente, Indicación de exodoncia o Implante." };
  const blocker = !details.remove && isLesionStatus(status) ? lesionBlocker(data.teeth[tooth]) : null;
  if (blocker) return { saved: false, error: lesionBlockedError(status, blocker) };
  const before = toothHistorySnapshot(data, tooth);
  if (details.remove) removeLesionFromChart(data, tooth, status); else applyStatusToChart(data, tooth, status);
  const effective = details.remove ? data.teeth[tooth] ?? "Sin hallazgos" : isLesionStatus(status) && data.teeth[tooth] ? data.teeth[tooth] : status;
  // Una pieza que aún no sale o que ya se recambió no conserva caras, corona, lesiones ni causa de pérdida (el «antes» queda en el historial).
  if (isEruptionStatus(effective)) { delete data.surfaces[tooth]; delete data.missingReason[tooth]; }
  if (effective === "Corona" && data.crowns?.[tooth]) data.crowns[tooth] = { ...data.crowns[tooth], foundation: "tooth" };
  else if (!(effective === "Implante" && data.crowns?.[tooth]?.foundation === "implant") && !(effective === "Implante con pilar" && data.crowns?.[tooth])) delete data.crowns?.[tooth];
  if (details.crownMaterial && CROWNED.has(effective)) {
    data.crowns = data.crowns ?? {};
    data.crowns[tooth] = { material: details.crownMaterial, shade: details.crownShade ?? data.crowns[tooth]?.shade ?? "", source: "manual", foundation: effective === "Corona" ? "tooth" : "implant" };
  }
  if (details.missingReason && LOST.has(effective)) data.missingReason[tooth] = details.missingReason;
  pruneChartExtras(data);
  const updatedAt = new Date().toISOString();
  const title = details.remove ? "Estado quitado: " + status : status === "Sin hallazgos" ? "Estado registrado: sin hallazgos" : "Estado actualizado: " + status + (details.crownMaterial ? ` (${details.crownMaterial})` : "");
  appendToothHistory(data, tooth, "status", before, { recordedAt: updatedAt, source: "manual", title });
  const preserved: Record<string, unknown> = { ...source, ...data };
  // Evita que la lectura de fichas antiguas resucite un estado eliminado o corregido.
  delete preserved[String(tooth)];
  const serialized = JSON.stringify(preserved);
  // No sobrescribir cambios de otra sesión que llegaron después de nuestra lectura.
  const changed = old
    ? await db.update(toothStatuses).set({ data: serialized, updatedAt }).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId), eq(toothStatuses.data, old.data))).returning({ patientId: toothStatuses.patientId })
    : await db.insert(toothStatuses).values({ ownerId, patientId, data: serialized, updatedAt }).onConflictDoNothing({ target: toothStatuses.patientId }).returning({ patientId: toothStatuses.patientId });
  if (!changed.length) return { saved: false, concurrentChange: true, message: "El odontograma cambió en otra sesión; vuelve a leerlo antes de reintentar." };
  const [verified] = await db.select({ data: toothStatuses.data }).from(toothStatuses).where(and(eq(toothStatuses.ownerId, ownerId), eq(toothStatuses.patientId, patientId))).limit(1);
  if (!verified || verified.data !== serialized) return { saved: false, verificationFailed: true, message: "No se pudo verificar el odontograma; relee la ficha antes de reintentar." };
  return { saved: true, verified: true, ...(expectedVersion !== undefined ? {chartVersion:updatedAt} : {}), patientId, toothFDI: tooth, toothFDILabel: formatFdi(tooth), status, ...(details.remove ? { removed: true } : {}), ...(data.crowns?.[tooth] ? { crown: data.crowns[tooth] } : {}), ...(data.missingReason[tooth] ? { missingReason: data.missingReason[tooth] } : {}), odontogram: preserved };
}
