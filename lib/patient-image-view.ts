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

/** Guarda la vista elegida como descripción para mantenerla visible en la ficha general. */
export function patientImageDescription(note: string, view: PatientImageView): string {
  const cleanNote = note.trim();
  return cleanNote ? `${cleanNote} · ${view}` : view;
}

export function patientImageHasCapacity(currentCount: number, incomingCount: number, limit: number): boolean {
  return currentCount + incomingCount <= limit;
}

