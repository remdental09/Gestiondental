# Gestión Dental · Dr. Luis Rodríguez

Este repositorio contiene el código del sitio clínico privado. Usar `.openai/hosting.json` para identificar el proyecto; no copiar ni inventar IDs de proyecto.

## Datos y límites
- Las fichas y evoluciones viven en D1 mediante `app/api/clinical/route.ts`; las imágenes, en R2. El código y Git no son un respaldo de pacientes.
- No poner datos identificables o clínicos de pacientes en el repositorio, fixtures, capturas, descripciones de commits ni documentación de proyecto.
- No convertir una declaración del paciente en un diagnóstico confirmado. Mantener vacíos los datos no informados y distinguir “sin registrar” de “niega”.
- El respaldo en Drive solo se declara completo cuando se comprueba el archivo de destino. Un registro en D1 no prueba que Drive tenga una copia.
- La interfaz usa la zona horaria America/Santiago. Mostrar la nomenclatura FDI con punto (1.2, 1.3, 2.1), aunque el código interno compacto sea 12, 13, 21. Distinguir FDI, numeración nacional chilena y Universal estadounidense antes de convertir: FDI 3.6 = Chile 30 = EE. UU. 19; FDI 4.6 = Chile 19 = EE. UU. 30. Una referencia aislada ambigua requiere aclaración clínica; «pieza 12» sin etiqueta sigue la nomenclatura de Configuración en Niza, en los botones «Dictar» y en «Nueva evolución», y es numeración nacional chilena en el conector MCP.
- El odontograma debe conservar dentición permanente y temporal, codificar las superficies con FDI, permitir su equivalencia chilena, y separar el registro de caries por superficie del estado general del diente. La caries se registra por profundidad (esmalte, dentina superficial, dentina profunda, compromiso pulpar), no por ICDAS; los registros anteriores con ICDAS y actividad se conservan y se muestran como registro anterior. Mantener profundidad, actividad y experiencia COP-D/ceo-d como conceptos separados; todo conteo derivado es revisable. Los códigos CIE-11 solo se agregan si están verificados en la fuente oficial de la OMS (`lib/icd11.ts`); nunca inventar códigos.
- El periodontograma diferencia el tamizaje MINSAL EPB de la evaluación periodontal completa. Registrar EPB por sextante, Löe-Silness por cuatro sitios, sondaje completo por seis sitios, nivel de inserción, sangrado, supuración, movilidad y furcación. No convertir puntajes o umbrales de revisión en diagnóstico automático; estadio/grado AAP-EFP es ingreso profesional.

- Título profesional: en los textos visibles se escribe «cirujano dentista» / «cirujana dentista» (el título legal en Chile), no «odontólogo/a». El adjetivo «odontológico/a» se mantiene y el reconocimiento del dictado sigue entendiendo «odontólogo».

## Trabajo en este sitio
- Consultar `docs/PROJECT_STATE.md` para decisiones y pendientes no clínicos. Actualizarlo cuando cambie una decisión duradera o quede un bloqueo relevante.
- Usar las skills de `.agents/skills/` para admisión, evolución, publicación y conciliación de respaldo. Para despliegues, combinar `publicar-ficha` con la skill oficial de Sites.
- Preservar la política de acceso privada y las vinculaciones D1/R2 del manifiesto. No enviar credenciales a archivos, argumentos de shell, logs ni respuestas.
- Ante cambios de esquema, generar una nueva migración Drizzle; no reescribir migraciones ya aplicadas. Comprobar tipos, compilar y probar el flujo afectado en el sitio publicado.
- Para asociar una operación a una ficha antigua con nombre incompleto, comparar los componentes del nombre dictado en orden y priorizar la coincidencia más completa; mostrar el nombre guardado y resolver empates con RUT/fecha de nacimiento. Si una sola ficha lleva ese nombre, basta el nombre (Luis, 25-dic-2026: Niza trababa la evolución pidiendo RUT). No inferir nombres ni datos clínicos.
- Antes de afirmar que una operación clínica se guardó, leer de nuevo la ficha y verificar los campos estructurados, la evolución y el odontograma que correspondan.

