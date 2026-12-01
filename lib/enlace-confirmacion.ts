/**
 * Enlace «Confirmar / Anular» que va en el mensaje de WhatsApp. El navegador crea un código secreto, lo pone en el mensaje
 * y lo registra en el servidor al tocar el botón (el chat se abre en el mismo toque, sin esperar la red).
 * El servidor guarda solo la huella del código. No lleva datos del paciente.
 */

/** El enlace siempre usa el dominio público, aunque la app se abra desde otra dirección. */
export const ANSWER_ORIGIN = "https://speakdent.cl";
export const ANSWER_TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const answerLink = (token: string) => `${ANSWER_ORIGIN}/api/confirmar?w=${token}`;

/** «cal» = evento de la agenda importada (calendar_events.id); «app» = cita de la ficha (appointments.id). */
export type AppointmentRef = { source: "cal" | "app"; refId: number };
/** En la agenda, los eventos de Google tienen id positivo y las citas de la ficha id negativo. */
export const refOfEventId = (id: number): AppointmentRef => id > 0 ? { source: "cal", refId: id } : { source: "app", refId: -id };

export function newAnswerToken(): string {
  let bin = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(32))) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const tokens = new Map<string, string>();
export type AnswerTarget = AppointmentRef & { /** AAAA-MM-DD */ day: string; /** HH:MM */ start: string };
const keyOf = (target: AnswerTarget) => `${target.source}:${target.refId}:${target.day}:${target.start}`;

/** Un mismo código por cita y hora mientras la app siga abierta: volver a tocar el botón reactiva el mismo enlace. */
export function answerTokenFor(target: AnswerTarget): string {
  let token = tokens.get(keyOf(target));
  if (!token) { token = newAnswerToken(); tokens.set(keyOf(target), token); }
  return token;
}

/** Activa el enlace del mensaje. `keepalive` permite terminar aunque el teléfono pase a WhatsApp. Devuelve false si no quedó activo. */
export async function registerAnswerLink(target: AnswerTarget): Promise<boolean> {
  try {
    const response = await fetch("/api/appointment-confirmations", {
      method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...target, token: answerTokenFor(target) }),
    });
    return response.ok;
  } catch { return false; }
}

export const LINK_FAILED = "El enlace del mensaje no quedó activo. Revisa la conexión y vuelve a tocar el botón de WhatsApp.";
