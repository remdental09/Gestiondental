// «Muéstrame lo que estás viendo / la pantalla» sin depender de que el modelo encadene varias funciones (Luis, 16-dic-2026:
// «optimiza el tema de muéstrame la pantalla… se lo tuve que repetir dos veces»). Igual que «vuelve al micrófono»
// (lib/live-return-phrase.ts), la app escucha la transcripción y, si la frase COMPLETA pide ver la pantalla tal como está,
// retira la pantalla del micrófono y deja a la vista lo abierto. Pedidos que nombran otra cosa («muéstrame la radiografía»,
// «muéstrame eso») los sigue resolviendo Niza: primero abre lo pedido y luego muestra.
import { normalizeHangUp } from "./live-hangup.ts";

const NAME = "(?:niza|nisa|nissa|nizza)";
const VERB = "(?:muestrame|muestra|ensename|quiero ver|dejame ver|dame a ver|ponme|pon|ver)";
const WHAT = [
  "(?:(?:lo )?que (?:estas viendo|estas mirando|ves|tienes|tienes ahi|tienes en pantalla|tienes en la pantalla|hay en pantalla|hay en la pantalla))",
  "(?:la |tu )?pantalla(?: (?:del |de )?(?:software|speakdent|spikedent|la aplicacion|la app|el computador|el telefono|el celular))?",
  "(?:el |la )?(?:software|speakdent|aplicacion|app)",
  "(?:en |a )(?:la )?pantalla(?: grande)?",
  "(?:lo que |eso que )(?:abriste|hiciste|encontraste|dejaste abierto)",
];
const FILLER = [NAME, "ya", "ok", "oka", "okey", "okay", "bueno", "listo", "lista", "perfecto", "dale", "vale", "oye", "por favor", "porfa", "ahora", "nomas", "no mas", "entonces", "y", "a ver", "centrado", "centrada", "bien", "en la pantalla", "en pantalla"];
const SEQUENCE = new RegExp("^(?:(?:" + FILLER.join("|") + ") )*" + VERB + " (?:" + WHAT.join("|") + ")(?: (?:" + FILLER.join("|") + "))*$");

/** ¿La frase completa del profesional pide ver la pantalla de SpeakDent tal como está (sin nombrar otra cosa)? */
export function isShowScreenPhrase(text: string): boolean {
  const clean = normalizeHangUp(text);
  if (!clean || clean.length > 90) return false;
  return SEQUENCE.test(clean);
}

/** La orden también puede venir al final de una intervención («Ya terminé. Muéstrame la pantalla»). */
export function endsWithShowScreen(text: string): boolean {
  if (isShowScreenPhrase(text)) return true;
  const sentences = text.split(/[.!?¡¿;]+/).map(part => part.trim()).filter(Boolean);
  for (let i = sentences.length - 1; i > 0; i--) {
    if (isShowScreenPhrase(sentences.slice(i).join(" "))) return true;
  }
  return false;
}


// Una observación sobre la visibilidad no inicia una vista ni autoriza cambios.
// Solo el coordinador puede asociarla a la presentación reciente del mismo editor.
const notVisible = "(?:(?:todavia |aun )?no (?:lo veo|veo (?:el )?(?:borrador|presupuesto)|(?:me )?(?:aparece|sale|se ve)(?: el (?:borrador|presupuesto))?)|sigo sin ver(?:lo| el (?:borrador|presupuesto)))(?: todavia| aun)?(?: en (?:la )?pantalla)?";
const missing = new RegExp("^(?:(?:niza|oye|pero|ya|pues) )*" + notVisible + "$");
const explainBefore = new RegExp("^" + notVisible + " ");
const explainAfter = new RegExp(" (?:que |porque )?" + notVisible + "$");
export const missingDraftView = (text:string) => missing.test(normalizeHangUp(text));

