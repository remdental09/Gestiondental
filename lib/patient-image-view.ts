import type { CaptureView } from "./capture-bridge.ts";

export const PATIENT_IMAGE_VIEWS: readonly CaptureView[] = ["Panorámica", "Transversal", "Axial", "Vista 3D", "Radiografía"];
export type PatientImageView = CaptureView;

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

