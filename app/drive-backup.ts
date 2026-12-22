import { and, asc, eq, gt, type AnyColumn } from "drizzle-orm";
import { ensureDocumentIssuanceColumns } from "@/app/document-issuance-db";
import { ensureConsentSignatureTable } from "@/app/consent-signature-db";
import { fichaMarkdown } from "@/lib/backup-markdown";
import { backupImplant } from "@/lib/implants";
import { AI_PENDING, labelExtras } from "@/lib/biomedical-products";
import { loadAnamnesis } from "@/app/anamnesis-db";
import { loadAddresses } from "@/app/patient-address-db";
import { getDb } from "@/db";
import {
  appointments, budgets, clinicalImages, consentSignatures, driveBackups, evolutions,
  biomedicalProducts, implants, patientDocuments, patients, periodontalExams, toothStatuses,
} from "@/db/schema";
import { decodeBudgetData } from "@/lib/budget-plans";
import { attachmentFileName, signatureFileName, signatureImageBytes } from "@/lib/attachment-name";
import { loadRecordExtras } from "@/app/drive-backup-extras";

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes))
  .map(byte => byte.toString(16).padStart(2, "0")).join("");

/** Tope de un documento de Google Docs (1,02 millones de caracteres), con margen. */
export const MAX_BACKUP_CHARS = 1_000_000;
/** Motivo que se muestra al profesional: sin consultas ni datos de la ficha. */
export class BackupReason extends Error {}
/** Desde este tamaño la copia se avisa antes de empezar: si la invocación se corta, el aviso queda. */
export const LARGE_BACKUP_CHARS = 250_000;
/** Consultas de más cuando la lectura conjunta falla y se lee tabla por tabla (para el tope de D1). */
export type QueryCost = { extra: number };
const FALLBACK_QUERIES = 12;

/** Un dato guardado que no se puede leer hace fallar la copia: nunca se omite en silencio. */
function requireReadable(raw: unknown, what: string) {
  if (typeof raw !== "string" || !raw.trim()) return;
  try { JSON.parse(raw); } catch { throw new BackupReason(`Hay un dato con formato dañado (${what}); requiere revisión.`); }
}

function readJson(raw: string, what: string): unknown {
  try { return JSON.parse(raw); } catch { throw new BackupReason(`Hay un dato con formato dañado (${what}); requiere revisión.`); }
}

/** Datos de la firma del paciente que van en la copia; la imagen se copia como archivo en su carpeta. */
function signatureRecord(row: typeof consentSignatures.$inferSelect) {
  const { signerName, signerRole, signerRelation, signedAt, method, signatureHash, ip, userAgent } = row;
  const base = { signerName, signerRole, signerRelation, signedAt, method, signatureHash, ...(ip ? { ip } : {}), ...(userAgent ? { userAgent } : {}) };
  if (!row.image) throw new BackupReason("Un consentimiento figura firmado y no tiene la imagen de la firma; requiere revisión.");
  const bytes = signatureImageBytes(row.image);
  if (!bytes) throw new BackupReason("La imagen de una firma está dañada; requiere revisión.");
  return { ...base, imageFile: signatureFileName(row.id, row.documentId), imageSize: bytes.byteLength };
}

/** Solo los campos con algo guardado: una ficha sin ese dato conserva su copia. */
const filled = <T extends Record<string, unknown>>(fields: T) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false)) as Partial<T>;

/** Detalle para la bitácora: sin parámetros de consultas ni fragmentos de la ficha. */
export function technicalDetail(error: unknown): string {
  if (!(error instanceof Error)) return "error";
  if (error.name === "SyntaxError") return "dato con formato dañado";
  if (error.message.startsWith("Failed query")) {
    const cause = (error.cause as Error | undefined)?.message;
    return "falló una consulta" + (cause ? ": " + cause.slice(0, 120) : "");
  }
  return error.message.slice(0, 160);
}

/** Una tabla opcional que aún no existe no tiene nada que copiar; cualquier otro fallo hace fallar el respaldo. */
function emptyIfNoTable<T>(query: () => PromiseLike<T[]>): Promise<T[]> {
  return Promise.resolve().then(query).catch((error: unknown) => {
    let cause: unknown = error;
    for (let depth = 0; cause && depth < 4; depth++) {
      if (/no such table/i.test(String((cause as Error).message ?? cause))) return [] as T[];
      cause = (cause as Error).cause;
    }
    throw error;
  });
}

