# Niza: jornada clínica completa sin mouse ni teclado

Guion para validar con voz real, en consulta y con una ficha ficticia (AGENTS.md, principio 11). La prueba automática
`tests/niza-administrativo-jornada.test.mjs` solo comprueba que cada paso tiene su herramienta de voz y su motor; no
reconoce voz ni toca el sitio publicado.

Condiciones: teléfono o computador con el micrófono predeterminado, paciente ficticia, sin tocar la pantalla desde el paso 1.
Anotar en cada paso: ¿Niza entendió?, ¿hizo lo pedido?, ¿tuvo que tocarse algo? Cualquier toque cuenta como falla.

| # | Se dice | Debe ocurrir |
|---|---|---|
| 1 | «¿Qué pacientes tengo hoy?» | Lee la agenda del día; no dice que no cargó |
| 2 | «Abre la ficha de [paciente ficticia]» | Abre la ficha correcta |
| 3 | «Muéstrame el odontograma» | Abre la pestaña |
| 4 | Dictar la evolución del día | Redacta, avisa dudas y pregunta si guarda |
| 5 | «Marca la 3.6 con caries oclusal» | Pregunta en voz alta; con el «sí» marca |
| 6 | «Guarda la evolución» | Guarda, relee y la ventana se cierra sola |
| 7 | «Hazle una receta» | Prepara el borrador sin emitirlo |
| 8 | «Llegó la paciente» / «se atendió» | Cambia el estado de la cita |
| 9 | «Agéndale un control en dos semanas» | Agenda y dice la hora |
| 10 | «Registra el abono de [monto] en efectivo» | Pregunta, registra y relee |
| 11 | «¿Cómo va la caja?» | Lee cobrado y efectivo esperado; no abre ni cierra |
| 12 | «¿A quién tengo que llamar?» | Lee cantidades y primeros nombres, sin teléfonos |
| 13 | «Recuérdame revisar los insumos el viernes» | Guarda el recordatorio |
| 14 | «Cierra esa ventana» | Cierra solo si no hay nada escrito sin guardar |

Repetir una vez con una llamada telefónica en medio (el manos libres debe cortarse y volver) y una vez con datos móviles.
