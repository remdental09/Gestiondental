/** Quién invita en el enlace de preingreso (doctor y clínica, nunca «SpeakDent») y el enlace corto que se comparte. Lógica pura. */
import { displayName, type ClinicianProfile } from "./clinician-profile.ts";

type SenderProfile = Pick<ClinicianProfile, "firstName" | "lastName" | "title" | "clinicName">;
/** «Dra. Ana Soto» y «Clínica Sonrisa»; vacíos si no existen. */
export type IntakeSender = { doctor: string; clinic: string };
const NOBODY: IntakeSender = { doctor: "", clinic: "" };

const tidy = (value: string | undefined) => (value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
/** Nombres que ya dicen qué son («Clínica Sonrisa», «Centro Dental Sur»): no se les antepone «Clínica». */
const SELF_DESCRIBED = /(^|[^\p{L}])(cl[ií]nicas?|policl[ií]nicos?|centros?|consultas?|consultorios?|institutos?|hospital|estudio)(?![\p{L}])/iu;
const PERSON = /^(?:dr|dra|dr\(a\)|doctor|doctora)(?![\p{L}])/iu;

/**
 * `severalDoctors`: en una clínica con más dentistas el enlace es de todos, así que se nombra solo la clínica (si tiene
 * nombre) para no decirle al paciente que lo atenderá el titular.
 */
export function intakeSender(profile: SenderProfile | null | undefined, severalDoctors = false): IntakeSender {
  if (!profile) return NOBODY;
  const doctor = tidy(`${profile.firstName}${profile.lastName}`) ? tidy(displayName(profile)) : "";
  const named = tidy(profile.clinicName);
  if (PERSON.test(named)) return { doctor: doctor || named, clinic: "" }; // la «clínica» lleva el nombre del profesional
  const clinic = !named || SELF_DESCRIBED.test(named) ? named : `Clínica ${named}`;
  return { doctor: clinic && severalDoctors ? "" : doctor, clinic };
}

/** «Dra. Ana Soto · Clínica Sonrisa». */
export const senderLabel = (sender: IntakeSender = NOBODY) => [sender.doctor, sender.clinic].filter(Boolean).join(" · ");

/** Frase del mensaje, la vista previa y el correo (sin punto final ni enlace). */
export function intakeInviteText(sender: IntakeSender = NOBODY): string {
  const article = /^Dra\./u.test(sender.doctor) ? "la " : /^Dr\./u.test(sender.doctor) ? "el " : "";
  return `Completa tus datos antes de tu atención dental${sender.doctor ? ` con ${article}${sender.doctor}` : ""}${sender.clinic ? ` en ${sender.clinic}` : ""}`;
}
/** Mensaje completo de WhatsApp: el enlace va en su propia línea. */
export const intakeInviteMessage = (url: string, invite?: string) => `${invite || intakeInviteText()}:\n${url}`;

const esc = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export const intakePageTitle = (sender?: IntakeSender) => senderLabel(sender) || "Datos de ingreso del paciente";
/** Etiquetas que leen WhatsApp y otras apps para la vista previa. Sin og:url: el enlace personal lleva su token. */
export function intakePreviewTags(sender?: IntakeSender): string {
  const title = esc(intakePageTitle(sender)), description = esc(`${intakeInviteText(sender)}.`);
  return `<meta name="description" content="${description}"><meta property="og:type" content="website"><meta property="og:site_name" content="Datos de ingreso"><meta property="og:locale" content="es_CL"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">`;
}

// ——— Enlace corto: speakdent.cl/ingreso/clinica-sonrisa-k7m3pq9x ———
// El nombre es solo para leerlo; lo que identifica el formulario es el código del final, al azar para que no se adivine.
const ORIGIN = "https://speakdent.cl";
export const INTAKE_PATH = "/ingreso";
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // sin i, l, o, 0 ni 1
export const INTAKE_CODE = /^[a-hjkmnp-z2-9]{8}$/;

export function newIntakeCode(): string {
  let code = "";
  while (code.length < 8) for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
    if (byte < 248 && code.length < 8) code += CODE_ALPHABET[byte % 31];
  }
  return code;
}
export function intakePublicUrl(code: string, sender: IntakeSender = NOBODY): string {
  const slug = (sender.clinic || sender.doctor).replace(/\(a\)/gu, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-").slice(0, 40).replace(/^-+|-+$/gu, "");
  return `${ORIGIN}${INTAKE_PATH}/${slug ? slug + "-" : ""}${code}`;
}
export const intakePersonalUrl = (token: string) => `${ORIGIN}${INTAKE_PATH}?t=${token}`;

/** Lleva el enlace corto a la ruta del formulario; null si no es un enlace de preingreso. */
export function intakeFormUrl(requestUrl: string): string | null {
  const url = new URL(requestUrl);
  if (url.pathname !== INTAKE_PATH && !url.pathname.startsWith(INTAKE_PATH + "/")) return null;
  const last = url.pathname.slice(INTAKE_PATH.length).replace(/\/+$/u, "").split(/[/-]/u).at(-1)!.toLowerCase();
  const token = url.searchParams.get("t");
  url.pathname = "/api/ingreso-paciente";
  url.search = "";
  if (last) url.searchParams.set("c", last);
  else if (token) url.searchParams.set("t", token);
  return url.href;
}
