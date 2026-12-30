/** Rango único de bytes. Safari pide el audio por tramos y no lo reproduce sin una respuesta 206. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return !Number.isSafeInteger(start) || start >= size || end < start ? "invalid" : { start, end };
}
