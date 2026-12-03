import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { CADCAM_KINDS, cadcamFileName, cadcamItem, driveFolderIdFromUrl, parseCadcamMeta, type CadcamKind } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Vincula una carpeta de Drive que el profesional ya tiene (se pega su enlace). La app solo guarda el enlace: no lee lo que hay dentro. */
export async function POST(request: Request) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const body = await request.json().catch(() => null) as (Record<string, unknown> & { patientId?: number; kind?: string }) | null;
  const patientId = Number(body?.patientId), kind = body?.kind as CadcamKind;
  if (!body || !Number.isSafeInteger(patientId) || patientId < 1 || !CADCAM_KINDS.includes(kind)) return fail("Faltan datos del enlace.");
  const driveId = driveFolderIdFromUrl(body.url);
  if (!driveId) return fail("Pega el enlace de la carpeta de Drive (empieza con https://drive.google.com/drive/folders/…).");
  const patient = await env.DB.prepare("SELECT id FROM patients WHERE id = ? AND owner_id = ?").bind(patientId, ownerId).first();
  if (!patient) return fail("Paciente no encontrado.", 404);
  const name = cadcamFileName(body.name) === "archivo" ? "Carpeta en Drive" : cadcamFileName(body.name);
  const meta = parseCadcamMeta(kind, body);
  const result = await env.DB.prepare("INSERT INTO cadcam_files (owner_id, patient_id, kind, object_key, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at, storage, drive_id, is_folder) VALUES (?, ?, ?, '', ?, 'carpeta', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'enlace', ?, 1)")
    .bind(ownerId, patientId, kind, name, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, new Date().toISOString(), driveId).run();
  const row = await ownedFile(String(result.meta.last_row_id), ownerId);
  return Response.json({ item: row ? cadcamItem(row) : null });
}