/** Frases completas de solo lectura. Los pronombres requieren contexto de presupuesto. */
export function directDraftView(text: string, hasContext = true): boolean {
  // El dictado puede repetir la misma petición o explicar que el editor sigue oculto.
  // Solo quitar ese motivo aislado. Una retirada o cambio de objeto deja de coincidir.
  const s = normalizeHangUp(text)
    .replace(/^(?:(?:niza|nisa|nissa|nizza|oye|ahora|por favor|porfa|ya|ok|solo|solamente) )+/, "")
    .replace(explainBefore, "").replace(explainAfter, "")
    .replace(/^vuelve a (mostrarme|mostrar|mostrarmelo|mostrarlo|abrirlo|abrir)\b/, (_,verb:string) =>
      verb.replace(/^mostrar/,"muestra").replace(/^abrir/,"abre"))
    .replace(/ (?:sin guardar(?:lo)?|antes de guardar(?:lo)?)$/, "")
    .replace(/^(muestramelo|muestralo|ensenamelo|abrelo)(?: \1)+$/, "$1")
    .replace(/ (?:por favor|porfa|ahora)$/, "")
    .replace(/ (?:de nuevo|otra vez|nuevamente)$/, "").replace(/ en (?:la )?pantalla$/, "");
  if (hasContext && /^(?:muestramelo|muestralo|ensenamelo|abrelo|quiero verlo|(?:me )?(?:puedes|podrias) (?:abrirlo|mostrarmelo|ensenarmelo))$/.test(s)) return true;
  return /^(?:muestrame|muestra|me muestras|ensename|me ensenas|quiero ver|abre|abreme|me abres|(?:me )?(?:puedes|podrias) (?:mostrarme|mostrar|abrir|ensenar)) (?:el |la |mi |este |esta )?(?:borrador(?: del? presupuesto)?|presupuesto|cotizacion)$/.test(s)
    && (hasContext || /\b(presupuesto|cotizacion)\b/.test(s));
}

// Peticiones visuales inequívocas en cualquier punto de lo oído: GPT-Live casi nunca cierra la frase, así que «perfecto muéstramela»
// o «¿me muestras la evolución?» llegan sin puntuación y con palabras delante (Android, 26-dic-2026, después de guardar).
const SEEN = "(?:(?:la|el|las|los|su|esa|ese|esta|este|mi) (?!proxim|siguiente)|como (?:quedo|quedaron|esta)|lo que)";
const VISUAL_ASK = new RegExp("\\b(?:(?:muestra|ensena)me(?:l[ao]s?)?|muestral[ao]s?|"
  + "me (?:l[ao]s? )?(?:muestras|muestres|ensenas|ensenes|puedes (?:mostrar|ensenar)|podrias (?:mostrar|ensenar))|"
  + "(?:puedes|podrias) (?:mostrar|ensenar)me(?:l[ao]s?)?|"
  + "l[ao]s? (?:quiero|quisiera|necesito|puedo|podria|podemos) ver|"
  + "(?:quiero|quisiera|necesito|puedo|podria|podemos|me gustaria|dejame) ver(?:l[ao]s?\\b| " + SEEN + ")|"
  + "a ver (?:como quedo|(?:la|el) (?:ficha|evolucion|receta|certificado|odontograma|periodontograma|presupuesto|agenda|pantalla)))");
// Lo que va delante cambia el sentido: lo que dijo otra persona, lo que se dicta («registra que necesito ver…») o una condición.
const NOT_NOW = /\b(?:dijo|dice|decia|pidio|pide|pedia|pregunto|pregunta|comento|registra|anota|escribe|agrega|indica|evoluciona|consigna)\b|(?:^| )(?<!\b(?:quiero|quisiera|necesito|gustaria) )que$/;
const DENIED_ASK = /\bno (?:(?:quiero|necesito|hace falta|es necesario|tienes|hay) )?(?:que )?(?:me )?(l[ao]s? )?(?:muestr|ensen|mostrar|ver(l[ao]s?)?\b)/;
function visualAsk(clean: string): boolean {
  const found = VISUAL_ASK.exec(clean);
  return !!found && !NOT_NOW.test(clean.slice(0, found.index).trim());
}

/** Phone: only a direct request to display something authorizes revealing the UI.
 * A read, write, print or send request alone does not authorize display. */
