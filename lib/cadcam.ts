// Módulo CAD/CAM de la ficha: escaneos (intraoral o de modelo) y resultados de diseño (exocad, 3Shape, etc.).
// Los archivos son pesados y 3D: se guardan tal cual en R2; solo STL, PLY y OBJ se pueden ver en la app.

export type CadcamKind = "escaneo" | "diseno";
export const CADCAM_KINDS: readonly CadcamKind[] = ["escaneo", "diseno"];
export const CADCAM_KIND_LABEL: Record<CadcamKind, string> = { escaneo: "Escaneo", diseno: "Diseño" };

/** Tope por archivo: el Worker recibe cuerpos de hasta 100 MB. */
export const CADCAM_MAX_BYTES = 90 * 1024 * 1024;
/** Más pesado que esto no se abre en el visor (la memoria del teléfono); se descarga. */
export const CADCAM_VIEW_MAX_BYTES = 120 * 1024 * 1024;
/** Formatos aceptados (por extensión). */
export const CADCAM_FORMATS = ["stl", "ply", "obj", "off", "3mf", "stp", "step", "dcm", "xml", "zip", "7z", "pdf", "jpg", "jpeg", "png"] as const;
/** Los que el visor 3D abre. */
export const CADCAM_VIEWABLE = ["stl", "ply", "obj"] as const;
export const CADCAM_ACCEPT = CADCAM_FORMATS.map(format => `.${format}`).join(",");

export const CADCAM_ARCHES = ["Superior", "Inferior", "Ambas", "Mordida"] as const;
export const CADCAM_JOBS = ["Corona", "Puente", "Carilla", "Inlay / onlay", "Provisorio", "Pilar o barra sobre implante", "Guía quirúrgica", "Férula", "Modelo", "Otro"] as const;
export const CADCAM_SOFTWARES = ["exocad", "3Shape Dental System", "Medit", "Blue Sky Plan", "CEREC", "Otro"] as const;
export const CADCAM_SCANNERS = ["iTero", "Medit", "3Shape TRIOS", "Primescan", "Carestream", "Escáner de modelo", "Otro"] as const;
export const CADCAM_STATUSES = ["En diseño", "Aprobado", "Enviado a fresado o impresión", "Entregado"] as const;

export type CadcamMeta = { arch: string; source: string; job: string; software: string; teeth: string; status: string; takenOn: string; note: string };

/** Extensión en minúsculas si el archivo es de un formato aceptado; si no, "". */
export function cadcamFormat(fileName: string): string {
  const match = /\.([a-z0-9]{2,5})$/i.exec(fileName.trim());
  const ext = match?.[1].toLowerCase() ?? "";
  return (CADCAM_FORMATS as readonly string[]).includes(ext) ? ext : "";
}
export const cadcamViewable = (format: string) => (CADCAM_VIEWABLE as readonly string[]).includes(format);

const clean = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const oneOf = (value: unknown, allowed: readonly string[]) => typeof value === "string" && allowed.includes(value) ? value : "";
const isDay = (value: unknown) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
/** Piezas FDI como «11, 12, 21»: solo números de dos cifras válidos, sin repetir. */
export function cleanTeeth(value: unknown): string {
  if (typeof value !== "string") return "";
  const found = value.match(/\d{2}/g) ?? [];
  const valid = found.filter(tooth => /^(1[1-8]|2[1-8]|3[1-8]|4[1-8]|5[1-5]|6[1-5]|7[1-5]|8[1-5])$/.test(tooth));
  return [...new Set(valid)].slice(0, 16).join(", ");
}

