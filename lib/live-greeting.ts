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
  (g, c) => `${g}${c}, ya estoy activa. ¿Qué necesitas?`,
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
  return "La sesión acaba de activarse. Saluda ahora mismo, con pronunciación y entonación latinoamericanas neutras, conservando el vocabulario chileno habitual de Niza y evitando rasgos fonéticos chilenos marcados, en voz alta y sin esperar a que el profesional hable, con esta frase (puedes variar levemente el tono, sin cambiar el sentido ni agregar nada más): «" + openingPhrase(fullName, pick, now) + "». Después guarda silencio y escucha.";
}
