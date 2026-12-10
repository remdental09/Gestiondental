import { digitsFromWords } from "./live-document.ts";
import { spokenDate, spokenTime } from "./spoken-datetime.ts";
import { addDays, repeatFromWords } from "./reminders.ts";

/**
 * Dictado de un recordatorio: «recuérdame 3 días antes que revise los insumos para la cirugía de Ana Prueba el 18 de diciembre,
 * cada día». La transcripción la hace el motor de dictado de SpeakDent; aquí solo se separan, sin inventar, el texto, el día del
 * evento, los días antes, la hora y la frecuencia. Lo que no se dijo queda en null y el formulario lo conserva.
 */
export type SpokenReminder = { text: string; eventDay: string | null; remindDays: number | null; repeatEvery: number | null; time: string | null };

const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Letra con o sin tilde, para quitar del texto original lo que se detectó en la versión sin tildes. */
const accent = (word: string) => word.replace(/a/g, "[aá]").replace(/e/g, "[eé]").replace(/i/g, "[ií]").replace(/o/g, "[oó]").replace(/u/g, "[uú]").replace(/n(?=a)/g, "[nñ]");
const WEEKDAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const NUMBER = "(?:\\d{1,2}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|treinta)";

/** `today` = hoy en Chile (AAAA-MM-DD). */
export function parseSpokenReminder(spoken: string, today: string): SpokenReminder {
  let text = ` ${String(spoken ?? "").replace(/\s+/g, " ").trim()} `;
  const strip = (pattern: string) => { text = text.replace(new RegExp(pattern, "i"), " "); };
  const detect = () => fold(digitsFromWords(text));

  let remindDays: number | null = null;
  const before = new RegExp(`\\b(${NUMBER})\\s+dias?\\s+antes\\b`).exec(detect());
  if (before) {
    remindDays = Math.min(Number(before[1]), 60);
    strip(`(?:con\\s+)?${NUMBER}\\s+${accent("dias?")}\\s+antes(?:\\s+de\\s+(?:eso|la\\s+fecha|el\\s+evento))?`);
  } else if (/\b(el mismo dia|ese mismo dia)\b/.test(detect())) { remindDays = 0; strip(`(?:ese|el)\\s+mismo\\s+${accent("dia")}`); }

  let repeatEvery: number | null = null;
  const freq = new RegExp(`\\b(cada\\s+(?:${NUMBER}\\s+)?(?:horas?|dias?)|cada\\s+hora|todos los dias|a diario|diariamente|una sola vez|una vez)\\b`).exec(detect());
  if (freq) {
    repeatEvery = repeatFromWords(freq[1]);
    strip(`cada\\s+(?:${NUMBER}\\s+)?(?:horas?|${accent("dias?")})|todos\\s+los\\s+${accent("dias")}|a\\s+diario|diariamente|una\\s+sola\\s+vez|una\\s+vez`);
  }

  let time: string | null = null;
  const at = /\ba las\s+([^,.]*)/.exec(detect());
  if (at) { time = spokenTime(at[1]); if (time) strip(`a\\s+las\\s+[^,.]*`); }

  let eventDay: string | null = null;
  const lower = detect();
  const dated = spokenDate(text, today);
  if (/\bpasado manana\b/.test(lower)) { eventDay = addDays(today, 2); strip(`pasado\\s+ma[ñn]ana`); }
  else if (/\bmanana\b/.test(lower)) { eventDay = addDays(today, 1); strip(`ma[ñn]ana`); }
  else if (/\bhoy\b/.test(lower)) { eventDay = today; strip(`hoy`); }
  else if (dated) { eventDay = dated; strip(`(?:el\\s+|del\\s+)?${NUMBER}\\s+de\\s+[a-zñ]+(?:\\s+de(?:l)?\\s+\\d{4})?`); }
  else {
    const weekday = WEEKDAYS.findIndex(name => new RegExp(`\\b${name}\\b`).test(lower));
    if (weekday >= 0) {
      const todayIndex = new Date(`${today}T12:00:00Z`).getUTCDay();
      eventDay = addDays(today, ((weekday - todayIndex + 6) % 7) + 1);
      strip(`(?:el\\s+)?${accent(WEEKDAYS[weekday]).replace("[ií][eé]rcoles", "[mM][ií][eé]rcoles")}`);
    }
  }

  const clean = text
    .replace(/^\s*(?:por favor,?\s*)?(?:niza,?\s*)?(?:recu[eé]rdame|av[ií]same|anota)\s+(?:que\s+)?/i, "")
    .replace(/\s+([,.])/g, "$1").replace(/(?:^|\s)(?:y|,)\s*$/i, "").replace(/[\s,.]+$/g, "").replace(/^[\s,.]+/, "").replace(/\s+/g, " ").trim();
  return { text: clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "", eventDay, remindDays, repeatEvery, time };
}
