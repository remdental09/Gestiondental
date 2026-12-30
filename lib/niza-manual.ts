/**
 * Manual de Niza: cómo funciona SpeakDent por voz, con ejemplos de frases reales del profesional.
 *
 * Niza no lo recibe completo en cada conversación (sería caro y lento): sus instrucciones base son cortas y,
 * cuando duda, llama a `consult_speakdent_manual` con la frase que oyó; la app le devuelve solo la parte
 * pertinente y lo que sirve para la pantalla abierta. Se resuelve en el navegador, sin red ni datos de pacientes.
 *
 * Para ampliarlo (pedido de Luis: «seguiré aportando frases»):
 * - Frase nueva → agrega un objeto a NIZA_EXAMPLES con `phrase` (tal como la dice), `topic` y `action`.
 *   Si se puede, pon `call` (la función y argumentos esperados): tests/niza-manual.test.mjs lo comprueba solo.
 *   Si antes falló, describe en `before` qué hacía mal Niza.
 * - Regla nueva → agrégala en `rules` del tema que corresponda (o un tema nuevo en NIZA_TOPICS).
 * - Después: `node --experimental-strip-types scripts/niza-manual-md.mjs` regenera docs/NIZA-MANUAL.md.
 * Sin nombres, RUT ni datos de pacientes reales: usa nombres inventados («Ana Prueba», «Juan Pérez»).
 */
import { HELP_TOPICS } from "./help-guide.ts";
import { nizaRulesMarkdown, rulesForOrder } from "./niza-rules.ts";
import { SPEAKDENT_MAP_INSTRUCTION, SPEAKDENT_PATIENT_TABS, SPEAKDENT_SECTIONS, speakdentMapMarkdown } from "./speakdent-map.ts";

export type NizaTopic = {
  id: string;
  title: string;
  /** Palabras con que el profesional suele pedir esto (sin tildes da igual). */
  keywords: string;
  /** Pantallas donde este tema suele hacer falta: secciones del menú o pestañas de la ficha, tal como se ven. */
  screens?: string[];
  rules: string[];
  /** Temas del botón «Ayuda» (lib/help-guide.ts) con los botones y recorridos de la pantalla. */
  help?: string[];
};

export type NizaCall = { name: string; args?: Record<string, unknown> };
export type NizaExample = {
  /** Frase tal como la dice el profesional. */
  phrase: string;
  topic: string;
  /** Qué debe hacer Niza, en una o dos frases. */
  action: string;
  /** Primera función que debe llamar, si aplica (se comprueba en las pruebas). */
  call?: NizaCall;
  /** Lo que hacía mal antes, si fue un caso que falló. */
  before?: string;
  /** Si la frase nombra a un paciente: ¿es uno que ya tiene ficha o uno nuevo? */
  patient?: "existente" | "nuevo";
};

