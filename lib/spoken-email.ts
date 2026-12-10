import { fold } from "./dictation/spoken.ts";

// Correos dictados a Niza (pedido de Luis, 10-dic-2026: «interpretar bien arroba Gmail, arroba Outlook, Hotmail, Yahoo»).
// El reconocimiento de voz escribe lo que oye: «arroba», «a roba», «jotmail», «g mail», «aut look», «ya ju», «punto con».
// Aquí se arma la dirección sin inventar letras: lo que no se entiende devuelve un problema para que Niza pida deletrearlo.

/** Proveedores más usados y cómo los suele escribir el reconocimiento de voz (sin tildes ni espacios). */
export const EMAIL_PROVIDERS: Array<{ name: string; domain: string; heard: string[] }> = [
  { name: "gmail", domain: "gmail.com", heard: ["gmail", "gemail", "gimail", "gmeil", "gemeil", "jimeil", "jimail", "yimeil", "yimail", "gmai", "gmal", "gimeil", "chimeil", "llimeil"] },
  { name: "hotmail", domain: "hotmail.com", heard: ["hotmail", "hotmeil", "jotmail", "jotmeil", "otmail", "otmeil", "hotmal", "jotmal", "hotmial"] },
  { name: "outlook", domain: "outlook.com", heard: ["outlook", "autlook", "autluk", "outluk", "aulook", "autlu", "outlok", "autlok", "autluc", "outlock", "aulluk", "aolook"] },
  { name: "yahoo", domain: "yahoo.com", heard: ["yahoo", "yaju", "yajoo", "yahu", "yajuu", "llaju", "yahooo"] },
  { name: "live", domain: "live.com", heard: ["live", "laiv", "laif", "laive"] },
  { name: "icloud", domain: "icloud.com", heard: ["icloud", "aicloud", "aiclaud", "iclaud", "icloud"] },
];

// Terminaciones dichas: «punto com» (a veces «punto con»), «punto ce ele», «punto cl».
const TLD_WORDS: Record<string, string> = { com: "com", con: "com", cl: "cl", cele: "cl", ceele: "cl", es: "es", net: "net", org: "org", edu: "edu", ar: "ar", pe: "pe", mx: "mx", co: "co", io: "io" };

