import { documentLines, documentTypeOf } from "./word-report.ts";

export const NIZA_DOCUMENT_MAX_BYTES = 12 * 1024 * 1024;
export const NIZA_DOCUMENT_MAX_PAGES = 150;
export const NIZA_DOCUMENT_CHUNK = 6000;
export const NIZA_DOCUMENT_MAX_CHARS = 200_000;

export function documentContentType(bytes: Uint8Array, name: string): string | null {
  if (bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-") return "application/pdf";
  return documentTypeOf(bytes, name);
}

export async function extractNizaDocument(bytes: Uint8Array, name: string): Promise<{text:string;pages?:number}|null> {
  if (!bytes.length || bytes.length > NIZA_DOCUMENT_MAX_BYTES) return null;
  const type = documentContentType(bytes, name);
  if (!type) return null;
  try {
    if (type === "application/pdf") {
      const { getDocumentProxy, extractText } = await import("unpdf");
      const pdf = await getDocumentProxy(bytes.slice());
      if (pdf.numPages > NIZA_DOCUMENT_MAX_PAGES) throw new Error("El PDF supera 150 páginas.");
      const result = await extractText(pdf, { mergePages: true });
      return result.text.trim() ? {text:result.text, pages:result.totalPages} : null;
    }
    const lines = await documentLines(bytes, type);
    return lines ? {text:lines.join("\n")} : null;
  } catch (error) {
    if (error instanceof Error && error.message === "El PDF supera 150 páginas.") throw error;
    return null;
  }
}

export async function documentTextPage(text: string, offset: number, version?: string) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > NIZA_DOCUMENT_MAX_CHARS)
    throw new Error("La página solicitada no es válida.");
  const truncated = text.length > NIZA_DOCUMENT_MAX_CHARS;
  const bounded = text.slice(0, NIZA_DOCUMENT_MAX_CHARS);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const hash = Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("");
  if ((offset > 0 && !version) || (version && version !== hash) || offset > bounded.length)
    throw new Error("El archivo cambió o la página ya no está disponible. Empieza de nuevo.");
  const end = Math.min(offset + NIZA_DOCUMENT_CHUNK, bounded.length);
  return {text:bounded.slice(offset,end), offset, nextOffset:end < bounded.length ? end : null, version:hash, truncated};
}
