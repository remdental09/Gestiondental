import type { SignatureView } from "./consent-signature.ts";

type DocumentState = { kind: string; signature?: { status: string } | null };

/** La misma ruta del PR #398 para el consentimiento pendiente; un documento firmado se envía como PDF. */
export function consentDeliveryMode(doc: DocumentState): "signature" | "pdf" {
  return doc.kind === "consentimiento" && doc.signature?.status !== "firmado" ? "signature" : "pdf";
}

/** Solo después de la confirmación del folio y destinatario por voz. No devuelve el token personal a Niza. */
export async function requestConsentSignature(id: number, expectedTo: string | undefined, request: typeof fetch = fetch): Promise<{ sent: boolean; signature?: SignatureView; message: string }> {
  if (!expectedTo?.trim()) return { sent: false, message: "No hay un destinatario confirmado. No se envió la solicitud de firma." };
  try {
    const response = await request("/api/documentos/firma", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action: "correo", expectedTo }) });
    const data = await response.json() as { signature?: SignatureView; mailed?: { to?: string }; error?: string };
    if (!response.ok || data.signature?.status !== "pendiente" || !data.signature.linkActive || data.mailed?.to !== expectedTo)
      throw new Error(data.error || "No se pudo confirmar el envío de la solicitud de firma. Revisa el estado antes de volver a enviarla.");
    return { sent: true, signature: data.signature, message: "Enlace para revisar y firmar enviado a " + expectedTo + ". Pendiente de firma del paciente; recibirá el PDF firmado al completar la firma." };
  } catch (failure) {
    return { sent: false, message: failure instanceof Error ? failure.message : "No se pudo confirmar el envío de la solicitud de firma." };
  }
}
