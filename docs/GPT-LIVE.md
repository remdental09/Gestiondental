# GPT-Live 1.1 y consumo en SpeakDent

## Qué incorpora

En **Configuración**, el titular y los administradores pueden probar una sesión de voz WebRTC y ver:

- Una estimación mensual de las sesiones iniciadas desde SpeakDent, guardada en D1.
- El gasto reportado por OpenAI para el modelo `gpt-live-1.1`, consultado desde Usage & Costs.
- El uso activo y en espera, con las tarifas publicadas de **US$0,05/min activo** y **US$0,02/min en espera**.

El estimado de SpeakDent se calcula con el evento final de uso que devuelve GPT-Live. La consulta oficial es un total de la organización OpenAI, por lo que puede incluir uso de GPT-Live 1.1 desde otras aplicaciones. Los costos de OpenAI pueden tardar en aparecer.

La prueba actual es solo voz: no consulta ni cambia fichas, agenda o imágenes. No conserva audio ni transcripciones. SpeakDent guarda el identificador técnico de sesión, duración, estado de cierre y estimación para mostrar el consumo.

## Navegación por voz

Fuera de Configuración el asistente aparece como un botón «Asistente de voz» abajo a la derecha, sobre «Ayuda»; la conversación sigue al cambiar de sección. Se le puede pedir «muéstrame la agenda» o «abre el odontograma de Juan Pérez»: identifica la ficha con `find_patient` y la abre con `open_patient_record`, o abre una sección con `open_section`. Estas dos funciones se resuelven en el navegador (`lib/live-navigation.ts`), solo cambian la pantalla y respetan los permisos del menú.

### Buscar pacientes e ir directo al grano

`find_patient` ahora tolera nombres dichos en voz alta (`lib/patient-fuzzy.ts`): un solo apellido, nombres del medio omitidos, tildes y letras que suenan igual (b/v, s/z/c, ll/y). Si no hay coincidencia, devuelve `didYouMean` y cuántos pacientes revisó. La voz va directo a lo pedido (p. ej. «radiografías de Juan Pérez» abre la pestaña Imagenología sin leer toda la ficha) y, si el pedido es ambiguo, hace una contrapregunta corta.

### Pulsar botones

**Niza usa la app como una persona** (10-dic-2026, pedido del usuario: «habilitarla para actuar como ser humano haciendo clic en la aplicación»; `lib/live-computer.ts`, esquemas en `lib/live-computer-tools.ts`). En cualquier pantalla, también las que no tienen función propia: `look_at_screen` le muestra lo que se ve (títulos, textos, filas de tablas y cada elemento con que se puede interactuar, con una referencia `e1`, `e2`… y su estado), `click` hace clic en lo que sea (botones, pestañas, menús de tres puntos, filas, tarjetas, íconos, piezas, días de la agenda; doble clic o solo pasar el puntero), `type_text` escribe en cajas, buscadores, fechas y editores de texto enriquecido (con Enter opcional), `press_key` pulsa Enter, Escape, Tab, flechas, etc., y `choose_option` elige en listas normales, listas de la app (Radix/Base UI) y grupos de opciones. Cada acción devuelve `changed` (qué cambió) y `view` (la pantalla nueva) para que siga sin preguntar. Lee el DOM, no una imagen: ve los textos y estados exactos sin costo de visión. Las referencias son estables (un elemento conserva la suya mientras exista), así un «sí» nunca cae en otro elemento. Reglas que no cambian: presupuestos fuera; eliminar, anular, descartar, cobrar, firmar o cerrar sesión (también por Enter o por la ventana de advertencia de la app) piden el «sí» hablado; contraseñas, elegir archivos del dispositivo y enlaces externos no se hacen por voz.

La voz puede pulsar botones, pestañas y filtros de la pantalla por su texto (`press_button`; `list_buttons` muestra los que hay) sin decirle al profesional que lo haga él. Guardar y enviar se pulsan sin preguntar; solo eliminar, anular, descartar, cobrar, firmar o cerrar sesión piden el «sí» hablado (`lib/live-ui.ts`).