## Principios de diseño: comodidad del profesional
El usuario es un dentista que quiere dedicarse a la clínica, no a la administración. Toda función nueva se juzga con estas reglas:
0. **Regla principal de Niza.** Toda operación manual de SpeakDent debe tener una vía equivalente por voz y chat con el mismo rol, alcance, confirmaciones, trazabilidad y comprobación. Si falta, registrarla como brecha de cobertura y añadir una prueba. Una consulta de capacidades no autoriza acciones. Conservar los controles del proveedor externo y la decisión clínica del profesional.
1. **Escribir lo mínimo.** Si se puede dictar, elegir de una lista o autocompletar desde datos ya guardados (arancel, ficha, agenda), no se pide teclear.
2. **Todo a 2 toques de Inicio.** El acceso a una ficha, al dictado o a una cita debe ser rápido e intuitivo; evitar menús profundos y pantallas de configuración.
3. **La app propone, el profesional confirma.** Una evolución, un examen periodontal o un documento preparado por la IA se guarda con una sola confirmación. Marcar piezas, corregir un registro o bloquear un horario se hace con la orden, se relee y se dice qué quedó (Luis, 27-dic-2026; `lib/niza-direct-order.ts`). Las advertencias no son vetos arbitrarios: ofrecer guardado de la evolución sin cambios estructurados o del borrador documental editable, con constancia y confirmación cuando corresponda. Mantener identidad, permisos, revisión de emisión, trazabilidad y controles de integridad. Un fallo del motor de IA no debe impedir registrar el relato literal confirmado.
4. **Lo administrativo corre solo.** Respaldos, sincronización de agenda, recordatorios y cobros pendientes no dependen de que el usuario se acuerde; si algo falla, la app avisa sola.
5. **Rápido y sin sorpresas.** Respuestas en segundos, estados de carga claros, nunca una pantalla pegada. Los efectos visuales son sutiles y respetan «reducir movimiento».
6. **Arreglar la causa, no el síntoma.** Ante un error clínico, corregir el modelo (reglas de coherencia, historial por fecha) y agregar un caso de prueba; no parchar caso por caso.
7. **Software universal.** SpeakDent es para cualquier cirujano dentista: prestaciones, aranceles, valores, repartos y flujos de trabajo los elige cada uno. Nada del modo de trabajar o de cobrar de un profesional queda fijo en el código.
8. **Sin desplazamiento lateral.** En módulos y formularios, el contenido debe adaptarse al ancho: envolver controles, usar tarjetas o cuadrantes, o escalar el diagrama. No agregar `overflow-x-auto` ni `overflow-x-scroll`; el gate lo detecta. Si una vista clínica realmente requiere desplazamiento horizontal, justificarlo con `horizontal-scroll-exception:` inmediatamente antes del contenedor y mantener toda la información accesible.
9. **Qué no construir.** Lo que funciona pero molesta se quita, no se afina. Nada salta solo en pantalla ni suena sin que el profesional lo haya pedido para ese momento (p. ej. los recordatorios ya no avisan al abrir la app ni a Niza; solo a su hora). Antes de agregar un aviso, paso o ajuste, preguntar si el profesional lo echaría de menos.
10. **Manos ocupadas.** Con guantes puestos o manejando, Niza resuelve todo por voz: sin ventanas, sin cuadros de confirmación en pantalla (el «sí» hablado confirma) y sin recorrer listas largas; pregunta abierto («¿qué piezas y qué marco?») y las marca juntas con esa orden.
11. **Funciona no es lo mismo que funciona bien.** «Guardado» y «verificado» se dicen solo tras releer lo guardado. Lo hecho por voz se prueba con voz real en consulta, con los colegas dentistas, antes de darlo por bueno; una prueba automática no lo reemplaza.
12. **Una sola visión.** Un asistente (Niza), una forma de pedir las cosas y las mismas reglas en toda la app. Una regla nueva de Niza va en la sección de su motor (`lib/niza-instructions.ts`) y no se repite en otro lado. Todo arreglo de comportamiento, clic/espera, confirmación, permiso o motor de Niza además se registra como ficha en `lib/niza-rules.ts` (con origen y prueba); una regla no se borra, se marca `retirada` con motivo (`tests/niza-reglas-registradas.test.mjs` lo exige).
13. **Confiar en la orden de Niza.** GPT-Live escucha y entiende; SpeakDent comprueba el destino y el resultado. La transcripción es un apoyo: puede llegar tarde, cortada o sin cierre, y su ausencia por sí sola no bloquea un guardado que el profesional ya aceptó. Lo frenan un «no», una corrección, «detente» o el cambio de ficha o de propuesta. Una sola pregunta y ninguna espera larga. Ruido, eco o la voz de Niza no anulan una orden aceptada ni una respuesta ya grabada. Comprobar ficha y revisión exactas, guardar una sola vez y releer. Si no se puede, conservar lo preparado, decir la causa en una frase y volver a preguntar por voz; en Manos libres nunca se ofrece un botón. No agregar otro filtro de voz para tapar un fallo: buscar la causa y simplificar. Anular, eliminar, cobrar, firmar y enviar mantienen su confirmación clara. Probar con ruido, eco, transcripción ausente y un «no» tardío (Luis, 26-dic-2026).

