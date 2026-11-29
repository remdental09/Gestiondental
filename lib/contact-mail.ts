/**
 * Aviso por correo de cada mensaje de «Contáctanos»: sale de contactanos@speakdent.cl y llega al correo del
 * desarrollador (DEVELOPER_EMAILS) diciendo qué cuenta escribe; «Responder» le contesta a esa persona.
 * El mensaje ya quedó guardado en la plataforma: si el correo falla, quien escribió no ve un error.
 */
import { PUBLIC_CONTACT_EMAIL } from "./company.ts";
import { CONTACT_TOPICS, type ContactInput } from "./contact.ts";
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
      "«Responder» le escribe a quien envió el mensaje. También queda en el Panel del desarrollador.",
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
