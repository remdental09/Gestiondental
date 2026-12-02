/**
 * Reglas simples (sin IA) que contrastan lo que la IA dice de una imagen subida: su proporción y cuánto color tiene.
 * No deciden el tipo por sí solas: una radiografía es casi toda en grises, pero un corte de tomografía también.
 * Solo detienen el guardado automático cuando lo que dijo la IA no calza con la forma de la imagen.
 */
import { RADIOGRAPH_TYPES, type RadiographType } from "./patient-image-view.ts";
import type { Recognition } from "./radiograph-recognition.ts";
import type { Pixels } from "./capture-detect.ts";

/** `aspect`: ancho/alto de la imagen original. `color`: fracción de píxeles con color marcado (0 a 1). */
export type Traits = { aspect: number; color: number };

export type Decision =
  | { action: "radiografia"; type: RadiographType; message: string }
  | { action: "tomografia"; message: string }
  | { action: "preguntar"; message: string; suggest?: RadiographType | "tomografia" };

const COLORED = 40;
/** Una radiografía intraoral no es tan ancha; una panorámica no es casi cuadrada. */
export const WIDE_ASPECT = 1.8;
export const NOT_PANORAMIC_ASPECT = 1.3;
/** Más color que esto en una radiografía sugiere una pantalla de programa o una fotografía. */
export const COLOR_LIMIT = 0.2;
const INTRAORAL = new Set(["periapical", "bitewing", "oclusal"]);

export function imageTraits(pixels: Pixels, width: number, height: number): Traits {
  let colored = 0, total = 0;
  for (let i = 0; i + 2 < pixels.data.length; i += 16) {
    const r = pixels.data[i], g = pixels.data[i + 1], b = pixels.data[i + 2];
    total++;
    if (Math.max(r, g, b) - Math.min(r, g, b) > COLORED) colored++;
  }
  return { aspect: height > 0 ? width / height : 1, color: total ? colored / total : 0 };
}

const ask = (message: string, suggest?: RadiographType | "tomografia"): Decision => ({ action: "preguntar", message, suggest });

/** Por qué lo que dijo la IA no calza con la imagen, o null si calza. */
function contradiction(type: RadiographType, traits: Traits): string | null {
  if (traits.color >= COLOR_LIMIT) return "La imagen tiene mucho color para ser una radiografía.";
  if (INTRAORAL.has(type.id) && traits.aspect >= WIDE_ASPECT) return "La imagen es demasiado ancha para ser una radiografía intraoral.";
  if (type.id === "panoramica" && traits.aspect < NOT_PANORAMIC_ASPECT) return "La imagen no tiene la forma de una panorámica.";
  return null;
}

/** Con la respuesta de la IA y las reglas: guardar sola, o preguntar. Nunca guarda con duda. */
export function decideUpload(result: Recognition | null, traits: Traits | null): Decision {
  if (!result || result.tipo === "indeterminada" || result.seguridad === "baja") return ask("La IA no pudo reconocer el tipo de esta imagen.");
  if (result.tipo === "otra") return ask("No se reconoce una radiografía ni una tomografía en esta imagen.");
  if (result.tipo === "tomografia") return result.seguridad === "alta" ? { action: "tomografia", message: "La IA la reconoce como tomografía." } : ask("Parece una tomografía, pero la IA no está segura.", "tomografia");
  const type = RADIOGRAPH_TYPES.find(item => item.id === result.tipo)!;
  const conflict = traits ? contradiction(type, traits) : null;
  if (conflict) return ask(`${conflict} La IA la vio como ${type.name.toLowerCase()}.`, type);
  return { action: "radiografia", type, message: `La IA la reconoce como ${type.name.toLowerCase()}.` };
}
