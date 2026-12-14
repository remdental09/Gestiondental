import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { RECENT_MAX_OFFSET, RECENT_PAGE_SIZE, RECENT_SUMMARY_DAYS, isRecentDocumentFilter, kindsForFilter, parseRecentOffset, summarizeKindCounts } from "@/lib/recent-documents";
import { ensureDocumentIssuanceColumns } from "@/app/document-issuance-db";
import { loadSignatureViews } from "@/app/consent-signature-db";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { loadProfile, loadProfileTitles } from "@/app/clinician-profile-db";
import { displayName } from "@/lib/clinician-profile";
import { getDb } from "@/db";
import { isStaffRole } from "@/lib/role-policy";
import { patientDocuments, patients, professionalDocumentSettings } from "@/db/schema";
import { loadDocumentMark, loadPrintableStamp, loadStampLayout, loadStampLayouts, loadStampMarks } from "@/app/document-mark-db";
import { loadApprovedRegistrations } from "@/app/prestador-db";
import { CLINICAL_DOCUMENT_LABEL, cleanClinicalDocumentContent, isClinicalDocumentKind, type ClinicalDocumentKind } from "@/lib/clinical-documents";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (message: string, status = 400) => Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  await ensureDocumentIssuanceColumns();
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión para ver los documentos.", 401);
  const params = new URL(request.url).searchParams;
  // Portada de Documentación: solo metadatos de documentos emitidos del espacio autorizado.
  if (params.get("recientes") === "1") {
    if (isStaffRole(spaceRoleOf(user))) return fail("No tienes permiso para consultar documentos recientes.", 403);
    const filter = params.get("tipo") ?? "todos";
    if (!isRecentDocumentFilter(filter)) return fail("Tipo de documento inválido.");
    const offset = parseRecentOffset(params.get("desde"));
    if (offset === null) return fail("Página inválida.");
    const kinds = kindsForFilter(filter);
    try {
      const db = getDb();
      const issued = and(eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.status, "emitido"));
      const rows = await db.select({
        id: patientDocuments.id, patientId: patientDocuments.patientId, patientName: patients.name,
        title: patientDocuments.title, kind: patientDocuments.kind, issuedAt: patientDocuments.issuedAt,
        createdByName: patientDocuments.createdByName,
      }).from(patientDocuments)
        .innerJoin(patients, and(eq(patients.id, patientDocuments.patientId), eq(patients.ownerId, patientDocuments.ownerId)))
        .where(and(issued, kinds.length ? inArray(patientDocuments.kind, kinds) : undefined))
        .orderBy(desc(patientDocuments.issuedAt), desc(patientDocuments.id)).limit(RECENT_PAGE_SIZE + 1).offset(offset);
      // Al llegar al tope de páginas no se ofrece «Ver más» (la siguiente sería rechazada).
      const hasMore = rows.length > RECENT_PAGE_SIZE && offset + RECENT_PAGE_SIZE <= RECENT_MAX_OFFSET;
      const documents = rows.slice(0, RECENT_PAGE_SIZE);
      // Conteo por tipo de los últimos días: solo en la primera página (los filtros no lo cambian).
      let counts: ReturnType<typeof summarizeKindCounts> | null = null;
      if (offset === 0) {
        const since = new Date(Date.now() - RECENT_SUMMARY_DAYS * 86_400_000).toISOString();
        const grouped = await db.select({ kind: patientDocuments.kind, total: sql<number>`count(*)` }).from(patientDocuments)
          .innerJoin(patients, and(eq(patients.id, patientDocuments.patientId), eq(patients.ownerId, patientDocuments.ownerId)))
          .where(and(issued, gte(patientDocuments.issuedAt, since))).groupBy(patientDocuments.kind).catch(() => null);
        counts = grouped ? summarizeKindCounts(grouped) : null;
      }
      return Response.json({ documents, hasMore, counts, days: RECENT_SUMMARY_DAYS }, { headers: { "Cache-Control": "private, no-store" } });
    } catch { return fail("No se pudieron cargar los documentos recientes.", 500); }
  }
  const patientId = Number(params.get("patientId"));
  const kindFilter = params.get("kind");
  const idFilter = params.has("id") ? Number(params.get("id")) : null;
  if (kindFilter !== null && !isClinicalDocumentKind(kindFilter)) return fail("Tipo de documento inválido.");
  if (idFilter !== null && (!Number.isSafeInteger(idFilter) || idFilter < 1)) return fail("Folio inválido.");
  if (!Number.isSafeInteger(patientId) || patientId < 1) return fail("Selecciona un paciente válido.");
  try {
    const db = getDb();
    const [patient] = await db.select({ id: patients.id }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, user.userId))).limit(1);
    if (!patient) return fail("Paciente no encontrado.", 404);
    // Resumen para el historial del paciente: sin contenido, firmas ni timbres.
    if (new URL(request.url).searchParams.get("resumen") === "1") {
      const documents = await db.select({ id: patientDocuments.id, title: patientDocuments.title, status: patientDocuments.status, createdAt: patientDocuments.createdAt, issuedAt: patientDocuments.issuedAt, revokedAt: patientDocuments.revokedAt, revokedReason: patientDocuments.revokedReason, createdByName: patientDocuments.createdByName })
        .from(patientDocuments).where(and(eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId)))
        .orderBy(desc(patientDocuments.id)).limit(500);
      return Response.json({ documents }, { headers: { "Cache-Control": "no-store" } });
    }
    const rows = await db.select({ document: patientDocuments, documentMark: professionalDocumentSettings.documentMark })
      .from(patientDocuments).leftJoin(professionalDocumentSettings, eq(patientDocuments.createdBy, professionalDocumentSettings.professionalId))
      .where(and(eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId), kindFilter !== null ? eq(patientDocuments.kind, kindFilter) : undefined, idFilter !== null ? eq(patientDocuments.id, idFilter) : undefined, kindFilter !== null && idFilter === null ? inArray(patientDocuments.status, ["borrador", "emitido"]) : undefined))
      .orderBy(desc(patientDocuments.id)).limit(100);
    const authors = rows.map(row => row.document.createdBy);
    const [registrations, titles, signatures, stamps, layouts] = await Promise.all([loadApprovedRegistrations(authors).catch(() => new Map()), loadProfileTitles(authors).catch(() => new Map()), loadSignatureViews(user.userId, patientId).catch(() => new Map()), loadStampMarks(authors).catch(() => new Map<string, string>()), loadStampLayouts(authors).catch(() => new Map())]);
    // authorTitle: el tratamiento que el profesional eligió hoy (solo para mostrar; el nombre guardado y su huella no cambian).
    const documents = rows.map(row => ({ ...row.document, documentMark: row.documentMark ?? "", stampMark: stamps.get(row.document.createdBy) ?? "", stampLayout: layouts.get(row.document.createdBy) ?? null, registration: registrations.get(row.document.createdBy) ?? null, authorTitle: titles.get(row.document.createdBy) ?? null, signature: signatures.get(row.document.id) ?? null }));
    return Response.json({ documents }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudieron cargar los documentos.", 500); }
}

