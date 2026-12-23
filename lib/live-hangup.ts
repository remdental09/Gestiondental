// Colgar por voz (14-dic-2026, Luis: «Niza debe entender la instrucción terminar, colgar o similares: debe apretar el botón
// y volver a este estado»). Antes, al despedirse, Niza contestaba pero la sesión seguía abierta: el botón quedaba rojo en
// «Escuchando» y el micrófono tomado hasta tocarlo a mano. Ahora la app escucha lo que dice el profesional (la transcripción
// de su voz que entrega OpenAI) y, si la frase COMPLETA es una despedida o una orden de cortar, hace lo mismo que el botón.
//
// Regla de seguridad: solo cuenta la frase entera. «Terminar la evolución», «corta la receta ahí», «chao dolor» o un dictado
// que contenga «chao» no cortan; «listo», «gracias» o «eso es todo» solos tampoco (con algo a la vista significan «vuelve al
// micrófono», show_microphone). Para colgar tiene que haber una palabra de cierre (terminar, colgar, cortar, chao, adiós…).

/** Minúsculas, sin tildes ni signos, espacios simples. */
export function normalizeHangUp(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
}

const NAME = "(?:niza|nisa|nissa|nizza)";
const OBJECT = "(?:(?:la |esta )?(?:conversacion|llamada|sesion|charla)|(?:con )?" + NAME + "|(?:el |la )?(?:audio|microfono))";

/** Palabras de cierre: al menos una tiene que estar para colgar. */
const CLOSE = [
  // terminar / finalizar («termina» o «finaliza» solos pueden ser «termina de llenar»: piden qué)
  "(?:terminar|terminemos|terminamos|finalizar|finalicemos|finalizamos|acabemos)(?: " + OBJECT + ")?",
  "(?:termina|finaliza) " + OBJECT,
  // colgar / cortar
  "(?:colgar|cuelga|cuelgue|colguemos|colgamos|cortar|corta|cortemos|cortamos)(?: " + OBJECT + ")?",
  // cerrar / apagar / desconectar / soltar: «cierra» solo cierra una ventana, por eso piden qué
  "(?:cerrar|cierra|cerremos|apagar|apaga|desconectar|desconecta|suelta|soltar) " + OBJECT,
  "(?:apagate|desconectate)",
  "(?:hasta (?:aca|aqui|ahi) (?:nomas|no mas|nada mas|llegamos|quedamos))",
  "(?:(?:eso )?(?:seria|es) todo(?: por (?:ahora|hoy))? chao)",
  // despedidas
  "(?:chao|chau|chaito|chaucito|ciao|adios|bye|bai|goodbye)",
  "(?:hasta (?:luego|pronto|manana|la proxima|mas rato|otra))",
  "(?:nos (?:vemos|hablamos|vemos luego|hablamos luego|vemos manana))",
  "(?:me (?:voy|despido))",
  "(?:fin(?: de (?:la )?(?:conversacion|llamada|sesion))?)",
  "(?:no (?:necesito|quiero) (?:nada )?mas(?: gracias)?(?: chao)?)",
];

/** Relleno permitido antes y después (no cuelga por sí solo). */
const FILLER = [
  NAME, "ya", "ok", "oka", "okey", "okay", "bueno", "buena", "listo", "lista", "perfecto", "dale", "vale", "bien", "ah", "eh", "oye",
  "gracias", "muchas gracias", "mil gracias", "gracias por todo", "entonces", "y", "por favor", "porfa", "porfavor", "ahora", "nomas", "no mas", "si",
  "eso", "eso es todo", "eso seria", "eso seria todo", "eso nomas", "eso no mas", "nada mas", "por ahora", "por hoy", "por el momento",
  "que (?:estes|este) bien", "cuidate", "saludos", "amiga", "querida", "un abrazo", "que te vaya bien",
];

const SEQUENCE = new RegExp("^(?:(?:" + FILLER.join("|") + ") )*(?:" + CLOSE.join("|") + ")(?: (?:" + CLOSE.join("|") + "|" + FILLER.join("|") + "))*$");

/** ¿La frase completa del profesional es una despedida u orden de cortar la conversación? */
export function isHangUpPhrase(text: string): boolean {
  const clean = normalizeHangUp(text);
  if (!clean || clean.length > 120) return false;
  return SEQUENCE.test(clean);
}

/**
 * ¿La intervención TERMINA con una despedida? La transcripción a veces junta en un mismo bloque lo anterior y la despedida
 * («¿Qué citas tengo mañana? Niza, adiós, corta»): se revisa desde la última oración hacia atrás. Solo cuenta si una o más
 * oraciones finales completas son despedida; «Corta la receta ahí. Gracias» sigue sin cortar.
 */
export function endsWithHangUp(text: string): boolean {
  if (isHangUpPhrase(text)) return true;
  const sentences = text.split(/[.!?¡¿;]+/).map(part => part.trim()).filter(Boolean);
  for (let i = sentences.length - 1; i > 0; i--) {
    if (isHangUpPhrase(sentences.slice(i).join(" "))) return true;
  }
  return false;
}

/**
 * ¿Esperar la respuesta de Niza antes de cortar? Sí cuando la despedida confirma algo («sí, chao») o viene después de una
 * orden en la misma intervención («Guarda el borrador. Chao.»: primero se ejecuta la orden). Una despedida sola, no.
 */
export function farewellWaitsForReply(text: string): boolean {
  return isConfirmingFarewell(text) || !isHangUpPhrase(text);
}