export async function getDriveSnapshot(ownerId: string, patientId: number, connectedAt: string | null = null, cost?: QueryCost) {
  const db = getDb();
  const filter = (ownerColumn: AnyColumn, patientColumn: AnyColumn) =>
    and(eq(ownerColumn, ownerId), eq(patientColumn, patientId));
  // Tablas que se crean o amplían en caliente: se aseguran antes (una vez por proceso).
  const extrasReady = await Promise.all([
    ensureDocumentIssuanceColumns().then(() => true).catch(() => false),
    ensureConsentSignatureTable().then(() => true).catch(() => false),
  ]);
  const queries = {
    patient: () => db.select().from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.id, patientId))).limit(1),
    notes: () => db.select().from(evolutions).where(filter(evolutions.ownerId, evolutions.patientId)).orderBy(asc(evolutions.id)),
    plans: () => db.select().from(budgets).where(filter(budgets.ownerId, budgets.patientId)).orderBy(asc(budgets.id)),
    visits: () => db.select().from(appointments).where(filter(appointments.ownerId, appointments.patientId)).orderBy(asc(appointments.id)),
    exams: () => db.select().from(periodontalExams).where(filter(periodontalExams.ownerId, periodontalExams.patientId)).orderBy(asc(periodontalExams.id)),
    teeth: () => db.select().from(toothStatuses).where(filter(toothStatuses.ownerId, toothStatuses.patientId)).limit(1),
    attachments: () => db.select().from(clinicalImages).where(filter(clinicalImages.ownerId, clinicalImages.patientId)).orderBy(asc(clinicalImages.id)),
    documents: () => db.select().from(patientDocuments).where(filter(patientDocuments.ownerId, patientDocuments.patientId)).orderBy(asc(patientDocuments.id)),
    backups: () => db.select().from(driveBackups).where(filter(driveBackups.ownerId, driveBackups.patientId)).limit(1),
    signatures: () => db.select().from(consentSignatures).where(and(eq(consentSignatures.ownerId, ownerId), eq(consentSignatures.patientId, patientId), eq(consentSignatures.status, "firmado"))),
    products: () => db.select().from(biomedicalProducts).where(filter(biomedicalProducts.ownerId, biomedicalProducts.patientId)).orderBy(asc(biomedicalProducts.id)),
    implants: () => db.select().from(implants).where(filter(implants.ownerId, implants.patientId)).orderBy(asc(implants.id)),
  };
  type Rows = {
    patient: (typeof patients.$inferSelect)[]; notes: (typeof evolutions.$inferSelect)[]; plans: (typeof budgets.$inferSelect)[];
    visits: (typeof appointments.$inferSelect)[]; exams: (typeof periodontalExams.$inferSelect)[]; teeth: (typeof toothStatuses.$inferSelect)[];
    attachments: (typeof clinicalImages.$inferSelect)[]; documents: (typeof patientDocuments.$inferSelect)[]; backups: (typeof driveBackups.$inferSelect)[];
    signatures: (typeof consentSignatures.$inferSelect)[]; products: (typeof biomedicalProducts.$inferSelect)[];
    implantRows: (typeof implants.$inferSelect)[];
  };
  let rows: Rows | null = null;
  // Todo en un solo db.batch: cuenta como UNA consulta contra el tope de 1.000 por invocación del Worker
  // (antes eran 11 idas y vueltas por ficha y el respaldo automático se quedaba sin consultas).
  if (extrasReady.every(Boolean)) {
    try {
      const [patient, notes, plans, visits, exams, teeth, images, documents, backups, signatures, products, implantRows] = await db.batch([
        queries.patient(), queries.notes(), queries.plans(), queries.visits(), queries.exams(), queries.teeth(),
        queries.attachments(), queries.documents(), queries.backups(), queries.signatures(), queries.products(), queries.implants(),
      ]);
      rows = { patient, notes, plans, visits, exams, teeth, attachments: images, documents, backups, signatures, products, implantRows };
    } catch { rows = null; /* p. ej. una tabla opcional aún no existe: se lee por separado */ }
  }
  if (!rows) {
    if (cost) cost.extra += FALLBACK_QUERIES;
    const [patient, notes, plans, visits, exams, teeth, images, documents, backups, signatures, products, implantRows] = await Promise.all([
      queries.patient(), queries.notes(), queries.plans(), queries.visits(), queries.exams(), queries.teeth(), queries.attachments(),
      // Nada se omite en silencio: si una consulta falla, falla el respaldo y se reintenta (nunca queda «verificado» incompleto).
      emptyIfNoTable(queries.documents),
      queries.backups(),
      emptyIfNoTable(queries.signatures),
      emptyIfNoTable(queries.products),
      queries.implants(),
    ]);
    rows = { patient, notes, plans, visits, exams, teeth, attachments: images, documents, backups, signatures, products, implantRows };
  }
  const [patient] = rows.patient;
  if (!patient) return null;
  const { notes, plans, visits, exams, teeth, attachments: allImages, documents, backups, signatures, products, implantRows } = rows;
  const images = allImages.filter(image => image.kind !== "Comprobante de pago pendiente" && image.kind !== "Comprobante de pago descartado");

  const [address, anamnesis, extras] = await Promise.all([
    loadAddresses(ownerId, true).then(map => map.get(patientId) ?? null),
    loadAnamnesis(ownerId, patientId, true).then(found => found ? (({ updatedAt: _u, ...rest }) => rest)(found) : null),
    loadRecordExtras(ownerId, patientId),
  ]);
  const additional = Object.fromEntries(extras.map(part => [part.key, part.rows.map(row => ({
    ...row,
    ...Object.fromEntries(part.json.filter(column => typeof row[column] === "string").map(column => [column, readJson(row[column] as string, part.label)])),
  }))]));
  exams.forEach(exam => requireReadable(exam.teeth, "periodontograma"));
  requireReadable(teeth[0]?.data, "odontograma");
  products.forEach(product => requireReadable(product.details, "productos"));
  implantRows.forEach(({ history, images: attached, stageNotes }) => [history, attached, stageNotes].forEach(value => requireReadable(value, "implantes")));
  // The backup document contains clinical data, not its own Drive pointers or
  // verification state. This keeps the digest stable after acknowledgement.
  const record = {
    format: "gestion-dental-clinical-backup-v1",
    patient: {
      id: patient.id, name: patient.name, birthDate: patient.birthDate,
      rut: patient.rut || "", phone: patient.phone, email: patient.email,
      reason: patient.reason, status: patient.status,
      allergies: patient.allergies, history: patient.history,
      createdAt: patient.createdAt,
    },
    address,
    anamnesis,
    // Solo si hay productos: el respaldo de fichas sin ellos conserva su huella.
    ...(products.length ? { biomedicalProducts: products.map(p => ({
      id: p.id, category: p.category, brand: p.brand, reference: p.reference, lot: p.lot, serial: p.serial, expiry: p.expiry,
      manufacturer: p.manufacturer, tooth: p.tooth, note: p.note, placedOn: p.placedOn, createdByName: p.createdByName, createdAt: p.createdAt,
      ...labelExtras(p),
      // Solo las piezas anotadas en una fase llevan dónde: el resto queda igual que antes.
      ...(p.implantId ? { implantId: p.implantId, stage: p.stage } : {}),
      ...filled({ imageId: p.imageId, aiRead: Boolean(p.aiRead), pendingReview: p.aiRead === AI_PENDING }),
    })) } : {}),
    ...(implantRows.length ? { implants: implantRows.map(row => backupImplant(row, new Set(images.map(i => i.id)))) } : {}),
    // Las anuladas se respaldan igual (Ley 20.584), marcadas con motivo, fecha y autor.
    evolutions: notes.map(n => ({
      id: n.id, clinicalDate: n.clinicalDate, recordedAt: n.recordedAt,
      title: n.status === "anulada" ? `[ANULADA] ${n.title}` : n.title, body: n.body,
      ...(n.status === "anulada" ? { status: "anulada", annulledAt: n.annulledAt, annulledBy: n.annulledBy, annulReason: n.annulReason } : {}),
      ...(n.replacesId ? { replacesId: n.replacesId } : {}),
      ...filled({ implantId: n.implantId, stagePhase: n.stagePhase }),
    })),
    budgets: plans.map(b => {
      const data = decodeBudgetData(b.items);
      return {
        id: b.id, title: b.title, items: data.items,
        ...(data.isAlternative ? { isAlternative: true, parentBudgetId: data.parentBudgetId } : {}),
        status: b.status, createdAt: b.createdAt,
      };
    }),
    documents: documents.map(document => ({
      id: document.id, kind: document.kind, title: document.title, content: document.content,
      status: document.status, createdByName: document.createdByName, createdAt: document.createdAt,
      ...filled({ issuedAt: document.issuedAt, contentHash: document.contentHash, revokedAt: document.revokedAt, revokedReason: document.revokedReason, replacesId: document.replacesId }),
      // Solo los consentimientos firmados llevan este dato: el respaldo de fichas sin firmas no cambia.
      ...(signatures.find(signature => signature.documentId === document.id) ? { signature: signatureRecord(signatures.find(signature => signature.documentId === document.id)!) } : {}),
    })),
    appointments: visits.map(v => ({
      id: v.id, day: v.day, time: v.time, reason: v.reason,
      createdAt: v.createdAt,
    })),
    periodontalExams: exams.map(e => ({
      id: e.id, recordedAt: e.recordedAt, data: JSON.parse(e.teeth),
    })),
    odontogram: teeth[0] ? JSON.parse(teeth[0].data) : null,
    // Los binarios se copian a Drive como archivos «Adjunto N - nombre» en la carpeta del paciente;
    // la ficha solo se confirma tras verificar cada archivo en Drive (ver backupAttachments).
    imageMetadata: images.map(i => ({
      id: i.id, name: i.name, kind: i.kind, note: i.note,
      size: i.size, contentType: i.contentType, addedAt: i.addedAt,
      driveFile: attachmentFileName(i.id, i.name, i.contentType),
      ...filled({ tooth: i.tooth }),
    })),
    // Endodoncia, ortodoncia, pagos, historial de evoluciones, etc. (ver lib/drive-backup-tables).
    ...(extras.length ? { additional } : {}),
  };
  // Markdown legible primero; al final, los datos completos en JSON para poder restaurar la ficha.
  const markdown = fichaMarkdown(record);
  const compose = (json: string) => markdown + "\n---\n\n## Datos estructurados (JSON, para restaurar)\n\n```json\n" + json + "\n```\n";
  let documentText = compose(JSON.stringify(record, null, 2));
  // Una ficha muy grande se escribe sin sangrías (los mismos datos) antes de declarar que no cabe.
  if (documentText.length > MAX_BACKUP_CHARS) documentText = compose(JSON.stringify(record));
  if (documentText.length > MAX_BACKUP_CHARS) throw new BackupReason("La ficha supera el tamaño máximo de un documento de Google; requiere revisión.");
  const digest = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(documentText)));
  const backup = backups[0];
  return {
    patientId, name: patient.name, driveFolderId: patient.driveFolderId,
    documentTitle: `Respaldo automático Gestión Dental - ficha ${patientId}`,
    documentText, markdown, digest,
    previousDocumentId: backup?.documentId ?? null,
    verifiedAt: backup?.verifiedAt ?? null,
    // Un respaldo anterior a la conexión actual de Drive está en otro Drive (o en el sistema anterior): se vuelve a copiar.
    pending: !backup || backup.snapshotDigest !== digest || Boolean(connectedAt && backup.verifiedAt < connectedAt),
    attachmentCount: images.length,
    fileCount: images.length + signatures.length,
  };
}

