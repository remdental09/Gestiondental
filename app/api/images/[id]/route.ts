import { env } from "cloudflare:workers";
import { fileDisposition } from "@/lib/word-report";
import { and, eq } from "drizzle-orm";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { biomedicalProducts, clinicalImages } from "@/db/schema";
import { IMAGE_CACHE_CONTROL, thumbKey } from "@/lib/image-keys";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => Response.json({ error }, { status });
type Context = { params: Promise<{ id: string }> };
async function owned(id: string, ownerId: string) {
  const key = Number(id);
  if (!Number.isSafeInteger(key) || key < 1) return null;
  const [image] = await getDb().select().from(clinicalImages).where(and(eq(clinicalImages.id, key), eq(clinicalImages.ownerId, ownerId)));
  return image || null;
}
export async function GET(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (!env.BUCKET) return fail("Imágenes no disponibles.", 503);
  const image = await owned((await context.params).id, ownerId);
  if (!image || image.kind.startsWith("Comprobante de pago")) return fail("Imagen no encontrada.", 404);
  // ?thumb=1: miniatura de la grilla; las imágenes antiguas sin miniatura entregan el original.
  const wantsThumb = new URL(request.url).searchParams.get("thumb") === "1" && image.contentType.startsWith("image/");
  const thumb = wantsThumb ? await env.BUCKET.get(thumbKey(image.objectKey)) : null;
  const object = thumb ?? await env.BUCKET.get(image.objectKey);
  if (!object) return fail("Imagen no disponible.", 404);
  // Cada id es inmutable (reemplazar = subir otra): caché privada del navegador, nunca compartida.
  return new Response(object.body, { headers: { "Content-Type": thumb ? "image/jpeg" : image.contentType, "Cache-Control": IMAGE_CACHE_CONTROL, "X-Content-Type-Options": "nosniff", "Content-Disposition": thumb ? "inline" : fileDisposition(image.contentType, image.name), "Vary": "Cookie" } });
}
export async function DELETE(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  if (!env.BUCKET) return fail("Imágenes no disponibles.", 503);
  const image = await owned((await context.params).id, ownerId);
  if (!image || image.kind.startsWith("Comprobante de pago")) return fail("Imagen no encontrada.", 404);
  // Niza adjunta la identidad y los metadatos revisados para evitar borrar otra versión.
  if (request.headers.get("content-type")?.includes("application/json")) {
    const body = await request.json().catch(() => null) as {patientId?:unknown;expected?:unknown} | null;
    const { sameClinicalValue } = await import("@/lib/clinical-value");
    if (!body || body.patientId !== image.patientId || !sameClinicalValue(body.expected, {kind:image.kind,tooth:image.tooth,note:image.note}))
      return fail("La imagen cambió. Revisa sus datos antes de quitarla.", 409);
  }
  // La foto de la etiqueta de un producto registrado es parte de su trazabilidad: se quita junto con el producto, desde la pestaña Productos.
  const [linked] = await getDb().select({ id: biomedicalProducts.id }).from(biomedicalProducts).where(and(eq(biomedicalProducts.imageId, image.id), eq(biomedicalProducts.ownerId, ownerId))).limit(1);
  if (linked) return fail("Esta foto pertenece a un producto del registro de trazabilidad. Quítala desde la pestaña Productos.", 409);
  try {
    await env.BUCKET.delete([image.objectKey, thumbKey(image.objectKey)]);
    await getDb().delete(clinicalImages).where(and(eq(clinicalImages.id, image.id), eq(clinicalImages.ownerId, ownerId)));
    return Response.json({ ok: true });
  } catch { return fail("No se pudo quitar la imagen.", 503); }
}

/** Corrige metadatos de una imagen clínica existente sin cambiar el archivo. */
export async function PATCH(request: Request, context: Context) {
  const ownerId = (await getChatGPTUser())?.userId;
  if (!ownerId) return fail("Inicia sesión.", 401);
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Origen no permitido.", 403);
  const body = await request.json().catch(() => null) as { patientId?: unknown; metadata?: Record<string,unknown>; expected?: unknown } | null;
  const patientId = Number(body?.patientId);
  if (!Number.isSafeInteger(patientId) || patientId < 1 || !body?.metadata) return fail("Datos no válidos.");
  const image = await owned((await context.params).id, ownerId);
  if (!image || image.patientId !== patientId || image.kind.startsWith("Comprobante de pago") || image.kind === "Producto biomédico")
    return fail("Imagen no disponible para esta operación.", 404);
  const { cleanImageMetadata } = await import("@/lib/clinical-image-metadata");
  const { sameClinicalValue } = await import("@/lib/clinical-value");
  const metadata = cleanImageMetadata(body.metadata);
  if (!metadata) return fail("Revisa tipo, pieza y nota de la imagen.");
  const previous = {kind:image.kind,tooth:image.tooth,note:image.note};
  if (!sameClinicalValue(previous, body.expected)) return fail("La imagen cambió. Revisa sus datos antes de guardar.", 409);
  const db = getDb();
  const [linked] = await db.select({id:biomedicalProducts.id}).from(biomedicalProducts)
    .where(and(eq(biomedicalProducts.imageId,image.id),eq(biomedicalProducts.ownerId,ownerId))).limit(1);
  if (linked) return fail("Corrige la etiqueta desde Productos para conservar su trazabilidad.", 409);
  const { isNull } = await import("drizzle-orm");
  const changed = await db.update(clinicalImages).set(metadata).where(and(eq(clinicalImages.id,image.id),
    eq(clinicalImages.ownerId,ownerId),eq(clinicalImages.patientId,patientId),eq(clinicalImages.kind,image.kind),
    image.tooth === null ? isNull(clinicalImages.tooth) : eq(clinicalImages.tooth,image.tooth),eq(clinicalImages.note,image.note)))
    .returning({id:clinicalImages.id});
  if (!changed.length) return fail("La imagen cambió en otra sesión.", 409);
  const verified = await owned(String(image.id),ownerId);
  if (!verified || !sameClinicalValue({kind:verified.kind,tooth:verified.tooth,note:verified.note},metadata))
    return fail("No se pudo verificar el cambio. Relee la ficha.", 503);
  return Response.json({ok:true,verified:true}, {headers:{"Cache-Control":"no-store"}});
}
