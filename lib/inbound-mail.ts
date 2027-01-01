/** Reglas puras de la bandeja de informes por correo (informes@speakdent.cl). */
import { DOCUMENT_TYPES, documentExtension, documentTypeOf } from "./word-report.ts";
export const INBOX_ADDRESS = "informes@speakdent.cl";
export const INBOX_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
/** Además de PDF e imágenes, documentos de texto que se guardan tal como llegan (Word, LibreOffice, RTF, .txt). */
export const INBOX_DOCUMENT_TYPES = DOCUMENT_TYPES;
export const INBOX_MAX_BYTES = 10 * 1024 * 1024;
export const INBOX_MAX_RAW_BYTES = 25 * 1024 * 1024;
export const INBOX_MAX_ATTACHMENTS = 5;
export const INBOX_MAX_PENDING = 30;
export const INBOX_KEEP_DAYS = 30;
/** Lo que se ve en la bandeja, en lugar del asunto, cuando el archivo se subió desde el equipo. */
export const INBOX_UPLOAD_SUBJECT = "Subido desde tu equipo";

/**
 * El «De:» se puede falsificar. Cloudflare agrega el resultado de las verificaciones (SPF, DKIM, DMARC) en
 * Authentication-Results: se descarta el correo que falla de forma expresa. Sin ese encabezado no se puede juzgar y pasa.
 */
export function senderLooksForged(authenticationResults: string | null | undefined): boolean {
  const text = (authenticationResults ?? "").toLowerCase();
  if (!text) return false;
  if (/dmarc=(fail|permerror)/.test(text)) return true;
  const passed = /(dmarc|dkim|spf)=pass/.test(text);
  return !passed && /(dkim|spf)=fail/.test(text);
}

export type MailAttachment = {
  filename?: string | null;
  mimeType?: string | null;
  content: ArrayBuffer | Uint8Array | string;
  /** Lo que entrega postal-mime: «inline» o un Content-ID indican una imagen incrustada en el cuerpo (firma, logo). */
  disposition?: string | null;
  contentId?: string | null;
  related?: boolean | null;
};
export type InboxFile = { name: string; contentType: string; bytes: Uint8Array };

const sniff = (bytes: Uint8Array): typeof INBOX_TYPES[number] | null => {
  if (bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") return "application/pdf";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
};
const cleanName = (raw: string | null | undefined, index: number, type: string) => {
  const base = (raw ?? "").replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  return base || `informe-${index + 1}${documentExtension(type) || `.${type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg"}`}`;
};

/** Ancho y alto de un PNG o JPG leídos de su cabecera, sin decodificar la imagen; null si no se pueden leer. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xff) { offset += 1; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    // SOF0–SOF15 llevan el tamaño; C4 (Huffman), C8 y CC (aritmética) no son cuadros.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[offset + 5] << 8) | bytes[offset + 6], width: (bytes[offset + 7] << 8) | bytes[offset + 8] };
    }
    offset += 2 + length;
  }
  return null;
}

/** Imágenes más chicas que esto no son una radiografía ni un informe: son logos, íconos o firmas del correo. */
export const SIGNATURE_MIN_SIDE = 200;
export const SIGNATURE_MAX_SIDE = 500;
/** Una imagen incrustada en el cuerpo del correo (cid/inline) se toma como firma salvo que sea grande de verdad. */
export const SIGNATURE_INLINE_MAX_SIDE = 700;
export const SIGNATURE_TINY_BYTES = 8 * 1024;
/** Las imágenes de la bandeja de hasta este peso se revisan al listarla, para quitar los logos que entraron antes del filtro. */
export const SIGNATURE_CHECK_MAX_BYTES = 300 * 1024;

/**
 * Logos del centro radiológico, hojas, íconos de redes y demás imágenes de la firma del correo: no son documentos y no
 * deben aparecer para asignar. Solo se juzgan las imágenes; un PDF siempre pasa. Una radiografía o un informe
 * fotografiado mide bastante más de 500 px por lado, así que la regla no los toca.
 */
export function isSignatureImage(bytes: Uint8Array, attachment: Pick<MailAttachment, "disposition" | "contentId" | "related"> = {}): boolean {
  const type = sniff(bytes);
  if (type !== "image/png" && type !== "image/jpeg") return false;
  const size = imageSize(bytes);
  if (!size) return bytes.length < SIGNATURE_TINY_BYTES;
  const longSide = Math.max(size.width, size.height), shortSide = Math.min(size.width, size.height);
  if (shortSide < SIGNATURE_MIN_SIDE || longSide < SIGNATURE_MAX_SIDE) return true;
  const inline = (attachment.disposition ?? "").toLowerCase() === "inline" || Boolean(attachment.contentId) || Boolean(attachment.related);
  return inline && longSide < SIGNATURE_INLINE_MAX_SIDE;
}

/**
 * Adjuntos aceptables: PDF, JPG, PNG, WebP, Word, LibreOffice, RTF o .txt (según su contenido real, no solo su tipo declarado), de hasta 10 MB; como máximo 5.
 * En los correos (`skipSignatureImages`) se descartan antes los logos y las imágenes de la firma, que no cuentan para el máximo.
 */
export function pickInboxFiles(attachments: readonly MailAttachment[], options: { skipSignatureImages?: boolean } = {}): InboxFile[] {
  const files: InboxFile[] = [];
  for (const attachment of attachments) {
    if (files.length >= INBOX_MAX_ATTACHMENTS) break;
    if (typeof attachment.content === "string") continue;
    const bytes = attachment.content instanceof Uint8Array ? attachment.content : new Uint8Array(attachment.content);
    if (!bytes.length || bytes.length > INBOX_MAX_BYTES) continue;
    const contentType = sniff(bytes) ?? documentTypeOf(bytes, attachment.filename ?? "");
    if (contentType && options.skipSignatureImages && isSignatureImage(bytes, attachment)) continue;
    // Un .txt suelto en un correo casi nunca es el informe: por correo solo se aceptan los que se suben a mano.
    if (contentType === "text/plain" && options.skipSignatureImages) continue;
    if (contentType) files.push({ name: cleanName(attachment.filename, files.length, contentType), contentType, bytes });
  }
  return files;
}