export const backupReason = (error: unknown) => error instanceof BackupReason ? error.message
  : error instanceof Error && error.name === "SyntaxError" ? "Hay un dato con formato dañado en la ficha; requiere revisión."
    : "No se pudo leer o copiar la ficha completa; se reintentará.";

export async function listDriveBackupQueue(ownerId: string, afterPatientId: number, limit = 10, connectedAt: string | null = null) {
  const db = getDb();
  const page = await db.select({ id: patients.id }).from(patients)
    .where(and(eq(patients.ownerId, ownerId), gt(patients.id, afterPatientId)))
    .orderBy(asc(patients.id)).limit(limit + 1);
  const hasMore = page.length > limit;
  const selected = page.slice(0, limit);
  // Cada ficha se revisa por separado: una que falle no detiene a las demás.
  const cost: QueryCost = { extra: 0 };
  const checked = await Promise.allSettled(selected.map(p => getDriveSnapshot(ownerId, p.id, connectedAt, cost)));
  const snapshots = checked.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  const failed = checked.flatMap((result, index) => result.status === "rejected" ? [{ patientId: selected[index].id, error: result.reason as unknown }] : []);
  return {
    pending: snapshots.filter(s => s.pending).map(s => ({
      patientId: s.patientId, name: s.name, driveFolderId: s.driveFolderId,
      previousDocumentId: s.previousDocumentId, documentTitle: s.documentTitle,
      digest: s.digest, attachmentCount: s.attachmentCount, large: s.documentText.length > LARGE_BACKUP_CHARS,
    })),
    upToDate: snapshots.filter(s => !s.pending).map(s => s.patientId),
    failed: failed.map(({ patientId, error }) => ({ patientId, message: backupReason(error), detail: technicalDetail(error) })),
    extraQueries: cost.extra,
    nextAfterPatientId: hasMore ? selected[selected.length - 1].id : null,
    scanned: selected.length,
  };
}

