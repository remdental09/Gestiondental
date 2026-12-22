import { VOICE_CONFIRM_PROPERTY } from "./live-voice-confirm.ts";

/**
 * Niza usa la app como una persona (pedido de Luis, 10-dic-2026: «habilitarla para actuar como ser humano haciendo
 * clic en la aplicación»): mira lo que hay en pantalla, hace clic en cualquier cosa visible, escribe, pulsa teclas
 * y elige en listas. Funciona en cualquier pantalla, también las que no tienen una herramienta propia.
 * Cada elemento que ve lleva una referencia corta (e1, e2…) que sigue siendo del mismo elemento mientras exista.
 * Los presupuestos se operan con herramientas específicas de Smart Budget, y eliminar/anular/descartar/cobrar/firmar/cerrar sesión solo
 * con el «sí» hablado, nunca una ventana en pantalla.
 */
export const liveComputerNames = new Set(["look_at_screen", "find_ui_element", "scroll_to_element", "stop_ui_actions", "click", "type_text", "press_key", "choose_option"]);

const REF = { type: "string", description: "Referencia del elemento tal como la dio look_at_screen (por ejemplo «e12»)" } as const;
const LABEL = { type: "string", description: "Si no tienes la referencia: el texto del elemento tal como se ve" } as const;
const CONTEXT = { type: "string", description: "Sección o grupo que distingue elementos repetidos" } as const;

const EXPECT = { type: "string", description: "Texto que debe verse si resultó (título de la ventana, dato o aviso). La app espera hasta 4 s, lo lleva a la vista y responde verified=true solo si de verdad se ve" } as const;

export const LIVE_COMPUTER_KEYS = ["Enter", "Escape", "Tab", "Shift+Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Backspace", "Space"] as const;