**Sin ventanas emergentes; confirmar por voz** (`lib/live-voice-confirm.ts`). Cuando una acción la inicia Niza nunca aparece un cuadro que haya que tocar: la primera llamada a una acción delicada (pieza o cara del odontograma, contacto, crear/mover/cancelar cita, botones de eliminar/anular/descartar/cobrar/firmar/cerrar sesión) no hace nada y devuelve `needsVoiceConfirmation` con la pregunta («Voy a cancelar la cita de… ¿Lo hago?»); con el «sí» hablado Niza repite la llamada con `confirmationId` (de un solo uso, ligado a la misma acción y a los mismos datos, vence en 2 minutos). Mientras Niza actúa, los `window.confirm`/`alert`/`prompt` y los `AlertDialog` de la app se interceptan: su texto pasa a ser la pregunta hablada (o un `appNotice`) y la ventana no se muestra o se cierra sola. Un toque real en la pantalla devuelve los cuadros de siempre. Límite: lo que exige un gesto del propio dispositivo (diálogo de impresión, permiso de micrófono, iniciar sesión con Google) no se puede hacer por voz.

### Odontograma y campos

Para cambiar el odontograma la voz usa primero las funciones automáticas (`set_tooth_status`, `set_tooth_surface`) y relee la ficha para verificar. Si no cubren lo pedido, opera la pantalla: `press_button` (p. ej. «Seleccionar pieza FDI 1.6»), `select_option` (listas desplegables) y `fill_field` (campos de texto). Ante cualquier duda sobre lo que dijo el profesional, pregunta antes de actuar.

Para un paciente nuevo («nuevo ingreso») la voz usa `fill_new_patient_form` (`lib/live-patient-intake.ts`) en vez de `fill_field`: abre «Nuevo paciente», escribe solo lo dictado y, con `save=true`, crea la ficha con nombre y un apellido como mínimo. El RUT se pasa tal como se dijo (por ejemplo «12.345.678 raya 5» o en palabras); la app lo formatea y comprueba el dígito verificador sin corregirlo. Si un dato no calza (dígito verificador, fecha, teléfono), devuelve `problems` y Niza pregunta ese dato.

### Manual de SpeakDent para Niza

`docs/NIZA-MANUAL.md` (generado desde `lib/niza-manual.ts`) reúne qué hace cada sección, las reglas de la dinámica de la clínica y ejemplos de frases con la acción correcta. Para no alargar cada sesión, Niza recibe solo el mapa corto y la regla de paciente existente o nuevo; cuando duda llama `consult_speakdent_manual` con la frase que oyó, y el navegador le devuelve el tema pertinente, ejemplos parecidos y lo que sirve en la pantalla abierta. Los ejemplos se prueban solos en `tests/niza-manual.test.mjs`.

### Saludo inicial

Al activarse, la voz habla primero: saluda con el primer nombre de la cuenta y el saludo de la hora de Chile, y pregunta en qué puede ayudar, con una frase distinta cada sesión (`lib/live-greeting.ts`). Se llama **Niza** (pedido del usuario) y se presenta así en algunas aperturas. El servidor devuelve la instrucción en `greeting` y el panel la envía con `session.instructions.append` al recibir `session.started`.

### Tono chileno

Niza usa la voz original de GPT-Live (`marin`, `audio.output.voice` en `app/api/live/session/route.ts`) sin instrucciones de acento ni estilo agregadas (se quitaron el 10-dic-2026 por pedido del usuario). Si se quisiera otra voz, se cambia ese valor.
### Agenda

`list_agenda` recorre un rango de hasta 62 días con las citas de SpeakDent y los eventos de Google Calendar (`app/mcp-agenda.ts`). Antes solo se usaba `list_app_appointments` (un día, solo citas nativas), por lo que la voz negaba citas que sí existían. Niza no debe decir que una cita no existe sin buscarla en un rango amplio; mover o cancelar por voz sigue limitado a las citas de la app.

### Apagado por silencio