export function explicitMobileDisplay(text: string): boolean {
  // «Cuando puedas» es cortesía, no una condición.
  const clean = normalizeHangUp(text).replace(/ cuando (?:puedas|quieras)\b/g, "");
  if (directDraftView(text)) return true;
  if (!clean || /\b(?:cuando|si te digo|sin abrir|no abras|no quiero|no puedes|no podrias|no me puedes|no me podrias|no me lo|no lo|no la|despues|todavia)\b/.test(clean) || /\b(?:no\s+(?:me\s+)?(?:muestres|muestra|ensena|ensenes|abras|abres|mostrar|abrir|quiero\s+ver)|sin\s+(?:mostrar|abrir|ver|que\s+(?:me\s+)?muestres))\b/.test(clean)) return false;
  // Abrir la ficha para leerla no pide retirar el micrófono. «En pantalla» sí es una petición visual.
  if (/^(?:(?:niza|nisa|oye|ahora|por favor|puedes|podrias) )*(?:abre(?:me)?|abrir) (?:la |esta |su )?ficha\b.*\ben (?:la )?pantalla\b/.test(clean)) return true;
  const request = "(?:baja hasta|sube hasta|vuelve al formulario|regresa al formulario|abrelo|abrela|abrirlo|abrirla|muestralo|muestrala|previsualiza|abre(?:me)? (?:(?:la|el|los|las) )?(?:pagos|configuracion|administracion|plantillas|imagenes|agenda|presupuestos|caja|controles|inventario|documentacion|aranceles|inicio|dashboard|resumen|pacientes|implantologia|endodoncia|ortodoncia|historial|anamnesis|cadcam|productos|imaginologia|imagenologia|examenes)|muestrame(?:lo|la|los|las)?|muestra(?:me)?|ensename(?:lo|la|los|las)?|ensena(?:me)?|dejame ver(?:la)?|quiero ver(?:la)?|puedes mostrarme|podrias mostrarme|me puedes mostrar|me podrias mostrar|abre(?:me)? (?:la|el|los|las|esta|este) (?:agenda|receta|certificado|pantalla|radiografia|tomografia|imagen|evolucion|documento|presupuesto|odontograma|periodontograma|seccion|aplicacion)|visualiza(?:me)?|ponme en pantalla|pon en pantalla|lleva(?:me)? a|pasa a (?:la|el) (?:agenda|ficha|pantalla))";
  const filler = "(?:(?:niza|nisa|nissa|nizza|oye|ya|ok|ahora|por favor|porfa|entonces|bueno|dale|y) )*(?:(?:puedes|podrias|me puedes|me podrias) )?";
  const clauses = text.split(/[.!?¡¿;,\n]+|\s+y\s+/i);
  const direct = new RegExp("^" + filler + request + "(?: |$)");
  // Cada parte decide por sí sola: «no hace falta ver la ficha, muéstrame la agenda» muestra la agenda;
  // un «no me la muestres» posterior retira lo pedido.
  let asked = false;
  for (const clause of clauses.map(normalizeHangUp)) {
    const denied = DENIED_ASK.exec(clause);
    if (denied) { if (denied[1] || denied[2]) asked = false; }
    else if (direct.test(clause) || visualAsk(clause)) asked = true;
  }
  return asked;
}

/** Solo la revisión actual; no mostrarla cuando se pide otra ficha u objeto. */
export function showCurrentClinicalReview(text: string): boolean {
  if (!explicitMobileDisplay(text)) return false;
  if (endsWithShowScreen(text)) return true;
  const clean = normalizeHangUp(text).replace(/^(?:(?:niza|nisa|oye|ahora|por favor|porfa) )+/, "").replace(/ (?:en pantalla|por favor|porfa)$/, "");
  return /^(?:muestrame|muestra|ensename|quiero ver|abre|abreme|puedes mostrarme|podrias mostrarme) (?:la |esta |mi )?(?:evolucion|propuesta|revision|dictado)$/.test(clean);
}

export const MOBILE_DISPLAY_INSTRUCTION = "En Android e iPhone, tanto voz como chat, permanece en la conversación: ejecuta consultas, agenda, recetas, certificados y otras tareas sin mostrar pantallas por iniciativa propia. Solo una petición expresa de ver, mostrar o abrir una vista autoriza mostrarla. «Abre la ficha» o «accede a la ficha» pide acceso interno. Identifica al paciente y consulta los datos solicitados con su patientId. Con acceso interno verificado responde por voz sin anunciar un fallo ni pedir permiso para mostrar. Solo «muéstrame la ficha», «quiero verla» o equivalente visual cambia la vista. Usa las herramientas directas de agenda/documentos y responde con el resultado. Si el usuario pide mostrar algo, abre exactamente lo solicitado y llama show_app. Nunca llames show_app solo porque terminaste una operación.";
