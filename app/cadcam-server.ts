// Piezas comunes de las rutas /api/cadcam.
import { env } from "cloudflare:workers";
import { CADCAM_COLUMNS, type CadcamRow } from "@/lib/cadcam";

export const fail = (error: string, status = 400) => Response.json({ error }, { status });
export const sameOrigin = (request: Request) => request.headers.get("origin") === new URL(request.url).origin;
/** Registro CAD/CAM de la cuenta; null si no existe o es de otra cuenta. */
export async function ownedFile(id: string, ownerId: string): Promise<CadcamRow | null> {
  const key = Number(id);
  if (!env.DB || !Number.isSafeInteger(key) || key < 1) return null;
  return env.DB.prepare(`SELECT ${CADCAM_COLUMNS} FROM cadcam_files WHERE id = ? AND owner_id = ?`).bind(key, ownerId).first<CadcamRow>();
}

/** Cabeceras para entregar un archivo como descarga genérica: nunca se interpreta en el navegador. */
export const downloadHeaders = (name: string, size?: number) => {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return { "Content-Type": "application/octet-stream", ...(size ? { "Content-Length": String(size) } : {}), "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}` };
};
