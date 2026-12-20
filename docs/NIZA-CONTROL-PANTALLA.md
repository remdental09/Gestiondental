# Control de pantalla de Niza

Niza opera la sesión abierta de SpeakDent desde voz y chat. El navegador inspecciona la estructura de la interfaz y sus controles. Las herramientas no acceden al escritorio completo ni a otras pestañas.

- `look_at_screen` y `get_screen_state` consultan la vista activa.
- `find_ui_element` localiza títulos, textos y controles dentro de la vista activa, incluso fuera del área visible. Devuelve referencias y contexto.
- `scroll_to_element` lleva una referencia o coincidencia única a la vista y comprueba su posición. Si hay varios destinos, devuelve opciones.
- `scroll_screen` desplaza el contenedor activo en ambas direcciones y respeta los diálogos. El movimiento horizontal requiere que el contenedor ya permita desplazamiento horizontal.
- `click`, `type_text`, `choose_option` y `press_key` operan controles autorizados. Los motores específicos conservan la prioridad para escrituras clínicas y presupuestos.
- `stop_ui_actions` detiene el desplazamiento. Una orden completa como «detente» pausa el control de pantalla hasta la siguiente instrucción. El movimiento manual también interrumpe el desplazamiento. Las operaciones clínicas ya enviadas pueden continuar.

El modo con pantalla conserva la vista durante acciones internas de escritura cuando no se solicita mostrarla. El modo manos libres conserva sus reglas de visualización expresa. Las confirmaciones y restricciones de los motores clínicos siguen vigentes.

## Pruebas

`npm run check` ejecuta las pruebas del proyecto, incluidos casos de desplazamiento y cancelación con elementos simulados. El flujo de GitHub Actions «Niza - control de pantalla» ejecuta pruebas en Chromium con datos ficticios y tamaños móvil y escritorio. La prueba acústica con voz real y la validación en dispositivos físicos requieren una sesión de SpeakDent.