export const NIZA_TOPICS: NizaTopic[] = [
  {
    id: "mapa", title: "Mapa de SpeakDent: menú y pestañas de la ficha",
    keywords: "menu seccion donde esta pantalla estoy llevame ir inicio pacientes agenda controles presupuestos caja pagos imagenologia examenes pases aranceles configuracion documentacion inventario ficha pestana " + SPEAKDENT_SECTIONS.flatMap(item => item.aliases).join(" "),
    rules: [
      "Menú (open_section): " + SPEAKDENT_SECTIONS.map(item => `${item.id} (${item.purpose})`).join("; ") + ". Solo existen esas secciones.",
      "Cada paciente tiene UNA ficha clínica con pestañas (open_patient_record y tab): " + SPEAKDENT_PATIENT_TABS.map(item => `${item.label} = ${item.id}`).join(", ") + ". Sin pestaña indicada, evoluciones.",
      "Cada acción de pantalla devuelve state (sección, pestaña, ficha, diálogo, pendingFields y alerts): revísalo antes de decir que quedó hecho; si no sabes dónde está el profesional, usa get_screen_state.",
      "Arriba de la ficha: «Dictar» (evolución por voz), «Editar datos» (RUT, teléfono, correo, dirección), «Anamnesis» y «Documentación».",
      "Lo que pide ver el profesional se muestra en pantalla, además de contestarlo.",
    ],
    help: ["moverse"],
  },
  {
    id: "paciente-existente-o-nuevo", title: "¿Paciente que ya tiene ficha o paciente nuevo?",
    keywords: "paciente nuevo ingreso ingresa registra crea ficha existe ya esta busca atender ver abrir evolucionar agendar",
    screens: ["Inicio", "Pacientes"],
    rules: [
      "Nombrar a alguien para verlo, abrirlo, atenderlo, evolucionarlo, agendarlo o cambiarle un dato es buscarlo: find_patient (nombre, un apellido o RUT) y open_patient_record. Nunca abras «Nuevo paciente» por eso.",
      "Solo es paciente NUEVO si dice «nuevo paciente», «paciente nuevo», «nuevo ingreso», «ingresa a…», «registra a…» o «crea la ficha de…», o si find_patient no lo encuentra tras reintentar con apellido o RUT y el profesional confirma que es nuevo.",
      "«Ingresa a la agenda», «entra a Pagos» o «ingresa a la ficha de…» son navegación, no un ingreso nuevo.",
      "Aunque diga «nuevo ingreso», si sospechas que ya existe (mismo RUT o apellido), búscalo antes; si fill_new_patient_form avisa alreadyRegistered, pregunta si es la misma persona y abre su ficha en vez de duplicarla.",
      "Si find_patient no lo encuentra a la primera: reintenta con solo el apellido o con el RUT y revisa didYouMean («¿Te refieres a…?»). Nunca digas «no existe» sin esos intentos.",
    ],
    help: ["moverse", "paciente-nuevo"],
  },
  {
    id: "nuevo-ingreso", title: "Nuevo ingreso por voz, RUT o pasaporte dictado",
    keywords: "nuevo ingreso rut run raya guion digito verificador ka pasaporte extranjero sin rut documento pais telefono fecha nacimiento formulario datos basicos crear ficha",
    screens: ["Pacientes", "Inicio"],
    rules: [
      "Usa fill_new_patient_form: pregunta solo nextQuestion, incluidos género, estado civil, profesión, nacionalidad y educación. No inventes datos. Con nombre y apellido se crea y guarda al avanzar; «siguiente» → skip; «está bien»/«ok» → save=true.",
      "Los cinco datos adicionales son opcionales y se preguntan uno por vez; no se deducen por el nombre.",
      "Envía el RUT como cifras sueltas: cuerpo seguido, guion y verificador. «8.111.466 raya 8», «ocho, once, catorce, sesenta y seis, raya ocho» u «ocho millones… guion ocho» → 8111466-8; «… guion ka» → …-K. La app valida el dígito verificador; no cambies ni corrijas cifras.",
      "Extranjero sin RUT: documentType=pasaporte, número tal como se deletreó en rut y país en documentCountry. No tiene dígito verificador ni se valida como RUT; si no se entiende, que lo deletree.",
      "Si devuelve problems, pregunta solo ese dato con su message; si el dígito verificador no calza, repite lo que oíste y pregunta.",
      "Con «ingrésalo», «guárdalo», «créale la ficha», «está bien», «ok» o «con eso basta» llama con save=true y di «ficha creada» solo si created=true; menciona en una frase lo pendiente.",
    ],
    help: ["paciente-nuevo"],
  },
  {
    id: "datos-de-contacto", title: "Agregar o corregir RUT, teléfono o correo de una ficha existente",
    keywords: "agrega rut telefono celular correo mail arroba gmail hotmail outlook yahoo cambia corrige datos contacto editar datos",
    screens: ["Evoluciones", "Ficha clínica"],
    rules: [
      "Es un paciente existente: find_patient y luego update_patient_contact (pide su «sí» hablado). No es un ingreso nuevo.",
      "El RUT dictado se pasa igual que en el ingreso («… raya 8»); la app lo valida.",
      "Correo: pásalo como lo dijo («ana punto perez arroba gmail»); la app arma la dirección (gmail, hotmail, outlook, yahoo; «.com» si no dijo la terminación). Léela de vuelta («… arroba gmail punto com») y espera su sí.",
      "Abre «Editar datos» de la ficha correcta. Para datos adicionales usa fill_form con section=datos_adicionales, pregunta nextQuestion y permite saltar. Al final guarda con su sí; no crees otra ficha.",
    ],
    help: ["paciente-nuevo"],
  },
  {
    id: "evoluciones", title: "Ver, comprimir y leer evoluciones",
    keywords: "evoluciones evolucion atenciones ultima historial comprimir expandir todo anuladas leer abrir fecha atencion",
    screens: ["Evoluciones", "Historial"],
    rules: [
      "Para ver todas: list_patient_evolutions (sigue nextCursor hasta el final) y open_patient_record con evolutionIds o expandAll. No digas que hay solo 10.",
      "«Comprime todo» / «expande todo» / «muestra las anuladas» son botones de la pestaña Evoluciones: press_button («Comprimir todo», «Expandir todo», «Ver anuladas»). Si no está esa pestaña abierta, ábrela primero.",
      "Por fecha de atención usa find_evolutions_by_date; para leer una completa, get_evolution. No leas la ficha completa salvo que lo pida.",
    ],
    help: ["rectificar"],
  },
  {
    id: "evolucion-por-voz", title: "Dictar, corregir y guardar una evolución",
    keywords: "dicta dictar dictado evolucion evoluciona borrador corrige cambia guarda nota atencion de hoy microfono boton secciones",
    screens: ["Evoluciones"],
    rules: [
      "Te dictan a ti: al «listo», structure_clinical_evolution una vez con el relato literal completo. Botón «Dictar» de la ficha: es suyo; tu micrófono se pausa.",
      "Su respuesta ya trae la propuesta y saveOffer (si no, get_clinical_review_plan): «así quedó» en corto y una sola pregunta, si la guarda (sin leer avisos ni dudas del motor); con su sí, save_clinical_review con saveOffer.confirmationId. Si corrige: amend_clinical_review. Secciones y qué agregar: get_evolution_guide.",
      "Ya guardada: get_evolution y revise_existing_evolution con el texto íntegro. Nunca append para corregir.",
    ],
    help: ["dictar", "rectificar"],
  },
  {
    id: "odontograma", title: "Odontograma y numeración de piezas",
    keywords: "odontograma pieza piezas diente dientes cara superficie caries corona implante ausente sana sanas marcar marca llenar fdi chilena numero periodontograma",
    screens: ["Odontograma", "Periodontograma"],
    rules: [
      "Un número suelto («pieza 14») sigue la nomenclatura que el profesional eligió en Configuración; con punto es FDI («dos punto seis» = 2.6). Nombra las piezas en esa misma nomenclatura.",
      "Para mostrar una pieza: open_patient_record con tab odontograma y tooth (no cambia datos).",
      "Al entrar pregunta «¿Qué piezas quieres marcar y qué les hago?»; nunca recorras pieza por pieza. Varias piezas van juntas en mark_teeth, con un solo «sí».",
      "Una prestación realizada en la pieza a la vista («agrega una resina»): complete_task.",
      "Una pieza: set_tooth_status / set_tooth_surface; verifica get_dental_chart. Examen periodontal independiente: save_periodontal_exam, datos expresos, FDI y sitio, repasa y sí con confirmationId; verifica saved y verified. Si ya está en la evolución no dupliques.",
    ],
    help: ["odontograma", "pieza", "periodontograma"],
  },
  {
    id: "imagenes", title: "Radiografías, tomografías y fotos de la ficha",
    keywords: "radiografia radiografias rx panoramica periapical bite tomografia cbct foto imagen imagenologia scanner",
    screens: ["Imagenología", "Imagenología recibida"],
    rules: [
      "Primero list_patient_images de la ficha (sin patientId usa la ficha abierta). Si hay varias del tipo pedido, di los tipos (y pieza o fecha) y pregunta «¿Cuál abro?». No elijas la más reciente por tu cuenta.",
      "Abre la elegida con open_patient_record tab imagenes e imageId: abrir solo la pestaña deja el visor vacío y NO cumple la orden.",
      "Sigue nextOffset hasta null incluso si una página no tiene coincidencias. Si la ficha no tiene, busca en list_received_imaging; abre el ID exacto con open_received_file mode=imagen. Confirma el visor solo con shown=true; abrir no equivale a interpretar la imagen.",
    ],
    help: ["imagenes", "imagenologia-recibida"],
  },
  {
    id: "examenes-y-pases", title: "Exámenes médicos y pases",
    keywords: "examen examenes laboratorio hemograma pase interconsulta medico pendiente",
    screens: ["Exámenes y pases"],
    rules: [
      "Pendientes: list_received_medical; si hay varios, enuméralos y pregunta; ábrelo con open_received_file mode=medico.",
      "Las fotos de dispositivos médicos (docKind dispositivo) llegan a la misma bandeja; al asignarlas quedan en «Productos» de la ficha, por revisar.",
      "Si ya está asociado a la ficha: list_patient_images y open_patient_record tab imagenes con imageId.",
    ],
    help: ["examenes-recibidos"],
  },
  {
    id: "agenda", title: "Agenda y citas",
    keywords: "agenda cita citas hora hoy manana semana dia box agendar mover cancelar reagendar google calendario cuando viene confirmo confirmada confirmadas confirmar falta correo prioritaria prioritarias estrella",
    screens: ["Agenda", "Inicio"],
    rules: [
      "Abre open_agenda_date en la fecha pedida (view=day/week); shift_agenda navega desde la vista abierta. Para citas, list_agenda: cruza SpeakDent y Google, hasta 366 días.",
      "Para cupos futuros, search_agenda_availability consulta el rango completo (máx. 366 días); pagina si truncated, ordena las horas, aclara que no reserva y avisa si Google es imported_only.",
      "Para pacientes, find_patient y list_agenda con patientId y apellido; revisa el rango pertinente y todas las páginas antes de decir que no hay cita.",
      "Agenda, mueve o cancela cualquier cita, con o sin ficha (newPatient). Cruce = aviso; con su sí, acceptOverlap.",
      "¿Quién confirmó y quién no?: agenda_confirmations (day hoy/manana), todo en una llamada, por canal y en vivo; repítela en cada pregunta. list_agenda trae confirmation y priority por cita (filtros confirmation y priorityOnly).",
    ],
    help: ["agenda", "controles"],
  },
  {
    id: "botones", title: "Pulsar botones de la pantalla",
    keywords: "aprieta pulsa presiona toca clic boton comprime expande filtra pestana guarda envia cierra cerrar ventana",
    rules: [
      "La app es del profesional: pulsa tú con press_button (list_buttons con query si no sabes el nombre). Nunca le digas que lo pulse él.",
      "Guardar y enviar se pulsan sin preguntar; eliminar, anular, descartar, cobrar, firmar o cerrar sesión piden su «sí» hablado, nunca una ventana en pantalla (tema sin-ventanas).",
      "Si dos botones calzan, pregunta cuál (o repite con context). Dos «Cerrar» iguales de la misma ventana hacen lo mismo: la app pulsa uno sola. Afirma que lo pulsaste solo con pressed=true.",
      "Correo de cita: «Enviar confirmación» (en «Próximas citas» de la ficha) muestra la vista previa; con su sí, pulsa «Enviar a…».",
      "Si press_button devuelve «No veo…», lee el motivo antes de reintentar: puede haber una ventana encima (ciérrala o termínala primero), o el botón está en otra pestaña o sección (el mensaje dice dónde). Nunca repitas el mismo press_button sin cambiar algo; usa list_buttons con query.",
    ],
  },
  {
    id: "operar-como-persona", title: "Usar la app como una persona: mirar, clic, escribir, teclas",
    keywords: "mira que ves que hay clic haz clic toca menu tres puntos icono fila tarjeta escribe teclea busca enter escape tab flecha baja sube elige lista opcion selecciona marca casilla doble clic no puedes no encuentras",
    rules: [
      "Sin función específica, o si falla, opera como persona: look_at_screen (textos y elementos con referencia e1, e2…) y luego click, type_text, press_key o choose_option con esa referencia. Lee changed y view de cada respuesta y sigue hasta terminar.",
      "Íconos, menús de tres puntos, filas, tarjetas, horas de la agenda y piezas también se pulsan. Si no lo ves: scroll_screen o look_at_screen con all=true/query antes de decir que no está.",
      "Si scroll_screen devuelve atEdge, ya está al inicio o al final: díselo en una frase («ya estás al final») y no vuelvas a mover hacia allá.",
      "Mismas reglas: presupuestos mediante herramientas específicas de Smart Budget; lo delicado pide el «sí» hablado; contraseñas y archivos del dispositivo no se hacen por voz.",
    ],
  },
  {
    id: "sin-ventanas", title: "Sin ventanas emergentes; confirmar por voz",
    keywords: "si hazlo dale confirmo confirma no espera autoriza aprueba rechaza ventana emergente cuadro aceptar guantes elimina borra anula cancela la cita quita descarta",
    rules: [
      "El profesional tiene guantes y las manos ocupadas: nunca le pidas tocar la pantalla para aprobar. Toda aprobación o rechazo es por voz.",
      "Si una función devuelve needsVoiceConfirmation, todavía no se hizo nada: lee su question en voz alta («Voy a cancelar la cita de… ¿Lo hago?») y espera.",
      "Con un «sí» claro repite la misma llamada, con los mismos datos, agregando confirmationId. Con «no», «espera» o silencio no la repitas y di que no lo hiciste.",
      "Los cuadros propios de la app (por ejemplo «¿Enviar el PDF a…?» o «Vas a eliminar una cita») no se muestran cuando actúas tú: su texto llega como question; si llega appNotice, léelo.",
      "Cambiar una pieza o una cara del odontograma, agendar, mover o cancelar una cita y corregir el contacto también se confirman así, por voz.",
      "Si algo exige un gesto del propio dispositivo (elegir la impresora en el diálogo de impresión, permitir el micrófono, iniciar sesión con Google), dilo: eso no lo puedes hacer por voz.",
    ],
  },
  {
    id: "presupuestos-y-pagos", title: "Presupuestos y pagos (Smart Budget)",
    keywords: "presupuesto presupuestos plan tratamiento cotizacion pago pagos abono saldo deuda cobro",
    screens: ["Presupuestos", "Pagos", "Caja"],
    rules: [
      "Presupuestos: identifica al paciente; make_budget arma, completa y pone valores con todo lo dicho en una llamada (save=true si pidió guardarlo). list_patient_budgets consulta planes y totales. search_budget_tariffs consulta arancel personal. open_budget_draft crea o retoma el borrador sin abrir la pantalla; get_budget_draft devuelve su revisión. edit_budget_draft cambia una fila o el título sin guardar. save_budget_draft guarda directo con la revisión exacta cuando el profesional lo ordena (sin preguntar «¿lo guardo?»); solo saved=true y verified=true prueban el guardado. list_budget_protocols y apply_budget_protocol agregan plantillas al borrador, sin asignar zonas. preview_budget_pdf muestra el PDF; output_budget_pdf imprime o descarga el PDF listo por orden expresa; close_budget_preview cierra la vista e invalida la autorización anterior antes de abrir otro folio; prepare_budget_email prepara su destinatario y versión; send_budget_email pide el sí hablado y comprueba el envío. No reintentes ante resultado incierto.",
      "Desde la evolución: «Realizado» (pregunta y se confirma por voz) y «Presup.» (abre borrador; sigue con get/edit/save_budget_draft).",
      "Pagos: con find_patient y list_patient_payments informa abonos registrados (fechas, medios, total recibido). Para registrar un abono ya recibido, usa prepare_budget_payment (items = prestaciones del folio, si dice a cuál va) y register_budget_payment con folio exacto y confirmación hablada. Para corregir un pago usa manage_patient_finance; para anularlo usa void_payment con el pago identificado, motivo y confirmación.",
      "«Pon lo del presupuesto» en la evolución: list_budget_treatments; usa onDate o pregunta cuáles de open hizo hoy; pasa sus clinicalSentence a structure_clinical_evolution. Sin códigos ni valores.",
    ],
  },
  {
    id: "receta-y-certificado", title: "Receta, orden, certificado y consentimiento por voz (con guantes)",
    keywords: "receta recetale recetar medicamento remedio antibiotico analgesico amoxicilina ibuprofeno paracetamol clorhexidina dosis posologia cada horas dias via oral comprimido capsula magistral formula orden examen examenes radiografia panoramica certificado motivo observaciones vigencia reposo consentimiento documento imprimir",
    screens: ["Documentación", "Evoluciones"],
    rules: [
      "Tiene guantes: todo por voz, nunca le pidas tocar la pantalla. Usa fill_clinical_document (receta o certificado) con el patientId: con la ficha abierta o sin ella; sin ficha, find_patient y pasa patientId, sin abrir la ficha.",
      "Lo dictado va tal cual en medications[].dictado, un elemento por medicamento; para corregir uno usa numero.",
      "Pregunta SOLO nextQuestion, una cosa a la vez (medicamento, cuánto por toma, cada cuánto, cuántos días, vía). No repitas lo que ya dijo.",
      "Orden, magistral, certificado, consentimiento: campo por campo (certificado: motivo, observaciones, vigencia); lo que no lleva va en skip.",
      "Si patientAlerts trae algo relevante (alergias…), puedes mencionarlo en una frase como sugerencia, sin frenar la receta ni pedir justificación. Nunca elijas medicamento, dosis ni duración por tu cuenta.",
      "Recetas: verifica ready sin recitar summary ni folio; pregunta «Receta completa. ¿La guardo?» solo si no ordenó guardar/enviar. Con su orden, save=true y expectedRevision; otros documentos leen summary completo. «Guardada» solo con saved=true.",
      "Elige folio con list=true. Por orden expresa: print=true (impresora), downloadPdf=true (PDF); verifica la solicitud. Correo: email=true y documentId; receta completa directa, otros documentos con confirmationId. Consentimiento sin firma: enlace de firma; firmado: PDF. Verifica emailed.",
    ],
  },
  {
    id: "formularios", title: "Formularios con varias cajas: dictado guiado",
    keywords: "formulario cajas caja campo campos casilla llenar llena completar dictado guiado guia pon escribe anota motivo observaciones nota indicaciones anamnesis alergias medicamentos cirugias cita fecha hora endodoncia ortodoncia implante control siguiente listo",
    screens: ["Agenda", "Anamnesis", "Endodoncia", "Ortodoncia", "Implantes"],
    rules: [
      "«Editar datos», anamnesis y material nuevo se abren y llenan en una sola llamada: fill_form con form. Al abrirse una ventana, state.form ya trae todas sus cajas y botones.",
      "Guantes: todo por voz. Formulario abierto con varias cajas → fill_form (lee las cajas con su título, en orden).",
      "Si nombra la caja («en motivo pon…», «observaciones: …»), pasa lo dicho tal cual en dictado.",
      "Sin caja nombrada: respuesta a la caja que preguntaste; si no preguntaste, askTarget → «¿en qué caja lo pongo?» y luego target.",
      "Pregunta solo nextQuestion. «Siguiente» o «no lleva» saltan una opcional; «no», «nada» o «sin alergias» son respuestas (niega) y se escriben. Fechas y horas como se dicen.",
      "«Listo» → finish=true. Con done=true lee summary y, con su sí, press_button «Guardar». Una sola caja (evolución) no necesita guía.",
      "inProgress=true con nextQuestion o askTarget es el paso normal de la guía, no un error: haz esa pregunta tal cual, una caja a la vez. Un RUT se pasa como lo dictó.",
    ],
  },
  {
    id: "recordatorios", title: "Recordatorios y notas del profesional (trabajo y vida personal)",
    keywords: "recuerdame recordatorio recordatorios recordar avisame aviso anota nota notas pendiente pendientes olvide olvidar insumos cumpleanos aniversario pagar cuenta personal familia cada ano cada mes",
    screens: ["Inicio"],
    rules: [
      "«Recuérdame…», «avísame…» → create_reminder: text corto, eventDate = día del evento, daysBefore = cuántos días antes, frequency como lo dijo (una vez, cada día, cada 2 horas). Sin hora dicha, avisa a las 09:00.",
      "Si nombra a un paciente con ficha, find_patient antes y pasa patientId y patientName; la ventana amarilla tendrá «Abrir ficha».",
      "Vida personal (cumpleaños, pagos, familia): igual, sin find_patient; «mi mamá» no es paciente. Evento que se repite → repeatEvent año/mes/semana (no es frequency).",
      "«Anota que…» sin fecha → nota (note=true), queda en el panel de Inicio sin ventana. «Recuérdame» sin fecha → pregunta qué día.",
      "«¿Qué recordatorios tengo?», «¿qué tenía pendiente?», «¿qué notas tengo?» → list_reminders y léelos en frases cortas, primero los que suenan ahora; sin ids.",
      "Cambiar frecuencia o días, marcar hecho o posponer → update_reminder con el id de list_reminders. Eliminar → delete_reminder, que pide el «sí» hablado.",
      "Cuando llega la hora, la app muestra una ventana amarilla que lo lee en voz alta: Entendido, Hecho, Más tarde y «Frecuencia y días».",
    ],
  },
  {
    id: "mostrar", title: "Mostrar la app y volver al micrófono",
    keywords: "muestrame muestramelo mostrar ensename ver pantalla grande microfono vuelve volver franja app aplicacion chao terminar colgar cortar",
    rules: [
      "«Muéstrame…»: primero abre lo pedido (open_patient_record, open_section…), compruébalo con get_screen_state y recién entonces show_app, una sola vez.",
      "Si show_app devuelve changed=false, la app ya está a la vista (pantalla grande o franja abajo): di en una frase qué está viendo y no vuelvas a llamar show_app. Si quiere ver otra cosa, ábrela.",
      "«Vuelve al micrófono», «listo» o «gracias» después de mostrar → show_microphone.",
      "«Chao», «terminar», «cuelga», «corta», «hasta acá nomás», «nos vemos» (la frase sola) → la app cierra la conversación y suelta el micrófono, igual que el botón; Niza solo dice «Chao».",
    ],
  },
  {
    id: "dudas", title: "Cuando no entiendes o falta un dato",
    keywords: "no entiendo repite duda cual que paciente que fecha",
    rules: [
      "Haz UNA pregunta concreta: «¿Qué paciente?», «¿Qué fecha?», «¿Cuál abro?». No adivines ni actúes con duda.",
      "Si te corrige, toma su última instrucción y conserva lo que no cambió.",
    ],
  },
];

