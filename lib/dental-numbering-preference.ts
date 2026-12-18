import type { ToothNumbering } from "./tooth-numbering.ts";
import { formatFdiTooth, fdiToChile } from "./tooth-numbering.ts";

export const DEFAULT_DENTAL_NUMBERING: ToothNumbering = "fdi";
export const isDentalNumbering = (value: unknown): value is ToothNumbering => value === "chile" || value === "fdi";

/** El orden de presentación nunca cambia la clave FDI almacenada. */
export function dentalLabels(tooth: number, numbering: ToothNumbering) {
  const fdi = formatFdiTooth(tooth), chile = fdiToChile(tooth);
  return numbering === "chile"
    ? { primary: chile, secondary: fdi, primarySystem: "Chile", secondarySystem: "FDI" }
    : { primary: fdi, secondary: chile, primarySystem: "FDI", secondarySystem: "Chile" };
}
