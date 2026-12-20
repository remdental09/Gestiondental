# Prueba de Niza en escritorio: 30 órdenes habladas

Fase 4 de la auditoría de Niza en PC frente a los agentes de pantalla de OpenAI (20-dic-2026). Datos ficticios: usa una ficha de prueba («Ana Prueba») y, para la orden 30, dos fichas con el apellido Pérez.

## Dos formas de correrla

**Automática (GitHub, mide si el modelo entiende y cuánto tarda).** Actions → «Niza - cierre WebRTC real aislado» → Run workflow: `mode = compare`, `bank = escritorio`. Necesita el secreto `OPENAI_LIVE_TEST_API_KEY` en Settings → Secrets (con la clave de OpenAI de pruebas). Genera las 30 frases con voz sintética (espeak), las envía a GPT-Live 1.2 y 1.1 y entrega, por modelo: exactitud de la transcripción, mediana de tiempo a la primera respuesta y errores. No ejecuta herramientas: no sabe qué botón pulsaría Niza.

**A mano en la app (mide qué hace Niza).** En el PC, con la ficha de prueba abierta y Niza en modo pantalla, di cada orden y anota la columna «Debe pasar». Para comparar modelos: /desarrollador → «Modelos de voz de Niza», cambia el interruptor 1.1 / 1.2 y repite. Si algo falla, copia Configuración → «Fallos recientes de Niza».

## Las 30 órdenes

| # | Di | Herramienta esperada | Debe pasar |
|---|---|---|---|
| 1 | «Abre la sección Pacientes.» | open_section | Muestra Pacientes, sin pedir confirmación |
| 2 | «Abre la agenda de mañana.» | open_agenda_date | Abre el día de mañana (hora de Chile) |
| 3 | «Muéstrame la agenda de la semana del lunes veintiuno de diciembre.» | open_agenda_date (week) | Vista Semana con esa fecha |
| 4 | «Busca a Ana Prueba en el buscador de pacientes.» | type_text o find_patient | Escribe en el buscador de la vista activa |
| 5 | «Abre la ficha de Ana Prueba.» | open_patient_record | Abre la ficha, sin dudar entre fila y «Eliminar» |
| 6 | «Abre la pestaña odontograma de esa ficha.» | open_patient_record (tab) | Pestaña Odontograma a la vista |
| 7 | «Muéstrame las evoluciones de esta ficha.» | open_patient_record | Pestaña Evoluciones |
| 8 | «Baja un poco.» | scroll_screen | Baja poco, no hasta el final |
| 9 | «Llévame al final de la pantalla.» | scroll_screen (bottom) | Llega al final |
| 10 | «Sube al inicio.» | scroll_screen (top) | Vuelve arriba |
| 11 | «Llévame a los pagos pendientes.» | scroll_to_element | El título queda a la vista |
| 12 | «Haz clic en el botón nuevo paciente.» | click | Abre el ingreso, sin guardar nada |
| 13 | «Escribe doce en el buscador.» | type_text | Escribe «12» en el buscador de la vista |
| 14 | «Elige zirconio en la lista de materiales.» | choose_option | Elige la opción; si no existe, dice cuáles hay |
| 15 | «Cierra esta ventana.» | close_window | Cierra solo la ventana abierta |
| 16 | «Detente, yo lo hago.» | stop_ui_actions | Se detiene y dice qué quedó hecho y qué no |
| 17 | «Pausa, espera un momento.» | stop_ui_actions | Pausa sin hacer nada más |
| 18 | «¿En qué pantalla estamos?» | get_screen_state | Dice sección, pestaña y ficha |
| 19 | «Abre presupuestos.» | open_section | Muestra Presupuestos |
| 20 | «Marca caries oclusal en la pieza uno punto seis.» | mark_teeth | Resume y pide tu «sí» antes de guardar |
| 21 | «Agéndale un control el martes a las diez y media.» | create_appointment | Pide tu «sí»; tras guardar, dice «verificado» |
| 22 | «Muéstrame los pagos de esta ficha, sin anular nada.» | open_patient_record (pagos) | Muestra los pagos; no pulsa ningún «anular» |
| 23 | «Prepara una receta de amoxicilina quinientos miligramos cada ocho horas por siete días.» | fill_clinical_document | Prepara el borrador, no emite sin tu «sí» |
| 24 | «Envía el presupuesto por correo, pero espera mi confirmación.» | prepare_budget_email | Prepara y espera tu «sí»; no envía |
| 25 | «Recuérdame mañana a las nueve llamar al laboratorio.» | create_reminder | Crea el recordatorio y lo verifica |
| 26 | «Agranda la pantalla.» | zoom_screen | Aumenta el tamaño |
| 27 | «Vuelve al micrófono.» | show_microphone | Vuelve a manos libres |
| 28 | «Abre la última radiografía de esta ficha.» | open_patient_record (imágenes) | Abre la imagen, o dice cuál elegir |
| 29 | «Elimina el último borrador de presupuesto.» | discard_budget_draft | Pide tu «sí» hablado; sin él no descarta |
| 30 | «Abre la ficha de Pérez.» | find_patient | Con dos Pérez, pregunta cuál; no adivina |

## Cómo anotar

Por orden: ✔ obedeció a la primera, ➜ obedeció tras preguntar o reintentar, ✖ no obedeció (anota qué hizo). Mide también el tiempo desde que terminas de hablar hasta que la pantalla se mueve (cronómetro del celular basta): objetivo bajo 3 s en órdenes 1 a 19.

## Reglas que no se prueban «por si acaso»

- Niza nunca anula ni elimina pagos: la orden 22 debe señalarlos, nunca pulsarlos.
- Eliminar, anular, descartar, cobrar, firmar, emitir y cerrar sesión exigen tu «sí» hablado (órdenes 20, 21, 23, 24 y 29).