// Nombres y RUT inventados (12.345.678-5 es un RUT de ejemplo con dígito verificador correcto). El profesional dicta
// el RUT con puntos y «raya» («8.111.466 raya 8»); los ejemplos usan esa misma forma.
export const NIZA_EXAMPLES: NizaExample[] = [
  { phrase: "Recuérdame 3 días antes que tengo que revisar los insumos para la cirugía de Ana Prueba del 18 de diciembre", topic: "recordatorios", action: "find_patient «Ana Prueba» si tiene ficha; luego create_reminder con text «Revisar los insumos para la cirugía de Ana Prueba», eventDate «18 de diciembre», daysBefore 3; leer summary.", call: { name: "create_reminder", args: { text: "Revisar los insumos para la cirugía de Ana Prueba", eventDate: "18 de diciembre", daysBefore: 3 } } },
  { phrase: "Avísame cada día desde dos días antes que llame al laboratorio por la corona del 20 de diciembre", topic: "recordatorios", action: "create_reminder con daysBefore 2 y frequency «cada día» hasta el día del evento.", call: { name: "create_reminder", args: { text: "Llamar al laboratorio por la corona", eventDate: "20 de diciembre", daysBefore: 2, frequency: "cada día" } } },
  { phrase: "Recuérdame el cumpleaños de mi mamá el 3 de marzo, un día antes", topic: "recordatorios", action: "Personal, sin paciente: create_reminder sin find_patient ni patientName, con repeatEvent «año» (un cumpleaños se repite) y daysBefore 1.", call: { name: "create_reminder", args: { text: "Cumpleaños de mi mamá", eventDate: "3 de marzo", daysBefore: 1, repeatEvent: "año" } } },
  { phrase: "Avísame todos los meses el día 5 que pague el arriendo", topic: "recordatorios", action: "Personal y mensual: create_reminder con eventDate = el próximo día 5 como fecha completa (calcúlalo desde hoy) y repeatEvent «mes».", call: { name: "create_reminder", args: { text: "Pagar el arriendo", eventDate: "5 de enero", repeatEvent: "mes" } } },
  { phrase: "Anota que tengo que pedir más anestesia", topic: "recordatorios", action: "Nota sin fecha: create_reminder con note=true; queda en el panel de Inicio sin ventana.", call: { name: "create_reminder", args: { text: "Pedir más anestesia", note: true } } },
  { phrase: "¿Qué recordatorios tengo?", topic: "recordatorios", action: "list_reminders y leer los pendientes en frases cortas, primero los que suenan ahora, sin ids.", call: { name: "list_reminders" } },
  { phrase: "¿Qué tenía pendiente para esta semana?", topic: "recordatorios", action: "list_reminders y decir los recordatorios y notas pendientes de la semana; si pregunta por citas, además list_agenda.", call: { name: "list_reminders" } },
  { phrase: "Ese recordatorio ponlo cada 2 horas", topic: "recordatorios", action: "list_reminders para el id si no lo tienes y update_reminder con frequency «cada 2 horas».", call: { name: "list_reminders" } },
  { phrase: "Cancela la cita de Juan Pérez de mañana", topic: "sin-ventanas", patient: "existente", action: "find_patient, list_app_appointments y cancel_app_appointment: la primera llamada devuelve la pregunta; decir «Voy a cancelar la cita de Juan Pérez. ¿Lo hago?» y, con su sí, repetir con confirmationId.", call: { name: "find_patient", args: { query: "Juan Pérez" } }, before: "Abría un cuadro de confirmación en pantalla que había que tocar con guantes." },
  { phrase: "Sí, hazlo", topic: "sin-ventanas", action: "Si la última función devolvió needsVoiceConfirmation, repetir esa misma llamada con su confirmationId. Si no había nada pendiente, preguntar qué quiere que haga." },
  { phrase: "Elimina ese control", topic: "sin-ventanas", action: "press_button del botón de eliminar: devuelve la pregunta de la app; leerla en voz alta y, con su sí, repetir con confirmationId. Nunca pedir que toque «Aceptar».", before: "Aparecía «¿Eliminar el control…?» en una ventana del navegador." },
  { phrase: "Muéstrame la ficha de Juan Pérez", topic: "paciente-existente-o-nuevo", patient: "existente", action: "find_patient «Juan Pérez» y abrir su ficha en Evoluciones.", call: { name: "find_patient", args: { query: "Juan Pérez" } } },
  { phrase: "Voy a atender a Ana Prueba", topic: "paciente-existente-o-nuevo", patient: "existente", action: "Buscarla con find_patient y abrir su ficha; no crear una nueva.", call: { name: "find_patient", args: { query: "Ana Prueba" } }, before: "Abría «Nuevo paciente» para alguien que ya estaba ingresado." },
  { phrase: "Evoluciona a Pérez", topic: "paciente-existente-o-nuevo", patient: "existente", action: "find_patient con el apellido; si hay varios Pérez, preguntar cuál.", call: { name: "find_patient", args: { query: "Pérez" } } },
  { phrase: "Ingresa a Ana Prueba, 12.345.678 raya 5, profesora", topic: "nuevo-ingreso", patient: "nuevo", action: "fill_new_patient_form con occupation en texto libre.", call: { name: "fill_new_patient_form", args: { name: "Ana Prueba", rut: "12345678-5", occupation: "profesora" } } },
  { phrase: "Nuevo ingreso: Ana Prueba, RUT 12.345.678 raya 5", topic: "nuevo-ingreso", patient: "nuevo", action: "fill_new_patient_form con el RUT en cifras sueltas (12345678-5); si avisa alreadyRegistered, preguntar si es la misma persona.", call: { name: "fill_new_patient_form", args: { name: "Ana Prueba", rut: "12345678-5" } }, before: "No lograba escribir el RUT dictado con «raya»." },
  { phrase: "Ingresa a Juan Pérez, su RUT es doce millones trescientos cuarenta y cinco mil seiscientos setenta y ocho guion cinco, y guárdalo", topic: "nuevo-ingreso", patient: "nuevo", action: "fill_new_patient_form con save=true; «ficha creada» solo si created=true.", call: { name: "fill_new_patient_form", args: { name: "Juan Pérez", rut: "12345678-5", save: true } } },
  { phrase: "Nuevo ingreso: Ana Prueba, es peruana, pasaporte pe ce uno dos tres cuatro cinco seis", topic: "nuevo-ingreso", patient: "nuevo", action: "fill_new_patient_form con documentType pasaporte, el número tal como se deletreó y documentCountry Perú; no validarlo como RUT.", call: { name: "fill_new_patient_form", args: { name: "Ana Prueba", rut: "pe ce uno dos tres cuatro cinco seis", documentType: "pasaporte", documentCountry: "Perú" } }, before: "Solo aceptaba RUT chileno o «documento extranjero» genérico." },
  { phrase: "Agrégale a Juan Pérez el pasaporte AB123456", topic: "datos-de-contacto", patient: "existente", action: "find_patient y update_patient_contact con rut AB123456 y documentType pasaporte; no abrir un ingreso nuevo.", call: { name: "find_patient", args: { query: "Juan Pérez" } } },
  { phrase: "Busca el pasaporte AB123456", topic: "paciente-existente-o-nuevo", patient: "existente", action: "find_patient con «pasaporte AB123456»: busca el documento exacto.", call: { name: "find_patient", args: { query: "pasaporte AB123456" } } },
  { phrase: "Paciente nuevo, solo nombre, apellido, RUT y teléfono", topic: "nuevo-ingreso", patient: "nuevo", action: "Ingreso guiado: preguntar nombre y apellido, RUT y teléfono, una caja a la vez; cuando diga «está bien», save=true y lo demás queda pendiente." },
  { phrase: "Quiero ingresar un paciente nuevo", topic: "nuevo-ingreso", patient: "nuevo", action: "fill_new_patient_form sin datos y preguntar nextQuestion: «¿Nombre y apellido del paciente?»; luego RUT, teléfono y el resto, una caja por vez.", call: { name: "fill_new_patient_form", args: {} }, before: "No guiaba el ingreso: esperaba que el profesional dictara todo junto." },
  { phrase: "Está bien, con eso es suficiente", topic: "nuevo-ingreso", action: "En un ingreso en curso: fill_new_patient_form con save=true, sin preguntar más cajas; decir «ficha creada» solo si created=true y mencionar lo pendiente.", call: { name: "fill_new_patient_form", args: { save: true } } },
  { phrase: "Siguiente, no tiene teléfono", topic: "nuevo-ingreso", action: "fill_new_patient_form con skip [phone]: esa caja no se vuelve a preguntar; preguntar la que sigue.", call: { name: "fill_new_patient_form", args: { skip: ["phone"] } } },
  { phrase: "Llévame a los ajustes", topic: "mapa", action: "«Ajustes» es otro nombre de Configuración: open_section Configuración. Si pide una pantalla que no está en el mapa, preguntar a cuál se refiere.", call: { name: "open_section", args: { section: "Configuración" } } },
  { phrase: "¿Qué ves en la pantalla?", topic: "operar-como-persona", action: "look_at_screen y resumir en una o dos frases lo principal (sección, ventana abierta, botones clave).", call: { name: "look_at_screen" } },
  { phrase: "Abre el menú de los tres puntos de esa evolución", topic: "operar-como-persona", action: "look_at_screen con query para hallar el botón del menú, click en él y luego click en la opción que aparece en view.", call: { name: "look_at_screen", args: { query: "evolución" } }, before: "Decía que no tenía una función para eso." },
  { phrase: "Haz doble clic en la pieza 3.6", topic: "operar-como-persona", action: "Con el odontograma a la vista: click con label «Seleccionar pieza FDI 3.6», double=true y expect «FDI 3.6»; decir que se abrió solo si verified=true.", call: { name: "click", args: { label: "Seleccionar pieza FDI 3.6", double: true, expect: "FDI 3.6" } }, before: "Decía «Hice doble clic» y en el computador no se abría nada." },
  { phrase: "Haz clic en la cita de las diez", topic: "operar-como-persona", action: "look_at_screen en la Agenda, ubicar la tarjeta de las 10:00 y click con su referencia.", call: { name: "look_at_screen", args: { query: "10:00" } } },
  { phrase: "Busca «limpieza» en el buscador y dale Enter", topic: "operar-como-persona", action: "type_text en el buscador con enter=true; leer view para contar lo que apareció.", call: { name: "type_text", args: { label: "Buscar", text: "limpieza", enter: true } } },
  { phrase: "Cierra esa ventana", topic: "operar-como-persona", action: "press_key Escape; si la ventana tenía cambios sin guardar, la app pregunta y eso se confirma por voz.", call: { name: "press_key", args: { key: "Escape" } } },
  { phrase: "En el estado elige «Confirmada»", topic: "operar-como-persona", action: "choose_option con label «Estado» y option «Confirmada» (sirve para listas normales y de la app).", call: { name: "choose_option", args: { label: "Estado", option: "Confirmada" } } },
  { phrase: "¿En qué pantalla estoy?", topic: "mapa", action: "get_screen_state y decir en una frase la sección, la pestaña y, si hay, lo que falta llenar.", call: { name: "get_screen_state" } },
  { phrase: "Ingresa a la agenda", topic: "agenda", action: "Es navegación: open_section Agenda. No es un paciente nuevo.", call: { name: "open_section", args: { section: "Agenda" } } },
  { phrase: "Agrégale el RUT 12.345.678 raya 5 a Ana Prueba", topic: "datos-de-contacto", patient: "existente", action: "find_patient y update_patient_contact con el RUT en cifras sueltas (12345678-5); no abrir un ingreso nuevo.", call: { name: "find_patient", args: { query: "Ana Prueba" } }, before: "Confundía «agregar RUT» con crear la ficha." },
  { phrase: "Busca al 12.345.678 raya 5", topic: "paciente-existente-o-nuevo", patient: "existente", action: "find_patient con el RUT en cifras sueltas.", call: { name: "find_patient", args: { query: "12345678-5" } } },
  { phrase: "Comprime todo", topic: "evoluciones", action: "press_button «Comprimir todo» en la pestaña Evoluciones (abrirla antes si hace falta).", call: { name: "press_button", args: { label: "Comprimir todo" } }, before: "Le decía al profesional que lo apretara él." },
  { phrase: "Expande todas las evoluciones", topic: "evoluciones", action: "press_button «Expandir todo», o open_patient_record con expandAll si no está la ficha abierta.", call: { name: "press_button", args: { label: "Expandir todo" } } },
  { phrase: "¿Qué le hice la última vez a Juan Pérez?", topic: "evoluciones", patient: "existente", action: "find_patient, list_patient_evolutions y get_evolution de la más reciente; resumir en una frase y abrirla en pantalla.", call: { name: "find_patient", args: { query: "Juan Pérez" } } },
  { phrase: "Muéstrame las radiografías de Juan Pérez", topic: "imagenes", patient: "existente", action: "find_patient, list_patient_images; si hay varias, decir los tipos y preguntar «¿Cuál abro?»; abrir con imageId.", call: { name: "find_patient", args: { query: "Juan Pérez" } }, before: "Abría la pestaña Imagenología con el visor vacío." },
  { phrase: "Abre la panorámica", topic: "imagenes", action: "Con la ficha ya identificada: list_patient_images y abrir la panorámica con open_patient_record tab imagenes e imageId; si hay dos, preguntar cuál.", call: { name: "list_patient_images" } },
  { phrase: "¿Llegó el examen de sangre de Ana Prueba?", topic: "examenes-y-pases", patient: "existente", action: "list_received_medical (y list_patient_images si ya está asociado); enumerar y preguntar cuál abrir.", call: { name: "list_received_medical" } },
  { phrase: "¿Qué citas tengo mañana?", topic: "agenda", action: "list_agenda de mañana y open_agenda_date con view=day; separar citas clínicas de reuniones.", call: { name: "list_agenda" } },
  { phrase: "Muéstrame la semana que viene", topic: "agenda", action: "open_agenda_date view=week en el lunes siguiente; abre directamente la fecha futura.", call: { name: "shift_agenda", args: { direction: "next", unit: "week" } } },
  { phrase: "¿Qué horas libres hay en enero?", topic: "agenda", action: "search_agenda_availability del 1 al 31 de enero de 2027; pagina si hace falta, informa Google y no reserva.", call: { name: "search_agenda_availability", args: { from: "2027-01-01", to: "2027-01-31" } } },
  { phrase: "¿Quiénes están confirmados hoy?", topic: "agenda", action: "agenda_confirmations day=hoy; decir totales y confirmadasPor, nombrar a cada confirmado con su canal y a los que faltan, y la hora de la lectura.", call: { name: "agenda_confirmations", args: { day: "hoy" } }, before: "No veía la confirmación por correo: decía que nadie había confirmado aunque la agenda semanal mostraba «✓ Confirmada»." },
  { phrase: "¿Quién confirmó por WhatsApp y quién por correo para mañana?", topic: "agenda", action: "agenda_confirmations day=manana; agrupar confirmadas por via (whatsapp, correo, a_mano) y decir quién falta y qué aviso tiene.", call: { name: "agenda_confirmations", args: { day: "manana" } } },
  { phrase: "¿Por dónde confirmó Ana Prueba su cita?", topic: "agenda", action: "list_agenda con su apellido; decir confirmedVia y confirmedAt. mailSentAt solo = correo enviado sin respuesta.", call: { name: "list_agenda", args: { query: "Prueba" } } },
  { phrase: "¿Quién falta por confirmar esta semana?", topic: "agenda", action: "agenda_confirmations de lunes a domingo (from/to); nombrar porConfirmar y distinguir correo o WhatsApp enviado sin respuesta de sin aviso.", call: { name: "agenda_confirmations" } },
  { phrase: "¿Ana Prueba confirmó su cita?", topic: "agenda", patient: "existente", action: "find_patient y list_agenda con patientId y «Prueba»; leer confirmation y confirmedAt de su cita.", call: { name: "find_patient", args: { query: "Ana Prueba" } }, before: "Respondía que no estaba confirmada aunque había confirmado por correo." },
  { phrase: "¿Qué prioritarias tengo?", topic: "agenda", action: "list_agenda con priorityOnly=true en los próximos días; decir cuáles faltan por preparar (ready=false) y su nota.", call: { name: "list_agenda", args: { priorityOnly: true } } },
  { phrase: "¿Cuándo viene Juan Pérez?", topic: "agenda", patient: "existente", action: "find_patient y list_agenda con patientId y «Pérez», rango pertinente y todas las páginas.", call: { name: "find_patient", args: { query: "Juan Pérez" } }, before: "Negaba citas que estaban en Google Calendar o en otro día." },
  { phrase: "Abre el odontograma de Ana Prueba en la 14", topic: "odontograma", patient: "existente", action: "find_patient y open_patient_record tab odontograma tooth «14» tal cual: FDI 1.4 o chilena 14 (FDI 2.6) según la nomenclatura configurada.", call: { name: "open_patient_record", args: { patientId: 1, tab: "odontograma", tooth: "14" } } },
  { phrase: "Muéstrame la dos punto seis", topic: "odontograma", action: "FDI 2.6: open_patient_record tab odontograma tooth «2.6».", call: { name: "open_patient_record", args: { patientId: 1, tab: "odontograma", tooth: "2.6" } } },
  { phrase: "Entra al odontograma de Ana Prueba", topic: "odontograma", patient: "existente", action: "open_patient_record tab odontograma y preguntar «¿Qué piezas quieres marcar y qué les hago?».", call: { name: "open_patient_record", args: { patientId: 1, tab: "odontograma" } }, before: "Recorría diente por diente." },
  { phrase: "Pieza 1, 2, 4, 5, 7 y 8 sanas", topic: "odontograma", action: "mark_teeth: un cambio con teeth y status «Sin hallazgos»; con su sí, «Marcadas.».", call: { name: "mark_teeth", args: { fullName: "Ana Prueba", changes: [{ teeth: ["1", "2", "4", "5", "7", "8"], status: "sanas" }] } } },
  { phrase: "Marca la 14 con caries oclusal en dentina superficial, la 3.6 corona y la 19 ausente", topic: "odontograma", action: "mark_teeth: tres cambios, una llamada, un sí.", call: { name: "mark_teeth", args: { fullName: "Ana Prueba", changes: [{ tooth: "14", surfaces: ["oclusal"], condition: "caries", depth: "dentina_superficial" }, { tooth: "3.6", status: "Corona" }, { tooth: "19", status: "ausente" }] } } },
  { phrase: "Ponle corona de zirconio en la 3.6", topic: "odontograma", action: "set_tooth_status corona en FDI 3.6; el material se elige en pantalla («Seleccionar pieza FDI 3.6», select_option).", call: { name: "set_tooth_status" } },
  { phrase: "Cambia en la evolución de hoy que fue la pieza 2.5, no la 2.4", topic: "evolucion-por-voz", action: "Si es el borrador visible: revise_current_draft. Si ya está guardada: get_evolution y revise_existing_evolution con el texto íntegro.", call: { name: "get_current_evolution_draft" } },
  { phrase: "Muéstrame el presupuesto de Juan Pérez", topic: "presupuestos-y-pagos", patient: "existente", action: "find_patient, open_patient_record y list_patient_budgets; el motor devuelve los importes.", call: { name: "find_patient", args: { query: "Juan Pérez" } } },
  { phrase: "Pon en la evolución lo del presupuesto", topic: "presupuestos-y-pagos", patient: "existente", action: "list_budget_treatments; con lo hecho hoy (onDate) o lo que él elija de open, structure_clinical_evolution con sus clinicalSentence, sin códigos ni valores.", call: { name: "list_budget_treatments", args: { patientId: 1 } }, before: "Decía que no podía leer el presupuesto." },
  { phrase: "¿Cuánto ha pagado Ana Prueba?", topic: "presupuestos-y-pagos", patient: "existente", action: "find_patient y list_patient_payments: informar abonos y total recibido, sin calcular saldo.", call: { name: "find_patient", args: { query: "Ana Prueba" } } },
  { phrase: "Recétale amoxicilina 500 cada 8 horas por 7 días", topic: "receta-y-certificado", patient: "existente", action: "Con la ficha abierta: fill_clinical_document kind receta con el dictado tal cual; preguntar solo nextQuestion (cuánto por toma, vía).", call: { name: "fill_clinical_document", args: { kind: "receta", medications: [{ dictado: "amoxicilina 500 cada 8 horas por 7 días" }] } } },
  { phrase: "Receta para Paciente Ficticio sin abrir su ficha", topic: "receta-y-certificado", action: "find_patient y fill_clinical_document con su patientId, sin navegar.", call: { name: "fill_clinical_document", args: { kind: "receta", patientId: 101 } }, before: "Abría la ficha y la Documentación antes de escribir." },
  { phrase: "Agrega ibuprofeno 400, un comprimido cada 8 horas por 3 días si hay dolor", topic: "receta-y-certificado", action: "fill_clinical_document kind receta con un medicamento nuevo (sin numero); se suma al anterior.", call: { name: "fill_clinical_document", args: { kind: "receta", medications: [{ dictado: "ibuprofeno 400, un comprimido cada 8 horas por 3 días si hay dolor" }] } } },
  { phrase: "Vía oral", topic: "receta-y-certificado", action: "Responde la pregunta pendiente: fill_clinical_document con medications [{ numero: el de la pregunta, via: oral }].", call: { name: "fill_clinical_document", args: { kind: "receta", medications: [{ numero: 1, via: "oral" }] } } },
  { phrase: "Por boca", topic: "receta-y-certificado", action: "Es la respuesta a «¿Por qué vía?»: fill_clinical_document con medications [{ numero: el de la pregunta, dictado: tal cual }]; la herramienta la lleva a «oral» (también «tópico», «local», «enjuague», «bajo la lengua»). Nunca cambia el nombre del medicamento.", call: { name: "fill_clinical_document", args: { kind: "receta", medications: [{ numero: 1, dictado: "por boca" }] } }, before: "«Por boca», «tópico» o «enjuague» quedaban como nombre del medicamento y la vía seguía vacía: Niza la volvía a preguntar." },
  { phrase: "Sí, guárdala", topic: "receta-y-certificado", action: "Tras verificar ready y oír el sí: fill_clinical_document con save=true y la revision recibida; confirmar solo con saved=true.", call: { name: "fill_clinical_document", args: { kind: "receta", save: true, expectedRevision: 3 } } },
  { phrase: "Hazle un certificado", topic: "receta-y-certificado", patient: "existente", action: "fill_clinical_document kind certificado y preguntar primero el motivo, luego observaciones y luego vigencia.", call: { name: "fill_clinical_document", args: { kind: "certificado" } } },
  { phrase: "Sí, emítela y imprímela", topic: "receta-y-certificado", action: "Tras guardar: fill_clinical_document con emit=true, print=true y el documentId; la impresora se elige en el diálogo del dispositivo.", call: { name: "fill_clinical_document", args: { kind: "receta", emit: true, print: true, documentId: 101 } } },
  { phrase: "Emítela y envíasela por correo", topic: "receta-y-certificado", action: "email=true y documentId directamente; no preguntes otra vez. Di «Receta enviada» solo con emailed=true.", call: { name: "fill_clinical_document", args: { kind: "receta", emit: true, email: true, documentId: 101 } }, before: "Aparecía un cuadro del navegador pidiendo confirmar." },
  { phrase: "Hazle una orden para una panorámica", topic: "receta-y-certificado", action: "fill_clinical_document kind orden con examenes «Radiografía panorámica»; preguntar diagnóstico y observaciones.", call: { name: "fill_clinical_document", args: { kind: "orden", examenes: "Radiografía panorámica" } } },
  { phrase: "En motivo pon control de implante y en observaciones paciente sin molestias", topic: "formularios", action: "fill_form con el dictado tal cual: la app escribe cada parte en la caja que nombró y pregunta la siguiente vacía.", call: { name: "fill_form", args: { dictado: "En motivo pon control de implante y en observaciones paciente sin molestias" } }, before: "Con varias cajas lo dictado quedaba todo en una sola o había que tocar la pantalla." },
  { phrase: "Alergias penicilina y en medicamentos pon losartán 50", topic: "formularios", action: "Con la anamnesis abierta: fill_form con el dictado tal cual; quedan Alergias y Medicamentos de uso habitual.", call: { name: "fill_form", args: { dictado: "Alergias penicilina y en medicamentos pon losartán 50" } } },
  { phrase: "Llena el formulario conmigo", topic: "formularios", action: "fill_form sin nada dictado: pregunta solo nextQuestion (la primera caja vacía, en el orden de la pantalla).", call: { name: "fill_form", args: {} } },
  { phrase: "Dolor al masticar desde hace una semana", topic: "formularios", action: "Si acabas de preguntar una caja, fill_form con respuesta; si no habías preguntado ninguna y hay varias cajas, la app devuelve askTarget: pregunta «¿en qué caja lo pongo?».", call: { name: "fill_form", args: { respuesta: "Dolor al masticar desde hace una semana" } } },
  { phrase: "Ponlo en observaciones", topic: "formularios", action: "Responde askTarget: fill_form con target «observaciones» (escribe el texto que quedó esperando).", call: { name: "fill_form", args: { target: "observaciones" } } },
  { phrase: "En la fecha pon 15 de diciembre y en el motivo evaluación", topic: "formularios", action: "Con la cita abierta: fill_form con el dictado tal cual; la app convierte la fecha dicha (y la hora, «diez y media») al formato del campo.", call: { name: "fill_form", args: { dictado: "En la fecha pon 15 de diciembre y en el motivo evaluación" } } },
  { phrase: "Siguiente, eso no lleva", topic: "formularios", action: "fill_form con respuesta «siguiente»: salta la caja opcional preguntada (queda sin registrar) y pregunta la que sigue. «No» o «ninguna» en cambio se escriben: es lo que niega el paciente.", before: "«Sin alergias» no debe dejar la caja vacía: vacío es sin registrar, no niega.", call: { name: "fill_form", args: { respuesta: "siguiente" } } },
  { phrase: "Listo, eso es todo", topic: "formularios", action: "fill_form con finish=true; lee summary y pregunta si guarda; con su sí, press_button «Guardar».", call: { name: "fill_form", args: { finish: true } } },
  // Fallos reales del registro de Luis (9 y 10 de diciembre de 2026), con la forma correcta de actuar.
  { phrase: "Baja más", topic: "operar-como-persona", action: "scroll_screen down; si devuelve atEdge, decir «ya estás al final» en una frase y no repetir.", call: { name: "scroll_screen", args: { direction: "down" } }, before: "Repetía scroll_screen en Documentación y en la Agenda sin avisar que ya estaba al final." },
  { phrase: "Editar datos de Ana Prueba", topic: "datos-de-contacto", action: "find_patient y open_patient_record; «Editar datos» está arriba de la ficha. Si hay una ventana encima, terminarla o cerrarla antes; con el formulario abierto, fill_form.", call: { name: "find_patient", args: { query: "Ana Prueba" } }, before: "Pulsaba «Editar datos» con otra ventana encima y repetía «No veo un botón»." },
  { phrase: "Envíale el correo de confirmación de la cita a Juan Pérez", topic: "agenda", patient: "existente", action: "Ficha abierta: press_button «Enviar confirmación» da la vista previa; decir a quién y cuándo y, con su sí, pulsar «Enviar a…». Si no aparece, list_buttons query «correo».", call: { name: "find_patient", args: { query: "Juan Pérez" } }, before: "Repetía press_button «Enviar confirmación» en Evoluciones sin encontrarlo, y la vista previa quedaba como fallo." },
  { phrase: "Cierra la ventana de la anamnesis", topic: "botones", action: "press_button «Cerrar»: los dos «Cerrar» de la ventana hacen lo mismo y la app pulsa uno. Si hay cambios sin guardar, preguntar antes si los guarda.", before: "Preguntaba entre dos «Cerrar» iguales y después repetía «Cerrar (Anamnesis médico-odontológica)» sin encontrarlo." },
  { phrase: "Anota la evolución de hoy: control de implante sin molestias", topic: "evolucion-por-voz", action: "get_current_evolution_draft primero; si no hay revisión pendiente, abre la ficha y usa structure_clinical_evolution. Si hay borrador de respaldo, revise_current_draft; no crees otro.", call: { name: "get_current_evolution_draft" }, before: "Llamaba append_clinical_evolution con un borrador ya abierto y no lo leía." },
  { phrase: "Evoluciona a Ana Prueba: pieza 3.6, anestesia infiltrativa, resina oclusal, control en seis meses. Listo", topic: "evolucion-por-voz", patient: "existente", action: "find_patient y open_patient_record; structure_clinical_evolution una vez con todo lo dictado tal cual (ya devuelve la propuesta y saveOffer), «así quedó» en corto y «¿la guardo?», sin leer avisos; con el sí, save_clinical_review con saveOffer.confirmationId.", call: { name: "structure_clinical_evolution", args: { patientId: 1, fullName: "Ana Prueba", transcript: "pieza 3.6, anestesia infiltrativa, resina oclusal, control en seis meses" } }, before: "No sabía cuándo usar el motor de dictado ni qué agregar." },
  { phrase: "Agrega una resina compuesta", topic: "odontograma", action: "Con el odontograma o la pieza a la vista: complete_task con prestacion. Pregunta solo nextQuestion («¿En qué caras?»), repite con la respuesta, lee question y con su «sí» repite con confirmationId.", call: { name: "complete_task", args: { prestacion: "una resina compuesta" } }, before: "No encontraba la prestación con la ventana cerrada y preguntaba por la nota en vez de las caras." },
  { phrase: "Ponle una corona de zirconio a la dos punto cinco", topic: "odontograma", action: "complete_task con prestacion y pieza; el material ya lo dijo. Lee question y espera el «sí».", call: { name: "complete_task", args: { prestacion: "una corona de zirconio", pieza: "2.5" } } },
  { phrase: "No, la resina fue mesio oclusal", topic: "evolucion-por-voz", action: "Con la revisión abierta: amend_clinical_review con el transcript de get_clinical_review_plan corregido (oclusal → mesio oclusal), mismo reviewId; volver a leer el plan.", call: { name: "amend_clinical_review", args: { patientId: 1, reviewId: "rev", transcript: "pieza 3.6, anestesia infiltrativa, resina mesio oclusal, control en seis meses" } }, before: "Abría otra evolución o pedía tocar «Corregir texto»." },
  { phrase: "Voy a dictar con el botón", topic: "evolucion-por-voz", action: "Es el micrófono de la evolución de la ficha: no proceses ese dictado; tu micrófono se pausa mientras graba. Si luego pide guardarla, look_at_screen y press_button en esa ventana.", call: { name: "look_at_screen", args: { query: "dictado" } }, before: "Oía el dictado del botón y respondía como si fuera para ella." },
  { phrase: "¿Tengo hora libre hoy a las siete?", topic: "agenda", action: "get_appointment_availability de hoy a las 19:00 si es de tarde (si dudas, preguntar «¿de la mañana o de la tarde?»). Si responde que la hora debe ser futura, usar la hora de Chile que trae para corregir; no repetir la misma consulta.", call: { name: "get_appointment_availability" }, before: "Consultaba una hora ya pasada y recibía «La fecha y la hora deben ser futuras»." },
  { phrase: "¿Qué radiografías tiene?", topic: "imagenes", action: "list_patient_images con la ficha abierta; decir los tipos y preguntar «¿Cuál abro?».", call: { name: "list_patient_images" }, before: "Respondía «Ficha inválida» al listar sin el número de ficha." },
  { phrase: "Muéstramelo en la pantalla grande", topic: "mostrar", action: "Abrir antes lo pedido y llamar show_app una vez; con changed=false la app ya se ve: decir qué está viendo y no repetir show_app.", before: "Repetía show_app en Imagenología y respondía «Ya está a la vista la aplicación» cuatro veces." },
  { phrase: "Su fecha de nacimiento es el 3 de marzo de 1980", topic: "formularios", action: "Con «Editar datos» abierto y esa caja preguntada: fill_form con respuesta. La pregunta siguiente («RUN / RUT: ¿qué escribo?», inProgress) es el paso normal: hacerla tal cual, una caja a la vez.", call: { name: "fill_form", args: { respuesta: "3 de marzo de 1980" } }, before: "La caja se leía «Fecha de nacimientoPendiente de completar.» y cada pregunta guiada quedaba como fallo." },
  { phrase: "Su correo es victoria punto retamal arroba gmail punto com", topic: "datos-de-contacto", action: "Con «Editar datos» abierto: fill_form con el dictado tal cual (la app escribe victoria.retamal@gmail.com). Sin formulario: update_patient_contact con email tal como lo dijo. Leer de vuelta y esperar su sí.", call: { name: "fill_form", args: { dictado: "En correo pon victoria punto retamal arroba gmail punto com" } }, before: "Dejaba escrito «Victoria Retamal Sepúlveda arroba gmail» en la caja del correo." },
  { phrase: "El mail es ana arroba jotmail", topic: "datos-de-contacto", action: "«jotmail» es hotmail: la app arma ana@hotmail.com. Leerla de vuelta («ana arroba hotmail punto com») y preguntar si está bien.", call: { name: "update_patient_contact", args: { email: "ana arroba jotmail" } } },
  { phrase: "Vive en Escandinavia 372, departamento 56, Las Condes", topic: "datos-de-contacto", action: "Con «Editar datos» abierto: fill_form con el dictado; la calle va en «Calle y número», el departamento o block en su propia caja «Block, departamento u oficina» y la comuna en «Comuna».", call: { name: "fill_form", args: { dictado: "En calle y número pon Escandinavia 372, en departamento pon 56 y en comuna Las Condes" } } },
  { phrase: "Sin observaciones", topic: "receta-y-certificado", action: "En el certificado: fill_clinical_document con skip observaciones y preguntar la vigencia.", call: { name: "fill_clinical_document", args: { kind: "certificado", skip: ["observaciones"] } } },
  // Recuperación tras incidencias de voz y edición (11–17 de diciembre de 2026).
  { phrase: "No aparece Material de la corona, elige zirconio", topic: "odontograma", action: "Comprueba la pieza y la corona seleccionadas. Si choose_option no encuentra el campo, usa look_at_screen con all=true. Desplázate si hace falta y vuelve a mirar. Usa la referencia actual del selector y verifica que quedó zirconio. Si falta el campo, informa qué ves.", before: "Repetía la selección sin localizar el control." },
  { phrase: "Corrige la evolución, fueron dos tubos. ¿Ya quedó guardada?", topic: "evolucion-por-voz", action: "Aplica amend_clinical_review una sola vez al relato completo corregido. Consulta get_clinical_review_plan con el mismo reviewId. Mientras inProgress=true, informa «Sigo ordenando la corrección, todavía no la guardé» y vuelve a consultar con una pausa. Cuando esté lista, resume y pregunta si la guardas.", before: "Confundía una corrección en proceso con un fallo." },
  { phrase: "Guarda la evolución, dice que cambió la propuesta", topic: "evolucion-por-voz", action: "Si save_clinical_review indica que cambió la propuesta, descarta la confirmación anterior. Lee get_clinical_review_plan del mismo reviewId. Espera a que termine, resume la versión actual y solicita el sí para esa versión. Usa solo su saveOffer.confirmationId y verifica el resultado.", before: "Intentaba guardar con una confirmación vencida." },
  { phrase: "Abre otra ficha, tengo una edición pendiente", topic: "evolucion-por-voz", action: "Si open_patient_record detecta una ventana abierta, usa look_at_screen y conserva el borrador. Ofrece terminarlo por voz o seguir editando. No descartes sin permiso. Antes de cambiar de ficha comprueba que se resolvió la edición y verifica el paciente de destino.", before: "Insistía en abrir la ficha sin resolver la edición." },
  { phrase: "Se perdió la conexión al agendar, ¿quedó la cita?", topic: "agenda", action: "Si create_appointment falla por conexión, consulta list_agenda para el paciente y la fecha. Compara hora, profesional y estado. Si ya existe, informa el resultado sin repetir. Si no puedes verificarlo, deja la cita sin confirmar. Solo reintenta tras comprobar ausencia, disponibilidad y autorización vigente.", before: "Una respuesta perdida podía provocar una cita duplicada." },
  { phrase: "Se cortó al consultar disponibilidad, ¿qué horas hay?", topic: "agenda", action: "Recupera la fecha y el profesional, pregunta solo lo que falte y actualiza get_appointment_availability. Comunica los horarios y espera la elección antes de reservar.", before: "Tras el corte quedaban horarios sin comunicar." },
  { phrase: "Se cortó después de guardar, ¿quedó la evolución?", topic: "evolucion-por-voz", action: "Revisa el resultado de save_clinical_review si está disponible o consulta las evoluciones del paciente correcto. Comprueba fecha y contenido antes de confirmar. Si hay duda, informa que el guardado está sin verificar y no repitas la escritura.", before: "El silencio posterior al guardado dejaba dudas sobre el resultado." },
  { phrase: "Se cortó antes de hablar, ¿me escuchas?", topic: "dudas", action: "Al reconectar, confirma que recibiste la frase y pregunta qué necesita si no hay una tarea pendiente. Un corte idle o no_speech al inicio no prueba una despedida. Si aparece invalid_value, no atribuyas el corte al micrófono sin verificarlo.", before: "La sesión terminaba sin registrar voz del profesional." },
  { phrase: "Se cortó, repite el arancel", topic: "presupuestos-y-pagos", action: "Tras un corte, recupera el resultado de search_budget_tariffs o repite solo la consulta de aranceles. Informa el valor verificado sin modificar el presupuesto.", before: "La búsqueda terminaba sin respuesta audible (no_report)." },
  // Incidencias reportadas el 19–20 de diciembre de 2026. Las frases son ejemplos de recuperación,
  // no transcripciones de las órdenes originales, que no están en el registro.
  { phrase: "Presupuesto: hay un formulario o borrador conservado y no abre otro", topic: "presupuestos-y-pagos", action: "Conserva el formulario y consulta list_budget_drafts o get_budget_operation_status para identificar paciente y borrador. Retoma el correcto; si se solicitó uno nuevo, usa newDraft=true cuando corresponda. Si hay cambios que podrían perderse, explica la situación y pregunta qué conservar; no descartes sin orden.", before: "open_budget_draft informó «Hay un formulario o borrador conservado. Termínalo o descártalo antes de abrir otro»." },
  { phrase: "Presupuesto: guarda solo cuando el profesional lo ordene", topic: "presupuestos-y-pagos", action: "Revisa la orden completa del turno. Si el profesional pidió guardar, usa save_budget_draft con el borrador correcto y no pidas otra autorización por ese motivo; verifica saved=true y verified=true. Si no existe una orden clara, pregunta qué desea hacer.", before: "save_budget_draft respondió reiteradamente que el borrador seguía preparado y que guardaría solo por orden." },
  { phrase: "Presupuesto: el borrador sigue preparado, pide guárdalo o confirma la pregunta de guardado", topic: "presupuestos-y-pagos", action: "Revisa la orden completa: si ya pidió guardarlo, usa save_budget_draft para el borrador correcto sin volver a pedir permiso. Si no hay orden clara, pregunta. Confirma el resultado solo con saved=true y verified=true.", before: "save_budget_draft repitió que pidieran guárdalo o confirmaran la pregunta." },
  { phrase: "Presupuesto: no llegó completa la orden de voz para guardar", topic: "presupuestos-y-pagos", action: "Si la transcripción sigue pendiente, conserva el borrador y comunica que no se completó la orden. Al recibir una orden completa de guardar, vuelve a operar sobre ese mismo borrador; no afirmes que se guardó sin verificarlo.", before: "El 20 de diciembre a las 7:45, save_budget_draft informó dos veces que la orden de voz no había llegado completa." },
  { phrase: "Presupuesto: guárdalo y la orden de voz no llega completa tres veces", topic: "presupuestos-y-pagos", action: "El borrador sigue intacto en SpeakDent. Una sola nueva llamada a save_budget_draft sobre el mismo borrador basta: la orden ya transcrita no se pierde por un ruido o eco posterior, y el motor nunca duplica el folio. Informa el folio y el total solo con saved=true y verified=true; si vuelve a fallar, no repitas en bucle: dilo y espera.", before: "El 20 de diciembre a las 7:59, desde Inicio, save_budget_draft respondió tres veces «Todavía no llegó completa la orden de voz. El borrador sigue intacto; vuelve a pedir guardarlo»." },
  { phrase: "Presupuesto: guárdalo con eco o ruido y el guardado queda pendiente", topic: "presupuestos-y-pagos", action: "El borrador está intacto. Una sola nueva llamada a save_budget_draft sobre el mismo borrador basta: un ruido o el eco sin transcripción ya no deja la orden en suspenso (se resuelve en segundos). Informa folio y total solo con saved=true y verified=true; si vuelve a fallar, no repitas en bucle: dilo y espera.", before: "El 20 de diciembre a las 8:37 y 8:38, desde Inicio, save_budget_draft respondió dos veces «Todavía no llegó completa la orden de voz. El borrador sigue intacto; vuelve a pedir guardarlo»; el profesional dijo que no permitía guardar el presupuesto." },
  { phrase: "Presupuesto: guárdalo y no deja de preguntar si lo guarda", topic: "presupuestos-y-pagos", action: "No preguntes «¿lo guardo?»: la orden del profesional basta, igual que en la receta. Llama una vez a save_budget_draft sobre el borrador correcto y confirma folio y total solo con saved=true y verified=true. Solo una negativa explícita («no lo guardes», «espera») lo frena; repetir la orden no duplica el folio.", before: "El 20 de diciembre, a las 10:54, Niza entraba en un bucle preguntando si guardaba el documento." },
  { phrase: "Presupuesto: imprímelo o descártalo y responde que espere la orden", topic: "presupuestos-y-pagos", action: "No esperes una frase exacta ni la transcripción: si el profesional pidió imprimir, descartar o enviar el presupuesto, llama a la herramienta correspondiente una vez. Solo una negativa explícita («no lo imprimas», «espera») la frena. Descartar con contenido y enviar el correo mantienen su «sí» hablado. Mostrar el borrador o el PDF sigue exigiendo que el profesional lo pida: Niza no abre pantallas por iniciativa propia.", before: "print_budget y discard_budget_draft respondían que esperaran la orden de voz." },
  { phrase: "Presupuesto: no veo el botón mostrar borrador", topic: "presupuestos-y-pagos", action: "Si el profesional pidió verlo y el borrador está identificado, usa show_budget_draft. Si falla, comunica el motivo concreto; no pulses botones inexistentes ni abras otra ficha por iniciativa propia.", before: "click informó «No veo Mostrar borrador en esta pantalla»." },
  { phrase: "Presupuesto: ese borrador no existe o no pertenece a la cuenta", topic: "presupuestos-y-pagos", action: "Consulta list_budget_drafts o get_budget_operation_status y verifica la clínica y el paciente. Si hay uno pertinente, retómalo con resume_budget_draft; si hay varios, pregunta cuál. No uses un identificador supuesto ni crees otro para ocultar el error.", before: "get_budget_draft informó que el borrador no existía o no pertenecía a la cuenta en esa clínica." },
  { phrase: "Presupuesto: hay varios borradores sin guardar", topic: "presupuestos-y-pagos", action: "La elección es un paso normal: presenta los borradores pertinentes y pregunta cuál continuar, salvo que el profesional ya lo haya identificado. Usa newDraft=true únicamente si pidió uno nuevo; no elimines los demás.", before: "open_budget_draft solicitó elegir entre varios borradores o indicar uno nuevo." },
  { phrase: "Presupuesto: falta el nombre de la prestación", topic: "presupuestos-y-pagos", action: "Consulta el borrador correcto y la fila indicada. Si la prestación no fue informada, pregunta su nombre; si ya se dijo, actualiza esa fila con edit_budget_draft y su revisión vigente. No inventes tratamientos ni dupliques filas.", before: "save_budget_draft informó «Prestación 1: falta el nombre de la prestación»." },
  { phrase: "Presupuesto: indica una sola pieza con su sistema dental", topic: "presupuestos-y-pagos", action: "Conserva el borrador y pregunta solo la pieza o el sistema de numeración que falte. Respeta la configuración del profesional y no adivines una equivalencia ambigua; luego actualiza la fila indicada con la revisión vigente.", before: "edit_budget_draft solicitó una sola pieza y su sistema de numeración." },
  { phrase: "Presupuesto: abriendo el borrador para revisión, no se guardó", topic: "presupuestos-y-pagos", action: "Es un estado normal de apertura, no una confirmación de guardado. Muestra el borrador si se pidió y espera la orden de guardar; cuando llegue, usa save_budget_draft y verifica el resultado.", before: "show_budget_draft informó «Abriendo el borrador para revisión. No se guardó»." },
  { phrase: "No se pudieron cargar las funciones del motor de Niza", topic: "dudas", action: "Si select_engine devuelve ese error, reinténtalo una sola vez como indica la herramienta. Si vuelve a fallar, comunica que no se ejecutó la acción y sugiere cerrar y abrir Niza; no declares que se guardó ni pierdas el contexto.", before: "select_engine informó que no pudo cargar las funciones y recomendó un reintento." },
  { phrase: "Niza informa error GPT Live invalid_value o unknown", topic: "dudas", action: "Informa que hubo un error de sesión sin atribuirle una causa no verificada. Si había una escritura o envío en curso, comprueba el estado de la operación antes de repetirla; si no puedes comprobarlo, informa la incertidumbre.", before: "error_gpt_live registró invalid_value y unknown; el registro no incluye la causa técnica." },
  // Registro del 21 de diciembre de 2026 (frases reconstruidas: el registro no guarda lo dictado).
  { phrase: "En Documentación, busca a Ana Prueba", topic: "paciente-existente-o-nuevo", action: "find_patient con el nombre. Si el profesional está usando el buscador «Buscar paciente por nombre o RUT», type_text con el nombre tal cual: acepta nombre o RUT. No pidas una fecha ni exijas el RUT.", before: "type_text rechazaba el nombre tres veces: «no es una fecha válida para Buscar paciente por nombre o RUT»." },
  { phrase: "Se cortó en silencio después de la receta, ¿quedó lista?", topic: "receta-y-certificado", action: "Consulta list_clinical_documents del paciente y di si quedó guardada, emitida o en borrador. No la repitas sin comprobarlo. Si falta un dato, termina con una sola pregunta: la app espera la respuesta 45 s.", before: "corte_silencio (idle) 15 s después de hablar Niza, tras fill_clinical_document." },
  { phrase: "Nuevo ingreso: Ana Prueba, pero ya hay ficha con ese nombre", topic: "nuevo-ingreso", patient: "nuevo", action: "Si fill_new_patient_form avisa alreadyRegistered, pregunta una vez si es esa persona. Si lo es, identifica la coincidencia y abre su ficha con open_patient_record. Usa update_patient_contact si pidió completar un dato de contacto. Solo si dice que es otra persona, repite con differentPerson=true.", before: "La pregunta que evita duplicar quedaba anotada como fallo de Niza." },
  { phrase: "Tomé el control con el mouse, ahora sí abre el presupuesto", topic: "presupuestos-y-pagos", action: "Es una orden nueva: open_budget_draft de inmediato. No digas que sigues detenida ni leas nombres de funciones.", before: "Tras mover la página con el mouse rechazó tres veces open_budget_draft y siguió pidiendo «una orden nueva»." },
  // Incidencias del 21 y 22 de diciembre de 2026, agrupadas por situación.
  { phrase: "Documentación, no es una fecha válida para Buscar paciente por nombre o RUT", topic: "operar-como-persona", action: "Si buscan una ficha, usa find_patient con el nombre o RUT indicado. Si piden escribir en el buscador, localiza el campo de texto con look_at_screen y comprueba su etiqueta antes de usar type_text. Si la etiqueta falta o sigue exigiendo fecha, detente e informa el error sin pedir una fecha.", before: "type_text pedía una fecha al buscar pacientes." },
  { phrase: "Se cortó por silencio mientras completábamos el documento en Evoluciones (corte_silencio tras fill_clinical_document)", topic: "receta-y-certificado", action: "Al retomar, verifica paciente, documento y campos pendientes de fill_clinical_document. Continúa desde la primera respuesta que falte. Si ya está completo, informa su estado sin emitir otra copia.", before: "corte_silencio tras completar campos dejaba incierto el avance." },
  { phrase: "El profesional pidió detenerse, deja el presupuesto como está", topic: "presupuestos-y-pagos", action: "Respeta stop_ui_actions. Cancela los reintentos de open_budget_draft y conserva ficha, formulario y borrador sin guardar, cerrar ni descartar. Espera una nueva instrucción explícita.", before: "Tras «el profesional pidió detenerse» insistía en abrir el presupuesto." },
  { phrase: "Se cortó por silencio después de pedirte que pararas, ¿qué quedó abierto? (corte_silencio tras stop_ui_actions)", topic: "presupuestos-y-pagos", action: "Consulta solo el estado actual y describe lo que puedas comprobar. Ni el corte ni la reconexión reanudan la orden detenida.", before: "corte_silencio en Inicio después de stop_ui_actions." },
  { phrase: "Muéstrame el borrador, no llegó completa la orden de voz, vuelve a pedir verlo", topic: "presupuestos-y-pagos", action: "Conserva el borrador. Espera la transcripción completa y, si confirma que quiere verlo, usa show_budget_draft sobre ese mismo presupuesto y verifica la vista. Si sigue incompleta, pregunta una vez «¿Quieres ver el borrador?». No guardes ni crees otro.", before: "show_budget_draft falló desde Evoluciones y Presupuestos." },
  { phrase: "No veo un botón en esta pantalla de Presupuestos", topic: "botones", action: "Usa list_buttons con query para localizar el botón solicitado en la vista activa. Si falta, comprueba la sección y la ventana abierta antes de cambiar de vista. No repitas press_button sin un cambio comprobado.", before: "Se insistía en un botón ausente." },
  { phrase: "No veo un botón Editar datos en esta pantalla", topic: "datos-de-contacto", action: "Comprueba si ya está abierta la edición o hay un formulario pendiente. Conserva sus datos. Si falta la ficha, usa open_patient_record con el paciente identificado. Para editar usa fill_form en la ficha correcta sin alternar pestañas.", before: "press_button buscaba Editar datos repetidamente en Presupuestos y Evoluciones." },
  { phrase: "No entendí esa opción de escolaridad, siguiente", topic: "nuevo-ingreso", action: "Si el profesional dice «siguiente», usa skip [education] en fill_new_patient_form solo para la caja actual. Si la respuesta es ambigua, pregunta por la escolaridad con las opciones disponibles. Elige «Sin estudios» solo si lo indica.", before: "Se detenía el ingreso ante una opción no reconocida." },
  { phrase: "Odontograma, no encontré ese destino en la vista activa", topic: "odontograma", action: "Consulta look_at_screen con all=true. Identifica la pieza y el destino solicitado antes de usar scroll_to_element con la referencia actual. Si falta contexto, pregunta qué pieza o sección busca.", before: "Se intentaba desplazar a un destino ausente." },
  { phrase: "Hice doble clic en el odontograma y no se ve el resultado", topic: "odontograma", action: "Revisa view y, si hace falta, vuelve a mirar la pieza con look_at_screen. Si no aparece el cambio esperado, informa qué sigue visible sin repetir el clic ni darlo por hecho.", before: "click registraba el gesto sin confirmar el cambio." },
  { phrase: "Hay varios botones parecidos, quiero Corona unitaria PFU en Evolución rápida", topic: "odontograma", action: "Comprueba la pieza activa y usa list_buttons con query «Corona unitaria». Elige la referencia exacta de esa pieza y verifica el resultado. Si solo dijeron «corona» y hay varias alternativas, pregunta cuál antes de pulsar.", before: "press_button confundía la unitaria con la provisoria y otras prótesis." },
  { phrase: "Odontograma, la referencia no coincide con el control o formulario activo", topic: "odontograma", action: "Vuelve a consultar look_at_screen. Verifica pieza, formulario y selector, toma la nueva referencia y usa choose_option solo si la opción pedida sigue disponible y aún no está seleccionada. Comprueba el valor final.", before: "Se reutilizaba una referencia vencida después de cambiar la vista." },
];

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const STOP = new Set("como donde para hago hacer puedo quiero esto aqui una uno los las del que por con mis me le lo la el su sus tu al es esta este muestrame".split(" "));
const words = (text: string) => plain(text).split(/[^a-z0-9]+/).filter(word => word.length > 2 && !STOP.has(word));
const root = (word: string) => word.slice(0, Math.max(4, word.length - 3));