export const liveComputerFunctions = [
  {
    type: "function" as const, name: "find_ui_element", strict: false,
    description: "Localiza títulos, texto, campos y controles de la vista activa, incluso fuera del área visible. Devuelve referencias, contexto y si están a la vista. Usa context o kind para distinguir coincidencias. Solo inspecciona.",
    parameters: { type: "object", properties: {
      query: { type: "string", description: "Texto o nombre del elemento que buscas" }, context: CONTEXT,
      kind: { type: "string", enum: ["any", "heading", "control", "text"] },
    }, required: ["query"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "scroll_to_element", strict: false,
    description: "Desplaza los contenedores de la vista activa hasta mostrar un título, texto o control. Usa ref de find_ui_element o look_at_screen, o query y context. Si hay varias coincidencias, elige una referencia. Si estaba en una sección plegada, la despliega. Devuelve inView tras comprobar la posición. No cambia datos.",
    parameters: { type: "object", properties: { ref: REF, query: { type: "string" }, context: CONTEXT }, additionalProperties: false },
  },
  {
    type: "function" as const, name: "stop_ui_actions", strict: false,
    description: "Detiene a Niza cuando el profesional diga «detente», «para», «pausa», «alto» o «yo lo hago»: frena el desplazamiento, no ejecuta nada de lo que quedó en cola y no deja correr acciones nuevas (salvo lecturas) hasta su próxima orden. Devuelve el estado real: completed (ya terminó), running (estaba en curso y puede haber llegado al servidor: compruébalo leyendo), pending (esperaba un «sí» o un dato: no está hecho), notRun (no se hizo) y failed. Mirar la pantalla (get_screen_state, look_at_screen) sigue permitido. Lo preparado se conserva. No deshace lo ya enviado.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    type: "function" as const, name: "look_at_screen", strict: false,
    description: "Mira la pantalla de SpeakDent como la ve el profesional: títulos, textos, tablas y cada elemento con que se puede interactuar (botones, pestañas, enlaces, casillas, listas, cajas de texto, filas y tarjetas que se pueden tocar, piezas del odontograma), cada uno con una referencia (e1, e2…) y su estado (seleccionada, marcada, vacía, desactivada…). Por defecto muestra lo visible sin desplazarse y avisa si hay más arriba o abajo; all=true trae la pantalla completa y query filtra (también muestra lo plegado y las zonas pulsables de un dibujo, como las caras de una pieza). expect comprueba que un texto se vea de verdad. Úsala antes de operar una pantalla que no conoces y cada vez que no sepas qué hay; después de click, type_text, press_key o choose_option no hace falta, porque ya traen la pantalla nueva (view). No cambia nada.",
    parameters: { type: "object", properties: { query: { type: "string", description: "Palabras para filtrar lo que buscas" }, all: { type: "boolean", description: "true para incluir lo que está fuera de la vista" }, expect: EXPECT }, additionalProperties: false },
  },
  {
    type: "function" as const, name: "click", strict: false,
    description: "Hace clic como una persona en cualquier elemento visible: botones, pestañas, menús, opciones de menú, filas, tarjetas, íconos, casillas, piezas del odontograma, días u horas de la agenda. Usa la referencia de look_at_screen (o el texto visible). double=true para doble clic (los elementos que lo usan lo dicen en la vista), hover=true solo para pasar el puntero (menús que se abren al pasar). Con expect comprueba el resultado en pantalla (verified). Si nada cambió devuelve verified=false: no digas que resultó. Devuelve lo que cambió y la pantalla nueva (view); en la misma pantalla solo trae las líneas nuevas o distintas y el resto sigue valiendo con sus referencias. Lo delicado (eliminar, anular, descartar, cobrar, firmar, cerrar sesión) devuelve needsVoiceConfirmation: pregunta en voz alta y con su «sí» repite la llamada igual con confirmationId.",
    parameters: { type: "object", properties: { ref: REF, label: LABEL, context: CONTEXT, double: { type: "boolean" }, hover: { type: "boolean" }, expect: EXPECT, ...VOICE_CONFIRM_PROPERTY }, additionalProperties: false },
  },
  {
    type: "function" as const, name: "type_text", strict: false,
    description: "Escribe en una caja de texto, buscador, fecha, hora o editor de texto enriquecido, como si tecleara. Por defecto reemplaza lo que había; mode=append agrega al final; mode=clear la vacía. enter=true pulsa Enter al terminar (buscar o enviar). Fechas y horas dichas («el martes 15», «diez y media») y RUT dictado se adaptan solos. Para formularios de varias cajas dictados es mejor fill_form.",
    parameters: { type: "object", properties: { ref: REF, label: LABEL, context: CONTEXT, text: { type: "string" }, mode: { type: "string", enum: ["replace", "append", "clear"] }, enter: { type: "boolean" }, ...VOICE_CONFIRM_PROPERTY }, additionalProperties: false },
  },
  {
    type: "function" as const, name: "press_key", strict: false,
    description: "Pulsa una tecla en el elemento con foco o en el de la referencia: Enter (aceptar o enviar), Escape (cerrar menú o ventana), Tab / Shift+Tab (siguiente o anterior campo), flechas (moverse en menús, listas, calendario), Home/End, PageUp/PageDown, Backspace, Space. Devuelve la pantalla nueva.",
    parameters: { type: "object", properties: { key: { type: "string", enum: [...LIVE_COMPUTER_KEYS] }, ref: REF, ...VOICE_CONFIRM_PROPERTY }, required: ["key"], additionalProperties: false },
  },
  {
    type: "function" as const, name: "choose_option", strict: false,
    description: "Elige una opción en cualquier lista: desplegables normales, listas con buscador (combobox), selectores de la app y grupos de opciones. Abre la lista, busca la opción por su texto y la elige; si no existe devuelve las opciones que hay.",
    parameters: { type: "object", properties: { ref: REF, label: LABEL, context: CONTEXT, option: { type: "string", description: "Texto de la opción a elegir" } }, required: ["option"], additionalProperties: false },
  },
];

/** Regla corta para las instrucciones de la sesión: cómo operar como persona. */
export const LIVE_COMPUTER_INSTRUCTION = "Puedes usar SpeakDent como una persona, en cualquier pantalla: look_at_screen te muestra lo que se ve con referencias (e1, e2…); click hace clic en lo que sea (botones, pestañas, menús, filas, tarjetas, íconos, piezas, días de la agenda), type_text escribe, press_key pulsa teclas (Enter, Escape, Tab, flechas) y choose_option elige en cualquier lista. Prefiere las funciones específicas cuando existan (fichas, agenda, odontograma, documentos, fill_form); si no cubren lo pedido o fallan, opera la pantalla tú: mira, actúa, revisa view/changed y sigue hasta terminar. Cuando sepas qué debería aparecer, pásalo en expect y afirma que resultó solo con verified=true. Cada acción ya devuelve la pantalla nueva en view: usa esas referencias para el paso siguiente y vuelve a mirar con look_at_screen solo si lo que buscas no aparece ahí. Si algo no aparece, desplázate (scroll_screen) o mira con all=true antes de decir que no se puede. Nunca le pidas al profesional que toque la pantalla.";