// Letras deletreadas («jota pe ere» → «jpr»), solo si TODO lo de antes de la arroba viene deletreado.
const LETTERS: Record<string, string> = {
  a: "a", be: "b", ce: "c", de: "d", e: "e", efe: "f", ge: "g", hache: "h", i: "i", jota: "j", ka: "k", ca: "k", ele: "l", eme: "m", ene: "n",
  o: "o", pe: "p", cu: "q", ere: "r", erre: "r", ese: "s", te: "t", u: "u", ve: "v", uve: "v", w: "w", equis: "x", ye: "y", zeta: "z", seta: "z",
};
const DIGITS: Record<string, string> = { cero: "0", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9" };

const AT = /(?:^|\s)(?:arroba|arrova|aroba|a\s+roba|a\s+rroba|arobas?)(?=\s|$)/u;

function symbols(text: string): string {
  return text
    .replace(/\b(?:guion\s+bajo|guion\s+abajo|underscore|piso)\b/gu, " _ ")
    .replace(/\b(?:guion|raya)\b/gu, " - ")
    .replace(/\bpuntocom\b/gu, " . com ")
    .replace(/\bpunto\b/gu, " . ")
    .replace(/\b(?:doble\s+ve|doble\s+u|uve\s+doble)\b/gu, " w ")
    .replace(/\bi\s+griega\b/gu, " ye ");
}

/** Lo de antes de la arroba: deletreado letra por letra o dicho como palabras («luis punto rodriguez»). */
function localPart(text: string): string {
  const tokens = symbols(text).split(/\s+/u).filter(Boolean);
  const words = tokens.filter(token => !/^[._-]$/.test(token));
  const spelled = words.length >= 2 && words.every(token => token in LETTERS || token in DIGITS || /^[a-z0-9]$/.test(token));
  return tokens.map(token => (token in DIGITS ? DIGITS[token] : spelled && token in LETTERS ? LETTERS[token] : token)).join("");
}

/** Lo de después de la arroba: proveedor conocido (con «.com» si no dijo la terminación) u otro dominio dicho con «punto». */
function domainPart(text: string): { domain: string; assumedEnding?: string } {
  const pieces = symbols(text).split(/\s*\.\s*/u).map(piece => piece.trim()).filter(Boolean);
  if (!pieces.length) return { domain: "" };
  const first = pieces[0].replace(/[\s-]+/g, "");
  const provider = EMAIL_PROVIDERS.find(item => item.heard.includes(first) || item.name === first);
  const endings = pieces.slice(1).map(piece => TLD_WORDS[piece.replace(/\s+/g, "")] ?? piece.replace(/\s+/g, ""));
  if (provider) {
    if (!endings.length) return { domain: provider.domain, assumedEnding: provider.domain.slice(provider.name.length) };
    return { domain: [provider.name, ...endings].join(".") };
  }
  return { domain: [pieces[0].replace(/\s+/g, ""), ...endings].join(".") };
}

/** Correo dictado → dirección. Ej.: «ana punto perez arroba jotmail» → ana.perez@hotmail.com. */
export function spokenEmailDetails(value: string): { email: string; assumedEnding?: string } | { problem: string } {
  const text = fold(value.normalize("NFC")).replace(/[,;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return { problem: "No entendí el correo electrónico." };
  let local: string, rest: string;
  if (text.includes("@")) [local, rest] = [text.slice(0, text.indexOf("@")), text.slice(text.indexOf("@") + 1)];
  else {
    const at = AT.exec(text);
    if (!at) return { problem: "No oí «arroba» en el correo electrónico." };
    [local, rest] = [text.slice(0, at.index), text.slice(at.index + at[0].length)];
  }
  const { domain, assumedEnding } = domainPart(rest.trim());
  const email = (localPart(local.trim()).replace(/\.{2,}/g, ".").replace(/^\.|\.$/g, "") + "@" + domain.replace(/\.{2,}/g, ".")).replace(/\s+/g, "");
  if (!isValidEmailAddress(email)) return { problem: "No entendí el correo electrónico." };
  return assumedEnding ? { email, assumedEnding } : { email };
}

/**
 * Reglas de una dirección de correo (RFC 5321/5322 en su forma usual, la que aceptan Gmail, Outlook, Hotmail y Yahoo):
 * todo en minúscula y sin tildes ni «ñ»; antes de la arroba (máx. 64) letras, números y . _ - +, sin empezar ni terminar
 * en punto ni dos puntos seguidos; después, partes de letras, números y guion (sin guion al inicio ni al final),
 * separadas por punto y con terminación de al menos 2 letras; en total, máx. 254 caracteres.
 */
export function isValidEmailAddress(email: string): boolean {
  if (email.length > 254 || email !== email.toLowerCase()) return false;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return false;
  const local = email.slice(0, at), domain = email.slice(at + 1);
  if (local.length > 64 || !/^[a-z0-9._+-]+$/.test(local) || /^\.|\.$|\.\./.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2 || !/^[a-z]{2,}$/.test(labels.at(-1)!)) return false;
  return labels.every(label => label.length >= 1 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
}

/** Sin tildes, sin «ñ», en minúscula y sin espacios: así se escribe toda dirección de correo. */
export const plainEmail = (value: string) => fold(value.normalize("NFC")).replace(/\s+/g, "");

/** Igual que spokenEmailDetails, solo con la dirección (o el problema). */
export function spokenEmail(value: string): { email: string } | { problem: string } {
  const result = spokenEmailDetails(value);
  return "email" in result ? { email: result.email } : result;
}

/** Cómo leer la dirección en voz alta para confirmarla: «luis punto rodriguez arroba gmail punto com». */
export function readEmailAloud(email: string): string {
  return email.replace("@", " arroba ").replace(/\./g, " punto ").replace(/_/g, " guion bajo ").replace(/-/g, " guion ").replace(/\s+/g, " ").trim();
}

/** Para guardar: una dirección escrita queda en minúscula y sin tildes; si viene dictada («… arroba gmail»), se arma. */
export function emailFromInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const plain = plainEmail(trimmed);
  if (isValidEmailAddress(plain)) return plain;
  const result = spokenEmail(trimmed);
  return "email" in result ? result.email : trimmed;
}

export const EMAIL_SPELL_HINT = "Pide que lo deletree: lo de antes de la arroba (con «punto» o «guion» donde vayan) y el proveedor («arroba gmail», «arroba hotmail», «arroba outlook», «arroba yahoo»).";
/** Tras escribir un correo, Niza lo lee de vuelta: si el paciente dijo «victoria retamal», no sabemos si lleva punto. */
export const emailConfirmHint = (email: string) => `Léele el correo así: «${readEmailAloud(email)}» y pregunta si está bien; si no, que lo deletree.`;
