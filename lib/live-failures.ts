import { operationPhase } from "./live-orchestrator.ts";
import { SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS } from "./speakdent-map.ts";

/**
 * Registro de fallos de Niza: cada vez que una herramienta no logra lo pedido (destino inexistente, botón que no
 * está, formulario incompleto, guardado no verificado) queda una línea con la hora, la herramienta, la pantalla y el
 * motivo. Luis lo revisa en Configuración y lo copia para convertir cada caso en un ejemplo del manual (NIZA_EXAMPLES).
 *
 * El registro persistente solo acepta categorías predefinidas y métricas técnicas. No copia texto libre.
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
  const failed = value.uncertain === true || phase === "failed" || phase === "partial" || (value.draftPending === true && value.created === false);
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
    return Array.isArray(parsed) ? parsed.filter((item): item is NizaFailure => !!item && typeof item === "object" && typeof (item as NizaFailure).tool === "string").slice(-MAX_FAILURES).map(safeFailure) : [];
  } catch { return []; }
}

// Los mismos límites se aplican al leer registros antiguos y al exportar.
const tools = new Set((
  "corte_silencio error_gpt_live stop_ui_actions click press_button scroll_to_element type_text choose_option " +
  "look_at_screen get_screen_state fill_form press_key list_buttons fill_new_patient_form open_patient_record " +
  "complete_task save_clinical_review fill_clinical_document structure_clinical_evolution mark_teeth save_periodontal_exam " +
  "make_budget open_budget_draft show_budget_draft edit_budget_draft get_budget_draft save_budget_draft discard_budget_draft " +
  "list_budget_drafts print_budget preview_budget_pdf send_budget_email create_appointment move_app_appointment " +
  "cancel_app_appointment cancel_appointment get_appointment_availability get_dental_chart list_patient_evolutions search_patients"
).split(" "));
const places = new Set(["Inicio","Ficha clínica","Documentación","Configuración","Agenda","Odontograma",
  ...[...SPEAKDENT_SECTIONS, ...SPEAKDENT_PATIENT_TABS].flatMap(x => [x.label, x.id])]);
const categories: [RegExp, string][] = [
  [/no pude verificar todos|parcial|incomplet[oa].*odontograma/i, "Guardado parcial en odontograma"],
  [/no pude comprobar|sin verificar|no se pudo verificar|inciert/i, "Guardado sin verificar"],
  [/referencia|cambi[oó] la (?:ficha|pantalla|ventana|revisi[oó]n)/i, "Cambió el contexto"],
  [/varios|parecidos|ambig/i, "Control ambiguo"],
  [/fecha v[aá]lida/i, "Formato de fecha"],
  [/\b(?:rut|run)\b/i, "Identificación del paciente"],
  [/orden de voz|transcripci[oó]n/i, "Orden de voz incompleta"],
  [/detenerse|detuvo|detenida|pausa/i, "Acción detenida"],
  [/bot[oó]n|destino|no se ve|no encontr/i, "Control no encontrado"],
  [/opci[oó]n|campo|casilla/i, "Campo pendiente"],
  [/presupuesto|borrador/i, "Revisar borrador"],
  [/timeout|tiempo|conexi[oó]n|red\b/i, "Error de conexión"],
  [/permisos?|acceso/i, "Comprobar permisos"],
];
function category(message: string) {
  return categories.find(([, label]) => message === label)?.[1] ??
    categories.find(([pattern]) => pattern.test(message))?.[1] ?? "Resultado no confirmado";
}
function safeFailure(input: NizaFailure): NizaFailure {
  const tool = tools.has(input.tool) ? input.tool : "otra_herramienta";
  const screen = String(input.screen).split(" › ").filter(part => places.has(part)).slice(0, 2).join(" › ") || "Otra vista";
  const at = typeof input.at === "string" && Number.isFinite(Date.parse(input.at)) ? new Date(input.at).toISOString() : new Date(0).toISOString();
  const message = String(input.reason ?? "");
  const head = /^(?:idle|no_speech|work_limit|unanswered|after_tool|no_report|task|startup_error); prof (?:\d{1,5}s|nunca), Niza (?:\d{1,5}s|nunca), trabajo (?:\d{1,5}s|nunca), fn \d{1,3}, resp [01](?:, preg [01])?(?:, tarea [01])?\./.exec(message);
  if (tool === "corte_silencio" && head) {
    const tail = message.slice(head[0].length).trim().split(", ").filter(part => {
      const match = /^(?:(?:pide|fin) ([a-z_]+)|resp\.(?:created|completed|done|failed|incomplete|cancell?ed)|error (?:conversation_already_has_active_response|invalid_value|invalid_request_error|rate_limit_exceeded|server_error|insufficient_quota)|delega|habla prof|frase (?:prof|Niza)|ses\.(?:started|paused|resumed|closed)) -\d{1,5}$/.exec(part);
      return match && (!match[1] || tools.has(match[1]));
    });
    return { tool, screen, at, reason: (head[0] + " " + tail.join(", ")).trim().slice(0, 200) };
  }
  if (tool === "error_gpt_live" && /^(invalid_value|invalid_request_error|rate_limit_exceeded|server_error|insufficient_quota)$/.test(message))
    return { tool, screen, at, reason: message };
  return { tool, screen, at, reason: category(message) };
}

export function recordLiveFailure(input: { tool: string; screen: string; message: string; names?: string[]; at?: Date; technical?: boolean }, storage: Store | null = store()): NizaFailure[] {
  const entry = safeFailure({ at: (input.at ?? new Date()).toISOString(), tool: input.tool, screen: input.screen, reason: input.message });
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
  const rows = list.map(safeFailure);
  const counts = new Map<string, number>();
  for (const item of rows) {
    const reason = item.tool === "corte_silencio" ? item.reason.split(";")[0] : item.reason;
    const key = [item.tool, item.screen, reason].join(" · ");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const repeated = [...counts].filter(([, n]) => n > 1).sort((a,b) => b[1] - a[1]);
  return ["Fallos de Niza (para agregar como ejemplos en lib/niza-manual.ts):",
    ...repeated.map(([key, n]) => `Repetido ${n} veces · ${key}`),
    ...rows.map(item => `- ${time(item.at)} · ${item.tool} · ${item.screen} · ${item.reason}`)].join("\n");
}
