// Archivos CAD/CAM en el Drive del profesional (permiso drive.file: solo lo que la app creó).
// Estructura: «SpeakDent CAD-CAM» / «<Paciente> (ficha N)» / «Escaneos» o «Diseños» / lo que se suba.
import { env } from "cloudflare:workers";
import { driveApi, driveCreateFolder, driveErrorReason } from "@/app/drive-oauth";
import { driveQuote, patientFolderName, type CadcamKind } from "@/lib/cadcam";
import { isInsideFolder, walkTree } from "@/lib/cadcam-tree";

const FOLDER = "application/vnd.google-apps.folder";
const API = "https://www.googleapis.com/drive/v3/files";
type DriveFile = { id: string; name?: string; mimeType?: string; size?: string; parents?: string[]; trashed?: boolean };
export type DriveCall = <T>(url: string, init?: RequestInit) => Promise<T>;
const bind = (token: string): DriveCall => (url, init) => driveApi(token, url, init);

const folderUrl = (id: string) => `${API}/${encodeURIComponent(id)}?fields=id,mimeType,trashed`;
async function folderAlive(call: DriveCall, id: string) {
  try { const file = await call<DriveFile>(folderUrl(id)); return file.mimeType === FOLDER && !file.trashed; } catch { return false; }
}

/** Carpeta guardada con esa clave si todavía existe en Drive; si no, la crea y la anota. */
async function ensureFolder(token: string, ownerId: string, key: string, name: string, parentId: string | null): Promise<string> {
  const call = bind(token);
  const db = env.DB;
  if (!db) throw new Error("Base de datos no disponible.");
  const known = await db.prepare("SELECT folder_id FROM cadcam_drive_folders WHERE owner_id = ? AND key = ?").bind(ownerId, key).first<{ folder_id: string }>();
  if (known && await folderAlive(call, known.folder_id)) return known.folder_id;
  const created = await driveCreateFolder(token, name, parentId);
  if (!created.id) throw new Error("No se pudo crear la carpeta en Drive.");
  await db.prepare("INSERT INTO cadcam_drive_folders (owner_id, key, folder_id) VALUES (?, ?, ?) ON CONFLICT(owner_id, key) DO UPDATE SET folder_id = excluded.folder_id").bind(ownerId, key, created.id).run();
  return created.id;
}

/** Carpeta de Drive donde van los escaneos o diseños de un paciente. */
export async function patientKindFolder(token: string, ownerId: string, patientId: number, patientName: string, kind: CadcamKind): Promise<string> {
  const root = await ensureFolder(token, ownerId, "root", "SpeakDent CAD-CAM", null);
  const patient = await ensureFolder(token, ownerId, `p${patientId}`, patientFolderName(patientName, patientId), root);
  return ensureFolder(token, ownerId, `p${patientId}:${kind}`, kind === "escaneo" ? "Escaneos" : "Diseños", patient);
}

/** Carpeta hija con ese nombre dentro de `parentId`; la crea si no existe. */
export async function childFolder(token: string, parentId: string, name: string): Promise<string> {
  const call = bind(token);
  const query = new URLSearchParams({ q: `${driveQuote(parentId)} in parents and name = ${driveQuote(name)} and mimeType = '${FOLDER}' and trashed = false`, fields: "files(id)", pageSize: "1" });
  const found = await call<{ files?: DriveFile[] }>(`${API}?${query}`);
  if (found.files?.[0]?.id) return found.files[0].id;
  const created = await driveCreateFolder(token, name, parentId);
  if (!created.id) throw new Error("No se pudo crear una subcarpeta en Drive.");
  return created.id;
}

/** Sube un archivo a una carpeta de Drive pasándole el cuerpo de la solicitud tal cual (sin cargarlo en memoria). */
export async function uploadStreamToDrive(token: string, parentId: string, name: string, size: number, body: ReadableStream<Uint8Array>): Promise<string> {
  const start = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": String(size) },
    body: JSON.stringify({ name, parents: [parentId] }),
  });
  const location = start.headers.get("Location");
  if (!start.ok || !location) throw new Error(`Google Drive rechazó el archivo (${await driveErrorReason(start)}).`);
  const fixed = new FixedLengthStream(size);
  const piping = body.pipeTo(fixed.writable).catch(() => undefined);
  const response = await fetch(location, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: fixed.readable });
  await piping;
  if (!response.ok) throw new Error(`Google Drive rechazó el archivo (${await driveErrorReason(response)}).`);
  const id = (await response.json() as { id?: string }).id;
  if (!id) throw new Error("Google Drive no devolvió el archivo.");
  return id;
}

/** El archivo tal como está en Drive (flujo directo); null si ya no existe o no se puede leer. */
export async function openDriveFile(token: string, fileId: string): Promise<Response | null> {
  const response = await fetch(`${API}/${encodeURIComponent(fileId)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  return response.ok && response.body ? response : null;
}

export async function folderTree(token: string, folderId: string) {
  const call = bind(token);
  return walkTree(async id => {
    const out: DriveFile[] = [];
    let page = "";
    do {
      const query = new URLSearchParams({ q: `${driveQuote(id)} in parents and trashed = false`, fields: "nextPageToken,files(id,name,mimeType,size,trashed)", pageSize: "200", ...(page ? { pageToken: page } : {}) });
      const data = await call<{ files?: DriveFile[]; nextPageToken?: string }>(`${API}?${query}`);
      out.push(...(data.files ?? [])); page = data.nextPageToken ?? "";
    } while (page && out.length < 1000);
    return out;
  }, folderId);
}

export const insideFolder = (token: string, fileId: string, folderId: string) => {
  const call = bind(token);
  return isInsideFolder(async id => {
    try { const file = await call<DriveFile>(`${API}/${encodeURIComponent(id)}?fields=id,parents,trashed`); return file.trashed ? null : file.parents ?? []; } catch { return null; }
  }, fileId, folderId);
};
export async function driveFileInfo(token: string, fileId: string) {
  try { return await bind(token)<DriveFile>(`${API}/${encodeURIComponent(fileId)}?fields=id,name,size,mimeType,trashed`); } catch { return null; }
}