/** Frases de una misma intervención: un salto de más de este tiempo entre trozos de transcripción empieza otra frase. */
export const HANGUP_GAP_MS = 1500;
/** Espera tras el último trozo antes de decidir (deja terminar la frase: «chao… no, espera»). */
export const HANGUP_SETTLE_MS = 1200;
/** Si Niza está guardando algo, se espera a que termine hasta este tope antes de cortar. */
export const HANGUP_WORK_WAIT_MS = 20000;

/** Tras una despedida, la conversación se corta a más tardar en este tiempo (Luis, 14-dic-2026: «a los 5 segundos, no esperar
 * los 15 de silencio»). Solo un guardado o una función ejecutándose de verdad alargan la espera (HANGUP_WORK_WAIT_MS). */
export const HANGUP_REPLY_WAIT_MS = 5000;
/** Silencio tras la última voz de Niza para dar por terminada su despedida («Chao, Luis») y cortar. */
export const HANGUP_AFTER_VOICE_MS = 700;
/**
 * ¿Seguir esperando antes de cortar? `busy` = algo en curso (respuesta, delegación, voz de Niza); `savingNow` = un guardado
 * o una función de SpeakDent ejecutándose en este momento (solo eso usa el tope largo; un borrador abierto o una bandera
 * de respuesta pegada no).
 */
export function hangUpShouldWait(elapsed: number, busy: boolean, savingNow: boolean): boolean {
  if (savingNow) return elapsed < HANGUP_WORK_WAIT_MS;
  return busy && elapsed < HANGUP_REPLY_WAIT_MS;
}

/** Despedidas de Niza al cerrar: «Chao», «Adiós, Luis, que tengas un buen día», «De nada. ¡Hasta luego!». */
const NIZA_COURTESY = "(?:(?:ya|bueno|listo|perfecto|ok|dale|claro|gracias|muchas gracias|gracias a ti|de nada|con gusto|un gusto|fue un gusto)(?: [a-zñ]+)? )*";
const NIZA_FAREWELL = new RegExp("^" + NIZA_COURTESY + "(?:chao|chau|chaito|adios|hasta luego|hasta pronto|hasta manana|hasta la proxima|nos vemos|nos hablamos|que (?:estes|este) (?:muy )?bien|que te vaya bien|cuidate)(?: [a-zñ]+){0,10}$");
/** ¿Lo que acaba de decir Niza es solo una despedida (no una pregunta ni una respuesta con datos)? */
export function isNizaFarewell(text: string): boolean {
  if (/[?¿0-9]/.test(text)) return false;
  const clean = normalizeHangUp(text);
  return !!clean && clean.length <= 90 && NIZA_FAREWELL.test(clean);
}

/**
 * ¿La despedida confirma algo pendiente («sí, chao», «dale, chao»)? Solo entonces se espera a que Niza ejecute esa
 * confirmación (hasta 5 s). Una despedida sola («Niza, adiós, corta») corta de inmediato: antes se esperaba a que Niza
 * terminara de contestar «Adiós, que tengas buen día» y parecía que no cortaba a la primera (Luis, 14-dic-2026).
 */
export function isConfirmingFarewell(text: string): boolean {
  return /(?:^| )(?:si|dale|ok|oka|okey|okay|confirmo|guardalo|hazlo)(?: |$)/.test(normalizeHangUp(text));
}

/** Junta los trozos (`delta`) de la transcripción de la voz del profesional en frases. */
export class HangUpListener {
  private text = "";
  private lastAt = 0;
  private lastEndMs: number | null = null;
  /** Agrega un trozo y devuelve la frase en curso. */
  push(delta: string, now: number, startMs?: number, endMs?: number): string {
    const gapByClock = this.lastAt > 0 && now - this.lastAt > HANGUP_GAP_MS;
    const gapByAudio = typeof startMs === "number" && this.lastEndMs !== null && startMs - this.lastEndMs > HANGUP_GAP_MS;
    if (gapByClock || gapByAudio) this.text = "";
    this.text += delta;
    this.lastAt = now;
    if (typeof endMs === "number") this.lastEndMs = endMs;
    return this.text;
  }
  /** Frase en curso, siempre que no haya llegado otro trozo hace menos de `HANGUP_SETTLE_MS`. */
  settled(now: number): string | null {
    return this.text && now - this.lastAt >= HANGUP_SETTLE_MS ? this.text : null;
  }
  isPendingFarewell(): boolean { return !!this.text && endsWithHangUp(this.text); }
  reset(): void { this.text = ""; this.lastAt = 0; this.lastEndMs = null; }
}

/** Para los motores (lib/niza-instructions.ts): una despedida no es una tarea. */
export const HANGUP_DELEGATION_INSTRUCTION = "Despedida: si el profesional solo se despide o pide terminar, colgar o cortar la conversación («chao», «terminar», «cuelga», «hasta acá nomás»), no es una tarea: no llames funciones ni abras nada; la app cierra la conversación sola después de terminar lo que esté en curso. Si en la misma frase confirma algo pendiente («sí, chao»), ejecuta primero esa confirmación.";

/** Para el modelo de voz (solo recibe las instrucciones de app/api/live/session/route.ts): despedirse corto, sin preguntar «¿algo más?», porque la app corta sola. */
export const LIVE_HANGUP_INSTRUCTION = "Si el profesional se despide o pide terminar, colgar o cortar la conversación («chao», «terminar», «cuelga», «hasta acá nomás», «nos vemos»), responde solo «Chao» o «Hasta luego» y nada más: la app cierra la conversación sola y suelta el micrófono. No le preguntes si necesita algo más ni le pidas que toque el botón. «Terminar» seguido de otra cosa («terminar la evolución», «termina el tratamiento») es una orden de trabajo, no una despedida.";
