import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { patients } from "@/db/schema";
import { isDeveloperEmail } from "@/lib/developer-dashboard";
import { PATIENT_RESET_STEPS, resetNameMatches } from "@/lib/developer-reset-patient";
import { thumbKey } from "@/lib/image-keys";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const optionalMissing = (cause: unknown) => /no such table|no such column/i.test(cause instanceof Error ? cause.message : String(cause));

/**
 * Limpia todos los registros clínicos de una ficha de pruebas conservando los datos personales del paciente.
 * Uso exclusivo para el desarrollador (DEVELOPER_EMAILS).
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión." }, 401);
  if (!isDeveloperEmail(user.email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS)) {
    return json({ error: "Esta acción es solo para el desarrollador." }, 403);
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Origen no permitido." }, 403);
  }

  let body: { patientId?: unknown; confirmName?: unknown };
  try {
    body = await request.json() as { patientId?: unknown; confirmName?: unknown };
  } catch {
    return json({ error: "Solicitud inválida." }, 400);
  }
  const patientId = Number(body?.patientId);
  const confirmName = typeof body?.confirmName === "string" ? body.confirmName : "";
  if (!Number.isSafeInteger(patientId) || patientId < 1) {
    return json({ error: "Identificador de ficha inválido." }, 400);
  }
  if (!env.DB) return json({ error: "Base de datos no disponible." }, 503);

  const db = getDb();
  const [patient] = await db
    .select({ id: patients.id, name: patients.name })
    .from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.ownerId, user.userId)))
    .limit(1);
  if (!patient) return json({ error: "Ficha no encontrada." }, 404);
  if (!resetNameMatches(patient.name, confirmName)) {
    return json({ error: "El nombre de confirmación no coincide con la ficha." }, 400);
  }

  const r2Keys: string[] = [];
  try {
    const imgs = await env.DB.prepare("SELECT object_key FROM clinical_images WHERE owner_id = ?1 AND patient_id = ?2")
      .bind(user.userId, patientId)
      .all<{ object_key: string }>();
    for (const row of imgs.results ?? []) {
      if (row.object_key) r2Keys.push(row.object_key, thumbKey(row.object_key));
    }
  } catch (cause) {
    if (!optionalMissing(cause)) return json({ error: "No se pudieron listar las imágenes del paciente." }, 503);
  }
  try {
    const cad = await env.DB.prepare("SELECT object_key FROM cadcam_files WHERE owner_id = ?1 AND patient_id = ?2 AND storage = 'app'")
      .bind(user.userId, patientId)
      .all<{ object_key: string }>();
    for (const row of cad.results ?? []) {
      if (row.object_key) r2Keys.push(row.object_key);
    }
  } catch (cause) {
    if (!optionalMissing(cause)) return json({ error: "No se pudieron listar los archivos CAD/CAM del paciente." }, 503);
  }

  for (const step of PATIENT_RESET_STEPS) {
    try {
      await env.DB.prepare(step.sql).bind(user.userId, patientId).run();
    } catch (cause) {
      if (!optionalMissing(cause)) {
        return json({ error: `No se pudo limpiar la tabla ${step.table}.` }, 503);
      }
    }
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE patients SET reason = 'Evaluación', status = 'Evaluación', allergies = 'Sin registrar', history = 'Sin registrar', drive_folder_id = NULL, updated_at = ?1 WHERE id = ?2 AND owner_id = ?3",
  ).bind(now, patientId, user.userId).run();

  if (env.BUCKET && r2Keys.length > 0) {
    await Promise.allSettled(r2Keys.map((key) => env.BUCKET!.delete(key)));
  }

  return json({ ok: true, patientId, name: patient.name, deletedObjects: r2Keys.length });
}
