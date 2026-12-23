import { VOICE_CONFIRM_PROPERTY } from "./live-voice-confirm.ts";

/** Una orden de varios pasos en una sola llamada (ver lib/live-task-agent.ts). */
export const COMPLETE_TASK = "complete_task";
export const MAX_TASK_STEPS = 48;
export const TASK_ACTIONS = ["pulsar", "doble_clic", "escribir", "elegir", "mostrar", "comprobar", "abrir"];
export const liveTaskFunctions = [{
  type: "function" as const, name: COMPLETE_TASK, strict: false,
  description: "Cumple una orden de varios pasos en UNA llamada: mira la pantalla, hace un paso, vuelve a mirar y sigue, sin guardar nada hasta el «sí». " +
    "1) Registrar una prestación realizada en la pieza o ventana activa («agrega una resina compuesta», «ponle una corona de zirconio a la 2.5»): pasa prestacion con sus palabras y solo los datos que dijo; la app encuentra la pieza elegida, abre la ventana, elige la prestación, llena lo dicho y devuelve nextQuestion solo con lo que falta. Con la respuesta vuelve a llamarla con ese dato (caras, material, detalle…) y lo ya dicho. Con todo listo devuelve needsVoiceConfirmation: lee question y, con su «sí», repite la misma llamada con confirmationId. No inventes caras ni materiales. " +
    "2) Cualquier otra secuencia en pantalla: pasa pasos en orden. Usa abrir para cambiar de sección o pestaña de la misma ficha por nombre. Si recibes resumeId y el profesional pide continuar, envía solo reanudar con ese identificador. Usa contexto si hay nombres iguales, mostrar para desplazar sin pulsar y esperado para verificar qué debe aparecer. Si se detiene, lee failedStep y view. No repitas lo hecho. Antes de guardar, enviar o eliminar pide el «sí». " +
    "Un relato dictado de la atención va en structure_clinical_evolution y un presupuesto en make_budget.",
  parameters: {
    type: "object",
    properties: {
      prestacion: { type: "string", description: "Prestación realizada, con sus palabras («resina compuesta mesio oclusal»)" },
      pieza: { type: "string", description: "Solo si la dijo, tal cual y con la numeración si la nombró («2.5», «14», «FDI 12»). Sin ella se usa la elegida en pantalla" },
      caras: { type: "string", description: "Caras dichas («mesial y oclusal», «MOD»)" },
      material: { type: "string" },
      detalle: { type: "string", description: "Otro dato dicho: tipo, etapa o rol («pilar», «perno de fibra», «instalación»)" },
      fecha: { type: "string", description: "Solo si dijo una fecha distinta de hoy" },
      nota: { type: "string", description: "Texto que pidió anotar" },
      recorrido: { type: "string", description: "Orden hablada literal de consulta en PC, por ejemplo Abre Evoluciones y luego abre Pagos. No combinar con otros campos." },
      reanudar: { type: "string", description: "resumeId de una secuencia detenida, solo a petición del profesional" },
      pasos: {
        type: "array", maxItems: MAX_TASK_STEPS, description: `Hasta ${MAX_TASK_STEPS} pasos. Usa nombres visibles de la misma ficha.`,
        items: { type: "object", properties: {
          accion: { type: "string", enum: TASK_ACTIONS },
          en: { type: "string", description: "Botón, caja, lista o pieza. En comprobar: texto que debe verse" },
          valor: { type: "string", description: "Texto a escribir u opción a elegir" },
          contexto: { type: "string", description: "Fila o grupo del control, para distinguir controles iguales. No se usa en comprobar." },
          esperado: { type: "string", description: "Texto que debe aparecer tras la acción antes de continuar. Comprueba la pantalla, no acredita un guardado." },
        }, required: ["accion", "en"], additionalProperties: false },
      },
      ...VOICE_CONFIRM_PROPERTY,
    },
    additionalProperties: false,
  },
}];
