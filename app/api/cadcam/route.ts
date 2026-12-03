import { env } from "cloudflare:workers";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { CADCAM_FORMATS, CADCAM_KINDS, CADCAM_MAX_BYTES, cadcamFileName, cadcamFormat, cadcamItem, parseCadcamMeta, type CadcamKind, type CadcamRow as Row } from "@/lib/cadcam";
import { checkUploadQuota } from "@/lib/space-quota";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** Archivos CAD/CAM de un paciente (escaneos y diseños), los más nuevos primero. */
export async function GET(request: Request) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!env.DB) return fail("Base de datos no disponible.", 503);
  const patientId = Number(new URL(request.url).searchParams.get("patientId"));
  if (!Number.isSafeInteger(patientId) || patientId < 1) return fail("Paciente no válido.");
  const rows = await env.DB.prepare("SELECT id, patient_id, kind, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at FROM cadcam_files WHERE owner_id = ? AND patient_id = ? ORDER BY id DESC").bind(ownerId, patientId).all<Row>();
  return Response.json({ items: rows.results.map(cadcamItem) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * Sube un archivo: el cuerpo es el archivo mismo (sin formulario, para no cargarlo en memoria) y los datos van en la URL.
 * ?patientId=&kind=escaneo|diseno&name=&arch=&source=&job=&software=&teeth=&status=&takenOn=&note=
 */
export async function POST(request: Request) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión para subir archivos.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  if (!env.BUCKET || !env.DB) return fail("Almacenamiento no disponible.", 503);
  const params = new URL(request.url).searchParams;
  const patientId = Number(params.get("patientId")), kind = params.get("kind") as CadcamKind;
  const name = cadcamFileName(params.get("name")), format = cadcamFormat(name);
  if (!Number.isSafeInteger(patientId) || patientId < 1 || !CADCAM_KINDS.includes(kind)) return fail("Faltan datos del archivo.");
  if (!format) return fail(`Formato no aceptado. Usa ${CADCAM_FORMATS.map(item => item.toUpperCase()).join(", ")}.`, 415);
  const size = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isSafeInteger(size) || size < 1) return fail("No se recibió el archivo.", 411);
  if (size > CADCAM_MAX_BYTES) return fail(`El archivo supera el máximo de ${CADCAM_MAX_BYTES / 1024 / 1024} MB. Comprímelo en ZIP o exporta una malla más liviana.`, 413);
  const patient = await env.DB.prepare("SELECT id FROM patients WHERE id = ? AND owner_id = ?").bind(patientId, ownerId).first();
  if (!patient) return fail("Paciente no encontrado.", 404);
  const quotaError = await checkUploadQuota(env.DB, ownerId, size);
  if (quotaError) return fail(quotaError, 413);
  const meta = parseCadcamMeta(kind, Object.fromEntries(params));
  const key = `cadcam/${ownerId}/${patientId}/${crypto.randomUUID()}`;
  try {
    const stored = await env.BUCKET.put(key, request.body, { httpMetadata: { contentType: "application/octet-stream" } });
    // Lo guardado debe coincidir con lo anunciado: así el tope y la cuota no se pueden eludir con un largo falso.
    if (stored.size !== size || stored.size > CADCAM_MAX_BYTES) { await env.BUCKET.delete(key); return fail("El archivo llegó incompleto. Intenta otra vez.", 400); }
    const result = await env.DB.prepare("INSERT INTO cadcam_files (owner_id, patient_id, kind, object_key, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(ownerId, patientId, kind, key, name, format, size, meta.takenOn, meta.arch, meta.source, meta.job, meta.software, meta.teeth, meta.status, meta.note, new Date().toISOString()).run();
    const row = await env.DB.prepare("SELECT id, patient_id, kind, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at FROM cadcam_files WHERE id = ? AND owner_id = ?").bind(result.meta.last_row_id, ownerId).first<Row>();
    return Response.json({ item: row ? cadcamItem(row) : null });
  } catch {
    await env.BUCKET.delete(key).catch(() => undefined);
    return fail("No se pudo guardar el archivo. Intenta otra vez.", 503);
  }
}
