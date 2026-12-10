/**
 * Aviso en la aplicación cuando un paciente envía su preingreso (formulario por enlace o QR).
 * Solo usa nombre y hora de llegada: nunca datos clínicos ni la declaración de salud.
 * Lo vigila el mismo sondeo liviano de /api/ingreso-paciente/pendientes que ya actualiza el contador de «Preingreso».
 */

export type IntakeAlertItem = { id: number; name: string; receivedAt: string };

/** Un preingreso se anuncia si llegó hace menos de esto. Los más antiguos siguen en el contador, sin banner. */
export const INTAKE_ALERT_WINDOW_MS = 12 * 60 * 60 * 1000;
/** Cuántos «cerrados» se recuerdan en este equipo; los ids son únicos y crecientes, así que basta con los últimos. */
export const INTAKE_ALERT_MEMORY = 200;
export const INTAKE_ALERT_DISMISSED_KEY = "gd-preingreso-aviso-cerrados";
export const INTAKE_ALERT_SOUND_KEY = "gd-preingreso-aviso-sonido";

/** Preingresos para el banner: pendientes (sin ficha), recientes y no cerrados en este equipo; el más nuevo primero. */
export function intakesToAnnounce(pending: IntakeAlertItem[], dismissed: Iterable<number>, now: number): IntakeAlertItem[] {
  const closed = new Set(dismissed);
  return pending
    .filter(item => !closed.has(item.id) && item.name.trim())
    .filter(item => { const at = Date.parse(item.receivedAt); return Number.isFinite(at) && now - at < INTAKE_ALERT_WINDOW_MS && at - now < 5 * 60 * 1000; })
    .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
}

/** Ids que aparecieron desde la revisión anterior: solo ellos suenan (recargar la página no hace sonar lo que ya estaba). */
export function newArrivals(previous: Iterable<number> | null, current: IntakeAlertItem[]): IntakeAlertItem[] {
  if (!previous) return [];
  const seen = new Set(previous);
  return current.filter(item => !seen.has(item.id));
}

/** Lista guardada de cerrados: tolera basura en localStorage y se queda con los últimos. */
export function readDismissed(raw: string | null): number[] {
  try {
    const parsed: unknown = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(-INTAKE_ALERT_MEMORY) : [];
  } catch { return []; }
}

export function addDismissed(list: number[], ids: number[]): number[] {
  return [...list.filter(id => !ids.includes(id)), ...ids].slice(-INTAKE_ALERT_MEMORY);
}

/** «hoy 17:23», «ayer 21:05» u «8 dic 09:10», en hora de Chile. */
export function intakeArrivalTime(receivedAt: string, now = Date.now()): string {
  const at = new Date(receivedAt);
  if (!Number.isFinite(at.getTime())) return "";
  const zone = "America/Santiago";
  const day = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, dateStyle: "short" }).format(value);
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  if (day(at) === day(new Date(now))) return `hoy ${time}`;
  if (day(at) === day(new Date(now - 24 * 60 * 60 * 1000))) return `ayer ${time}`;
  return `${new Intl.DateTimeFormat("es-CL", { timeZone: zone, day: "numeric", month: "short" }).format(at).replace(".", "")} ${time}`;
}

/** Texto del banner, sin datos clínicos. */
export function intakeAlertText(items: IntakeAlertItem[]): string {
  if (!items.length) return "";
  const [first] = items;
  const name = first.name.trim().replace(/\s+/g, " ");
  return items.length === 1 ? `${name} envió su preingreso` : `${name} y ${items.length - 1} ${items.length === 2 ? "paciente más" : "pacientes más"} enviaron su preingreso`;
}

/** Campanita breve y suave, sin archivo de audio. El navegador solo la deja sonar tras una interacción con la página. */
export function playIntakeChime(): void {
  try {
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Context) return;
    const context = new Context();
    const start = context.currentTime + 0.02;
    [[880, 0], [1318.5, 0.16]].forEach(([frequency, offset]) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + offset);
      gain.gain.exponentialRampToValueAtTime(0.08, start + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.35);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.4);
    });
    window.setTimeout(() => void context.close().catch(() => undefined), 1000);
  } catch { /* sin audio: el banner basta */ }
}
