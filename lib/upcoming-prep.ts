import { chileDay } from "./chile-day.ts";
import { patientForEvent, type EventHints, type TodayEvent, type TodayPatient } from "./today-agenda.ts";
import { chileParts } from "./reminders.ts";

/**
 * «Lo que viene»: con la app abierta, mira la agenda de los próximos días y, para cada paciente citado, su última
 * atención, y propone qué preparar (entregar una corona, cirugía, implante…). Solo reúne y ordena lo ya escrito:
 * no diagnostica ni decide, y cuando la evolución no deja claro qué sigue dice «revisar la última evolución».
 * Reglas por palabras (sin IA, sin red); las listas de preparación son genéricas y de ejemplo.
 */
export const UPCOMING_DAYS = 3;
export type PrepKind = "corona" | "provisorio" | "protesis" | "implante" | "cirugia" | "endodoncia";

type Rule = { kind: PrepKind; label: string; words: RegExp; checklist: string[]; stage?: RegExp };
export const PREP_RULES: Rule[] = [
  { kind: "cirugia", label: "Cirugía", words: /\b(cirugia|exodoncia|extraccion|cordal|tercer molar|injerto|biopsia|frenectomia|apicectomia|colgajo)/, checklist: ["Revisar insumos e instrumental", "Revisar anestesia, suturas y material de hemostasia", "Revisar consentimiento firmado", "Revisar anamnesis y alertas de la ficha"] },
  { kind: "implante", label: "Implante", words: /\b(implante|implantes|pilar de cicatrizacion|segunda fase|rehabilitacion sobre implante)/, checklist: ["Revisar que estén el implante y el instrumental del sistema", "Revisar guía quirúrgica o estudio de imagen", "Revisar consentimiento firmado"] },
  { kind: "corona", label: "Corona o trabajo de laboratorio", words: /\b(corona|coronas|puente|carilla|carillas|incrustacion|onlay|inlay|munon|perno)/, checklist: ["Confirmar que llegó el trabajo del laboratorio", "Revisar color, ajuste y puntos de contacto", "Dejar listo el material de cementación"] },
  { kind: "provisorio", label: "Provisorio", words: /\b(provisorio|provisorios|provisional|provisionales)/, checklist: ["Confirmar que el provisorio está listo", "Dejar listo el material de cementación provisoria"] },
  { kind: "protesis", label: "Prótesis removible", words: /\b(protesis|removible|removibles|placa|parcial removible|total removible|rebase)/, checklist: ["Confirmar que llegó la prótesis del laboratorio", "Revisar ajuste, oclusión y pasta indicadora", "Dejar listas las instrucciones de uso e higiene"] },
  { kind: "endodoncia", label: "Endodoncia", words: /\b(endodoncia|conducto|conductos|pulpectomia|biomecanica|obturacion de conductos)/, checklist: ["Revisar limas, irrigantes y material de obturación", "Revisar la radiografía previa"] },
];

/** Palabras de la última evolución que indican que lo siguiente es probar o entregar el trabajo. */
/**
 * Cirugía, implante y endodoncia solo se deducen de la evolución si la misma frase habla de algo POR HACER
 * (programar, próxima sesión, pendiente…). Que se haya hecho una extracción o un control de implante no implica otra.
 */
