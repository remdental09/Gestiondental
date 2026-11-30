import type { CaptureView } from "./capture-bridge.ts";

export const PATIENT_IMAGE_VIEWS: readonly CaptureView[] = ["Panorámica", "Transversal", "Axial", "Vista 3D", "Radiografía"];
export type PatientImageView = CaptureView;

export const PERMANENT_UPPER_IMAGE_TEETH = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28] as const;
export const PERMANENT_LOWER_IMAGE_TEETH = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38] as const;
export const PRIMARY_UPPER_IMAGE_TEETH = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65] as const;
export const PRIMARY_LOWER_IMAGE_TEETH = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75] as const;
export const IMAGE_TEETH = [...PERMANENT_UPPER_IMAGE_TEETH, ...PERMANENT_LOWER_IMAGE_TEETH, ...PRIMARY_UPPER_IMAGE_TEETH, ...PRIMARY_LOWER_IMAGE_TEETH] as const;
export type ImageTooth = typeof IMAGE_TEETH[number];
export function isImageTooth(value: unknown): value is ImageTooth {
  return typeof value === "number" && Number.isInteger(value) && (IMAGE_TEETH as readonly number[]).includes(value);
}

/** Keep the selected FDI tooth stable if a capture is retried while another image is saving. */
export function claimCaptureTooth(captureId: string, selected: ImageTooth | null, pending: Map<string, ImageTooth | null>): ImageTooth | null {
  if (pending.has(captureId)) return pending.get(captureId) ?? null;
  pending.set(captureId, selected);
  return selected;
}

export function patientImageKind(view: PatientImageView): "Captura CBCT" | "Radiografía" {
  return view === "Radiografía" ? "Radiografía" : "Captura CBCT";
}

/** Tipos de radiografía que el dentista indica a mano antes de capturar (no se deducen de la imagen). */
export const RADIOGRAPH_TYPES = [
  { id: "periapical", label: "Periapical", name: "Radiografía periapical", help: "Pieza completa hasta el ápice" },
  { id: "bitewing", label: "Bite-wing", name: "Radiografía bite-wing", help: "Aleta de mordida: coronas y crestas" },
  { id: "oclusal", label: "Oclusal", name: "Radiografía oclusal", help: "Arcada vista desde oclusal" },
  { id: "panoramica", label: "Panorámica", name: "Radiografía panorámica", help: "Ambos maxilares en una toma" },
  { id: "serie", label: "Serie periapical", name: "Serie periapical completa", help: "Total de periapicales" },
  { id: "lateral", label: "Telerradiografía lateral", name: "Telerradiografía lateral", help: "Perfil, para cefalometría" },
  { id: "frontal", label: "Telerradiografía frontal", name: "Telerradiografía frontal", help: "Vista posteroanterior" },
  { id: "carpal", label: "Carpal", name: "Radiografía carpal", help: "Mano, edad ósea" },
  { id: "atm", label: "ATM", name: "Radiografía de ATM", help: "Articulación temporomandibular" },
] as const;
export type RadiographType = typeof RADIOGRAPH_TYPES[number];

/** Nombre que se muestra y se guarda: el tipo de radiografía solo cuenta cuando la vista es «Radiografía». */
export function patientImageViewName(view: PatientImageView, radiograph?: string | null): string {
  return view === "Radiografía" && radiograph ? radiograph : view;
}

/** Guarda la vista elegida como descripción para mantenerla visible en la ficha general. */
export function patientImageDescription(note: string, view: PatientImageView, radiograph?: string | null): string {
  const cleanNote = note.trim(), name = patientImageViewName(view, radiograph);
  return cleanNote ? `${cleanNote} · ${name}` : name;
}

export function patientImageHasCapacity(currentCount: number, incomingCount: number, limit: number): boolean {
  return currentCount + incomingCount <= limit;
}