Silencio (11-dic-2026): la sesión se crea **sin** `idle_timeout_s`. Ese temporizador de OpenAI solo mira transcripciones y pausaba la voz a los 15 s aunque Niza estuviera trabajando (receta, certificado, evolución, búsquedas delegadas); en pausa la voz solo despierta si alguien habla, así que Niza no alcanzaba a decir el resultado y la app cortaba. Ahora el panel lleva el reloj (`silenceVerdict` en `lib/live-idle.ts`, una vez por segundo): mientras haya una función de SpeakDent, una respuesta del modelo o una delegación (`session.delegation.created`) en curso, el silencio no corre; al terminar cuentan 15 s desde el fin del trabajo o desde lo último que se dijo. Tope: 3 min de trabajo sin ninguna conversación (`LIVE_WORK_MAX_SECONDS`) cierra con aviso, para cuidar los créditos. Si nadie habla en los primeros 30 s, también se apaga. Un borrador de evolución pendiente se conserva en pantalla.

Tarea en curso (10-dic-2026): mientras Niza llena una ficha, un formulario caja por caja o un documento clínico guiado (`fill_new_patient_form`, `fill_form`, `fill_clinical_document` hasta emitirlo), la sesión espera hasta 90 s de silencio en vez de 15 (`lib/live-task.ts`, `LIVE_TASK_IDLE_SECONDS`). Si igual se corta, la tarea queda anotada en `sessionStorage` (solo el tipo y la hora, sin datos de pacientes; caduca a los 10 min) y al reactivar Niza recibe una instrucción «RETOMAR»: comprueba con `get_screen_state` que el formulario sigue abierto y llama la herramienta sin datos para leer lo ya escrito y la siguiente pregunta. Guardar, cancelar o cerrar terminan la tarea.

### Inteligencia (razonamiento)

