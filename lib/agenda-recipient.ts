/**
 * A quién se envía la agenda cuando el profesional lo dice con palabras: «mi asistente», «la recepcionista», «Marta» (23-dic-2026).
 * Funciones puras: el correo sale del equipo registrado en SpeakDent, nunca de lo que suponga Niza.
 */
import { isValidEmail } from "./appointment-mail.ts";

export type RecipientMember = { name: string; email: string; role: string; status: string };
export type RecipientMatch = { ok: true; email: string; label: string } | { ok: false; error: string; reason: "falta" | "varias" | "nadie"; asksAssistant: boolean };

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();
// Solo expresiones de turno completas. Si queda un nombre, se busca a esa persona.
export function asksForDutyEmail(said: string): boolean {
  if (/[@+]/.test(said)) return false;
  const words = plain(said);
  if (/^(?:(?:a|al|el|la|mi) )*(?:correo|email|direccion)(?: electronico)? (?:de|del) turno$/.test(words)) return true;
  if (!/\b(tecnic[oa]s?|tons|tens)\b/.test(words) &&
      !(/\basistentes?\b/.test(words) && /\b(turno|registrad[oa]|configurad[oa]|guardad[oa])\b/.test(words))) return false;
  return !words.replace(FILLER, " ").replace(/\b(correo|email|electronico|direccion|tecnic[oa]s?|tons|tens|asistentes?|registrad[oa]|configurad[oa]|guardad[oa]|ingresad[oa]|predeterminad[oa]|asignad[oa]|ya|que|esta)\b/g, "").trim();
}

const ROLE_WORDS: Array<[role: string, label: string, words: RegExp]> = [
  ["asistente", "asistente", /\b(asistentes?|asistencia|tecnic[oa]s?|tons|tens|auxiliar(es)?|ayudantes?)\b/g],
  ["recepcion", "recepción", /\b(recepcion|recepcionistas?|secretari[oa]s?)\b/g],
];
const FILLER = /\b(a|al|mi|mis|la|el|los|las|de|del|en|para|clinica|consulta|personal|dental|equipo|turno|doctora?|dra?)\b/g;
const labelOf = (member: RecipientMember) => {
  const role = ROLE_WORDS.find(([key]) => key === member.role)?.[1];
  return [member.name.trim() || (role ? "" : "integrante del equipo"), role ?? ""].filter(Boolean).join(", ");
};

/** Una sola persona activa del equipo, por rol y/o nombre. Ante dos o más, o ninguna, pregunta: no elige. */
export function teamRecipient(said: string, members: RecipientMember[]): RecipientMatch {
  const active = members.filter(member => member.status === "activa" && isValidEmail(member.email));
  let rest = plain(said);
  const roles: string[] = [];
  for (const [role, , words] of ROLE_WORDS) { const without = rest.replace(words, " "); if (without !== rest) roles.push(role); rest = without; }
  if (roles.length) rest = rest.replace(/\b(correo|electronico|email|registrad[oa]|configurad[oa]|guardad[oa]|ingresad[oa]|asignad[oa])\b/g, " ");
  const names = rest.replace(FILLER, " ").split(" ").filter(Boolean);
  if (!roles.length && !names.length) return { ok: false, reason: "falta", asksAssistant: false, error: "¿A quién del equipo le envío la agenda?" };
  const found = active.filter(member => (!roles.length || roles.includes(member.role)) && names.every(name => plain(member.name).split(" ").includes(name)));
  if (found.length === 1) return { ok: true, email: found[0].email.trim(), label: labelOf(found[0]) };
  if (found.length > 1) return { ok: false, reason: "varias", asksAssistant: !names.length && roles.length === 1 && roles[0] === "asistente", error: `Hay ${found.length} personas que coinciden: ${found.map(labelOf).join("; ")}. ¿A cuál le envío la agenda?` };
  return { ok: false, reason: "nadie", asksAssistant: !names.length && roles.length === 1 && roles[0] === "asistente", error: `No hay nadie activo en el equipo que corresponda a «${said.trim().slice(0, 60)}». Pide el nombre o el correo; si fue invitado hace poco, quizás aún no acepta la invitación.` };
}

/**
 * El correo ya guardado como «técnico de turno» vale por «mi asistente» solo si no consta que sea otra persona: que no esté en
 * el equipo, o que sea una asistente invitada que aún no acepta. Nunca recepción, un dentista ni alguien con acceso revocado.
 */
export function configuredIsAssistant(configured: string, members: RecipientMember[]): boolean {
  if (!isValidEmail(configured)) return false;
  const member = members.find(item => item.email.trim().toLowerCase() === configured.trim().toLowerCase());
  return !member || (member.role === "asistente" && member.status === "invitada");
}

/**
 * Quién puede enviar la agenda. Titular y administrador: a quien quieran. Dentista de la clínica: solo a quien ya recibe la
 * agenda o a un integrante activo del equipo, para que no salga de la clínica. Recepción y asistentes no llegan aquí (role-policy).
 */
export function digestSendDenied(input: { manages: boolean; role: string; to: string; configured: string; members: RecipientMember[] }): string | null {
  if (input.manages) return null;
  const same = (value: string) => value.trim().toLowerCase() === input.to.trim().toLowerCase();
  if (input.role === "dentista" && (!input.to.trim() || same(input.configured) || input.members.some(member => member.status === "activa" && same(member.email)))) return null;
  return "Puedes enviar la agenda solo a integrantes activos del equipo de la clínica. Para otro correo, pídelo a un administrador.";
}