const FUTURE = /\b(se programa|programar|programad[oa]|planificad[oa]|planificar|se planifica|se agenda|agendar|agendad[oa] para|a realizar|se realizara|derivad[oa] para|queda indicad[oa]|se indica)\b/;
/** Si la frase niega o descarta, no se supone nada. */
const NEGATION = /\b(sin|no|descarta|descartad[oa]|niega|ya se realizo|se realizo|realizad[oa])\b/;
const FUTURE_KINDS = new Set<PrepKind>(["cirugia", "implante", "endodoncia"]);
const stageFor = (rule: Rule) => FUTURE_KINDS.has(rule.kind) ? FUTURE : STAGE;
/** En esas tres reglas la palabra del trabajo y la de «por hacer» deben estar juntas (≤ 60 letras) y sin negación. */
function explicit(rule: Rule, sentence: string): boolean {
  const text = fold(sentence);
  if (!rule.words.test(text) || !stageFor(rule).test(text)) return false;
  if (!FUTURE_KINDS.has(rule.kind)) return true;
  const works = [...text.matchAll(new RegExp(rule.words.source, "g"))].map(match => ({ at: match.index ?? 0, end: (match.index ?? 0) + match[0].length }));
  const cues = [...text.matchAll(new RegExp(FUTURE.source, "g"))].map(match => ({ at: match.index ?? 0, end: (match.index ?? 0) + match[0].length }));
  // La negación o el «ya se realizó» cuentan solo si están pegados al plan (justo antes o entre el plan y el trabajo).
  return works.some(work => cues.some(cue => Math.abs(cue.at - work.at) <= 60 && !NEGATION.test(text.slice(Math.max(0, Math.min(cue.at, work.at) - 20), Math.max(cue.end, work.end)))));
}

const STAGE = /\b(impresion|impresiones|toma de impresion|escaneo|escaneado|tallado|preparacion|prueba|registro de mordida|toma de color|enviado al laboratorio|laboratorio|ajuste|cementacion|cementar|instalacion|instalar|segunda fase)/;

const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

export type PrepNote = { id: number; patientId: number; clinicalDate?: string; date?: string; title?: string; body: string; status?: string };
export type PrepItem = {
  /** Estable por cita, tipo y paciente: sirve para no repetir recordatorios. */
  key: string;
  eventId: number;
  day: string;
  time: string;
  title: string;
  patientId: number | null;
  patientName: string;
  kind: PrepKind;
  label: string;
  /** «cita» = la cita lo dice; «evolucion» = salió de la última atención. */
  from: "cita" | "evolucion";
  /** Para qué atención o frase salió (nunca más de una frase corta). */
  because: string;
  checklist: string[];
  /** Cuando no se puede precisar qué sigue. */
  review?: boolean;
};

const noteDay = (note: PrepNote) => (note.clinicalDate || note.date || "").slice(0, 10);

/** Última evolución vigente del paciente anterior (o igual) a `before`. */
export function lastNoteFor(notes: PrepNote[], patientId: number, before: string): PrepNote | null {
  return notes
    .filter(note => note.patientId === patientId && note.status !== "anulada" && note.body.trim() && noteDay(note) !== "" && noteDay(note) <= before)
    .sort((a, b) => noteDay(b).localeCompare(noteDay(a)) || b.id - a.id)[0] ?? null;
}

/** Frase corta de la evolución que contiene la palabra que disparó la regla. */
export function snippetAround(body: string, match: RegExp): string {
  const text = collapse(body);
  const sentences = text.split(/(?<=[.;\n])\s+/);
  const hit = sentences.find(sentence => match.test(fold(sentence))) ?? sentences[0] ?? "";
  return hit.length <= 140 ? hit : `${hit.slice(0, 140).replace(/\s+\S*$/, "")}…`;
}

const dayLabelShort = (day: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)).replace(".", "");

/**
 * Ventana de «Lo que viene»: empieza MAÑANA (lo de hoy ya pasó) y cuenta `days` días de trabajo.
 * Lunes a viernes cuentan siempre; sábado y domingo solo si tienen citas (hay quien atiende fines de semana);
 * un fin de semana vacío se salta. Tope: 7 días corridos.
 */
