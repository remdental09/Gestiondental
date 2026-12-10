import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { getChatGPTUser, spaceRoleOf } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { patients } from "@/db/schema";
import { canManageTeam } from "@/lib/clinic-team";
import { PATIENT_DELETE_STEPS, PATIENT_ROW_DELETE_SQL } from "@/lib/delete-patient";
import { thumbKey } from "@/lib/image-keys";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const optionalMissing = (cause: unknown) => /no such table|no such column/i.test(cause instanceof Error ? cause.message : String(cause));

/** Elimina por completo un paciente (fichas de simulación). Solo titular o administrador; exige el id y el nombre exacto. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Inicia sesión." }, 401);
  if (!canManageTeam(spaceRoleOf(user))) return json({ error: "Solo el titular o un administrador puede eliminar pacientes." }, 403);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);

  let body: { patientId?: unknown; confirmName?: unknown };
  try { body = await request.json() as typeof body; } catch { return json({ error: "Solicitud inválida." }, 400); }
  const patientId = Number(body?.patientId);
  if (!Number.isSafeInteger(patientId) || patientId < 1) return json({ error: "Paciente inválido." }, 400);
  if (!env.DB) return json({ error: "Base de datos no disponible." }, 503);

  const [patient] = await getDb()
    .select({ id: patients.id, name: patients.name })
    .from(patients)
    .where(and(eq(patients.id, patientId), eq(patients.ownerId, user.userId)))
    .limit(1);
  if (!patient) return json({ error: "Paciente no encontrado." }, 404);
  if (typeof body.confirmName !== "string" || body.confirmName.trim() !== patient.name.trim()) {
    return json({ error: "El nombre de confirmación no coincide con el paciente." }, 400);
  }

  const r2Keys: string[] = [];
  try {
    const imgs = await env.DB.prepare("SELECT object_key FROM clinical_images WHERE owner_id = ?1 AND patient_id = ?2").bind(user.userId, patientId).all<{ object_key: string }>();
    for (const row of imgs.results ?? []) if (row.object_key) r2Keys.push(row.object_key, thumbKey(row.object_key));
  } catch (cause) { if (!optionalMissing(cause)) return json({ error: "No se pudieron listar las imágenes del paciente." }, 503); }
  try {
    const cad = await env.DB.prepare("SELECT object_key FROM cadcam_files WHERE owner_id = ?1 AND patient_id = ?2 AND storage = 'app'").bind(user.userId, patientId).all<{ object_key: string }>();
    for (const row of cad.results ?? []) if (row.object_key) r2Keys.push(row.object_key);
  } catch (cause) { if (!optionalMissing(cause)) return json({ error: "No se pudieron listar los archivos CAD/CAM del paciente." }, 503); }

  for (const step of PATIENT_DELETE_STEPS) {
    try { await env.DB.prepare(step.sql).bind(user.userId, patientId).run(); }
    catch (cause) { if (!optionalMissing(cause)) return json({ error: `No se pudo eliminar ${step.table}. El paciente no se eliminó.` }, 503); }
  }
  try { await env.DB.prepare(PATIENT_ROW_DELETE_SQL).bind(user.userId, patientId).run(); }
  catch { return json({ error: "No se pudo eliminar el paciente. Puede tener registros que aún no se pueden borrar." }, 503); }

  if (env.BUCKET && r2Keys.length > 0) await Promise.allSettled(r2Keys.map((key) => env.BUCKET!.delete(key)));
  return json({ ok: true, patientId, name: patient.name });
}
