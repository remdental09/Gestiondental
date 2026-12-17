/** Quién le habla a Niza (16-dic-2026, Luis: «Niza no tiene acceso a los perfiles de los usuarios y no les sabe el nombre»).
 * Antes Niza solo recibía el nombre que trae el inicio de sesión: con Google llega el nombre de la cuenta, pero con el
 * código por correo llega vacío, así que saludaba sin nombre y, si le preguntaban «¿cómo me llamo?», no lo sabía.
 * Ahora el nombre sale primero de «Mi perfil» (nombre y apellido que la persona escribió) y, si no lo completó, del inicio
 * de sesión. Además, la voz y la delegación reciben una línea con nombre, tratamiento, especialidad, rol y clínica.
 * Nunca se entrega el RUT ni el correo.
 */
import type { ClinicianProfile } from "./clinician-profile.ts";

export type SpeakerRole = "titular" | "admin" | "dentista" | "recepcion" | "asistente";
const ROLE_TEXT: Record<SpeakerRole, string> = { titular: "titular de la consulta", admin: "administrador de la clínica", dentista: "dentista de la clínica", recepcion: "recepción", asistente: "asistente" };

export type Speaker = {
  /** Nombre y apellido para saludar y referirse a la persona; vacío si no se conoce. */
  fullName: string;
  title: string;
  specialty: string;
  role: SpeakerRole;
  clinic: string;
};

const clean = (value: unknown, max = 80) => typeof value === "string" ? value.replace(/[\r\n«»"]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Nombre del perfil si lo completó; si no, el del inicio de sesión (nunca un correo). */
export function speakerFrom(profile: Pick<ClinicianProfile, "firstName" | "lastName" | "title" | "specialty"> | null | undefined, loginName: string | null | undefined, role: SpeakerRole, clinic: string): Speaker {
  const fromProfile = profile ? clean(`${clean(profile.firstName)} ${clean(profile.lastName)}`) : "";
  const fromLogin = loginName && !loginName.includes("@") ? clean(loginName) : "";
  return {
    fullName: fromProfile || fromLogin,
    title: profile ? clean(profile.title, 10) : "",
    specialty: profile ? clean(profile.specialty) : "",
    role,
    clinic: clean(clinic),
  };
}

/** Primer nombre (sin títulos) para llamarla. */
export function speakerFirstName(speaker: Speaker): string {
  return speaker.fullName.split(" ").find(part => !/^(dr|dra|doctor|doctora|dr\(a\))\.?$/i.test(part)) ?? "";
}

/** Línea para la voz y para la delegación: quién habla y cómo llamarle. */
export function speakerInstruction(speaker: Speaker): string {
  const first = speakerFirstName(speaker);
  const who = speaker.fullName
    ? `Quien te habla en esta sesión es ${speaker.fullName}` + (speaker.title ? ` (tratamiento en sus documentos: ${speaker.title})` : "")
    : "No conoces el nombre de quien te habla: no lo inventes ni lo adivines; si te lo pregunta, dile que aún no completa su nombre en Mi perfil";
  const details = [
    speaker.specialty ? `especialidad ${speaker.specialty}` : "",
    `rol ${ROLE_TEXT[speaker.role]}`,
    speaker.clinic ? `trabaja en ${speaker.clinic}` : "",
  ].filter(Boolean).join(", ");
  return " " + who + "; " + details + "." +
    (first ? ` Llámale por su primer nombre, «${first}», sin «doctor» ni «doctora» salvo que te lo pida. Si pregunta cómo se llama, quién es o qué rol tiene, responde con estos datos.` : "") +
    " Para saber quiénes forman el equipo (titular, dentistas, asistentes, recepción y los profesionales de la agenda) usa list_team; nunca inventes nombres de colegas ni digas que no tienes acceso a los perfiles sin consultarla.";
}
