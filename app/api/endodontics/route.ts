import { saveSpecialtyIfUnchanged } from "@/app/specialty-conditional-db";
import { and, eq, inArray } from "drizzle-orm";
import { budgetPdfDigest } from "@/lib/budget-document-proof";
import { getChatGPTUser, personalIdOf } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { clinicalImages, patients } from "@/db/schema";
import { endoVersionDays, loadAllEndo, loadEndo, loadEndoAt, saveEndo } from "@/app/endodontics-db";
import { caseStatus, emptyEndo, normalizeEndo, referencedEndoImageIds } from "@/lib/endodontics";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });
const todayChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Sin patientId: casos endodónticos abiertos o con control pendiente de todos los pacientes. Con patientId: el endograma completo. */
export async function GET(request: Request) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  try {
    const param = new URL(request.url).searchParams.get("patientId");
    if (param === null) {
      const today = todayChile();
      const all = await loadAllEndo(ownerId);
      return Response.json({ cases: all.flatMap(item => item.data.cases.map(c => ({ patientId: item.patientId, caseId: c.id, tooth: c.tooth, type: c.type, status: caseStatus(c, today), nextControlDate: c.nextControlDate }))).filter(c => c.status !== "Cerrado") }, { headers });
    }
    const patientId = Number(param);
    if (!Number.isSafeInteger(patientId) || patientId < 1) return fail("Paciente inválido.");
    const [patient] = await getDb().select({ id: patients.id }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
    if (!patient) return fail("Paciente no encontrado.", 404);
    const params = new URL(request.url).searchParams;
    if (params.get("versions") === "1") return Response.json({ days: await endoVersionDays(ownerId, patientId) }, { headers });
    const at = params.get("at");
    if (at) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(at)) return fail("Fecha inválida.");
      return Response.json({ data: (await loadEndoAt(ownerId, patientId, at)) ?? emptyEndo() }, { headers });
    }
    const found = await loadEndo(ownerId, patientId);
    return Response.json({ patientId, data: found?.data ?? emptyEndo(), finished: found?.finished ?? false }, { headers });
  } catch { return fail("No se pudo leer el endograma.", 500); }
}

export async function PUT(request: Request) {
  const viewer=await getChatGPTUser();
  const ownerId=viewer?.userId;
  if (!ownerId||!viewer) return fail("Inicia sesión.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  try {
    const body = await request.json() as { patientId?: unknown; data?: unknown; expectedBudgetScope?: unknown; expectedSnapshot?: unknown; finished?: unknown };
    if(body.expectedBudgetScope!==undefined&&body.expectedBudgetScope!==await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([ownerId,personalIdOf(viewer)]))))
      return fail("Cambió el espacio de origen de la evolución.",409);
    const patientId = Number(body.patientId);
    if (!Number.isSafeInteger(patientId) || patientId < 1) return fail("Paciente inválido.");
    const db = getDb();
    const [patient] = await db.select({ id: patients.id }).from(patients).where(and(eq(patients.id, patientId), eq(patients.ownerId, ownerId)));
    if (!patient) return fail("Paciente no encontrado.", 404);
    const data = normalizeEndo(body.data);
    const ids = referencedEndoImageIds(data);
    if (ids.length) {
      const owned = await db.select({ id: clinicalImages.id }).from(clinicalImages).where(and(eq(clinicalImages.ownerId, ownerId), eq(clinicalImages.patientId, patientId), inArray(clinicalImages.id, ids)));
      if (owned.length !== ids.length) return fail("Una de las radiografías no pertenece a este paciente.", 400);
    }
    if (body.expectedSnapshot !== undefined) {
      await loadEndo(ownerId, patientId);
      if (!await saveSpecialtyIfUnchanged("endodontic_records", ownerId, patientId, body.expectedSnapshot, data, body.finished === true, normalizeEndo)) return fail("El endograma cambió. Revísalo antes de guardar.", 409);
      // Preserve the existing dated history mechanism after the conditional write.
      await import("@/app/endodontics-db").then(m => m.recordEndoVersion(ownerId, patientId, data)).catch(() => undefined);
    } else await saveEndo(ownerId, patientId, data, false);
    return Response.json({ data }, { headers });
  } catch { return fail("No se pudo guardar el endograma.", 500); }
}