export async function POST(request: Request) {
  await ensureDocumentIssuanceColumns();
  const user = await getChatGPTUser();
  if (!user?.userId) return fail("Inicia sesión para guardar documentos.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  const body = await request.json().catch(() => null) as { patientId?: unknown; kind?: unknown; content?: unknown; replacesId?: unknown; draftId?: unknown } | null;
  const patientId = Number(body?.patientId);
  if (!Number.isSafeInteger(patientId) || patientId < 1 || !isClinicalDocumentKind(body?.kind)) return fail("Revisa el paciente y el tipo de documento.");
  const kind: ClinicalDocumentKind = body.kind;
  const content = cleanClinicalDocumentContent(kind, body?.content);
  const personalId = personalIdOf(user);
  const profile = await loadProfile(personalId).catch(() => null);
  const authorName = (profile ? displayName(profile) : user.displayName).trim().slice(0, 120);
  const title = CLINICAL_DOCUMENT_LABEL[kind];
  try {
    const db = getDb();
    const [patient] = await db.select({ id: patients.id }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, user.userId))).limit(1);
    if (!patient) return fail("Paciente no encontrado.", 404);
    // Editar un borrador: se corrige el mismo borrador (no se crea otro). Solo borradores del mismo paciente y tipo; un documento emitido nunca se modifica.
    const draftId = Number(body?.draftId);
    if (Number.isSafeInteger(draftId) && draftId > 0) {
      const [updated] = await db.update(patientDocuments).set({ content: JSON.stringify(content) })
        .where(and(eq(patientDocuments.id, draftId), eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId), eq(patientDocuments.kind, kind), eq(patientDocuments.status, "borrador"))).returning();
      if (!updated) return fail("Este borrador ya no se puede editar (se emitió o se borró). Actualiza la lista.", 409);
      const documentMark = await loadDocumentMark(personalId).catch(() => "");
      const stampMark = await loadPrintableStamp(personalId).catch(() => "");
      const stampLayout = await loadStampLayout(personalId).catch(() => null);
      const registration = (await loadApprovedRegistrations([personalId]).catch(() => new Map())).get(personalId) ?? null;
      return Response.json({ document: { ...updated, documentMark, registration, authorTitle: profile?.title ?? null, stampMark, stampLayout } }, { headers: { "Cache-Control": "no-store" } });
    }
    // Una nueva versión puede reemplazar un documento ya emitido del mismo paciente; se anula solo al emitir la nueva.
    const replacesId = Number(body?.replacesId);
    let replaces: number | null = null;
    if (Number.isSafeInteger(replacesId) && replacesId > 0) {
      const [previous] = await db.select({ id: patientDocuments.id }).from(patientDocuments).where(and(eq(patientDocuments.id, replacesId), eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId), eq(patientDocuments.status, "emitido"))).limit(1);
      replaces = previous?.id ?? null;
    }
    const [document] = await db.insert(patientDocuments).values({
      ownerId: user.userId, patientId, kind, title, content: JSON.stringify(content), status: "borrador",
      createdBy: personalId, createdByName: authorName, createdAt: new Date().toISOString(), replacesId: replaces,
    }).returning();
    const documentMark = await loadDocumentMark(personalId).catch(() => "");
    const stampMark = await loadPrintableStamp(personalId).catch(() => "");
    const stampLayout = await loadStampLayout(personalId).catch(() => null);
    // La habilitación va con el documento desde el primer momento (antes llegaba solo al recargar: la receta recién creada salía sin el QR).
    const registration = (await loadApprovedRegistrations([personalId]).catch(() => new Map())).get(personalId) ?? null;
    return Response.json({ document: { ...document, documentMark, registration, authorTitle: profile?.title ?? null, stampMark, stampLayout } }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudo guardar el borrador.", 500); }
}
