import { digitsFromWords } from "./live-document.ts";

// Fechas y horas dichas en voz alta, para escribirlas en los campos de fecha y hora de cualquier formulario.
// El profesional tiene guantes: dice «15 de diciembre» o «a las diez y media», no teclea 2026-12-15 ni 10:30.

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const pad = (value: number) => String(value).padStart(2, "0");

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (!year || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * «15 de diciembre de 2026», «15 de diciembre», «quince de marzo de mil novecientos ochenta», 15/12/2026 o 2026-12-15
 * → AAAA-MM-DD. Sin año: el de `today`, o el siguiente si esa fecha ya pasó hace más de dos meses (agendar en
 * diciembre «el 10 de enero» es el año que viene). Lo que no se entiende devuelve null para que Niza pregunte.
 */
export function spokenDate(text: string, today = new Date().toISOString().slice(0, 10)): string | null {
  const trimmed = String(text ?? "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (local) return validDate(Number(local[3]), Number(local[2]), Number(local[1]));
  const said = digitsFromWords(trimmed.slice(0, 120)).replace(/[,.]/g, " ").replace(/\s+/g, " ");
  const spoken = new RegExp(`\\b(\\d{1,2}|primero) de (${MONTHS.join("|")})(?: (?:de|del) (\\d{4}))?\\b`).exec(said);
  if (!spoken) return null;
  const day = spoken[1] === "primero" ? 1 : Number(spoken[1]);
  const month = MONTHS.indexOf(spoken[2]) + 1;
  if (spoken[3]) return validDate(Number(spoken[3]), month, day);
  const [year, nowMonth, nowDay] = today.split("-").map(Number);
  const thisYear = validDate(year, month, day);
  if (!thisYear) return null;
  const monthsBack = (nowMonth - month) * 31 + (nowDay - day);
  return monthsBack > 62 ? validDate(year + 1, month, day) : thisYear;
}

/**
 * «10:30», «10.30», «a las diez y media», «diez y cuarto», «once menos cuarto», «cuatro de la tarde», «15 horas»
 * → HH:MM (24 h). Devuelve null si no hay una hora clara.
 */
export function spokenTime(text: string): string | null {
  const said = digitsFromWords(String(text ?? "").slice(0, 80)).replace(/\s+/g, " ").trim();
  const match = /\b(\d{1,2})(?:\s*(?::|\.|h|hrs?|horas?)\s*(\d{2})\b|\s+(\d{2})\b)?(?:\s*(?:hrs?|horas?|h)\b)?(?:\s+y\s+(0\.5|media|cuarto|\d{1,2}))?(?:\s+menos\s+(cuarto|\d{1,2}))?(?:\s+(?:de la|en la|por la)\s+(manana|tarde|noche))?/.exec(said);
  if (!match) return null;
  let hour = Number(match[1]);
  let minute = Number(match[2] ?? match[3] ?? 0);
  const plus = match[4];
  if (plus) minute = plus === "0.5" || plus === "media" ? 30 : plus === "cuarto" ? 15 : Number(plus);
  const minus = match[5];
  if (minus) { hour -= 1; minute = 60 - (minus === "cuarto" ? 15 : Number(minus)); }
  if (match[6] && match[6] !== "manana" && hour < 12) hour += 12;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${pad(hour)}:${pad(minute)}`;
}