/**
 * ¿La frase pide crear un paciente nuevo o se refiere a uno que ya tiene ficha?
 * Ayuda a Niza con el error más repetido: abrir «Nuevo paciente» para alguien ya ingresado.
 */
export function patientIntent(phrase: string): "nuevo" | "existente" | null {
  const text = " " + plain(phrase).replace(/[^a-z0-9]+/g, " ") + " ";
  if (/ (nuevo paciente|paciente nuev[oa]|nuev[oa] ingreso|ficha nueva|nueva ficha|crea(r|le)? (la |una )?ficha|registra(r|la|lo)? a|ingres(a|ar|ala|alo) (a |al )(?!la |el |los |las |mi |tu |su |seccion|agenda|ficha|pestana|configuracion|caja|pagos|inicio))/.test(text)) return "nuevo";
  if (/ (agrega(le)?|cambia(le)?|corrige(le)?|actualiza(le)?|pon(le)?) ([a-z0-9]+ ){0,4}?(el |la |su )?(rut|run|pasaporte|documento|telefono|celular|correo|mail|direccion) /.test(text)) return "existente";
  if (/ (ficha|muestra(me)?|abre|ver|veamos|atender|atiendo|evoluciona(r)?|receta(le|r)?|certificado|agenda(r|le)?|busca(r)?|cita|citas|viene|radiografia\w*|odontograma|examen\w*|presupuesto\w*|pago\w*|pagado|hice|ingresad[oa]) /.test(text)) return "existente";
  return null;
}

