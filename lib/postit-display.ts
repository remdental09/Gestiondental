/** Presentation only: never changes the stored reminder. */
/** Tope de papeles en Inicio: dos filas de 5 en escritorio y dos filas de 3 en celular. */
export const POSTIT_MAX_VISIBLE = 10;
export const POSTIT_MAX_VISIBLE_MOBILE = 6;
export const POSTIT_COLUMNS = 5;
export const POSTIT_COLUMNS_MOBILE = 3;
export const POSTIT_DURATION_MS = 1600;
export const POSTIT_STAGGER_MS = 280;
export const POSTIT_COLORS = [
  { light: "#fff3a0", dark: "#ffe760", ink: "#4a3b00", accent: "#785b00", fold: "#d1aa28" },
  { light: "#ffe0e9", dark: "#f5afc7", ink: "#53263b", accent: "#873f5b", fold: "#c46a8e" },
  { light: "#d8f3fd", dark: "#a2dded", ink: "#16495a", accent: "#276477", fold: "#5eafc7" },
  { light: "#def6c9", dark: "#bce99a", ink: "#34551b", accent: "#456b29", fold: "#80ad52" },
  { light: "#eee1ff", dark: "#d3b8f3", ink: "#483067", accent: "#67458f", fold: "#a084ce" },
] as const;
export type PostItPalette = (typeof POSTIT_COLORS)[number];
/**
 * Color por posición: nunca repite el de al lado ni el de arriba. Con 5 columnas y 5 colores
 * la segunda fila se corre 2 lugares (si no, cada columna quedaría de un solo color).
 */
export function postItPalette(slot: number, columns = POSTIT_COLUMNS) {
  const n = POSTIT_COLORS.length;
  const shift = columns % n === 0 ? 2 * Math.floor(slot / columns) : 0;
  return POSTIT_COLORS[(slot + shift) % n];
}
/** Con muchos papeles el escalonado se acorta para que el último no tarde más de ~1,5 s en salir. */
export const postItDelay = (index: number, count = 1) => index * (count > 5 ? Math.round(1500 / count) : POSTIT_STAGGER_MS);
/** Columnas de la rejilla: tantas como papeles, hasta 5 (escritorio) o 3 (celular). */
export const postItColumns = (count: number, mobile = false) => Math.max(1, Math.min(count, mobile ? POSTIT_COLUMNS_MOBILE : POSTIT_COLUMNS));
export function postItPreview(text: string, max = 110): string {
  const clean = text.trim().replace(/\s+/g, " ");
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return (space > cut.length * .65 ? cut.slice(0, space) : cut) + "…";
}
/**
 * Muestra los pendientes más próximos, en el orden recibido; ocultar uno deja ver el siguiente.
 * Si no caben todos, las «Solo nota» (sin fecha, van al final) conservan hasta la mitad de los
 * lugares para que las fechadas no las saquen siempre de Inicio.
 */
export function visiblePostIts<T extends { id: number; eventDay?: string | null }>(pending: T[], dismissed: ReadonlySet<number>, max = POSTIT_MAX_VISIBLE) {
  const remaining = pending.filter(item => !dismissed.has(item.id));
  if (remaining.length <= max) return { shown: remaining, more: 0 };
  const notes = remaining.filter(item => !item.eventDay);
  const dated = remaining.filter(item => item.eventDay);
  const noteSlots = Math.min(notes.length, Math.max(max - dated.length, Math.floor(max / 2)));
  const keep = new Set([...dated.slice(0, max - noteSlots), ...notes.slice(0, noteSlots)].map(item => item.id));
  const shown = remaining.filter(item => keep.has(item.id));
  return { shown, more: remaining.length - shown.length };
}
