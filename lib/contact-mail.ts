/**
 * Aviso por correo de cada mensaje de «Contáctanos»: sale de contactanos@speakdent.cl y llega al correo del
 * desarrollador (DEVELOPER_EMAILS) diciendo qué cuenta escribe; «Responder» le contesta a esa persona.
 * El mensaje ya quedó guardado en la plataforma: si el correo falla, quien escribió no ve un error.
 */
import { PUBLIC_CONTACT_EMAIL } from "./company.ts";
import { CONTACT_TOPICS, type ContactInput, type ContactMessage } from "./contact.ts";
import { developerEmails } from "./developer-dashboard.ts";

export type ContactMailEnv = {
  EMAIL?: { send(message: { from: { email: string; name?: string }; to: string; replyTo?: string; subject: string; text?: string }): Promise<unknown> };
  DEVELOPER_EMAILS?: string;
};
export type ContactSource = "app" | "web";

const SEND_TIMEOUT_MS = 8_000;

/** Solo texto: lo que escribe la persona nunca se interpreta como HTML. */
export function contactMail(input: ContactInput, source: ContactSource, now = Date.now()) {
  const topic = CONTACT_TOPICS[input.topic];
  const when = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(now));
  return {
    subject: `Contáctanos · ${topic} · ${input.name}`,
    text: [
      source === "app" ? `Cuenta que escribe: ${input.name} <${input.email}>` : `Escribe desde la web (sin sesión): ${input.name} <${input.email}>, correo sin verificar`,
      `Motivo: ${topic}`,
      `Enviado: ${when}, desde ${source === "app" ? "la aplicación" : "speakdent.cl/contacto"}`,
      "",
      input.message,
      "",
      "—",
      `Para contestar desde ${PUBLIC_CONTACT_EMAIL}, usa el Panel del desarrollador: https://speakdent.cl/desarrollador`,
      "(El «Responder» de tu correo sale desde tu propia dirección.)",
    ].join("\n"),
  };
}

export async function notifyContact(env: ContactMailEnv | null | undefined, input: ContactInput, source: ContactSource, now = Date.now()): Promise<boolean> {
  const binding = env?.EMAIL;
  if (!binding) return false;
  const mail = contactMail(input, source, now);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.all([...developerEmails(env?.DEVELOPER_EMAILS)].map(to => binding.send({ from: { email: PUBLIC_CONTACT_EMAIL, name: "Contáctanos SpeakDent" }, to, replyTo: input.email, ...mail }))),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("sin respuesta a tiempo")), SEND_TIMEOUT_MS); }),
    ]);
    return true;
  } catch (error) {
    // Sin el texto ni los datos de quien escribe: solo el motivo del fallo.
    console.error("contacto: no se pudo avisar por correo:", error instanceof Error ? error.message.slice(0, 120) : "error");
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Respuesta escrita en el Panel del desarrollador: sale de contactanos@speakdent.cl y lo que la persona conteste vuelve ahí.
 * El mensaje original solo se cita si se escribió desde la aplicación: desde la web el correo no está verificado y citarlo
 * permitiría usar la respuesta para hacer llegar texto ajeno a un tercero.
 */
export function contactReplyMail(message: ContactMessage, reply: string) {
  const quoted = message.source === "app" ? ["", "— Tu mensaje —", ...message.message.split("\n").map(row => "> " + row)] : [];
  return {
    subject: `Re: Contáctanos · ${CONTACT_TOPICS[message.topic] ?? message.topic}`,
    text: [reply, "", "SpeakDent · " + PUBLIC_CONTACT_EMAIL, ...quoted].join("\n"),
  };
}

/** Envía la respuesta a quien escribió y deja una copia al desarrollador. Falso si no se pudo confirmar el envío a la persona. */
export async function sendContactReply(env: ContactMailEnv | null | undefined, message: ContactMessage, reply: string): Promise<boolean> {
  const binding = env?.EMAIL;
  if (!binding) return false;
  const mail = contactReplyMail(message, reply);
  const from = { email: PUBLIC_CONTACT_EMAIL, name: "SpeakDent" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      binding.send({ from, to: message.email, replyTo: PUBLIC_CONTACT_EMAIL, ...mail }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("sin respuesta a tiempo")), SEND_TIMEOUT_MS); }),
    ]);
  } catch (error) {
    console.error("contacto: no se pudo enviar la respuesta:", error instanceof Error ? error.message.slice(0, 120) : "error");
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
  // La copia es solo para tener registro: si falla, la respuesta ya salió.
  await Promise.allSettled([...developerEmails(env?.DEVELOPER_EMAILS)].map(to => binding.send({ from, to, subject: "[Copia] " + mail.subject, text: `Respondiste a ${message.name} <${message.email}>:\n\n${mail.text}` })));
  return true;
}