export function upcomingWindow(today: string, eventDays: string[], days = UPCOMING_DAYS): { start: string; end: string } {
  const withEvents = new Set(eventDays);
  const cursor = new Date(`${today}T12:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  const start = cursor.toISOString().slice(0, 10);
  let end = start, counted = 0;
  for (let i = 0; i < 7 && counted < days; i++) {
    const day = cursor.toISOString().slice(0, 10);
    const weekend = [0, 6].includes(cursor.getUTCDay());
    if (!weekend || withEvents.has(day)) { counted++; end = day; }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return { start, end };
}

/** Qué preparar en los próximos `days` días de trabajo, desde mañana, en orden de fecha y hora. */
export function upcomingPrep<P extends TodayPatient>(input: { events: TodayEvent[]; patients: P[]; notes: PrepNote[]; now: Date; days?: number; hints?: EventHints }): PrepItem[] {
  const { events, patients, notes, now, hints = {} } = input;
  const today = chileParts(now).day;
  const confirmed = events.filter(item => item.status === "confirmed" && !item.allDay);
  const { start, end } = upcomingWindow(today, confirmed.map(item => chileDay(item.startAt)), input.days ?? UPCOMING_DAYS);
  const items: PrepItem[] = [];
  for (const event of confirmed) {
    const day = chileDay(event.startAt);
    if (day < start || day > end) continue;
    const patient = patientForEvent(event, patients, hints[event.id]);
    const time = chileParts(new Date(event.startAt)).time;
    const base = { eventId: event.id, day, time, title: event.title, patientId: patient?.id ?? null, patientName: patient?.name ?? "" };
    const seen = new Set<PrepKind>();
    const title = fold(event.title);
    // 1) Lo que dice la cita.
    for (const rule of PREP_RULES) {
      if (!rule.words.test(title)) continue;
      seen.add(rule.kind);
      items.push({ ...base, key: `${event.id}|${rule.kind}`, kind: rule.kind, label: rule.label, from: "cita", because: `La cita dice «${collapse(event.title).slice(0, 80)}»`, checklist: rule.checklist });
    }
    // 2) Lo que dice la última atención del paciente (solo si es del día de la cita o anterior).
    const note = patient ? lastNoteFor(notes, patient.id, day) : null;
    if (!patient || !note) continue;
    const body = fold(`${note.title ?? ""} ${note.body}`);
    const when = `Última atención ${dayLabelShort(noteDay(note))}`;
    let any = false;
    for (const rule of PREP_RULES) {
      const stage = stageFor(rule);
      if (seen.has(rule.kind) || !rule.words.test(body) || !stage.test(body)) continue;
      // Debe haber una etapa mencionada en la misma frase que el trabajo, para no suponer.
      const sentences = collapse(`${note.title ?? ""}. ${note.body}`).split(/(?<=[.;\n])\s+/).filter(sentence => explicit(rule, sentence));
      if (!sentences.length) continue;
      any = true; seen.add(rule.kind);
      items.push({ ...base, key: `${event.id}|${rule.kind}`, kind: rule.kind, label: `Probable: ${rule.label.toLowerCase()}`, from: "evolucion", because: `${when}: «${snippetAround(sentences[0], rule.words)}»`, checklist: rule.checklist });
    }
    if (!any && !seen.size) items.push({ ...base, key: `${event.id}|revisar`, kind: "corona", label: "Revisar la última evolución", from: "evolucion", because: `${when}: «${snippetAround(note.body, /./)}»`, checklist: [], review: true });
  }
  return items.sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time) || Number(a.review ?? false) - Number(b.review ?? false));
}

/** Frase para el recordatorio automático de un ítem (sin datos clínicos de más). */
export function prepReminderText(item: PrepItem): string {
  const base = `${item.label}${item.patientName ? ` de ${item.patientName}` : ""}: ${item.review ? "revisar la última evolución" : item.checklist[0].charAt(0).toLowerCase() + item.checklist[0].slice(1)}`;
  // Dice de dónde salió, para que nunca parezca una deducción sin motivo.
  return (item.from === "evolucion" && !item.review ? `${base}. ${item.because}` : base).slice(0, 300);
}

/** Lo que se lee en voz alta o en la tarjeta: una línea por ítem. */
export function prepLine(item: PrepItem, now: Date): string {
  const today = chileParts(now).day;
  const days = Math.round((Date.parse(`${item.day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  const when = days === 0 ? "hoy" : days === 1 ? "mañana" : new Intl.DateTimeFormat("es-CL", { weekday: "long", timeZone: "UTC" }).format(new Date(`${item.day}T12:00:00Z`));
  return `${when} ${item.time}${item.patientName ? `, ${item.patientName}` : ""}: ${item.label.charAt(0).toLowerCase() + item.label.slice(1)}`;
}
