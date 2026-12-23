import { formatFdiTooth, fdiToChile, type ToothNumbering } from "../tooth-numbering.ts";

/** «done»: segunda pregunta cuando el tratamiento ya se realizó en la cita (en vez del plan). */
export type ToothGuidedStep = "diagnosis" | "plan" | "done";

/** Texto visible: conserva FDI y la nomenclatura nacional chilena juntas. */
export function toothPrompt(step: ToothGuidedStep, tooth: number): string {
  const piece = `la pieza FDI ${formatFdiTooth(tooth)} (Chile ${fdiToChile(tooth)})`;
  return step === "diagnosis"
    ? `¿Cuál es el diagnóstico o hipótesis diagnóstica de ${piece}?`
    : step === "done"
      ? `¿Qué tratamiento realizaste hoy en ${piece}?`
      : `¿Qué plan de tratamiento preliminar propones para ${piece}?`;
}

/** Etiqueta solo con nomenclatura chilena para la locución; permanentes se dicen como pieza número 1–32. */
export function toothChileSpeechLabel(tooth: number): string {
  const chile = fdiToChile(tooth);
  return /^\d+$/.test(chile) ? `la pieza número ${chile}` : `la pieza chilena ${chile}`;
}

const DIGITS = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho"];
/** Cómo nombra la voz la pieza, según la nomenclatura de Configuración: «la pieza uno punto cuatro» o «la pieza número 5». */
export function toothSpeechLabel(tooth: number, numbering: ToothNumbering | null): string {
  return numbering === "chile" ? toothChileSpeechLabel(tooth) : `la pieza ${DIGITS[Math.floor(tooth / 10)]} punto ${DIGITS[tooth % 10]}`;
}

/** La voz usa la nomenclatura configurada; en pantalla se ven las dos. */
export function toothSpeechPrompt(step: ToothGuidedStep, tooth: number, numbering: ToothNumbering | null): string {
  const piece = toothSpeechLabel(tooth, numbering);
  return step === "diagnosis"
    ? `¿Cuál es el diagnóstico o hipótesis diagnóstica de ${piece}?`
    : step === "done"
      ? `¿Qué tratamiento realizaste hoy en ${piece}?`
      : `¿Qué plan de tratamiento preliminar propones para ${piece}?`;
}
