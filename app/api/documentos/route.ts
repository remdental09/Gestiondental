import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { RECENT_MAX_OFFSET, RECENT_PAGE_SIZE, RECENT_SUMMARY_DAYS, filterIncludesBudgets, filterIncludesDocuments, isRecentDocumentFilter, kindsForFilter, mergeRecentPage, parseRecentOffset, summarizeKindCounts } from "@/lib/recent-documents";
import { ensureDocumentIssuanceColumns } from "@/app/document-issuance-db";
import { loadSignatureViews } from "@/app/consent-signature-db";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { loadProfile, loadProfileTitles } from "@/app/clinician-profile-db";
import { displayName } from "@/lib/clinician-profile";
import { getDb } from "@/db";
import { isStaffRole } from "@/lib/role-policy";
import { budgets, patientDocuments, patients, professionalDocumentSettings } from "@/db/schema";
import { loadDocumentMark, loadPrintableStamp, loadStampLayout, loadStampLayouts, loadStampMarks } from "@/app/document-mark-db";
import { loadApprovedRegistrations } from "@/app/prestador-db";
import { describeDocumentFolio } from "@/lib/document-folio";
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
    try {
      const db = getDb();
      const issued = and(eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.status, "emitido"));
      const withDocuments = filterIncludesDocuments(filter), withBudgets = filterIncludesBudgets(filter), mixed = withDocuments && withBudgets;
      // Con «Todos» se mezclan dos tablas: se lee cada una desde el principio hasta la página pedida y se intercalan por fecha.
      const take = RECENT_PAGE_SIZE + 1, start = mixed ? 0 : offset, limit = mixed ? offset + take : take;
      const kinds = filter === "presupuesto" ? [] : kindsForFilter(filter);
      const documentRows = !withDocuments ? [] : (await db.select({
        id: patientDocuments.id, patientId: patientDocuments.patientId, patientName: patients.name,
        title: patientDocuments.title, kind: patientDocuments.kind, issuedAt: patientDocuments.issuedAt,
        createdByName: patientDocuments.createdByName,
      }).from(patientDocuments)
        .innerJoin(patients, and(eq(patients.id, patientDocuments.patientId), eq(patients.ownerId, patientDocuments.ownerId)))
        .where(and(issued, kinds.length ? inArray(patientDocuments.kind, kinds) : undefined))
        .orderBy(desc(patientDocuments.issuedAt), desc(patientDocuments.id)).limit(limit).offset(start))
        .map(row => ({ ...row, source: "documento" as const, issuedAt: row.issuedAt ?? "", budgetTitle: "" }));
      // Presupuestos: no tienen «emitido»; cuenta la fecha del presupuesto (los de la papelera ya no están en la tabla).
      const budgetRows = !withBudgets ? [] : (await db.select({ id: budgets.id, patientId: budgets.patientId, patientName: patients.name, budgetTitle: budgets.title, issuedAt: budgets.createdAt })
        .from(budgets).innerJoin(patients, and(eq(patients.id, budgets.patientId), eq(patients.ownerId, budgets.ownerId)))
        .where(eq(budgets.ownerId, user.userId))
        .orderBy(desc(budgets.createdAt), desc(budgets.id)).limit(limit).offset(start))
        .map(row => ({ ...row, source: "presupuesto" as const, kind: "presupuesto" as const, title: "Presupuesto", createdByName: "" }));
      const rows = mixed ? mergeRecentPage<(typeof documentRows)[number] | (typeof budgetRows)[number]>(documentRows, budgetRows, offset, take) : withDocuments ? documentRows : budgetRows;
      // Al llegar al tope de páginas no se ofrece «Ver más» (la siguiente sería rechazada).
      const hasMore = rows.length > RECENT_PAGE_SIZE && offset + RECENT_PAGE_SIZE <= RECENT_MAX_OFFSET;
      const documents = rows.slice(0, RECENT_PAGE_SIZE);
      // Conteo por tipo de los últimos días: solo en la primera página (los filtros no lo cambian).
      let counts: ReturnType<typeof summarizeKindCounts> | null = null;
      if (offset === 0) {
        const since = new Date(Date.now() - RECENT_SUMMARY_DAYS * 86_400_000).toISOString();
        const [grouped, budgetCount] = await Promise.all([
          db.select({ kind: patientDocuments.kind, total: sql<number>`count(*)` }).from(patientDocuments)
            .innerJoin(patients, and(eq(patients.id, patientDocuments.patientId), eq(patients.ownerId, patientDocuments.ownerId)))
            .where(and(issued, gte(patientDocuments.issuedAt, since))).groupBy(patientDocuments.kind).catch(() => null),
          db.select({ total: sql<number>`count(*)` }).from(budgets)
            .innerJoin(patients, and(eq(patients.id, budgets.patientId), eq(patients.ownerId, budgets.ownerId)))
            .where(and(eq(budgets.ownerId, user.userId), gte(budgets.createdAt, since))).catch(() => null),
        ]);
        counts = grouped && budgetCount ? summarizeKindCounts([...grouped, { kind: "presupuesto", total: Number(budgetCount[0]?.total) || 0 }]) : null;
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
    // Lectura fresca por folio después de emitir. No cargar timbres, imágenes
    // ni firmas de toda la ficha para contrastar el documento y su QR.
    if (params.get("comprobar") === "1" && idFilter !== null && (kindFilter==="receta"||kindFilter==="receta_magistral")) {
      const documents = await db.select({id:patientDocuments.id,patientId:patientDocuments.patientId,kind:patientDocuments.kind,
        status:patientDocuments.status,content:patientDocuments.content,verifyToken:patientDocuments.verifyToken})
        .from(patientDocuments).where(and(eq(patientDocuments.ownerId,user.userId),eq(patientDocuments.patientId,patientId),
          eq(patientDocuments.kind,kindFilter),eq(patientDocuments.id,idFilter))).limit(1);
      return Response.json({documents},{headers:{"Cache-Control":"private, no-store"}});
    }
    // Catálogo paginado para Niza. Siempre limitado a la ficha y al espacio autenticado.
    if (params.get("catalogo") === "1") {
      const rawOffset = params.get("desde") ?? "0";
      if (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(Number(rawOffset)) || Number(rawOffset) > 1_000_000)
        return fail("Página inválida.");
      const offset = Number(rawOffset), pageSize = 50;
      const rows = await db.select({
        id: patientDocuments.id, patientId: patientDocuments.patientId, kind: patientDocuments.kind,
        title: patientDocuments.title, content: patientDocuments.content, status: patientDocuments.status,
        createdAt: patientDocuments.createdAt, issuedAt: patientDocuments.issuedAt,
      }).from(patientDocuments).where(and(
        eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId),
        kindFilter !== null ? eq(patientDocuments.kind, kindFilter) : undefined,
        idFilter !== null ? eq(patientDocuments.id, idFilter) : undefined,
      )).orderBy(desc(patientDocuments.id)).limit(pageSize + 1).offset(offset);
      return Response.json({
        documents: rows.slice(0, pageSize).map(row => ({ ...describeDocumentFolio({ ...row, issuedAt: row.issuedAt ?? undefined }), kind: row.kind })),
        nextOffset: rows.length > pageSize ? offset + pageSize : null,
      }, { headers: { "Cache-Control": "private, no-store" } });
    }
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
    if(request.headers.get("X-Niza-Receta")==="1" && (kindFilter==="receta"||kindFilter==="receta_magistral")){
      // La selección para enviar conserva la habilitación. El PDF se genera
      // con las marcas actuales en la ruta de envío, nunca con esta respuesta.
      const regs=await loadApprovedRegistrations(rows.map(row=>row.document.createdBy)).catch(()=>new Map());
      const documents=rows.map(({document:d})=>({...d,registration:regs.get(d.createdBy)??null}));
      return Response.json({documents},{headers:{"Cache-Control":"private, no-store"}});
    }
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
  const body = await request.json().catch(() => null) as { patientId?: unknown; kind?: unknown; content?: unknown; replacesId?: unknown; draftId?: unknown; expectedContent?: unknown } | null;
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
        .where(and(eq(patientDocuments.id, draftId), eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId), eq(patientDocuments.kind, kind), eq(patientDocuments.status, "borrador"),
          typeof body?.expectedContent === "string" ? eq(patientDocuments.content,body.expectedContent) : undefined)).returning();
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
      const [previous] = await db.select({ id: patientDocuments.id, content: patientDocuments.content }).from(patientDocuments).where(and(eq(patientDocuments.id, replacesId), eq(patientDocuments.ownerId, user.userId), eq(patientDocuments.patientId, patientId), eq(patientDocuments.status, "emitido"))).limit(1);
      if (typeof body?.expectedContent === "string" && (!previous || previous.content !== body.expectedContent))
        return fail("El documento cambió. Revisa el reemplazo antes de guardarlo.", 409);
      replaces = previous?.id ?? null;
    }
    const [document] = await db.insert(patientDocuments).values({
      ownerId: user.userId, patientId, kind, title, content: JSON.stringify(content), status: "borrador",
      createdBy: personalId, createdByName: authorName, createdAt: new Date().toISOString(), replacesId: replaces,
    }).returning();
    if(request.headers.get("X-Niza-Receta")==="1" && (kind==="receta"||kind==="receta_magistral")){
      // SELECT independiente del RETURNING. Si falla, el cliente conserva el
      // recibo del INSERT y puede repetir solo la lectura, nunca el guardado.
      const readback=await db.select({id:patientDocuments.id,patientId:patientDocuments.patientId,kind:patientDocuments.kind,
        status:patientDocuments.status,content:patientDocuments.content})
        .from(patientDocuments).where(and(eq(patientDocuments.id,document.id),eq(patientDocuments.ownerId,user.userId),
          eq(patientDocuments.patientId,patientId),eq(patientDocuments.kind,kind))).limit(1)
        .then(rows=>rows[0]??null).catch(()=>undefined);
      return Response.json({document,readback},{status:201,headers:{"Cache-Control":"private, no-store"}});
    }
    const documentMark = await loadDocumentMark(personalId).catch(() => "");
    const stampMark = await loadPrintableStamp(personalId).catch(() => "");
    const stampLayout = await loadStampLayout(personalId).catch(() => null);
    // La habilitación va con el documento desde el primer momento (antes llegaba solo al recargar: la receta recién creada salía sin el QR).
    const registration = (await loadApprovedRegistrations([personalId]).catch(() => new Map())).get(personalId) ?? null;
    return Response.json({ document: { ...document, documentMark, registration, authorTitle: profile?.title ?? null, stampMark, stampLayout } }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return fail("No se pudo guardar el borrador.", 500); }
}
