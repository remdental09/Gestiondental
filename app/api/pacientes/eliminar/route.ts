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

  // Citas sincronizadas: primero se cancela el evento en Google (o queda en cola de reintento), después se borran los vínculos.
  let calendarPending = 0;
  try {
    const rows = await env.DB.prepare("SELECT id FROM appointments WHERE owner_id = ?1 AND patient_id = ?2").bind(user.userId, patientId).all<{ id: number }>();
    const { cancelLinkedAppointmentInGoogle } = await import("@/app/drive-oauth");
    for (const row of rows.results ?? []) {
      const status = await cancelLinkedAppointmentInGoogle(user.userId, row.id).catch(() => "pending" as const);
      if (status === "pending") calendarPending += 1;
    }
  } catch (cause) { if (!optionalMissing(cause)) return json({ error: "No se pudieron cancelar las citas en Google Calendar. El paciente no se eliminó." }, 503); }

  // Todo o nada: una sola transacción (batch de D1) con las tablas que existen; si algo falla no se borra nada.
  let existing: Set<string>;
  try {
    const found = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
    existing = new Set((found.results ?? []).map((row) => row.name));
  } catch { return json({ error: "No se pudo preparar la eliminación. El paciente no se eliminó." }, 503); }
  const statements = [
    ...PATIENT_DELETE_STEPS.filter((step) => existing.has(step.table)).map((step) => env.DB!.prepare(step.sql).bind(user.userId, patientId)),
    env.DB!.prepare(PATIENT_ROW_DELETE_SQL).bind(user.userId, patientId),
  ];
  try { await env.DB!.batch(statements); }
  catch { return json({ error: "No se pudo eliminar el paciente; no se borró nada. Puede tener registros que aún no se pueden borrar." }, 503); }

  let leftoverObjects = 0;
  if (env.BUCKET && r2Keys.length > 0) {
    const results = await Promise.allSettled(r2Keys.map((key) => env.BUCKET!.delete(key)));
    leftoverObjects = results.filter((result) => result.status === "rejected").length;
  }
  const notes = [
    calendarPending ? `${calendarPending} cita(s) siguen pendientes de cancelar en Google Calendar; se reintenta sola.` : "",
    leftoverObjects ? `${leftoverObjects} archivo(s) no se pudieron borrar del almacenamiento; avisa al desarrollador.` : "",
  ].filter(Boolean);
  return json({ ok: true, patientId, name: patient.name, calendarPending, leftoverObjects, ...(notes.length ? { warning: notes.join(" ") } : {}) });
}
