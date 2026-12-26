// Saludo inicial del asistente de voz: al activarse habla primero, con el nombre del usuario y una frase que va
// rotando, para que se note de inmediato que ya está lista para conversar. La asistente se llama Niza.
export const ASSISTANT_NAME = "Niza";
const TITLES = /^(dr|dra|doctor|doctora|sr|sra|don|doña)\.?$/i;

/** Primer nombre para saludar; nunca un correo ni un título. */
export function greetingName(fullName: string | null | undefined): string {
  if (!fullName || fullName.includes("@")) return "";
  const first = fullName.trim().split(/\s+/).find(part => !TITLES.test(part)) ?? "";
  return /^[\p{L}'’-]{2,30}$/u.test(first) ? first : "";
}

/** Saludo según la hora de Chile. */
export function timeOfDayGreeting(now = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(now));
  return hour >= 5 && hour < 12 ? "Buenos días" : hour >= 12 && hour < 20 ? "Buenas tardes" : "Buenas noches";
}

const OPENERS: Array<(greeting: string, comma: string, name: string) => string> = [
  (g, c) => `${g}${c}. ¿En qué te puedo ayudar?`,
  (_g, c) => `Hola${c}. ¿En qué te puedo ayudar?`,
  (g, c) => `${g}${c}, estoy activa. ¿Qué necesitas?`,
  (_g, c) => `Hola${c}, soy ${ASSISTANT_NAME}, aquí estoy. ¿En qué te ayudo?`,
  (g, _c, n) => `${g}. ¿En qué te puedo ayudar${n ? ", " + n : ""}?`,
  (g, c) => `${g}${c}, habla ${ASSISTANT_NAME}. ¿En qué te puedo ayudar?`,
  (_g, c) => `¡Hola${c}! Lista para ayudarte. ¿Qué hacemos?`,
];
export const OPENER_COUNT = OPENERS.length;

/** Frase de apertura. `pick` (0 a OPENER_COUNT-1) elige la variante; el servidor la sortea en cada sesión. */
export function openingPhrase(fullName: string | null | undefined, pick: number, now = new Date()): string {
  const name = greetingName(fullName);
  const opener = OPENERS[((Math.trunc(pick) % OPENERS.length) + OPENERS.length) % OPENERS.length];
  return opener(timeOfDayGreeting(now), name ? ", " + name : "", name);
}

/** Instrucción que se envía al iniciar la sesión para que la voz salude primero. */
export function greetingInstructions(fullName: string | null | undefined, pick: number, now = new Date()): string {
  return "La sesión acaba de activarse. Saluda ahora mismo, en voz alta y sin esperar a que el profesional hable, con esta frase (puedes variar levemente el tono, sin cambiar el sentido ni agregar nada más): «" + openingPhrase(fullName, pick, now) + "». Después guarda silencio y escucha.";
}

/** Saludo breve y personalizado al volver de una interrupción de audio en el teléfono. */
export function callInterruptionGreeting(fullName: string | null | undefined): string {
  const name = greetingName(fullName);
  const phrase = `Hola${name ? ", " + name : ""}. Se interrumpió la conversación y el proceso quedó incompleto. ¿Retomamos?`;
  return "La conversación volvió después de una interrupción de audio. Di ahora, en voz alta, esta frase y nada más: «" + phrase + "». Después escucha y espera la respuesta del profesional.";
}

/** Reanudar sin saludo personal durante las dos horas posteriores a la última sesión. */
export const GREETING_IDLE_MS = 2 * 60 * 60 * 1000;
export function shouldGreetAfterIdle(lastActivity: string | null | undefined, now = new Date()): boolean {
  if (!lastActivity) return true;
  const last = Date.parse(lastActivity);
  return Number.isFinite(last) && now.getTime() - last >= GREETING_IDLE_MS;
}

/** Una reconexión breve no es una presentación nueva. */
export const RESUME_WITHOUT_GREETING = "La sesión acaba de conectarse. Saluda en voz alta con amabilidad y tono natural diciendo «Hola, qué gusto saludarte. ¿En qué puedo ayudarte?». Si hay una tarea pendiente, saluda brevemente y ofrece retomarla. Después espera la respuesta. Evita responder únicamente «Te escucho».";

/** Cómo se abrió la sesión: con el botón o con la frase «Niza, despierta» (escucha por frase en el computador). */
export type LiveStartTrigger = "button" | "wake";
export function liveStartTrigger(value: unknown): LiveStartTrigger {
  return value === "wake" ? "wake" : "button";
}

/**
 * ¿Saludo personal al abrir? Con la frase de activación siempre: la persona no ve el botón ni toca nada,
 * así que el saludo con su nombre es la única señal de que Niza quedó activa (Luis, 14-dic-2026).
 * Con el botón se mantiene la regla de las dos horas.
 */
export function shouldGreetOnStart(trigger: LiveStartTrigger, historyAvailable: boolean, lastActivity: string | null | undefined, now = new Date()): boolean {
  if (trigger === "wake") return true;
  return historyAvailable && shouldGreetAfterIdle(lastActivity, now);
}

/** Saludo breve al conectar de nuevo, con el nombre del profesional. */
export function resumeGreeting(fullName: string | null | undefined): string {
  const name = greetingName(fullName);
  const phrase = `Hola${name ? ", " + name : ""}, qué gusto saludarte. ¿En qué puedo ayudarte?`;
  return "La sesión acaba de conectarse. Saluda en voz alta con amabilidad diciendo «" + phrase + "». Si hay una tarea pendiente, ofrece retomarla. Después escucha.";
}

/** Un único responsable del saludo. Los clientes antiguos no anuncian esta capacidad. */
export function greetingAfterPlayback(input:Record<string,unknown>,quiet:boolean):boolean {
  return input.greetOnPlayback===true && input.startupVersion===1 &&
    input.enginePlatform==="android" && input.mode==="manos" && input.resumeCall!==true && !quiet;
}
