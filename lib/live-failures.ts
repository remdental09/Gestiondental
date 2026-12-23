import { operationPhase } from "./live-orchestrator.ts";
import { SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS } from "./speakdent-map.ts";

/**
 * Registro de fallos de Niza: cada vez que una herramienta no logra lo pedido (destino inexistente, botón que no
 * está, formulario incompleto, guardado no verificado) queda una línea con la hora, la herramienta, la pantalla y el
 * motivo. Luis lo revisa en Configuración y lo copia para convertir cada caso en un ejemplo del manual (NIZA_EXAMPLES).
 *
 * Sin datos de pacientes: no se guarda la frase dictada ni los argumentos; el motivo pasa por `scrubFailureText`,
 * que quita nombres, números (RUT, teléfonos, IDs), correos y textos entre comillas que no sean de la app.
 * Se guarda solo en este navegador (localStorage), con un máximo de MAX_FAILURES líneas.
 */
export type NizaFailure = { at: string; tool: string; screen: string; reason: string };

export const NIZA_FAILURES_KEY = "speakdent-niza-fallos";
export const MAX_FAILURES = 50;

/** ¿La salida de una herramienta indica que no se logró lo pedido? Un «no autorizó» del profesional no es un fallo. */
export function liveFailureMessage(output: string): string | null {
  let parsed: unknown;
  try { parsed = JSON.parse(output); } catch { return output.startsWith("El profesional canceló") ? null : output.slice(0, 200) || "sin respuesta"; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const value = parsed as Record<string, unknown>;
  if (value.cancelled === true && value.saved !== true) return null;
  // Pasos normales de un flujo de varios pasos (la pregunta guiada de un formulario, la vista previa de un correo, el
  // borrador recién creado) y avisos de estado (la pantalla ya llegó al final) no son fallos: llenaban el registro.
  if (typeof value.atEdge === "string" || value.resumeUnavailable === true) return null;
  // «Ya hay ficha con ese nombre: ¿es esa persona?» es la pregunta que evita duplicar, no un fallo (registro del 21-dic-2026).
  if (value.alreadyRegistered === true) return null;
  // La pausa canceló el intento antes de ejecutar. Un fallo real o parcial sigue registrado.
  if (value.stopped === true && value.executed === false && value.blocked === true && value.saved !== true && !value.error) return null;
  // Un borrador previamente abierto es un bloqueo explícito; un borrador recién preparado no lo es.
  const phase = operationPhase(value);
  const failed = phase === "failed" || phase === "partial" || (value.draftPending === true && value.created === false);
  if (!failed) return null;
  const message = typeof value.message === "string" ? value.message : typeof value.error === "string" ? value.error : "sin detalle";
  return message;
}

// Palabras con mayúscula que son de la app, no nombres de personas.
const APP_WORDS = new Set([
  ...[...SPEAKDENT_SECTIONS, ...SPEAKDENT_PATIENT_TABS].flatMap(item => (item.label + " " + item.id).split(/[\s/]+/)),
  "SpeakDent", "Niza", "Google", "Drive", "FDI", "RUT", "RUN", "ID", "IDs", "CAD", "CAM", "EPB", "PDF", "WhatsApp", "Ficha", "Usa", "Pregunta", "Indica", "Elige", "Falta", "Esa", "Ese", "Esta", "Este", "No", "Sí", "La", "El", "Los", "Las", "Hay", "Abrí", "Abre", "Revisa", "Busca", "Vuelve", "Pulsé", "Escribí", "Elegí",
].map(word => word.toLowerCase()));

/** Quita del motivo todo lo que pueda identificar a un paciente. */
export function scrubFailureText(text: string, names: string[] = []): string {
  let out = text.slice(0, 300);
  for (const name of names) {
    for (const part of name.split(/\s+/).filter(word => word.length > 2)) out = out.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[nombre]");
  }
  out = out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[correo]");
  out = out.replace(/\d[\d.\s-]*[\dkK]?/g, match => (/\d{2,}|\d[.\s-]\d/.test(match) ? "[n] " : match)).replace(/\s+\[n\]\s*/g, " [n] ");
  // Lo citado se conserva solo si parece un control de la app (sin cifras ni nombres propios).
  out = out.replace(/«([^»]*)»/g, (_all, inner: string) => {
    const words = inner.trim().split(/\s+/);
    const properNouns = words.slice(1).filter(word => /^[A-ZÁÉÍÓÚÑ]/.test(word) && !APP_WORDS.has(word.toLowerCase()));
    return inner.length <= 40 && !/\[n\]|\d/.test(inner) && !properNouns.length ? `«${inner}»` : "«…»";
  });
  // Al inicio de una frase, dos palabras seguidas con mayúscula que no son de la app («Juan Pérez no…») también.
  out = out.replace(/(^|[.!?¿¡:]\s+)([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü]+\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü]+)/g, (all, before: string, words: string) =>
    words.split(/\s+/).some(word => APP_WORDS.has(word.toLowerCase())) ? all : before + "[nombre]");
  // Fuera de comillas: una palabra con mayúscula a mitad de frase que no es de la app se trata como nombre.
  out = out.replace(/([^.!?¿¡:\s]\s)([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü]+(?:\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü]+)*)/g, (all, before: string, words: string) =>
    words.split(/\s+/).every(word => APP_WORDS.has(word.toLowerCase())) ? all : before + "[nombre]");
  return out.replace(/(\[nombre\]\s*){2,}/g, "[nombre] ").replace(/\s{2,}/g, " ").trim().slice(0, 200);
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

