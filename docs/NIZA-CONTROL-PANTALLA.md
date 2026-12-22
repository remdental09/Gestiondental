# Control de pantalla de Niza

Niza opera la sesión abierta de SpeakDent desde voz y chat. El navegador inspecciona la estructura de la interfaz y sus controles. Las herramientas no acceden al escritorio completo ni a otras pestañas.

- `look_at_screen` y `get_screen_state` consultan la vista activa.
- `find_ui_element` localiza títulos, textos y controles dentro de la vista activa, incluso fuera del área visible. Devuelve referencias y contexto.
- La búsqueda por nombre incluye lo que está fuera de la vista, lo plegado (`<details>`) y las zonas pulsables de un dibujo, como las caras de una pieza. Antes de actuar, la app despliega la sección y desplaza la pantalla. Si no hay coincidencia, devuelve los nombres parecidos.
- `scroll_to_element` lleva una referencia o coincidencia única a la vista y comprueba su posición. Si hay varios destinos, devuelve opciones.
- `scroll_screen` desplaza el contenedor activo en ambas direcciones y respeta los diálogos. El movimiento horizontal requiere que el contenedor ya permita desplazamiento horizontal.
- `click`, `type_text`, `choose_option` y `press_key` operan controles autorizados. Los motores específicos conservan la prioridad para escrituras clínicas y presupuestos.
- `click` con `double=true` hace doble clic. Los elementos que lo usan lo anuncian en la vista con `data-live-double`.
- `expect` (en `click` y `look_at_screen`) espera hasta 4 segundos a que un texto aparezca, lo lleva a la vista y comprueba que no esté tapado. `verified=true` significa que se ve; `onScreen=false`, que otra capa lo cubre. La comprobación usa la estructura y la posición en el navegador, no una imagen.
- Un clic sin efecto visible devuelve `verified=false`. Una pestaña bloqueada por el navegador devuelve `popupBlocked` (`lib/live-popup.ts`).
- Lo que se abre encima es el lugar de trabajo: `state.dialog` (ventana), `state.panel` (panel, menú o lista, `lib/live-panel.ts`) y `state.form` con sus cajas y botones, también si solo tiene botones. Los nombres se buscan primero ahí.
- `close_window` cierra lo de más arriba, sea ventana, panel, menú, lista o una sección desplegada; `all=true` cierra todo. Con algo escrito sin guardar pregunta antes.
- `click` sobre una lista (`<select>`) la despliega con `lib/live-select-list.ts`: el navegador solo abre su menú propio con un toque real. El profesional puede tocar una opción o Niza elegir con `choose_option`.
- «Pieza 2.5» se pulsa por su nombre aunque esté en otro cuadrante o dentición (`lib/live-tooth-target.ts`). `state.tooth` es la pieza elegida; se conserva al cambiar de pestaña y alimenta `resolve_clinical_context`. La 3.6 inicial no cuenta como elegida.
- Una referencia que dejó de existir se reencuentra solo si en la misma pantalla y ficha queda un único control igual y no es delicado; si no, la respuesta trae la pantalla actual.
- `complete_task` cumple una orden de varios pasos en una llamada: mira, hace un paso, vuelve a mirar. Registra una prestación en la pieza activa (`prestacion`) o sigue una secuencia (`pasos`). Pregunta solo lo que falta, para si algo no resulta o si dicen «detente», y no guarda sin el «sí».
- `stop_ui_actions` detiene el desplazamiento. Una orden completa como «detente» pausa el control de pantalla hasta la siguiente instrucción. El movimiento manual también interrumpe el desplazamiento. Las operaciones clínicas ya enviadas pueden continuar.

En el computador, el modo con pantalla muestra lo que Niza va haciendo: un puntero propio y un marco sobre lo que pulsa o llena (`lib/live-showcase.ts`), la lista de pasos en su tarjeta (`lib/live-steps.ts`) y, con el recibo de cada escritura, el lugar donde quedó (`resultTarget` en `lib/live-screen-activity.ts`). La vista no se mueve si no se hizo nada, si hay un formulario con cambios sin guardar o si el profesional detuvo a Niza. El modo manos libres conserva sus reglas de visualización expresa. Las confirmaciones y restricciones de los motores clínicos siguen vigentes.

## Pruebas

`npm run check` ejecuta las pruebas del proyecto, incluidos casos de desplazamiento y cancelación con elementos simulados. El flujo de GitHub Actions «Niza - control de pantalla» ejecuta pruebas en Chromium con datos ficticios y tamaños móvil y escritorio. La prueba acústica con voz real y la validación en dispositivos físicos requieren una sesión de SpeakDent.
