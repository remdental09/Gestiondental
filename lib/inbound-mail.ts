/** Reglas puras de la bandeja de informes por correo (informes@speakdent.cl). */
export const INBOX_ADDRESS = "informes@speakdent.cl";
export const INBOX_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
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

export type MailAttachment = { filename?: string | null; mimeType?: string | null; content: ArrayBuffer | Uint8Array | string };
export type InboxFile = { name: string; contentType: typeof INBOX_TYPES[number]; bytes: Uint8Array };

const sniff = (bytes: Uint8Array): typeof INBOX_TYPES[number] | null => {
  if (bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") return "application/pdf";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  return null;
};
const cleanName = (raw: string | null | undefined, index: number, type: string) => {
  const base = (raw ?? "").replace(/[\\/\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  return base || `informe-${index + 1}.${type === "application/pdf" ? "pdf" : type === "image/png" ? "png" : "jpg"}`;
};

/** Adjuntos aceptables: PDF, JPG o PNG (según su contenido real, no solo su tipo declarado), de hasta 10 MB; como máximo 5. */
export function pickInboxFiles(attachments: readonly MailAttachment[]): InboxFile[] {
  const files: InboxFile[] = [];
  for (const attachment of attachments) {
    if (files.length >= INBOX_MAX_ATTACHMENTS) break;
    if (typeof attachment.content === "string") continue;
    const bytes = attachment.content instanceof Uint8Array ? attachment.content : new Uint8Array(attachment.content);
    if (!bytes.length || bytes.length > INBOX_MAX_BYTES) continue;
    const contentType = sniff(bytes);
    if (contentType) files.push({ name: cleanName(attachment.filename, files.length, contentType), contentType, bytes });
  }
  return files;
}
