/** Quién invita en el enlace de preingreso: la clínica del espacio o, si no tiene nombre, su profesional titular. Lógica pura. */
import { displayName, type ClinicianProfile } from "./clinician-profile.ts";

type SenderProfile = Pick<ClinicianProfile, "firstName" | "lastName" | "title" | "clinicName">;

const tidy = (value: string | undefined) => (value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
/** Nombres que ya dicen qué son («Clínica Sonrisa», «Centro Dental Sur», «Dra. Soto»): no se les antepone «clínica». */
const SELF_DESCRIBED = /(^|[^\p{L}])(cl[ií]nicas?|policl[ií]nicos?|centros?|consultas?|consultorios?|institutos?|hospital|estudio|dr|dra|dr\(a\)|doctor|doctora)(?![\p{L}])/iu;

/** «clínica Sonrisa», «Centro Dental Sur» o «Dra. Ana Soto»; vacío si la cuenta no tiene perfil. */
export function intakeSender(profile: SenderProfile | null | undefined): string {
  if (!profile) return "";
  const clinic = tidy(profile.clinicName);
  if (clinic) return SELF_DESCRIBED.test(clinic) ? clinic : `clínica ${clinic}`;
  return tidy(`${profile.firstName}${profile.lastName}`) ? tidy(displayName(profile)) : "";
}

const place = (sender?: string) => `SpeakDent${sender ? `, ${sender}` : ""}`;

/** Frase del mensaje para compartir y de la vista previa del enlace (sin punto final ni enlace). */
export const intakeInviteText = (sender?: string) => `Completa tus datos antes de tu atención dental en ${place(sender)}`;
/** Mensaje completo de WhatsApp. */
export const intakeInviteMessage = (url: string, sender?: string) => `${intakeInviteText(sender)}: ${url}`;

const esc = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export const intakePageTitle = (sender?: string) => `Datos de ingreso del paciente${sender ? ` · ${sender}` : ""}`;
/** Etiquetas que leen WhatsApp y otras apps para la vista previa. Sin og:url: el enlace personal lleva su token. */
export function intakePreviewTags(sender?: string): string {
  const title = esc(intakePageTitle(sender)), description = esc(`${intakeInviteText(sender)}.`);
  return `<meta name="description" content="${description}"><meta property="og:type" content="website"><meta property="og:site_name" content="SpeakDent"><meta property="og:locale" content="es_CL"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">`;
}