export function readLiveFailures(storage: Store | null = store()): NizaFailure[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(NIZA_FAILURES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is NizaFailure => !!item && typeof item === "object" && typeof (item as NizaFailure).tool === "string").slice(-MAX_FAILURES) : [];
  } catch { return []; }
}

/** Anota un fallo ya limpio. Devuelve la lista nueva (la más reciente al final). */
/**
 * Diagnóstico técnico armado solo con textos fijos, nombres de funciones, códigos de error y segundos (lib/live-silence-trace.ts):
 * se guarda tal cual para no perder las cifras, pero solo si no trae nada que pueda ser texto libre (comillas, correos, tildes).
 */
const TECHNICAL_REASON = /^[A-Za-z0-9_ .,:;+-]{1,200}$/;

export function recordLiveFailure(input: { tool: string; screen: string; message: string; names?: string[]; at?: Date; technical?: boolean }, storage: Store | null = store()): NizaFailure[] {
  const technical = input.technical === true && TECHNICAL_REASON.test(input.message) && !(input.names ?? []).some(name => name.split(/\s+/).some(part => part.length > 2 && input.message.toLowerCase().includes(part.toLowerCase())));
  const entry: NizaFailure = {
    at: (input.at ?? new Date()).toISOString(),
    tool: input.tool.replace(/[^a-z_]/gi, "").slice(0, 40) || "desconocida",
    screen: scrubFailureText(input.screen, input.names).slice(0, 60),
    reason: technical ? input.message : scrubFailureText(input.message, input.names),
  };
  const next = [...readLiveFailures(storage), entry].slice(-MAX_FAILURES);
  try { storage?.setItem(NIZA_FAILURES_KEY, JSON.stringify(next)); } catch { /* sin espacio: se pierde esta línea */ }
  return next;
}

export function clearLiveFailures(storage: Store | null = store()) {
  try { storage?.removeItem(NIZA_FAILURES_KEY); } catch { /* nada */ }
}

/** Texto para copiar y pegar a quien mantiene SpeakDent: cada fallo listo para volverse un ejemplo del manual. */
export function liveFailuresReport(list: NizaFailure[]): string {
  if (!list.length) return "Sin fallos registrados de Niza.";
  const time = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  return ["Fallos de Niza (para agregar como ejemplos en lib/niza-manual.ts):", ...list.map(item => `- ${time(item.at)} · ${item.tool} · ${item.screen} · ${item.reason}`)].join("\n");
}
