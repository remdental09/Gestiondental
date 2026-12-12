/** Presentation only: never changes the stored reminder. */
export const POSTIT_MAX_VISIBLE = 3;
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
export const postItDelay = (index: number) => index * POSTIT_STAGGER_MS;
export function postItPreview(text: string, max = 110): string {
  const clean = text.trim().replace(/\s+/g, " ");
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  const cut = chars.slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return (space > cut.length * .65 ? cut.slice(0, space) : cut) + "…";
}
/** First retain the earliest pending cards; hiding one can expose the next. */
export function visiblePostIts<T extends { id: number }>(pending: T[], dismissed: ReadonlySet<number>) {
  const remaining = pending.filter(item => !dismissed.has(item.id));
  return { shown: remaining.slice(0, POSTIT_MAX_VISIBLE), more: Math.max(0, remaining.length - POSTIT_MAX_VISIBLE) };
}
