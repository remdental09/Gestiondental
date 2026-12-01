export const attachmentFileName = (imageId: number, name: string, contentType: string) => {
  const extension = contentType === "application/pdf" ? ".pdf" : contentType === "image/png" ? ".png" : contentType === "image/webp" ? ".webp" : ".jpg";
  const base = name.replace(/[\\/:*?"<>|]/g, " ").replace(/\.(jpe?g|png|webp|pdf)$/i, "").trim().slice(0, 120) || "Adjunto";
  return `Adjunto ${imageId} - ${base}${extension}`;
};

export const signatureFileName = (signatureId: number, documentId: number) => `Firma ${signatureId} - documento ${documentId}.png`;

/** Bytes de una firma guardada como data URL PNG; null si lo guardado no es una imagen legible. */
export function signatureImageBytes(dataUrl: string): Uint8Array | null {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match || match[1].length % 4 !== 0) return null;
  return Uint8Array.from(atob(match[1]), char => char.charCodeAt(0));
}
