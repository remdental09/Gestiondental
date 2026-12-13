// Ver una radiografía o imagen de la ficha: centrarla en la pantalla y acercarla (13-dic-2026, Luis).
// Es un zoom del propio visor (la imagen crece dentro de su marco y se mueve con el dedo), distinto del zoom de toda
// la pantalla (lib/live-zoom.ts). No cambia datos ni la imagen guardada.
import { stepZoom, type ZoomChange } from "./live-zoom.ts";

export const IMAGE_ZOOM_STEPS = [100, 150, 200, 300, 400] as const;
/** Evento que el visor escucha para acercar, alejar, ajustar o centrar. */
export const IMAGE_VIEW_EVENT = "gd-image-view";
export type ImageViewAction = "in" | "out" | "reset" | "set" | "center";

export const LIVE_IMAGE_VIEW_INSTRUCTION = "Imagen abierta: para «centra la radiografía», «acércame la imagen», «más zoom», «aléjala» o «ajusta la imagen» usa adjust_image (action center, in, out, reset o set con percent de 100 a 400). Centrar deja la imagen en medio de la pantalla; in/out acercan por pasos (100, 150, 200, 300, 400 %) y el profesional mueve la imagen con el dedo. Primero abre la imagen con open_patient_record (tab imagenes, imageId). Es el zoom de la imagen: para agrandar las letras o toda la pantalla usa zoom_screen.";

/** Siguiente zoom de la imagen; `center` no cambia el zoom. */
export function nextImageZoom(current: number, action: unknown, percent?: unknown): ZoomChange {
  if (action === "center") return { percent: Number.isFinite(current) ? current : IMAGE_ZOOM_STEPS[0] };
  return stepZoom(IMAGE_ZOOM_STEPS, current, action, percent);
}

export function imageViewMessage(change: { percent: number; atEdge?: "min" | "max" }, action: string): string {
  const max = IMAGE_ZOOM_STEPS[IMAGE_ZOOM_STEPS.length - 1];
  if (action === "center") return change.percent === IMAGE_ZOOM_STEPS[0] ? "Imagen centrada en la pantalla." : `Imagen centrada, al ${change.percent} por ciento.`;
  if (change.percent === IMAGE_ZOOM_STEPS[0]) return change.atEdge === "min" ? "La imagen ya está completa, al 100 por ciento." : "Imagen ajustada a la pantalla, al 100 por ciento.";
  return change.atEdge === "max" ? `La imagen ya está al máximo, ${max} por ciento.` : `Imagen al ${change.percent} por ciento y centrada. Se mueve con el dedo.`;
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Zoom de pantalla con imagen abierta: el mismo gesto (agrandar, achicar, normal) también escala la radiografía del visor. */
export async function zoomScreenWithImage(action: unknown, percent?: unknown): Promise<string> {
  if (typeof document === "undefined" || !document.querySelector('[data-testid="image-frame"]')) return "";
  const result = await adjustOpenImage({ action, percent });
  return result.done ? " " + result.message : "";
}

/** Acerca, aleja, ajusta o centra la imagen abierta en el visor; devuelve lo que quedó. */
export async function adjustOpenImage(args: Record<string, unknown>): Promise<{ done: boolean; percent?: number; atEdge?: "min" | "max"; message: string }> {
  if (typeof document === "undefined") return { done: false, message: "No hay pantalla disponible." };
  const lienzo = document.querySelector<HTMLElement>('[data-testid="image-lienzo"]');
  if (!lienzo) return { done: false, message: "No hay imágenes abiertas. Abre la ficha en la pestaña imagenes con open_patient_record." };
  const frame = lienzo.querySelector<HTMLElement>('[data-testid="image-frame"]');
  if (!frame) return { done: false, message: lienzo.getAttribute("data-sel") === "1" ? "Lo abierto no es una imagen (es un PDF); usa zoom_screen para agrandarlo." : "Elige primero una imagen: ábrela con open_patient_record e imageId." };
  const action = typeof args.action === "string" ? args.action : "";
  const change = nextImageZoom(Number(frame.dataset.zoom) || IMAGE_ZOOM_STEPS[0], action, args.percent);
  if ("error" in change) return { done: false, message: change.error };
  window.dispatchEvent(new CustomEvent(IMAGE_VIEW_EVENT, { detail: { percent: change.percent, center: true } }));
  await wait(120); // el visor cambia de tamaño antes de centrarlo
  frame.scrollIntoView({ block: "center", inline: "nearest", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  await wait(450);
  const percent = Number(frame.dataset.zoom) || change.percent;
  return { done: true, percent, ...(change.atEdge ? { atEdge: change.atEdge } : {}), message: imageViewMessage({ percent, atEdge: change.atEdge }, action) };
}