## Diagnóstico causal
- Las señales de Live, del coordinador y del ejecutor se correlacionan por llamada y tiempo relativo. Un bloqueo observado identifica la condición que lo produjo, no necesariamente el origen del fallo. No inferir la voz del profesional a partir del eco ni completar datos faltantes. Reconstruir secuencias en laboratorio sin red ni fichas reales; comprobar identidad, negativa, duplicados y relectura. La telemetría nunca autoriza, frena ni reintenta una acción. Comparar voz y chat de la misma compilación, operación y plataforma sin afirmar equivalencia de casos.

## Control de calidad (gate)
- `npm run check` (tipos + pruebas) debe pasar antes de abrir un PR; en GitHub, `.github/workflows/gate.yml` ejecuta tipos, pruebas y compilación en cada PR y el despliegue a Cloudflare repite tipos y pruebas antes de publicar.
- Todo cambio clínico lleva su caso en `tests/`. Los cambios al odontograma, COP-D, presupuestos o respaldos se validan con una segunda revisión independiente contra la especificación antes de fusionar.
- Fusionar a `main` solo con autorización expresa del usuario («fusiona» o «modo autónomo completo» para un alcance concreto), y únicamente tras superar los controles obligatorios.
- Para «modo autónomo completo», cargar `.agents/skills/speakdent-autonomous-development/SKILL.md` y completar su ciclo de extremo a extremo sin aprobaciones intermedias innecesarias. La autorización no se extiende a PR ajenos ni a cambios de alcance. En modo diagnóstico o desarrollo sin autorización de publicación, no fusionar.
- `docs/PROJECT_STATE.md` guarda lo vigente; lo histórico se resume, no se acumula.

## Entrega con prueba
Decir «ya está hecho» no basta (pedido del usuario, 8-dic-2026). Antes de entregar, comprobar el trabajo de verdad: correr las pruebas, recorrer el flujo afectado como lo haría el usuario (con captura en tamaño celular si se ve en pantalla), reproducir la falla corregida y, si se publicó, confirmar que el despliegue terminó bien. La entrega lleva:
- **Resultado:** una o dos frases con el estado real: publicado, listo sin publicar, a medias o no se pudo.
- **Qué probé:** las acciones concretas.
- **Qué pasó:** lo observado, incluidos los errores; si algo falló, va primero.
- **Dónde verlo:** enlace, pantalla y pasos, o captura.
- **Sin probar:** lo que no se pudo comprobar, por qué y cómo verificarlo.

Informar solo lo que se ejecutó; decir cuando fue con datos ficticios o un servicio simulado. Sin datos de pacientes ni credenciales en la prueba. No publicar solo para conseguirla.

## Mapa
- `app/page.tsx`: interfaz clínica.
- `app/api/clinical/route.ts`: lecturas y acciones clínicas por propietario.
- `db/schema.ts` y `drizzle/`: esquema y migraciones.
- `.openai/hosting.json`: identidad y recursos de Sites.
- `docs/PROJECT_STATE.md`: decisiones técnicas y pendientes sin datos de pacientes.
