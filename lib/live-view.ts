import { MOBILE_DISPLAY_INSTRUCTION } from "./live-show-phrase.ts";

// Mostrar un resultado y volver al micrófono por voz (app instalada en el teléfono, ver lib/install-app.ts).
// La pantalla del micrófono tapa la app para consultar sin mirar (p. ej. manejando). Cuando el profesional pide
// «muéstrame», esa pantalla se retira y deja ver lo que Niza abrió; «vuelve al micrófono» la devuelve.
// No lee ni cambia datos: solo qué se ve. Los datos que se muestran siguen sujetos a los permisos de siempre.

/** Mientras Niza muestra algo, espera este tiempo en silencio antes de apagarse (sin mostrar: LIVE_IDLE_SECONDS). */
export const LIVE_SHOW_IDLE_SECONDS = 15;
/** Aviso en pantalla mientras se muestra un resultado: así el profesional sabe qué decir para volver. */
export const VIEW_RETURN_HINT = "Di «vuelve al micrófono» para regresar a la pantalla grande. Si no dices nada, vuelve sola en 15 segundos.";
export const VIEW_IDLE_NOTICE = "Niza se desactivó tras " + LIVE_SHOW_IDLE_SECONDS + " segundos de silencio. Vuelve a tocar el micrófono para otra consulta.";

export const liveViewNames = new Set(["show_app", "show_microphone"]);

export const LIVE_VIEW_INSTRUCTION = "Mostrar y volver al micrófono: si el profesional va en movimiento la pantalla del micrófono tapa la app. Cuando pida «muéstrame» el resultado (la receta, el certificado, la evolución, la ficha, la agenda), primero abre esa pantalla (open_patient_record, open_section, etc.; su resultado ya trae state y point.inView, no llames get_screen_state aparte) y enseguida show_app: si point.inView es true llámala de inmediato; si es false, o si lo pedido no cabe entero, usa scroll_screen hasta dejarlo a la vista y luego show_app. Si solo pide ver la pantalla o «lo que estás viendo», llama show_app de una vez, sin abrir nada (la app la lleva a la vista de lo que ya está abierto); dile en una frase qué está viendo y recuérdale que puede decir «vuelve al micrófono» (si no dice nada, vuelve sola en 15 segundos). Cuando diga «vuelve al micrófono», «vuelve a manos libres», «pasa a manos libres», «pantalla del micrófono», «listo» o «gracias, eso es todo» después de mostrarle algo, llama show_microphone (también si estaba en modo con pantalla: pasa a manos libres). En manos libres respondes por voz y NO abres ni muestras nada en pantalla mientras no lo pida. Cuando diga «muéstrame eso», «muéstrame lo que hablamos» o equivalente, muestra justo lo que se estaba conversando (la ficha, pestaña, pieza, evolución o fecha de la que hablaban) y solo eso, en el punto exacto, y recién entonces show_app. No llames show_app por tu cuenta si no lo pidió. Al volver a manos libres show_microphone cierra solo las ventanas emergentes; si devuelve leftOpen, dile en voz alta lo que quedó (una confirmación pendiente o una ventana con datos sin guardar) y pregunta qué prefiere: nunca aceptes, canceles ni cierres eso sin su respuesta. " + MOBILE_DISPLAY_INSTRUCTION;

/** Modo con pantalla (PC o navegador del teléfono): el profesional ya mira la pantalla, sin pantalla del micrófono. */
export const LIVE_SCREEN_MODE_INSTRUCTION = "Modo con pantalla: el profesional está mirando la pantalla del computador o navegador. Muestra la sección, ficha o pestaña relacionada con las consultas y órdenes de navegación. La app muestra sola en el computador cada paso y el lugar donde quedó lo que completas o guardas: no llames otra función solo para mostrarlo. Al identificar un paciente, usa open_patient_record para abrir la pestaña pertinente. Para fechas y citas usa open_agenda_date; para secciones usa open_section. Comprueba state y point.inView y usa scroll_screen si hace falta. Explica brevemente el objetivo y el resultado observado. Conserva los formularios con cambios pendientes. No uses show_app. Si pide volver al micrófono o a manos libres, llama show_microphone.";