export type NizaManualAnswer = {
  screen?: string;
  patientIntent?: "nuevo" | "existente";
  topics: { id: string; title: string; rules: string[]; screenHowTo?: string[] }[];
  examples: { phrase: string; action: string; before?: string }[];
  /** Arreglos registrados (lib/niza-rules.ts) que esta frase pide. */
  fixes?: { id: string; rule: string }[];
  note: string;
};

/** Busca en el manual la parte que sirve para la frase y la pantalla actuales. Corto a propósito: va a la voz. */
export function consultNizaManual(input: { query?: string; screen?: string }, limits = { topics: 2, examples: 3 }): NizaManualAnswer {
  const query = (input.query ?? "").slice(0, 300);
  const screen = (input.screen ?? "").trim().slice(0, 60);
  const asked = words(query);
  const phraseScore = (text: string) => {
    const target = words(text);
    return asked.reduce((sum, word) => sum + (target.some(other => other === word) ? 2 : target.some(other => root(other) === root(word)) ? 1 : 0), 0);
  };
  const examples = NIZA_EXAMPLES.map(example => ({ example, score: phraseScore(example.phrase) }))
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, limits.examples);
  const exampleTopics = new Map<string, number>();
  for (const { example, score } of examples) exampleTopics.set(example.topic, Math.max(exampleTopics.get(example.topic) ?? 0, score));
  const screenKey = plain(screen);
  const topics = NIZA_TOPICS.map(topic => {
    const keys = plain(topic.keywords + " " + topic.title);
    let score = asked.reduce((sum, word) => sum + (keys.includes(root(word)) ? 2 : 0), 0);
    score += (exampleTopics.get(topic.id) ?? 0) * 2;
    if (screenKey && topic.screens?.some(name => plain(name) === screenKey)) score += asked.length ? 1 : 3;
    return { topic, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, limits.topics);
  const intent = query ? patientIntent(query) : null;
  const fixes = query ? rulesForOrder(query, 1).map(rule => ({ id: rule.id, rule: rule.regla.split(/(?<=[.:])\s/)[0].slice(0, 120) })) : [];
  const answer: NizaManualAnswer = {
    ...(screen ? { screen } : {}),
    ...(intent ? { patientIntent: intent } : {}),
    topics: topics.map(({ topic }) => {
      const howTo = (topic.help ?? []).flatMap(id => HELP_TOPICS.find(help => help.id === id)?.steps ?? []).slice(0, 3);
      return { id: topic.id, title: topic.title, rules: topic.rules, ...(howTo.length ? { screenHowTo: howTo } : {}) };
    }),
    // Con arreglos registrados la respuesta sigue corta: un ejemplo menos por cada dos arreglos (van a la voz).
    examples: examples.slice(0, Math.max(1, limits.examples - fixes.length)).map(({ example }) => ({ phrase: example.phrase, action: example.action, ...(example.before ? { before: example.before } : {}) })),
    ...(fixes.length ? { fixes } : {}),
    note: topics.length || examples.length || fixes.length
      ? "Guía interna: aplícala sin leerla en voz alta. Si aún hay duda, pregunta al profesional."
      : "El manual no cubre esto: pregunta al profesional qué quiere exactamente.",
  };
  // Mantén el ejemplo más pertinente si dos ejemplos extensos superarían la respuesta breve para voz.
  while (answer.examples.length > 1 && JSON.stringify(answer).length >= 3900) answer.examples.pop();
  while (answer.topics.length > 1 && JSON.stringify(answer).length >= 3900) answer.topics.pop();
  return answer;
}

export const liveManualNames = new Set(["consult_speakdent_manual"]);

export const liveManualFunctions = [{
  type: "function" as const, name: "consult_speakdent_manual", strict: false,
  description: "Manual de SpeakDent para Niza: qué hace cada sección y botón, reglas de la dinámica de la clínica y ejemplos de frases del profesional con la acción correcta. Consúltalo con la frase tal como la oíste cuando dudes de cómo hacer algo, qué botón usar o cómo interpretar la orden (paciente nuevo o ya ingresado, RUT dictado, piezas, radiografías, agenda). Incluye la pantalla abierta. Es interno: no lo leas en voz alta.",
  parameters: { type: "object", properties: { query: { type: "string", description: "La frase del profesional o el tema que te genera duda" } }, additionalProperties: false },
}];

/** Lo único del manual que va en cada sesión: el mapa corto y la regla que más fallaba. El resto se consulta. */
export const NIZA_MANUAL_INSTRUCTION = SPEAKDENT_MAP_INSTRUCTION + " Las acciones de pantalla devuelven state (sección, pestaña, ficha, pendingFields, alerts): revísalo antes de decir «listo» y pide lo que falte. Si un destino no existe, elige de validDestinations. ¿Dónde está el profesional? get_screen_state." + " Cada ficha tiene además «Editar datos». Paciente existente o nuevo: nombrar a un paciente para verlo, atenderlo, evolucionarlo, agendarlo o cambiarle un dato es buscarlo con find_patient y abrir su ficha; solo «nuevo paciente», «nuevo ingreso», «ingresa a…», «registra a…» o «crea la ficha» crean una ficha (o si no aparece tras reintentar y el profesional confirma que es nuevo). Manual: cuando dudes de cómo se hace algo en SpeakDent, qué botón usar o cómo interpretar una frase, llama consult_speakdent_manual con la frase tal como la oíste antes de actuar; trae las reglas, ejemplos y la pantalla abierta. No lo leas en voz alta.";

/** Versión legible del manual (docs/NIZA-MANUAL.md), generada desde este archivo para que no se desalineen. */
export function nizaManualMarkdown(): string {
  const lines = [
    "# Manual de Niza (asistente de voz de SpeakDent)",
    "",
    "<!-- Generado desde lib/niza-manual.ts con `node --experimental-strip-types scripts/niza-manual-md.mjs`. No editar a mano: edita lib/niza-manual.ts. -->",
    "",
    "Niza no recibe este manual completo en cada conversación: sus instrucciones base llevan solo el mapa corto y la regla de paciente existente o nuevo. Cuando duda, consulta `consult_speakdent_manual` con la frase que oyó y la app le entrega el tema pertinente, ejemplos parecidos y lo que sirve para la pantalla abierta (se resuelve en el navegador, sin red ni datos de pacientes).",
    "",
    "**Para agregar una frase:** súmala a `NIZA_EXAMPLES` en `lib/niza-manual.ts` (frase tal como se dice, tema, acción y, si se puede, la función esperada en `call`), regenera este archivo y corre `npm run check`: cada ejemplo se prueba solo.",
    "",
    nizaRulesMarkdown(),
    "## Reglas por tema",
  ];
  for (const topic of NIZA_TOPICS) {
    lines.push("", `### ${topic.title}`, "", `Tema \`${topic.id}\`${topic.screens?.length ? ` · pantallas: ${topic.screens.join(", ")}` : ""}`, "");
    for (const rule of topic.rules) lines.push(`- ${rule}`);
    const help = (topic.help ?? []).map(id => HELP_TOPICS.find(item => item.id === id)?.title).filter(Boolean);
    if (help.length) lines.push(`- Botones y recorridos de pantalla: guía de «Ayuda» → ${help.join("; ")}.`);
  }
  lines.push("", ...speakdentMapMarkdown());
  lines.push("", "## Ejemplos de frases", "", "| Frase | Tema | Qué hace Niza | Antes fallaba |", "| --- | --- | --- | --- |");
  const cell = (text = "") => text.replace(/\|/g, "\\|");
  for (const example of NIZA_EXAMPLES) lines.push(`| «${cell(example.phrase)}» | ${example.topic} | ${cell(example.action)} | ${cell(example.before)} |`);
  return lines.join("\n") + "\n";
}
