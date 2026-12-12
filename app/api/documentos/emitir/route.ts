import { and, eq } from "drizzle-orm";
import { ensureDocumentIssuanceColumns } from "@/app/document-issuance-db";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { isStaffRole } from "@/lib/role-policy";
import { clinicalReviewer } from "@/lib/pharmacology-validation";
import { loadRxSnapshot, issueReviewedRx } from "@/app/pharmacology-issuance-db";
import { screenRx, rxFingerprint, parseRxDecision } from "@/lib/pharmacology-issuance";
import { santiagoToday } from "@/lib/dictation/spoken";
import { getDb } from "@/db";
import { patientDocuments } from "@/db/schema";
import { habilitacionNoun, requiresHabilitacionQr, isPrescriptionKind } from "@/lib/clinical-documents";
import { documentHash, newVerifyToken } from "@/lib/document-verification";
import { loadApprovedRegistrations, loadRegistration, publicRegistration } from "@/app/prestador-db";
import { loadProfileTitles } from "@/app/clinician-profile-db";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

/** Emite un borrador: queda bloqueado, con código de verificación (QR) y huella de su contenido. Si reemplaza a otro emitido, ese pasa a «reemplazado». */
export async function POST(request: Request) {
  await ensureDocumentIssuanceColumns();
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión para emitir documentos.", 401);
  if (isStaffRole(spaceRoleOf(user))) return fail("Acceso no permitido.", 403);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  const body = await request.json().catch(() => null) as { id?: unknown; rxReview?: unknown } | null;
  const id = Number(body?.id);
  if (!Number.isSafeInteger(id) || id < 1) return fail("Documento no válido.");
  try {
    const db = getDb();
    const [doc] = await db.select().from(patientDocuments).where(and(eq(patientDocuments.id, id), eq(patientDocuments.ownerId, user.userId))).limit(1);
    if (!doc) return fail("Documento no encontrado.", 404);
    // La habilitación (y su QR) acompaña al documento en la respuesta, para que la vista e impresión la tengan sin recargar.
    const withRegistration = async <T extends { createdBy: string }>(row: T) => ({ ...row, registration: (await loadApprovedRegistrations([row.createdBy]).catch(() => new Map())).get(row.createdBy) ?? null, authorTitle: (await loadProfileTitles([row.createdBy]).catch(() => new Map())).get(row.createdBy) ?? null });
    if (doc.verifyToken && doc.issuedAt) return Response.json({ document: await withRegistration(doc), replacedId: doc.replacesId ?? null }, { headers: { "Cache-Control": "no-store" } });
    // Receta y consentimiento solo los emite un prestador individual habilitado, con el QR de la Superintendencia de Salud.
    if (requiresHabilitacionQr(doc.kind)) {
      const reg = await loadRegistration(doc.createdBy).catch(() => null);
      const noun = habilitacionNoun(doc.kind).emitir;
      if (reg?.status !== "aprobado") return fail(`Para emitir ${noun}, sube tu certificado de inscripción de la Superintendencia de Salud y espera su aprobación.`, 403);
      if (!publicRegistration(reg).qrUrl) return fail(`Para emitir ${noun} falta el QR de tu certificado de la Superintendencia. Vuelve a subir el certificado (PDF).`, 403);
    }
    const prescription = isPrescriptionKind(doc.kind);
    const actor = personalIdOf(user);
    const decision = prescription ? parseRxDecision(body?.rxReview) : null;
    if (prescription && (!decision || doc.createdBy !== actor)) return fail("El autor profesional debe completar personalmente la revisión farmacológica en la vista previa antes de emitir.", 409);
    const issuedAt = new Date().toISOString();
    const verifyToken = newVerifyToken();
    const contentHash = await documentHash({ ownerId: doc.ownerId, patientId: doc.patientId, kind: doc.kind, title: doc.title, content: doc.content, createdBy: doc.createdBy, createdByName: doc.createdByName, issuedAt });
    // Solo emite si sigue siendo borrador (evita doble emisión simultánea).
    let issued: typeof doc | undefined;
    if (prescription && decision) {
      if (!clinicalReviewer(await loadRegistration(actor))) return fail("Se requiere inscripción aprobada como cirujano dentista.", 403);
      const s = await loadRxSnapshot(user.userId,id,doc.patientId);
      if (!s || s.created_by !== actor || s.status !== "borrador" || s.content !== doc.content || s.title !== doc.title || s.created_by_name !== doc.createdByName || s.replaces_id !== doc.replacesId || s.kind !== doc.kind) return fail("La receta cambió; vuelve a revisarla.",409);
      const date = santiagoToday();
      const result = screenRx(s,date);
      if (await rxFingerprint(s,date,actor) !== decision.fingerprint) return fail("La receta o los antecedentes cambiaron. Repite el cribado.",409);
      if (result.requiresReason && !decision.reason) return fail("Registra el fundamento clínico de tu decisión ante las alertas o límites.",409);
      if (!await issueReviewedRx(s,actor,decision,result.counts,issuedAt,verifyToken,contentHash)) return fail("No se emitió la receta: cambió la revisión, los antecedentes o la vigencia del documento anterior.",409);
      issued = (await db.select().from(patientDocuments).where(and(eq(patientDocuments.id,id),eq(patientDocuments.ownerId,user.userId),eq(patientDocuments.verifyToken,verifyToken))).limit(1))[0];
    } else {
      [issued] = await db.update(patientDocuments).set({ status: "emitido", issuedAt, verifyToken, contentHash })
        .where(and(eq(patientDocuments.id, id), eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.status, "borrador"),eq(patientDocuments.content,doc.content))).returning();
    }
    if (!issued) {
      const [again] = await db.select().from(patientDocuments).where(and(eq(patientDocuments.id, id), eq(patientDocuments.ownerId, user.userId))).limit(1);
      return again?.status === "emitido" ? Response.json({ document: await withRegistration(again) }, { headers: { "Cache-Control": "no-store" } }) : fail("Documento no encontrado.", 404);
    }
    if (doc.replacesId && !prescription) {
      await db.update(patientDocuments).set({ revokedAt: issuedAt, revokedReason: "reemplazado", status: "reemplazado" })
        .where(and(eq(patientDocuments.id, doc.replacesId), eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, doc.patientId), eq(patientDocuments.status, "emitido")));
    }
    return Response.json({ document: await withRegistration(issued), replacedId: doc.replacesId ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudo emitir el documento.", 500); }
}