La voz `gpt-live-1.1` no tiene nivel de razonamiento propio. Lo que Niza «piensa» (buscar fichas, revisar la agenda, decidir qué botón pulsar) lo hace el modelo de delegación de Responses, configurado en `lib/live-intelligence.ts`: `gpt-6-luna` con `reasoning.effort: "medium"` (antes `gpt-4.1-mini`, que no razona; se probó «high» y Luis pidió bajarlo a «medium» para que suene fluida). Se ajusta sin tocar código con las variables del Worker `NIZA_REASONING_EFFORT` (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`) y `NIZA_DELEGATION_MODEL`. Más esfuerzo da mejores decisiones pero agrega segundos cuando Niza usa funciones; si se siente lenta, bajar a `medium` o `low`. Si OpenAI rechaza el modelo para el proyecto, la sesión se reintenta una vez con `gpt-4.1-mini` sin razonamiento.

## Claves y permisos

- `OPENAI_API_KEY`: clave de proyecto que permite crear sesiones GPT-Live. Permanece como secreto del Worker.
- `OPENAI_ADMIN_KEY`: clave Admin API de la organización, usada por el servidor para leer `/v1/organization/costs`. Nunca se entrega al navegador.

Ambas se configuran en Cloudflare: **Workers & Pages → gestion-dental-luis-rodriguez → Settings → Variables and Secrets → Production**. La clave Admin API ya quedó configurada como secreto de Production; su permiso efectivo se confirmará cuando el Worker publicado logre consultar costos.

En OpenAI Platform, verifica que el proyecto de `OPENAI_API_KEY` tenga facturación activa y acceso a `gpt-live-1.1`. Para el dato oficial, la Admin API key debe tener permiso de lectura de costos de la organización.

## Uso

1. Abre SpeakDent e inicia sesión como titular o administrador.
2. Ve a **Configuración** y pulsa **Actualizar gasto** para consultar el mes actual.
3. Pulsa **Iniciar prueba de voz**, permite el micrófono y luego **Finalizar prueba**. Espera a que el panel confirme el cierre y actualiza el resumen.
4. Para contrastar el monto oficial en OpenAI Platform, abre **Usage → Costs** y filtra por `gpt-live-1.1`.

La estimación de SpeakDent muestra solo sesiones registradas por SpeakDent para la cuenta conectada. El importe de Usage & Costs es el dato facturado de la organización y no se debe interpretar como costo exclusivo de esta aplicación.

## Endpoints y datos

- `POST /api/live/session`: negocia WebRTC con `gpt-live-1.1`; requiere sesión autenticada.
- `GET /api/live/usage`: devuelve resumen mensual, últimas sesiones y costo oficial si la Admin API key está disponible.
- `POST /api/live/usage`: persiste el último uso acumulado y confirma el cierre.
- La migración `0058_gpt_live_usage.sql` crea `live_session_usage` en D1. Se ejecuta automáticamente antes del despliegue del Worker.

Si no aparece el costo oficial después de publicar, pulsa **Actualizar gasto**. Un error de consulta puede significar que la Admin API key no tiene el permiso de Costs o que OpenAI todavía no ha publicado los datos del periodo. La prueba de voz requiere HTTPS, el secreto de proyecto y acceso del proyecto al modelo.

## Protección económica (fase 1–3)

- Se conserva el apagado local a los 15 s y la protección de trabajo existente. Standby automático sigue deshabilitado.
- Una reserva D1 por cuenta impide abrir sesiones simultáneas. Se vuelve a leer el crédito con la reserva adquirida.
- Heartbeat cada 10 s, vigencia de 45 s, límite duro según crédito; cron de un minuto verifica sesiones vencidas y solicita session.close por el sideband WebSocket documentado para WebRTC. La reserva no se reutiliza hasta confirmar el cierre de una sesión conocida. Si OpenAI no responde, se reintenta hasta recibir el evento final o hasta vencer el expires_at del proveedor (en cuyo caso queda no confirmado). Un HTTP 404/410 no constituye evidencia de cierre.
- El cierre normal sigue esperando el evento final; releaseMedia y pagehide solicitan también el cierre desde servidor. El cierre no garantiza que un trabajo clínico enviado se haya cancelado; no se repite automáticamente.
- Métricas aproximadas: tiempo observado, eventos de voz recientes, trabajo sin voz y silencio. No almacenan audio ni texto ni identificadores de pacientes. El panel Desarrollador muestra agregados, no costos facturados. Cuando el sideband recibe session.closed, se registra su uso final. Si solo se alcanza la caducidad del proveedor, la duración de pared cuenta conservadoramente para el crédito, no como gasto oficial. El cierre normal usa el evento final ya persistido, sin abrir otro socket.
- Limitaciones: el cron no es un temporizador de precisión de segundos; inicio con respuesta perdida antes de obtener ID no se puede colgar por ID; se requiere validar los cierres reales con OpenAI y en iOS. La independencia de trabajos y el standby son fases posteriores.

### Comprobación real aislada
El script `scripts/test-live-webrtc-close.mjs` utiliza Chromium sin datos de pacientes, abre una sesión real y exige `session.closed` tanto desde el sideband como en el navegador. La clave se entrega exclusivamente al proceso Node mediante `OPENAI_LIVE_TEST_API_KEY`. No registra SDP, audio, ID de sesión ni credenciales. El resultado de la prueba no se deduce de las pruebas unitarias; si no hay credencial, se marca como no ejecutada. La prueba real de desconexión del iPhone y el cron desplegado siguen siendo distintos del smoke test.

### Etapas 4–5: primera entrega (dictado clínico)
La única operación que se desacopla automáticamente es `structure_clinical_evolution`, y solo si el revisor existente acepta el relato de la ficha exacta, no hay otro trabajo en cola y la voz está conectada. Se inicia el mismo motor de la ficha una sola vez, se cierra la conversación por su ruta normal, se mantiene el revisor visible y se avisa por pantalla y, si el navegador dispone de voz local española latinoamericana, con una frase genérica. No se guarda ninguna evolución automáticamente; el guardado y las confirmaciones siguen siendo del revisor. Cambios de ficha o montaje invalidan el resultado tardío. La pérdida de la página o su suspensión no es un trabajo durable de servidor; no se promete continuidad en ese caso ni se reintenta automáticamente. Otras herramientas, escrituras, recetas y agenda conservan el flujo anterior hasta validarlas individualmente. No se habilita standby.

### Etapa 6 — laboratorio de standby (no habilitado en producción)
El cierre de 15 s y la independencia del dictado siguen intactos. El standby mantiene el micrófono y la conexión activos, puede pausar inferencia durante una delegación lenta y cuesta USD 0,02/min frente a USD 0,05/min activo. No usarlo como espera indefinida. La inicialización de 15 s es acreditada contra el uso de la sesión: no sumar automáticamente 15 s a cada reconexión. El modelo `compareStandby` compara exclusivamente duración adicional medida y probabilidad de nueva interacción; no se aplica al paciente ni elige configuración en producción.
Prueba manual: workflow existente Niza - cierre WebRTC real aislado, modo standby, un único audio sintético sin datos de pacientes, clave OPENAI_LIVE_TEST_API_KEY exclusivamente. Debe observar reanudación, pausa, segunda reanudación y cierre con consumo final positivo en standby. Timeout por fase y cierre de emergencia reutilizan el smoke validado. Antes de un piloto en SpeakDent se requiere medir latencia, costo por tarea correcta, falsos despertares y preservación de delegaciones; no se activa idle_timeout_s en producción con esta entrega.
Referencias: https://developers.openai.com/api/docs/guides/live-conversations y https://developers.openai.com/api/docs/guides/voice-latency-cost

### Etapa 7 — razonamiento adaptable, laboratorio
El modelo de voz no cambia. Se evalúa el mismo backend GPT-6 Luna con esfuerzo low (lectura/navegación simple y contexto identificado), medium (escrituras, confirmaciones o contexto desconocido), high (ambigüedad o revisión clínica). La política recibe metadatos estructurados; no clasifica fragmentos de voz ni relaja permisos. En producción se mantiene el nivel actual. Los cambios se ensayan con `session.update`, confirmación correlacionada por client_event_id y una respuesta backend real; la aceptación de configuración no prueba por sí sola que el backend sea utilizable (validación asíncrona). Workflow manual de prueba, modo reasoning, clave exclusiva de laboratorio. Registra latencia y tokens por respuesta sintética, no datos clínicos. No comparar esos tres escenarios distintos como benchmark causal: etapa 8 requiere mismo corpus en cada nivel, tasa de éxito, latencia y costo por tarea. Para integrar con delegación automática habrá que garantizar el límite de turno, confirmar actualización y no permitir que una escritura se ejecute bajo un nivel degradado por una tarea previa. Fuente: https://developers.openai.com/api/docs/guides/live-delegation

### Razonamiento según la tarea, en producción (12-dic-2026)
Luis pidió aplicar la etapa 7 en vivo («mejora 3» de la revisión de arquitectura). `lib/live-adaptive-reasoning.ts` decide el nivel de la respuesta que sigue a cada función con datos estructurados (qué función se usó y qué devolvió, `operationPhase`), nunca con fragmentos de voz: **low** tras leer o navegar con un resultado claro, **el nivel base** (`NIZA_REASONING_EFFORT`, medium) para escrituras, confirmaciones o fallos, y **high** ante ambigüedad (varias fichas, `didYouMean`, `askTarget`) o trabajo clínico (evolución, odontograma, receta, farmacología). El panel lo pide con `session.update` cuando no hay respuesta activa y espera `session.updated` (1,5 s) antes de `response.create`; al terminar la tarea delegada vuelve al nivel base.
Seguridad: ninguna escritura se ejecuta con el nivel rebajado. El panel guarda con qué nivel se decidió cada respuesta (prudente: al bajar se asume bajado desde el envío, al subir solo tras la confirmación); si llega una escritura decidida en low, no se ejecuta, devuelve `retryWithHigherReasoning=true` (fase `observed`, fuera del diagnóstico), se sube al nivel base y el modelo la vuelve a decidir. Si OpenAI no confirma un cambio, la adaptación se apaga para esa sesión y se pide volver al base. Permisos, confirmaciones por voz y herramientas no cambian. Se apaga con `NIZA_ADAPTIVE_REASONING=0`; no aplica con el respaldo `gpt-4.1-mini` ni con niveles fuera de low/medium/high. Sin probar con voz real.

### Tres motores y orquestador (12-dic-2026)
Diagrama de Luis («Orquestador SpeakDent» con motores clínico, gestión y directo; «mejora 1»). `lib/niza-engines.ts` reparte las ~78 funciones: **directo** (22, núcleo siempre cargado: buscar pacientes, abrir fichas, secciones y agenda, operar la pantalla, manual), **clínico** (directo + evoluciones, odontograma, periodontograma, imágenes, anamnesis, recetas y certificados, farmacología, catálogos, `fill_form`; 52) y **gestión** (directo + agenda y citas, presupuestos, pagos solo lectura, recordatorios, ingreso y contacto, `fill_form`; 49). La sesión parte con el directo; el orquestador es la función `select_engine`: el panel carga el motor con `session.update` (tools) y solo lo da por cargado tras `session.updated` (2 s). El motor queda cargado para las órdenes siguientes. Una función sin clasificar va en todos los motores (una prueba exige clasificar cada función nueva). Si OpenAI no confirma un cambio, se cargan todas las funciones y no se vuelve a cambiar en esa sesión (comportamiento anterior). Se apaga con `NIZA_ENGINES=0`. Las instrucciones siguen siendo un solo texto; repartirlas por motor es el paso siguiente. Sin probar con voz real.

### Instructivo repartido por motor (12-dic-2026)
El instructivo de la delegación (~31.000 caracteres) ya no se entrega entero en cada orden. `lib/niza-instructions.ts` lo parte en secciones (el texto es el mismo que antes iba en `app/api/live/session/route.ts`): **base** (navegar, buscar pacientes, confirmar por voz, verificación, manual; va en todos los motores), **clínico** (odontograma, recetas y documentos, imágenes, evoluciones, vademécum, especialistas) y **gestión** (agenda, presupuestos, pagos, recordatorios, ingreso y contacto); las reglas de formularios van en clínico y gestión. La sesión parte con el instructivo del motor directo (~7.900 caracteres) y `select_engine` cambia funciones e instructivo en un solo `session.update` (clínico y gestión ~20.000). Sin confirmación de OpenAI se carga «todos» (instructivo completo, como antes). Al agregar una regla nueva, ponerla en la sección de su motor; si es de todos, en base. Sin probar con voz real.

### Verificador común (12-dic-2026)
Niza dice «verificado» solo cuando SpeakDent releyó el dato (`lib/live-write-verify.ts`, `lib/live-reminders.ts`). Se releen: **citas** (crear y mover: `list_app_appointments` del día guardado debe traer esa cita con la fecha y hora pedidas y activa; anular: estado «cancelada» releído en la base), **recordatorios** (crear, cambiar y eliminar: se vuelve a pedir la lista y debe traer, o no traer, el recordatorio con esos datos) y el **cierre del ingreso de un paciente** (`get_patient_record` debe traer esa ficha con ese nombre). Pieza, cara, contacto, periodontograma, evolución y presupuestos ya releían por dentro y traen `verified=true`; `mark_teeth` queda verificado solo si cada pieza lo está. Si la relectura no coincide: `verificationFailed=true` y no se repite la escritura. Si no se puede releer: `verificationUnavailable` («guardado, sin verificar»). Las lecturas largas llegan en fragmentos (`lib/live-read-pagination.ts`) y se arman completas antes de comparar (`readWhole`). Las citas agregan `saved=true` para leerse igual que el resto en `operationPhase`; `cancelled=true` con `saved=true` ya no se confunde con «el profesional desistió». Documentos (receta, certificado) y formularios en pantalla siguen confirmados solo por la respuesta del servidor, sin relectura propia. Sin probar con voz real.

**Documentos (13-dic-2026)**: tras guardar o emitir con `fill_clinical_document`, `lib/live-document-verify.ts` relee el folio (`GET /api/documentos?patientId&id`): debe ser de esa ficha, del tipo pedido, con estado borrador/emitido y con TODO lo confirmado (si el servidor recortó un campo largo, no se verifica); al emitir, estado «emitido» con sello QR (`verifyToken`). El envío por correo no se relee: se sigue confirmando solo con `emailed=true`. Sin red o sin folio queda «guardado, sin verificar».

**Formularios en pantalla (13-dic-2026)**: tras escribir con `fill_form`, `confirmFormWrites` (`lib/live-form.ts`) relee las cajas: cada una debe contener lo escrito (la app puede reformatear, no revertir ni recortar). Todas bien → `verified:true, verifiedBy:"pantalla"`; si alguna no calza → `unconfirmed` y un aviso para volver a dictarla. Guardar el formulario sigue siendo `press_button` (no se relee aquí).

**Botón «guardar» (13-dic-2026)**: al pulsar un botón que guarda un formulario (`lib/live-save-outcome.ts`: Guardar, Crear ficha, Agendar cita, Registrar…), `press_button` espera hasta 3 s y informa lo que ve: ventana cerrada sin avisos → `accepted:true, closed:true, done:false` (la pantalla lo aceptó, pero Niza debe releer con su función de lectura antes de decir «guardado», como exige AGENTS.md); ventana abierta con aviso o campos pendientes → `done:false` y el motivo; sin ventana → pide releer el dato. Es una señal de pantalla, no una relectura del dato.

### Etapa 8 — evaluación comparativa inicial
Corpus sintético fijo de seis casos: agenda, navegación, conflicto de agenda, edición exacta, identidad ambigua y revisión pendiente. Cada caso se ejecuta con low/medium/high en sesión nueva, secuencial, mismo modelo e instrucciones, con orden rotado. Máximo 18 sesiones y 2048 tokens de salida por respuesta, sin audio de pacientes, herramientas reales ni escrituras. Se mide exactitud, fallos críticos, latencia mediana y tokens de entrada/salida, más segundos de voz registrados; no se agrega razonamiento dos veces al total de salida. Se compara política candidata con perfiles fijos usando las mismas observaciones. Una falla de transporte aborta el resto y conserva resultados parciales; ninguna medición autoriza producción. Es una primera medición de decisiones sintéticas, no una validación clínica ni de herramientas reales. Para despliegue falta una evaluación más amplia con múltiples repeticiones, pruebas de extremo a extremo de herramientas, permisos y verificación del límite de turno. Ejecución manual de laboratorio: modo evaluation con credencial de pruebas; resultados agregados y JSON local temporal del runner. No modifica el nivel de razonamiento de las sesiones clínicas.

### Evaluación de herramientas (posterior a etapa 8)
Laboratorio acotado: siete sesiones de texto sintético, comparación Medium contra política candidata en navegación, odontograma y estado de revisión. Usa funciones de navegación y planificación de odontograma reales, comprobante mediante puente real con handler ficticio y tokens de confirmación reales en memoria. No conecta D1 ni Google Calendar, no ejecuta acciones persistentes, no prueba la UI completa. El token de laboratorio se consume sin autorizar una escritura. Se exige llamada correcta, una sola vez y respuesta exacta tras el resultado. La configuración clínica sigue sin cambios. La ejecución manual tools no autoriza activar el razonamiento adaptativo; falta validar el límite de turno y operaciones de servidor con autorización real en entorno aislado.

### Flujo clínico en navegador con Live real
Prueba manual opcional de una sesión de texto sintética con GPT-Live, componente ClinicalDictation real en Chromium y puente real. El runner recibe herramientas, emite una pregunta de confirmación con el helper existente y solo habilita autorización externa después de un segundo turno explícito; la escritura y relectura usan la interfaz real y API interceptada en memoria. No prueba el panel GPT-Live productivo completo, D1 ni Google Calendar. No cambia la configuración clínica. Los ensayos de servidor existentes cubren permisos y persistencia por separado; faltará validación integral en un entorno de staging de servidor antes de un piloto adaptativo.
