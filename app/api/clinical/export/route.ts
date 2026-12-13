import { env } from "cloudflare:workers";
import { ensureDocumentIssuanceColumns } from "@/app/document-issuance-db";
import { ensureConsentSignatureTable } from "@/app/consent-signature-db";
import { and, desc, eq, notLike } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { fichaMarkdown } from "@/lib/backup-markdown";
import { chileDay } from "@/lib/chile-day";
import { backupImplant } from "@/lib/implants";
import { decodeBudgetData } from "@/lib/budget-plans";
import { loadAddresses } from "@/app/patient-address-db";
import { loadAnamnesis } from "@/app/anamnesis-db";
import { appointments, biomedicalProducts, budgets, clinicalImages, consentSignatures, driveBackups, evolutions, implantPeriImplantAssessments, implants, patientDocuments, patients, payments, periodontalExams, toothStatuses } from "@/db/schema";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const fail = (message: string, status = 400) => Response.json({ error: message }, { status });

function toBase64(bytes: Uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

export async function GET(request: Request) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión para descargar las fichas.", 401);

  try {
    const db = getDb();
    const [patientRows, allEvolutionRows, budgetRows, appointmentRows, perioRows, toothRows, imageRows, backupRows, paymentRows, documentRows, signatureRows, implantRows, productRows, implantAssessmentRows] = await Promise.all([
      db.select().from(patients).where(eq(patients.ownerId, ownerId)).orderBy(patients.name),
      db.select().from(evolutions).where(eq(evolutions.ownerId, ownerId)).orderBy(desc(evolutions.clinicalDate), desc(evolutions.recordedAt)),
      db.select().from(budgets).where(eq(budgets.ownerId, ownerId)).orderBy(desc(budgets.id)),
      db.select().from(appointments).where(eq(appointments.ownerId, ownerId)).orderBy(appointments.day),
      db.select().from(periodontalExams).where(eq(periodontalExams.ownerId, ownerId)).orderBy(desc(periodontalExams.id)),
      db.select().from(toothStatuses).where(eq(toothStatuses.ownerId, ownerId)),
      db.select().from(clinicalImages).where(and(eq(clinicalImages.ownerId, ownerId),notLike(clinicalImages.kind,"Comprobante de pago %"))).orderBy(desc(clinicalImages.id)),
      db.select().from(driveBackups).where(eq(driveBackups.ownerId, ownerId)),
      db.select().from(payments).where(eq(payments.ownerId, ownerId)).orderBy(desc(payments.paidOn)),
      ensureDocumentIssuanceColumns().then(() => db.select().from(patientDocuments).where(eq(patientDocuments.ownerId, ownerId)).orderBy(desc(patientDocuments.id))).catch(() => [] as (typeof patientDocuments.$inferSelect)[]),
      // Firmas del paciente en consentimientos (con la imagen de la firma; el código del enlace nunca sale de la base).
      ensureConsentSignatureTable().then(() => db.select().from(consentSignatures).where(and(eq(consentSignatures.ownerId, ownerId), eq(consentSignatures.status, "firmado"))))
        .then(rows => rows.map(({ tokenHash: _token, ...rest }) => rest)).catch(() => [] as Omit<typeof consentSignatures.$inferSelect, "tokenHash">[]),
      // Sin «catch»: una descarga a la que le faltaran implantes o etiquetas no debe parecer completa.
      db.select().from(implants).where(eq(implants.ownerId, ownerId)).orderBy(implants.id),
      db.select().from(biomedicalProducts).where(eq(biomedicalProducts.ownerId, ownerId)).orderBy(biomedicalProducts.id),
      db.select().from(implantPeriImplantAssessments).where(eq(implantPeriImplantAssessments.ownerId, ownerId)).orderBy(desc(implantPeriImplantAssessments.examDate), desc(implantPeriImplantAssessments.id)),
    ]);

    // Las evoluciones anuladas no salen en la descarga; se conservan en la base y en el respaldo de Drive (marcadas).
    const evolutionRows = allEvolutionRows.filter((row) => row.status !== "anulada");
    const annulledEvolutionsOmitted = allEvolutionRows.length - evolutionRows.length;

    // Markdown: una ficha legible tras otra, sin imágenes (quedan en la app). Mismos datos que la descarga JSON.
    if (new URL(request.url).searchParams.get("format") === "md") {
      const addresses = await loadAddresses(ownerId).catch(() => new Map());
      const parts = await Promise.all(patientRows.map(async (patient) => {
        const anamnesis = await loadAnamnesis(ownerId, patient.id).catch(() => null);
        const tooth = toothRows.find((row) => row.patientId === patient.id);
        return fichaMarkdown({
          patient: { ...patient, rut: patient.rut || "" },
          address: addresses.get(patient.id) ?? null,
          anamnesis: anamnesis as Record<string, unknown> | null,
          evolutions: evolutionRows.filter((row) => row.patientId === patient.id),
          budgets: budgetRows.filter((row) => row.patientId === patient.id).map((row) => { const data = decodeBudgetData(row.items); return { id: row.id, title: row.title, items: data.items, status: row.status, createdAt: row.createdAt, isAlternative: data.isAlternative }; }),
          appointments: appointmentRows.filter((row) => row.patientId === patient.id),
          periodontalExams: perioRows.filter((row) => row.patientId === patient.id).map((row) => ({ recordedAt: row.recordedAt, data: null })),
          odontogram: tooth ? JSON.parse(tooth.data) : null,
          imageMetadata: imageRows.filter((row) => row.patientId === patient.id),
          documents: documentRows.filter(row => row.patientId === patient.id),
          biomedicalProducts: productRows.filter(row => row.patientId === patient.id),
          implants: implantRows.filter(row => row.patientId === patient.id).map(row => backupImplant(row, new Set(imageRows.filter(image => image.patientId === patient.id).map(image => image.id)))),
          additional: { periimplantAssessments: implantAssessmentRows.filter(row => row.patientId === patient.id).map(row => ({ implant_id: row.implantId, tooth: row.tooth, exam_date: row.examDate, sites: JSON.parse(row.sites), keratinized_width: row.keratinizedWidth, plaque: row.plaque, note: row.note })) },
        }, new Date().toISOString());
      }));
      const header = `# Fichas clínicas · Gestión Dental\n\n_${patientRows.length} ${patientRows.length === 1 ? "paciente" : "pacientes"} · descargado ${chileDay(new Date().toISOString()).split("-").reverse().join("-")}${annulledEvolutionsOmitted ? ` · ${annulledEvolutionsOmitted} evoluciones anuladas omitidas (se conservan en la app y en Drive)` : ""}_\n\n---\n\n`;
      const body = header + parts.join("\n---\n\n");
      return new Response(body, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="gestion-dental-pacientes.md"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    }

    const images = await Promise.all(imageRows.map(async (image) => {
      const object = env.BUCKET ? await env.BUCKET.get(image.objectKey) : null;
      const bytes = object ? new Uint8Array(await object.arrayBuffer()) : null;
      return {
        ...image,
        contentBase64: bytes ? toBase64(bytes) : null,
        contentAvailable: Boolean(bytes),
      };
    }));

    const payload = {
      format: "gestion-dental-clinical-export",
      version: 1,
      exportedAt: new Date().toISOString(),
      tables: {
        patients: patientRows,
        evolutions: evolutionRows,
        budgets: budgetRows,
        appointments: appointmentRows,
        payments: paymentRows,
        periodontalExams: perioRows,
        toothStatuses: toothRows,
        clinicalImages: images,
        patientDocuments: documentRows,
        ...(signatureRows.length ? { consentSignatures: signatureRows } : {}),
        ...(productRows.length ? { biomedicalProducts: productRows } : {}),
        ...(implantRows.length ? { implants: implantRows } : {}),
        ...(implantAssessmentRows.length ? { implantPeriImplantAssessments: implantAssessmentRows } : {}),
        driveBackups: backupRows,
      },
      counts: {
        patients: patientRows.length,
        evolutions: evolutionRows.length,
        annulledEvolutionsOmitted,
        budgets: budgetRows.length,
        appointments: appointmentRows.length,
        payments: paymentRows.length,
        periodontalExams: perioRows.length,
        toothStatuses: toothRows.length,
        clinicalImages: images.length,
        patientDocuments: documentRows.length,
        ...(signatureRows.length ? { consentSignatures: signatureRows.length } : {}),
        ...(productRows.length ? { biomedicalProducts: productRows.length } : {}),
        ...(implantRows.length ? { implants: implantRows.length } : {}),
        ...(implantAssessmentRows.length ? { implantPeriImplantAssessments: implantAssessmentRows.length } : {}),
        unavailableImageFiles: images.filter((image) => !image.contentAvailable).length,
        driveBackups: backupRows.length,
      },
    };

    const filename = `gestion-dental-pacientes-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return fail("No se pudo generar la descarga de las fichas. Intenta de nuevo.", 503);
  }
}