/**
 * Confirmación pedida desde fuera de la aplicación (MCP). Aquí no se puede comprobar que los archivos estén en Drive,
 * así que una ficha con imágenes, PDF o firmas queda pendiente para el respaldo propio, que sí los verifica.
 */
export async function confirmExternalSnapshot(ownerId: string, patientId: number, documentId: string, digest: string, folderId: string | null) {
  const snapshot = await getDriveSnapshot(ownerId, patientId);
  if (snapshot?.fileCount) return { saved: false, hasFiles: true, message: "Esta ficha tiene archivos (imágenes, PDF o firmas). Solo el respaldo de la aplicación puede declararla copiada, después de comprobarlos en Drive." };
  return confirmDriveSnapshot(ownerId, patientId, documentId, digest, folderId);
}

export async function confirmDriveSnapshot(ownerId: string, patientId: number, documentId: string, digest: string, folderId: string | null, allowReplacement = false, connectedAt: string | null = null, cost?: QueryCost) {
  const snapshot = await getDriveSnapshot(ownerId, patientId, connectedAt, cost);
  if (!snapshot) return { saved: false, error: "Ficha no encontrada." };
  if (snapshot.digest !== digest) return { saved: false, stale: true, message: "La ficha cambió durante el respaldo. Vuelve a copiar la versión actual." };
  if (snapshot.previousDocumentId && snapshot.previousDocumentId !== documentId && !allowReplacement) {
    return { saved: false, error: "El documento no coincide con el respaldo anterior de esta ficha." };
  }
  if (snapshot.driveFolderId && folderId && snapshot.driveFolderId !== folderId && !allowReplacement) {
    return { saved: false, error: "La carpeta no coincide con la ficha." };
  }
  const db = getDb(), verifiedAt = new Date().toISOString();
  await db.insert(driveBackups).values({ patientId, ownerId, documentId, snapshotDigest: digest, verifiedAt })
    .onConflictDoUpdate({ target: driveBackups.patientId, set: { documentId, snapshotDigest: digest, verifiedAt } });
  if (folderId && (!snapshot.driveFolderId || (allowReplacement && snapshot.driveFolderId !== folderId))) {
    await db.update(patients).set({ driveFolderId: folderId })
      .where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
  }
  await db.update(evolutions).set({ sourceDocumentId: documentId, backupStatus: "source_in_drive" })
    .where(and(eq(evolutions.ownerId, ownerId), eq(evolutions.patientId, patientId), eq(evolutions.backupStatus, "not_configured")));
  const verified = await getDriveSnapshot(ownerId, patientId, null, cost);
  return { saved: !!verified && !verified.pending, patientId, documentId, digest, verifiedAt, attachmentCount: snapshot.attachmentCount };
}
