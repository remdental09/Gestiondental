/**
 * Guía de uso de SpeakDent. Es la única fuente del botón «Ayuda»: la IA responde solo con estos temas.
 * Los nombres entre «» son los textos visibles en pantalla (tests/ayuda.test.mjs comprueba que existan).
 * Al cambiar un botón o un recorrido, actualiza aquí su tema.
 */
import { isStaffRole, navAllowed, tabAllowed } from "./role-policy.ts";

export type HelpGo = { section: string } | { tab: string; label: string };
export type HelpTopic = {
  id: string;
  title: string;
  /** Palabras con las que un dentista suele preguntar por esto. */
  keywords: string;
  steps: string[];
  /** A dónde lleva el botón «Llévame ahí». */
  go?: HelpGo;
  /** Solo para quien escribe en la ficha clínica (no recepción ni asistente). */
  clinical?: boolean;
  /** Roles de apoyo que ven la sección pero no pueden hacer esto. */
  notFor?: ("recepcion" | "asistente")[];
};

const tab = (value: string, label: string): HelpGo => ({ tab: value, label });

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "moverse", title: "Moverme por la aplicación y buscar un paciente", keywords: "menu inicio volver buscar paciente ficha abrir donde esta llegar rut telefono",
    steps: ["Las secciones están en el menú de la izquierda; en el celular, arriba.", "Para abrir una ficha usa el buscador de arriba (nombre, RUT o teléfono). También se abre con Ctrl K o la tecla /.", "«Inicio» y «Volver», arriba, te devuelven donde estabas."],
    go: { section: "Pacientes" },
  },
  {
    id: "paciente-nuevo", title: "Ingresar un paciente nuevo o corregir sus datos", notFor: ["asistente"], keywords: "nuevo paciente crear registrar ingresar datos editar telefono correo direccion",
    steps: ["En «Inicio» o «Pacientes» toca «Nuevo paciente», completa los datos y guarda. Solo se exigen el nombre y un apellido; lo que falte queda advertido y se completa después.", "Para corregir datos, abre la ficha y toca «Editar datos».", "Si el paciente ya llenó su preingreso, elígelo dentro del mismo formulario y revísalo antes de guardar."],
    go: { section: "Pacientes" },
  },
  {
    id: "preingreso", title: "Que el paciente llene sus datos antes de la atención (preingreso)", notFor: ["asistente"], keywords: "preingreso formulario qr sala de espera enviar enlace datos paciente whatsapp imprimir",
    steps: ["En «Inicio» o «Pacientes» abre el botón «Preingreso».", "«Enviar formulario al paciente» crea un enlace o QR personal; «Sala de espera» despliega el QR permanente y opciones para copiar, compartir por WhatsApp, descargar o imprimir.", "Lo que envíen aparece en «Preingresos recibidos»: revísalo y guarda la ficha.", "«Listado de envíos» muestra cada formulario que salió, a qué correo, cuándo y si el paciente ya respondió."],
    go: { section: "Pacientes" },
  },
  {
    id: "exportar-importar", title: "Descargar fichas o traerlas desde otro sistema", notFor: ["recepcion", "asistente"], keywords: "exportar importar descargar json markdown drive dentalink dentalsoft excel csv migrar",
    steps: ["Para descargar: «Pacientes» → «Exportar / Importar» → «Descargar fichas (JSON)» o «Descargar en Markdown».", "Desde Drive: en el mismo botón, «Importar fichas desde Drive».", "Desde otra plataforma (archivo .zip o .csv): «Configuración» → «Importar desde otra plataforma». Revisa el resumen y confirma."],
    go: { section: "Pacientes" },
  },
  {
    id: "dictar", title: "Dictar una evolución", keywords: "dictar dictado voz microfono hablar evolucion grabar atencion ia", clinical: true,
    steps: ["Abre la ficha del paciente y toca «Dictar» en la barra de arriba. Desde «Inicio» también puedes usar «Dictar» y decir el nombre o RUT.", "Toca el botón «Dictar», habla libre (di «punto» o «punto aparte» para separar frases) y toca «Detener». Máximo 4 minutos por grabación; con «Añadir al dictado» sigues.", "Espera a que la IA transcriba y corrija; no guardes mientras dice que está corrigiendo.", "Revisa la nota, las piezas y las prestaciones. Al guardar aparece «Esto va a cambiar en el odontograma»: toca «Aceptar y guardar» o «Guardar sin cambiar».", "Con «Sin voz» o «Con voz» eliges si la app te habla. Nada se guarda sin tu confirmación."],
    go: tab("evoluciones", "Evoluciones"),
  },
  {
    id: "escribir-evolucion", title: "Escribir una evolución a mano", keywords: "escribir evolucion manual nota registro anadir teclado corregir con ia", clinical: true,
    steps: ["En la ficha, pestaña «Evoluciones», toca «Añadir registro».", "Escribe el registro. «Corregir con IA» mejora la redacción y «Dictar con IA» permite completarlo hablando.", "Toca «Guardar» y revisa los cambios que propone para el odontograma."],
    go: tab("evoluciones", "Evoluciones"),
  },
  {
    id: "rectificar", title: "Rectificar, corregir o eliminar un dictado o una evolución", keywords: "rectificar corregir error editar modificar borrar eliminar anular equivoque dictado mal", clinical: true,
    steps: ["Antes de guardar: toca el texto de la nota propuesta y corrígelo libremente, o corrige la transcripción y usa «Volver a corregir texto».", "Ya guardada: en «Evoluciones» abre la evolución y toca «Editar»; cambia título o texto y «Guardar cambios». El odontograma no cambia solo: revísalo si corregiste piezas.", "Para sacarla: «Eliminar evolución». Elige anular (queda tachada con motivo y fecha) o quitarla de la ficha, y confirma.", "Solo puedes cambiar las evoluciones que escribiste tú."],
    go: tab("evoluciones", "Evoluciones"),
  },
  {
    id: "odontograma", title: "Completar el odontograma", keywords: "odontograma pieza diente cara caries obturacion resina sellante corona implante ausente marcar estado temporal mixta", clinical: true,
    steps: ["En la ficha abre «Odontograma» y toca una pieza. En el computador, doble clic la abre en grande; en el celular, primero eliges el cuadrante.", "En «Estado general» marca, por ejemplo, corona, implante o ausente.", "En cada cara elige «Estado de superficie» (sin lesión, caries, obturación, sellante) y su material o profundidad. Se guarda en la ficha al cambiarlo.", "Arriba del odontograma eliges la dentición permanente, mixta o temporal.", "También se completa desde las evoluciones: al guardar una, acepta los cambios propuestos."],
    go: tab("odontograma", "Odontograma"),
  },
  {
    id: "pieza", title: "Dictar, escribir o ver el historial de una pieza", keywords: "pieza historial dictar esta pieza plan tratamiento realizado evolucionar diente", clinical: true,
    steps: ["En «Odontograma» toca la pieza.", "«Evolucionar por voz» te guía por voz: diagnóstico y luego plan o tratamiento realizado. Elige antes si queda pendiente o se hizo hoy. «Escribir a mano» hace lo mismo escribiendo.", "«Evolucionar por prestaciones preconfiguradas» permite elegir una prestación frecuente, revisar la fecha y confirmar el registro; toca «?» para ver la explicación.", "«Ver historial de la pieza» muestra lo ocurrido en ella con sus fechas."],
    go: tab("odontograma", "Odontograma"),
  },
  {
    id: "periodontograma", title: "Llenar el periodontograma", keywords: "periodontograma periodontal sondaje sangrado margen furcacion movilidad epb gingival encia", clinical: true,
    steps: ["En la ficha abre «Periodontograma». Un clic selecciona la pieza y doble clic la abre en grande.", "Para dictar: «Dictar periodontograma completo» (parte en la 1.8) o marca una pieza y usa «Dictar solo la pieza».", "Toca «Autorizar pieza» y responde cada sitio de mesial a distal; luego la otra cara.", "También puedes escribir las medidas en el formulario.", "Termina con «Guardar examen periodontal»."],
    go: tab("periodontograma", "Periodontograma"),
  },
  {
    id: "presupuesto", title: "Hacer un presupuesto", notFor: ["asistente"], keywords: "presupuesto plan tratamiento cotizacion prestaciones fases descuento crear dictar",
    steps: ["Abre la ficha y la pestaña «Presupuestos» (o la sección «Presupuestos» y elige el paciente).", "«Añadir plan» lo armas a mano: prestaciones, piezas o zona, fases, valores y descuento. «Presupuesto rápido» (dentistas) lo arma desde lo que dictas; revisa y toca «Crear presupuesto».", "«Crear alternativa» guarda otra opción; «Establecer como principal» la deja como el plan que recibe pagos."],
    go: tab("presupuestos", "Presupuestos"),
  },
  {
    id: "presupuesto-avance", title: "Entregar el presupuesto, marcar avance y registrar pagos", notFor: ["asistente"], keywords: "pdf imprimir enviar correo avance iniciada terminada pago abono saldo deuda alta diseno",
    steps: ["En el plan toca «Ver PDF / Imprimir»: ves la vista previa, ajustas el diseño y usas «Descargar PDF» o «Enviar al correo del paciente».", "Marca cada prestación como Pendiente, Iniciada o Terminada; el estado del plan cambia solo.", "Para cobrar usa «Registrar pago o abono», elige monto, medio de pago y confirma.", "Si la caja está abierta, los cobros de las fichas entran solos en «Caja»."],
    go: tab("presupuestos", "Presupuestos"),
  },
  {
    id: "aranceles", title: "Poner tus precios y crear prestaciones propias", keywords: "arancel aranceles precios valores prestacion crear propia codigo reajustar reajuste ipc porcentaje subir", clinical: true,
    steps: ["Abre «Aranceles», busca la prestación y escribe tu precio.", "Con «Crear prestación» agregas una propia; queda en «Mis prestaciones».", "Con «Reajustar todos los precios» subes o bajas todo el arancel en un porcentaje (por ejemplo, el IPC); ves cómo queda antes de aplicar y se puede deshacer.", "La misma lista está en la pestaña «Aranceles» de la ficha para agregar prestaciones al presupuesto del paciente."],
    go: { section: "Aranceles" },
  },
  {
    id: "agenda", title: "Agendar, mover y confirmar citas", keywords: "agenda cita hora agendar bloquear box confirmar whatsapp semana calendario prioritaria vip estrella recordar",
    steps: ["Abre «Agenda». Con «Día por box» toca una hora libre de una columna para agendar o bloquear; elige el paciente (o «+ Paciente nuevo») y «Agendar cita».", "«Semana» muestra la semana completa: toca un día para agendar en esa fecha. La asistente solo marca los estados de llegada y atención; agendar es de recepción y dentistas.", "Para destacar una cita, al agendar toca «Marcar como prioritaria (VIP)» (o usa «Editar» o la estrella de una cita ya agendada) y elige cuántos días antes avisar. El aviso aparece en Inicio y Agenda; además llega como notificación de Google Calendar (si está conectado y permite escribir; hasta 28 días antes) y en un correo en la mañana (si conectaste tu correo de envío). «★ Prioritarias» las reúne y «Ya está listo» apaga el aviso.", "En la cita usa «Pedir confirmación por WhatsApp»: se abre el mensaje listo para que lo envíes. Lleva un enlace para que el paciente confirme o anule; la agenda se actualiza sola y, si anula, la hora no se borra: tú decides qué hacer."],
    go: { section: "Agenda" },
  },
  {
    id: "google-calendar", title: "Conectar Google Calendar y avisos por correo", notFor: ["recepcion", "asistente"], keywords: "google calendar conectar correo confirmacion recordatorio agenda tecnico semana",
    steps: ["En «Agenda», vista «Semana», abre «Calendarios, correos y envío de la agenda» y toca «Conectar con Google». Marca solo los calendarios de la clínica.", "En la misma zona se elige el correo para confirmar citas a pacientes y el envío de la agenda semanal al personal técnico.", "Solo el dueño o administrador de la clínica cambia estas conexiones."],
    go: { section: "Agenda" },
  },
  {
    id: "controles", title: "Programar controles", notFor: ["asistente"], keywords: "control controles seguimiento reevaluacion llamar proximo",
    steps: ["En la ficha usa «Programar próxima cita», elige fecha y hora y toca «Guardar y agendar control».", "La sección «Controles» muestra los próximos y permite anotar el contacto."],
    go: { section: "Controles" },
  },
  {
    id: "caja", title: "Abrir y cerrar la caja", keywords: "caja apertura cierre arqueo gasto efectivo",
    steps: ["En «Caja» cuenta el efectivo, escríbelo y toca «Abrir caja».", "Usa «Anotar gasto» o «Ingresar efectivo» durante el día.", "Al terminar, «Cerrar caja»: escribe lo contado, el fondo que dejas y «Confirmar cierre»."],
    go: { section: "Caja" },
  },
  {
    id: "documentos", title: "Recetas, órdenes, certificados y consentimientos", keywords: "receta orden certificado consentimiento documento firmar emitir qr pdf imprimir whatsapp", clinical: true,
    steps: ["Abre «Documentación» y busca al paciente (o toca «Documentación» dentro de su ficha).", "Elige el tipo de documento, complétalo y usa «Guardar borrador» o «Emitir con QR».", "En el certificado puedes dictarlo o escribirlo; «Mejorar redacción con IA» es opcional y «Volver a mi texto» lo deshace.", "Ya emitido puedes imprimirlo o usar «Enviar PDF por correo» o «Enviar PDF por WhatsApp».", "El consentimiento se firma en pantalla («Firmar ahora en pantalla») o con «Enviar por correo para firmar»."],
    go: { section: "Documentación" },
  },
  {
    id: "firma", title: "Mi firma, mi timbre y mis datos", keywords: "firma timbre perfil datos titulo especialidad subir foto", clinical: true,
    steps: ["Toca tu nombre arriba a la derecha para abrir «Mi perfil».", "Ahí corriges tus datos y subes o dibujas «Mi firma» y «Mi timbre»; cambiarlos puede pedir un código a tu correo.", "Los datos de la clínica se editan tocando su nombre arriba en el menú."],
  },
  {
    id: "anamnesis", title: "Registrar la anamnesis y alergias", keywords: "anamnesis alergias antecedentes medicamentos entrevista", clinical: true,
    steps: ["En la ficha toca el botón «Anamnesis».", "Puedes llenarla a mano, usar «Dictar anamnesis», «Comenzar entrevista» (con autorización del paciente) o «Armar desde evoluciones».", "Revisa y toca «Guardar anamnesis»."],
    go: tab("evoluciones", "Evoluciones"),
  },
  {
    id: "imagenes", title: "Subir radiografías, fotos y capturas", keywords: "imagen radiografia foto subir cbct capturadora blue sky pdf",
    steps: ["En la ficha abre «Imagenología» y toca «Subir imagen». Si quieres, elige antes la pieza en el odontograma pequeño.", "Para capturar desde Blue Sky Plan en Windows: «Descargar capturadora», instálala y toca «Conectar capturadora»."],
    go: tab("imagenes", "Imagenología"),
  },
  {
    id: "cadcam", title: "Guardar escaneos 3D y diseños CAD/CAM", notFor: ["recepcion", "asistente"], keywords: "cad cam escaner intraoral stl ply obj exocad 3shape diseno corona puente guia impresion 3d modelo",
    steps: ["En la ficha abre «CAD/CAM»; tiene dos partes: «Escaneos» y «Diseños».", "Toca «Subir escaneo» o «Subir diseño», elige el archivo (STL, PLY, OBJ, ZIP… hasta 90 MB) y completa los datos: arcada y escáner, o trabajo, programa, piezas y estado.", "Elige dónde guardarlo: en la app (usa tu espacio) o en tu Google Drive (no lo usa; se conecta en Configuración). Desde un computador también puedes subir una carpeta completa, como la de exocad, enlazar una carpeta que ya tienes en Drive o, con «Elegir de mi Drive», vincular archivos sueltos de tu Drive sin copiarlos.", "Con «Ver en 3D» giras y acercas el modelo (STL, PLY y OBJ); los demás formatos se descargan. Con el lápiz corriges los datos."],
    go: tab("cadcam", "CAD/CAM"),
  },
  {
    id: "imagenologia-recibida", title: "Subir o recibir por correo informes y radiografías", notFor: ["recepcion", "asistente"], keywords: "informe radiologico radiografia correo reenviar iphone pdf tomografia centro radiologico imagenologia",
    steps: ["Desde tu equipo: en «Imagenología recibida» toca «Subir archivo» y elige el PDF, JPG o PNG. Por correo: reenvíalo a informes@speakdent.cl; puede ser el correo con que ingresas o otro que agregues y confirmes con un código en «Imagenología recibida».", "Abre «Imagenología recibida»: la IA completa centro, radiólogo, fecha y examen. Elige el paciente y toca «Asignar»."],
    go: { section: "Imagenología recibida" },
  },
  {
    id: "examenes-recibidos", title: "Subir o recibir por correo exámenes, pases y dispositivos médicos", notFor: ["recepcion", "asistente"], keywords: "examen medico laboratorio pase interconsulta certificado medico enfermera inr hemograma correo reenviar pdf dispositivo etiqueta foto",
    steps: ["Desde tu equipo: en «Exámenes, pases y dispositivos médicos» toca «Subir examen», «Subir pase» o «Subir dispositivo médico» y elige el PDF, JPG o PNG (si te llegó por WhatsApp, guárdalo primero en Fotos o Archivos). Por correo: reenvíalo a informes@speakdent.cl.", "Abre «Exámenes, pases y dispositivos médicos»: la IA completa centro, profesional, fecha, examen o motivo y copia la conclusión o las indicaciones. Revisa contra el archivo, elige el paciente y toca «Asignar».", "Queda en la ficha, en «Imagenología», rama «Exámenes, pases y dispositivos». Si algo cayó en «Imagenología recibida», cámbiale el tipo a «Examen médico», «Pase médico» o «Dispositivo médico».", "La foto de un dispositivo médico, al asignarla, se añade sola a «Productos» de la ficha con lo leído en la etiqueta. Toca «Ver y dar indicaciones», compárala con la foto y guarda. Si se asignó como examen, ábrela en «Imagenología» y toca «Es un dispositivo médico: pasar a Productos»."],
    go: { section: "Exámenes y pases" },
  },
  {
    id: "productos", title: "Registrar productos e implantes usados (trazabilidad)", keywords: "producto etiqueta qr lote serie implante injerto trazabilidad implantologia", clinical: true,
    steps: ["En la ficha, pestaña «Productos», usa «Escanear etiqueta» o «Tomar foto del producto»; revisa lo leído, sobre todo lote y serie, y guarda.", "En «Implantología» toca un diente para abrir su implante, sus etapas e imágenes."],
    go: tab("productos", "Productos"),
  },
  {
    id: "especialidades", title: "Endodoncia y ortodoncia", keywords: "endodoncia endograma conducto longitud ortodoncia control arco", clinical: true,
    steps: ["Endodoncia: pestaña «Endodoncia» (o desde la pieza, «Abrir endograma»). Registra conductos, sesiones, radiografías y controles a mano.", "Ortodoncia: pestaña «Ortodoncia» → «Iniciar plan de ortodoncia» y luego registra cada control."],
    go: tab("endodoncia", "Endodoncia"),
  },
  {
    id: "equipo", title: "Invitar a mi equipo y configurar la clínica", notFor: ["recepcion", "asistente"], keywords: "equipo invitar recepcion asistente dentista colaborador box profesionales configuracion acceso",
    steps: ["Abre «Configuración» → «Equipo de la clínica» → «Invitar a alguien del equipo», con su correo y su rol.", "Le llega un correo con «Aceptar invitación»: entra con ese mismo correo (Google o código) y queda dentro de la clínica con su rol.", "En «Configuración» también están los profesionales, los box y el formato de presupuesto."],
    go: { section: "Configuración" },
  },
  {
    id: "respaldo-sesion", title: "Respaldo en Drive y cierre de sesión", notFor: ["recepcion", "asistente"], keywords: "respaldo drive copia seguridad sesion cerrar computador ajeno",
    steps: ["El aviso de «Respaldo automático activo» indica que las fichas se copian en tu Drive; si falta, toca «Conectar Google Drive».", "«Cerrar sesión» está arriba a la derecha. En «Mi perfil» puedes «Cerrar sesión en todos los equipos»."],
  },
  {
    id: "contacto", title: "Pedir soporte o reportar un problema", keywords: "soporte contacto problema error falla sugerencia contactanos",
    steps: ["Toca «Contáctanos», abajo en el menú, y escribe qué necesitas."],
  },
];

