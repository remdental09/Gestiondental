import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor } from "@/app/drive-oauth";
import { driveFileInfo } from "@/app/cadcam-drive";
import { fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { CADCAM_KINDS, cadcamFileName, cadcamFormat, cadcamItem, guessArch, parseCadcamMeta, type CadcamKind } from "@/lib/cadcam";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const MAX_PER_CALL = 20;

/**
 * Vincula archivos que el profesional eligió en el selector de Google Drive. No se copia nada: se guarda el id.
 * Google da a la app acceso a cada archivo elegido (permiso drive.file); aquí se comprueba que de verdad se pueda leer.
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  const ownerId = user?.userId;
  if (!user || !ownerId) return fail("Inicia sesión.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const body = await request.json().catch(() => null) as (Record<string, unknown> & { patientId?: number; kind?: string; ids?: unknown }) | null;
  const patientId = Number(body?.patientId), kind = body?.kind as CadcamKind;
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{10,}$/.test(id)))] : [];
  if (!body || !Number.isSafeInteger(patientId) || patientId < 1 || !CADCAM_KINDS.includes(kind) || !ids.length) return fail("Elige al menos un archivo de Drive.");
  if (ids.length > MAX_PER_CALL) return fail(`Elige hasta ${MAX_PER_CALL} archivos a la vez.`);
  const patient = await env.DB.prepare("SELECT id FROM patients WHERE id = ? AND owner_id = ?").bind(patientId, ownerId).first();
  if (!patient) return fail("Paciente no encontrado.", 404);
  const access = await driveAccessFor(user).catch(() => null);
  if (!access) return fail("Conecta Google Drive en Configuración.", 409);

  const meta = parseCadcamMeta(kind, body);
  const items = [], skipped: string[] = [];
  for (const id of ids) {
    const info = await driveFileInfo(access.accessToken, id);
    if (!info || info.trashed) { skipped.push("Un archivo no se pudo abrir: Google no dio acceso a la app."); continue; }
    const name = cadcamFileName(info.name), format = cadcamFormat(name);
    if (info.mimeType === "application/vnd.google-apps.folder") { skipped.push(`${name}: es una carpeta; usa «Enlazar carpeta de Drive».`); continue; }
    if (!format) { skipped.push(`${name}: formato no aceptado.`); continue; }
    const already = await env.DB.prepare("SELECT 1 AS ok FROM cadcam_files WHERE owner_id = ? AND patient_id = ? AND drive_id = ? LIMIT 1").bind(ownerId, patientId, id).first();
    if (already) { skipped.push(`${name}: ya estaba vinculado.`); continue; }
    const arch = kind === "escaneo" ? meta.arch || guessArch(name) : "";
    const result = await env.DB.prepare("INSERT INTO cadcam_files (owner_id, patient_id, kind, object_key, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at, storage, drive_id, is_folder) VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'drive', ?, 0)")
      .bind(ownerId, patientId, kind, name, format, Number(info.size) || 0, meta.takenOn, arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, new Date().toISOString(), id).run();
    const row = await ownedFile(String(result.meta.last_row_id), ownerId);
    if (row) items.push(cadcamItem(row));
  }
  if (!items.length) return fail(skipped[0] ?? "No se pudo vincular ningún archivo.", 422);
  return Response.json({ items, skipped });
}