/** Datos de un archivo según su tipo: el escaneo guarda arcada y escáner; el diseño, trabajo, programa, piezas y estado. */
export function parseCadcamMeta(kind: CadcamKind, input: Record<string, unknown>): CadcamMeta {
  const scan = kind === "escaneo";
  return {
    arch: scan ? oneOf(input.arch, CADCAM_ARCHES) : "",
    source: scan ? clean(input.source, 80) : "",
    job: scan ? "" : clean(input.job, 80),
    software: scan ? "" : clean(input.software, 80),
    teeth: scan ? "" : cleanTeeth(input.teeth),
    status: scan ? "" : oneOf(input.status, CADCAM_STATUSES),
    takenOn: isDay(input.takenOn) ? String(input.takenOn) : "",
    note: clean(input.note, 2000),
  };
}
export const cadcamFileName = (value: unknown) => clean(typeof value === "string" ? value.split(/[\\/]/).pop() : "", 220) || "archivo";

export type CadcamStorage = "app" | "drive" | "enlace";
export const CADCAM_STORAGES: readonly CadcamStorage[] = ["app", "drive", "enlace"];
/** Columnas que se leen de cadcam_files para mostrar un archivo o carpeta. */
export const CADCAM_COLUMNS = "id, patient_id, kind, name, format, size, taken_on, arch, source, job, software, teeth, status, note, added_at, storage, drive_id, is_folder, object_key";
export type CadcamRow = { id: number; patient_id: number; kind: string; name: string; format: string; size: number; taken_on: string; arch: string; source: string; job: string; software: string; teeth: string; status: string; note: string; added_at: string; storage: string; drive_id: string; is_folder: number; object_key: string };
/** Fila de D1 → lo que ve la interfaz. */
export const cadcamItem = (row: CadcamRow) => ({
  id: row.id, patientId: row.patient_id, kind: row.kind, name: row.name, format: row.format, size: row.size, takenOn: row.taken_on, arch: row.arch,
  source: row.source, job: row.job, software: row.software, teeth: row.teeth, status: row.status, note: row.note, addedAt: row.added_at,
  storage: row.storage, isFolder: row.is_folder === 1, viewable: row.is_folder !== 1 && cadcamViewable(row.format) && row.size <= CADCAM_VIEW_MAX_BYTES,
  driveUrl: row.drive_id ? (row.is_folder === 1 ? `https://drive.google.com/drive/folders/${row.drive_id}` : `https://drive.google.com/file/d/${row.drive_id}/view`) : "",
});

/** Id de una carpeta de Drive a partir del enlace que el profesional pega (…/drive/folders/<id> o …?id=<id>); "" si no es de Drive. */
export function driveFolderIdFromUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  let url: URL;
  try { url = new URL(value.trim()); } catch { return ""; }
  if (url.protocol !== "https:" || url.hostname !== "drive.google.com") return "";
  const id = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(url.pathname)?.[1] ?? url.searchParams.get("id") ?? "";
  return /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : "";
}

/** Ruta relativa de un archivo dentro de la carpeta subida («pieza/11.stl») como segmentos limpios; null si es insegura. */
export function cleanRelativePath(value: unknown): string[] | null {
  if (typeof value !== "string") return null;
  const parts = value.split(/[\\/]+/).filter(Boolean);
  if (!parts.length || parts.length > 8) return null;
  for (const part of parts) if (part === "." || part === ".." || part.length > 160 || /[\u0000-\u001f]/.test(part)) return null;
  return parts;
}

/** Texto para una consulta de Drive entre comillas simples. */
export const driveQuote = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** Carpeta del paciente en Drive: el nombre limpio y su número de ficha, para ordenar por paciente. */
export const patientFolderName = (name: string, id: number) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Paciente"} (ficha ${id})`;

/** Adivina la arcada por el nombre del archivo (superior/upper/maxilar, inferior/lower/mandíbula); si no hay pista, "". */
export function guessArch(fileName: string): string {
  const name = fileName.toLowerCase();
  const upper = /(superior|upper|maxil|maxillary)/.test(name), lower = /(inferior|lower|mandib)/.test(name);
  if (upper && lower) return "Ambas";
  if (upper) return "Superior";
  if (lower) return "Inferior";
  return /(bite|mordida|oclus)/.test(name) ? "Mordida" : "";
}
