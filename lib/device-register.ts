/**
 * Foto de un dispositivo médico que llegó a la bandeja: al asignarla se registra sola en «Productos» de la ficha
 * (trazabilidad), con lo leído de la etiqueta. Queda «por revisar» hasta que el profesional la compare con la foto.
 * Lo usan la pantalla y Niza, para que el resultado sea el mismo.
 */
import { cleanTooth, type LabelReading, type ProductDetail } from "./biomedical-products.ts";
import { parseProductCodes, type CodeRead } from "./product-code.ts";
import { applyPhoto, type ReadableDraft } from "./product-draft.ts";

export type DeviceInput = {
  patientId: number; imageId: number;
  /** Pieza FDI, fecha (vacía = sin fecha, no se inventa) e indicaciones del profesional. */
  tooth: string; placedOn: string; note: string;
  /** Lo que escribió el profesional: manda sobre la lectura. */
  typed?: { model?: string; brand?: string };
  /** Lo que se leyó al llegar el archivo: solo completa lo que la etiqueta no entregó. */
  hint?: { model?: string; brand?: string };
};
export type DeviceBody = Omit<ReadableDraft, "suggested" | "fromCode" | "scan" | "categoryBy"> & { patientId: number; imageId: number; tooth: string; placedOn: string; note: string; pendingReview: true; aiRead: true };

/** Arma el registro con la misma regla que la ficha: lo escrito manda, luego el código, luego la lectura con IA. */
export function deviceBody(input: DeviceInput, codes: Array<string | CodeRead>, reading: LabelReading | null): DeviceBody {
  const parsed = codes.length ? parseProductCodes(codes) : null;
  const base: ReadableDraft = {
    kind: "", brand: input.typed?.brand?.trim() ?? "", model: input.typed?.model?.trim() ?? "", diameter: "", length: "", reference: "", lot: "", serial: "",
    manufactured: "", expiry: "", manufacturer: "", registration: "", gtin: "", details: [] as ProductDetail[], code: "", category: "otro", categoryBy: "",
    suggested: new Set(), fromCode: new Set(), scan: null,
  };
  const { suggested: _suggested, fromCode: _fromCode, scan: _scan, categoryBy, ...draft } = applyPhoto(base, parsed && !parsed.mixed ? parsed : null, reading).draft;
  return {
    ...draft, category: categoryBy ? draft.category : "otro",
    brand: draft.brand || (input.hint?.brand?.trim() ?? ""), model: draft.model || (input.hint?.model?.trim() ?? ""),
    patientId: input.patientId, imageId: input.imageId, tooth: cleanTooth(input.tooth), placedOn: input.placedOn, note: input.note.trim(), aiRead: true, pendingReview: true,
  };
}

export type RegisteredDevice = { id: number; category: string; brand: string; model: string; tooth: string };
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const post = (body: unknown, timeout: number): RequestInit => ({ method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });

/** Lee la etiqueta y crea el registro. Si la lectura falla se registra igual con la foto; si falla el registro, lanza el motivo. */
export async function registerDevice(fetcher: Fetcher, input: DeviceInput, codes: Array<string | CodeRead> = []): Promise<{ product: RegisteredDevice; unread: boolean }> {
  const parsed = codes.length ? parseProductCodes(codes) : null;
  let reading: LabelReading | null = null;
  try {
    const response = await fetcher("/api/productos/leer", post({ imageId: input.imageId, code: parsed && !parsed.mixed ? parsed.raw : "" }, 50_000));
    if (response.ok) reading = ((await response.json()) as { fields?: LabelReading | null }).fields ?? null;
  } catch { /* sin lectura: la foto queda como respaldo y los datos se completan en la ficha */ }
  const saved = await fetcher("/api/productos", post(deviceBody(input, codes, reading), 25_000));
  const result = await saved.json().catch(() => ({})) as { product?: RegisteredDevice; error?: string };
  if (!saved.ok || !result.product) throw new Error(result.error || "No se pudo registrar el dispositivo médico.");
  return { product: result.product, unread: !reading?.legible };
}

type SavedImage = { id: number; patientId: number; url: string; name: string; note: string; tooth?: number | null };
/** Una foto se puede pasar a dispositivo médico si es un examen o pase guardado como imagen (no PDF ni Word). */
export const canBecomeDevice = (image: { kind: string }, isPhoto: boolean) => isPhoto && (image.kind === "Examen médico" || image.kind === "Pase médico");

/**
 * Corrige una foto que se guardó como examen: se guarda como producto, se registra y solo entonces se quita la original.
 * La nota original pasa completa a la foto nueva y a la vista en el registro: puede traer indicaciones que no salen en la etiqueta.
 * Si algo falla antes, la original no se toca y no queda una copia.
 */
export async function imageToDevice(image: SavedImage, tools: {
  fetcher: Fetcher; upload: (file: File, note: string) => Promise<{ id: number }>; remove: (id: number) => Promise<void>; readCodes: (file: File) => Promise<Array<string | CodeRead>>;
}): Promise<{ product: RegisteredDevice; unread: boolean; duplicated: boolean }> {
  const response = await tools.fetcher(image.url, { cache: "no-store" });
  if (!response.ok) throw new Error("No se pudo abrir la foto.");
  const blob = await response.blob(), file = new File([blob], image.name, { type: blob.type });
  const codes = await tools.readCodes(file).catch(() => []);
  const note = image.note.trim().replace(/^(Examen|Pase) médico(\s*·\s*)?/, "");
  const copy = await tools.upload(file, image.note.trim() || "Dispositivo médico");
  let result: { product: RegisteredDevice; unread: boolean };
  try { result = await registerDevice(tools.fetcher, { patientId: image.patientId, imageId: copy.id, tooth: image.tooth ? String(image.tooth) : "", placedOn: "", note }, codes); }
  catch (reason) { await tools.remove(copy.id).catch(() => undefined); throw reason; }
  return { ...result, duplicated: await tools.remove(image.id).then(() => false, () => true) };
}
