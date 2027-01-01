import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { driveAccessFor } from "@/app/drive-oauth";
import { patientKindFolder, uploadStreamToDrive } from "@/app/cadcam-drive";
import { fail, ownedFile, sameOrigin } from "@/app/cadcam-server";
import { CADCAM_COLUMNS, CADCAM_FORMATS, CADCAM_KINDS, CADCAM_MAX_BYTES, cadcamFileName, cadcamFormat, cadcamItem, parseCadcamMeta, type CadcamKind, type CadcamRow } from "@/lib/cadcam";
import { checkUploadQuota } from "@/lib/space-quota";

export const runtime = "edge";
export const dynamic = "force-dynamic";

/** Archivos CAD/CAM de un paciente (escaneos y diseños), los más nuevos primero. */
export async function GET(request: Request) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const patientId = Number(new URL(request.url).searchParams.get("patientId"));
  if (!Number.isSafeInteger(patientId) || patientId < 1) return fail("Paciente no válido.");
  const rows = await env.DB.prepare(`SELECT ${CADCAM_COLUMNS} FROM cadcam_files WHERE owner_id = ? AND patient_id = ? ORDER BY id DESC`).bind(ownerId, patientId).all<CadcamRow>();
  return Response.json({ patientId, items: rows.results.map(cadcamItem) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Sube un archivo: el cuerpo es el archivo mismo (sin formulario, para no cargarlo en memoria) y los datos van en la URL.
 * ?patientId=&kind=escaneo|diseno&storage=app|drive&name=&arch=&source=&job=&software=&teeth=&status=&takenOn=&note=
 * storage=app lo guarda en el almacenamiento de la app (cuenta para la cuota); storage=drive, en el Drive del profesional.
 */
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  const ownerId = user?.userId;
  if (!user || !ownerId) return fail("Inicia sesión para subir archivos.", 401);
  if (!sameOrigin(request)) return fail("Origen no permitido.", 403);
  if (!env.BUCKET || !env.DB) return fail("Almacenamiento no disponible.", 503);
  const params = new URL(request.url).searchParams;
  const patientId = Number(params.get("patientId")), kind = params.get("kind") as CadcamKind, storage = params.get("storage") === "drive" ? "drive" : "app";
  const name = cadcamFileName(params.get("name")), format = cadcamFormat(name);
  if (!Number.isSafeInteger(patientId) || patientId < 1 || !CADCAM_KINDS.includes(kind)) return fail("Faltan datos del archivo.");
  if (!format) return fail(`Formato no aceptado. Usa ${CADCAM_FORMATS.map(item => item.toUpperCase()).join(", ")}.`, 415);
  const size = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isSafeInteger(size) || size < 1) return fail("No se recibió el archivo.", 411);
  if (size > CADCAM_MAX_BYTES) return fail(`El archivo supera el máximo de ${CADCAM_MAX_BYTES / 1024 / 1024} MB. Comprímelo en ZIP o exporta una malla más liviana.`, 413);
  const patient = await env.DB.prepare("SELECT id, name FROM patients WHERE id = ? AND owner_id = ?").bind(patientId, ownerId).first<{ id: number; name: string }>();
  if (!patient) return fail("Paciente no encontrado.", 404);
  const meta = parseCadcamMeta(kind, Object.fromEntries(params));
  const insert = (key: string, driveId: string) => env.DB!.prepare("INSERT INTO cadcam_files (owner_id, patient_id, kind, object_key, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at, storage, drive_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(ownerId, patientId, kind, key, name, format, size, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, new Date().toISOString(), storage, driveId).run();
  const respond = async (id: number | undefined) => {
    const row = id ? await ownedFile(String(id), ownerId) : null;
    return Response.json({ item: row ? cadcamItem(row) : null });
  };

  if (storage === "drive") {
    const access = await driveAccessFor(user).catch(() => null);
    if (!access) return fail("Conecta Google Drive en Configuración para guardar ahí, o elige guardar en la app.", 409);
    try {
      const folder = await patientKindFolder(access.accessToken, ownerId, patientId, patient.name, kind);
      const driveId = await uploadStreamToDrive(access.accessToken, folder, name, size, request.body);
      return respond((await insert("", driveId)).meta.last_row_id);
    } catch (error) { return fail(error instanceof Error ? error.message : "No se pudo guardar en Drive.", 502); }
  }

  const quotaError = await checkUploadQuota(env.DB, ownerId, size);
  if (quotaError) return fail(`${quotaError} También puedes guardar el archivo en tu Google Drive.`, 413);
  const key = `cadcam/${ownerId}/${patientId}/${crypto.randomUUID()}`;
  try {
    const stored = await env.BUCKET.put(key, request.body, { httpMetadata: { contentType: "application/octet-stream" } });
    // Lo guardado debe coincidir con lo anunciado: así el tope y la cuota no se pueden eludir con un largo falso.
    if (stored.size !== size || stored.size > CADCAM_MAX_BYTES) { await env.BUCKET.delete(key); return fail("El archivo llegó incompleto. Intenta otra vez.", 400); }
    return respond((await insert(key, "")).meta.last_row_id);
  } catch {
    await env.BUCKET.delete(key).catch(() => undefined);
    return fail("No se pudo guardar el archivo. Intenta otra vez.", 503);
  }
}
