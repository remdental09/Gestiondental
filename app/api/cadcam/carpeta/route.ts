import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor, driveCreateFolder } from "@/app/drive-oauth";
import { patientKindFolder } from "@/app/cadcam-drive";
import { fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { CADCAM_KINDS, cadcamFileName, cadcamItem, parseCadcamMeta, type CadcamKind } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Crea en el Drive del profesional la carpeta de un caso (por ejemplo, la de exocad) y su registro; los archivos se suben después, uno a uno. */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  const ownerId = user?.userId;
  if (!user || !ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const body = await request.json().catch(() => null) as (Record<string, unknown> & { patientId?: number; kind?: string }) | null;
  const patientId = Number(body?.patientId), kind = body?.kind as CadcamKind;
  if (!body || !Number.isSafeInteger(patientId) || patientId < 1 || !CADCAM_KINDS.includes(kind)) return fail("Faltan datos de la carpeta.");
  const name = cadcamFileName(body.name);
  const patient = await env.DB.prepare("SELECT id, name FROM patients WHERE id = ? AND owner_id = ?").bind(patientId, ownerId).first<{ id: number; name: string }>();
  if (!patient) return fail("Paciente no encontrado.", 404);
  const access = await driveAccessFor(user).catch(() => null);
  if (!access) return fail("Conecta Google Drive en Configuración para subir carpetas.", 409);
  try {
    const parent = await patientKindFolder(access.accessToken, ownerId, patientId, patient.name, kind);
    const created = await driveCreateFolder(access.accessToken, name, parent);
    if (!created.id) throw new Error("No se pudo crear la carpeta en Drive.");
    const meta = parseCadcamMeta(kind, body);
    const result = await env.DB.prepare("INSERT INTO cadcam_files (owner_id, patient_id, kind, object_key, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at, storage, drive_id, is_folder) VALUES (?, ?, ?, '', ?, 'carpeta', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'drive', ?, 1)")
      .bind(ownerId, patientId, kind, name, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, new Date().toISOString(), created.id).run();
    const row = await ownedFile(String(result.meta.last_row_id), ownerId);
    return Response.json({ item: row ? cadcamItem(row) : null });
  } catch (error) { return fail(error instanceof Error ? error.message : "No se pudo crear la carpeta en Drive.", 502); }
}