/** Cambia en un instructivo ya armado la regla de mostrar de un modo a la del otro (cuando la sesión cambia de modo a mitad de camino). */
export function instructionsForMode(text: string, mode: "manos" | "pantalla"): string {
  const [from, to] = mode === "manos" ? [LIVE_SCREEN_MODE_INSTRUCTION, LIVE_VIEW_INSTRUCTION] : [LIVE_VIEW_INSTRUCTION, LIVE_SCREEN_MODE_INSTRUCTION];
  return text.includes(from) ? text.replace(from, () => to) : text;
}

export const liveViewFunctions = [{
  type: "function" as const, name: "show_app", strict: false,
  description: "Retira la pantalla grande del micrófono para que el profesional vea la app tal como quedó (la ficha, la evolución, el documento o la agenda que abriste). La conversación sigue y espera hasta 15 segundos de silencio antes de apagarse. Úsala solo cuando pida «muéstrame» o equivalente, después de abrir la pantalla correcta.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}, {
  type: "function" as const, name: "show_microphone", strict: false,
  description: "Vuelve a la pantalla grande del micrófono (sin cambiar lo que quedó abierto en la app). Úsala cuando el profesional diga «vuelve al micrófono», «vuelve a manos libres», «listo», «vuelve al dictado» después de mirar una evolución ya guardada, o dé por terminado lo que miraba. Si estaba en modo con pantalla, pasa a manos libres. Cierra la ventana o ficha de pieza que tape el micrófono.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}];

/** `changed` = hay que retirar o devolver la pantalla del micrófono; `shown` = lo pedido ya se ve (aunque no cambie nada). */
export type ViewResult = { shown: boolean; changed?: boolean; message: string };

/**
 * Resultado de una orden de pantalla: `microphoneScreen` dice si hoy hay una pantalla del micrófono que retirar o devolver;
 * `showingWithStrip` = ya se está mostrando la app con la franja delgada abajo (se retiró antes la pantalla del micrófono).
 */
export function liveViewResult(name: string, microphoneScreen: boolean, pendingDraft = false, showingWithStrip = false): ViewResult {
  // Con un borrador de evolución abierto la pantalla del micrófono no puede mostrarse: primero hay que guardarlo o descartarlo.
  if (name === "show_microphone" && pendingDraft) {
    return { shown: false, message: "Hay un borrador de evolución abierto: no se puede volver a la pantalla del micrófono hasta guardarlo o descartarlo. Pregunta al profesional qué prefiere." };
  }
  // «Muéstrame» con la app ya a la vista (pantalla grande del computador, o ya mostrando con la franja) no es un fallo:
  // lo pedido ya se ve. Antes respondía shown=false y Niza repetía show_app una y otra vez (registro del 10-dic-2026).
  if (!microphoneScreen && name === "show_app") {
    return showingWithStrip
      ? { shown: true, changed: false, message: "Ya se está mostrando la aplicación (franja abajo). No vuelvas a llamar show_app: si quiere ver otra cosa, ábrela (open_patient_record, open_section…); recuérdale que puede decir «vuelve al micrófono»." }
      : { shown: true, changed: false, message: "La aplicación ya está a la vista (esta pantalla no tiene pantalla del micrófono). No vuelvas a llamar show_app: abre lo que pidió ver (open_patient_record, open_section…) y dile en una frase qué está viendo." };
  }
  if (!microphoneScreen) return { shown: false, message: "Esta pantalla no usa la pantalla del micrófono; el micrófono sigue disponible abajo a la derecha." };
  return name === "show_app"
    ? { shown: true, changed: true, message: "Se retiró la pantalla del micrófono: ya se ve la aplicación. Recuérdale al profesional, en una frase, que puede decir «vuelve al micrófono»." }
    : { shown: true, changed: true, message: "Se volvió a la pantalla del micrófono." };
}