/** Temas que puede ver cada rol: nunca se explica a recepción o asistente algo que su cuenta no abre. */
export function topicsFor(role: string | null | undefined): HelpTopic[] {
  return HELP_TOPICS.filter(topic => {
    if (!isStaffRole(role)) return true;
    if (topic.clinical || topic.notFor?.includes(role)) return false;
    if (!topic.go) return true;
    return "section" in topic.go ? navAllowed(role, topic.go.section) : tabAllowed(role, topic.go.tab);
  });
}

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const STOP = new Set("como donde para hago hacer puedo quiero esto aqui llego una uno los las del que por con mis".split(" "));

/** Búsqueda local, sin IA: sirve de respaldo si OpenAI no responde o se acabó el cupo del día. */
export function searchTopics(question: string, topics: HelpTopic[], limit = 3): HelpTopic[] {
  const words = plain(question).split(/[^a-z0-9]+/).filter(word => word.length > 2 && !STOP.has(word));
  return topics.map(topic => {
    const title = plain(topic.title), keys = plain(topic.keywords);
    // Se compara la raíz de la palabra: «dicto», «dictar» y «dictado» cuentan igual.
    const score = words.reduce((sum, word) => { const root = word.slice(0, Math.max(4, word.length - 3)); return sum + (keys.includes(root) ? 2 : 0) + (title.includes(root) ? 3 : 0); }, 0);
    return { topic, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.topic);
}
