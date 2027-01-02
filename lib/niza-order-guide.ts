import {agendaIntent} from "./niza-agenda-route.ts";
import {tariffQuestion} from "./niza-background.ts";
/**
 * Guía automática por orden (20-dic-2026, Luis: «no podemos depender de que Niza se acuerde»).
 * Antes el motor correcto lo cargaba Niza si se acordaba de llamar select_engine, y el manual solo llegaba si dudaba y llamaba
 * consult_speakdent_manual. Ahora el panel, apenas oye la orden, hace las dos cosas por ella:
 * - elige el motor que la orden necesita (engineForOrder),
 * - consulta el manual con la frase tal como se oyó y entrega las reglas y ejemplos pertinentes (orderGuide),
 * y ambas se preparan en el navegador. EngineSwitch confirma el cambio por el canal de voz.
 */
import type { NizaEngine } from "./niza-engines.ts";
import { consultNizaManual } from "./niza-manual.ts";
import { asksLastVisit } from "./niza-last-visit.ts";
import { explicitMobileDisplay } from "./live-show-phrase.ts";
import { rulesForOrder } from "./niza-rules.ts";
import { formGuideForOrder } from "./niza-form-map.ts";

const plain = (text: string) => " " + text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9.]+/g, " ") + " ";

// Raíces sin tildes; el espacio inicial exige comienzo de palabra.
// Solo lo que pregunta por Niza o SpeakDent: «qué restricciones médicas tiene la paciente» es de la ficha y «qué puedes hacer
// con la cita de Ana? muévela» trae una orden; ninguna de las dos es una consulta de capacidades.
const asksCapabilities = (text:string) =>
  / (?:bloqueos? (?:por|que (?:tiene|tienes)) speakdent|que (?:cosas )?(?:no )?puedes (?:hacer|gestionar|gerenciar)(?: (?:tu|niza|ahora|aqui|por mi|por voz|por chat|(?:en|con|dentro de) speakdent|en esta pantalla|y que (?:cosas )?no(?: puedes)?))* +$|tus (?:limitaciones|capacidades|restricciones) |que (?:limitaciones|capacidades|restricciones) (?:tienes|tiene (?:niza|speakdent)|hay en speakdent|te pone speakdent) |permisos de niza )/.test(text)
  && !/ (?:mi agenda|mi horario|para hoy|para manana|bloqueos? de la agenda) /.test(text);
const CLINICAL = / (evoluci|dicta|dictado|anota |hoy le hice|odontograma|periodont|sondaje|pieza|diente|molar|caries|corona|obturaci|resina|endodonci|exodonci|implante|radiograf|tomograf|imagen|foto|anamnesis|receta|recet|certificado|consentimiento|farmac|dosis|medicamento|antibiotic|alergi|diagnostic|tratamiento|limpieza|higiene|ortodonci|cad cam)/;
const MANAGEMENT = / (agenda|agend|cita|reagend|disponibilidad|horas? libres?|presupuest|cotiz|pagos?|pagad|pagu|abono|cobr|caja|saldo|deud|moros|me deben|me debe |deben en total|por cobrar|boleta|recordator|recuerdame|avisame|anotame|rut |run |telefono|celular|correo|mail |direccion|bloque|confirmacion|lista de llamadas|nuevo ingreso|nuevo paciente)/;

/** Trabajo sobre presupuestos o pagos de un paciente; la caja y los informes de la clínica siguen en gestión. */
const BUDGETS = / (presupuest|cotiz|pagos?|pagad|pagu|abono|saldo|boleta)/;
const CLINIC_MONEY = / (caja|moros|me deben|me debe |deben en total|por cobrar)/;

const evolutionAtLastVisit = (text: string) =>
  / (evoluci|dicta|anota )/.test(text) && asksLastVisit(text) && !/ (reagend|cancel|agendar|programar)/.test(text);

/** Una atención ya hecha: «hace tres días», «ayer», «tuvo cita el 23». La fecha pasada describe la evolución; no es una gestión de agenda. */
const pastVisit = (text: string) =>
  / (hace (un|una|unos|unas|\w+) (dias?|semanas?|mes|meses)|ayer|anteayer|antier|le hice|le hicimos|(la|lo) (atendi|atendimos|vi)|(tuvo|fue|vino)( \S+){0,4} (cita|control|consulta)|(cita|control|consulta)( \S+){0,4} fue) /.test(text);

/** Una referencia al día de la cita puede completar la orden clínica del turno anterior. */
export function continuesEvolution(order: string, previous: string[]) {
  const text = plain(order);
  return (pastVisit(text) || asksLastVisit(text) && / (dia|fecha|anda|busca|fue|corresponde|de su ultima|su ultima|en la ultima)/.test(text))
    && !/ (agend|reagend|cancel|program|mueve|cambia|cobr|pago|presupuest)/.test(text)
    && previous.some(turn => / evoluci/.test(plain(turn)));
}

/** Motor que necesita la orden; null si no se reconoce o si pide ambos (entonces decide Niza). */
export function engineForOrder(order: string): NizaEngine | null {
  const text = plain(order.slice(0, 400));
  if(asksCapabilities(text))return "directo";
  if(agendaIntent(order))return "gestion";
  const clinical = CLINICAL.test(text), management = MANAGEMENT.test(text);
  if (evolutionAtLastVisit(text)) return "clinico";
  if (tariffQuestion(text)||/ protocolos? (?:de presupuesto|de tratamiento)/.test(text)) return "presupuestos";
  if (clinical && !management) return "clinico";
  if (management && !clinical) {
    if (!BUDGETS.test(text) || CLINIC_MONEY.test(text)) return "gestion";
    // Presupuesto y agenda en la misma orden: decide Niza cuál carga primero.
    return / (agend|cita|reagend|bloque|recordator|recuerdame|avisame)/.test(text) ? null : "presupuestos";
  }
  return null;
}

// Una receta dictada puede empezar en Inicio. Verificar la identidad en la
// primera búsqueda aunque el documento se prepare sin navegar a la ficha.
export function prescriptionSearch(order:string){
  const s=plain(order);
  return /\brecet(?:a|as|ar|ale|arle|ame|arme|ando|emos)\b/.test(s) &&
    !/\b(?:agend\w*|citas?|reagend\w*|reserv\w*|hora|presupuest\w*|cotiz\w*|pagos?|abonos?|cobr\w*|saldos?)\b/.test(s) &&
    /\b(?:busca\w*|ficha|paciente|receta(?:le|rle|me|rme)|(?:para|a) (?:la |el )?paciente)\b/.test(s);
}

/** La cita puede indicar la fecha de la evolución. Ambas rutas de búsqueda de voz móvil
 * deben pedir al servidor la misma verificación que exigirá la ficha al abrirse. */
export function mobileClinicalSearch(order: string, previous: string[], engine?: unknown): boolean {
  const text = plain(order);
  if (evolutionAtLastVisit(text) || continuesEvolution(order, previous)) return true;
  if (engine !== "presupuestos" && prescriptionSearch(order)) return true;
  if (engine === "gestion" || engine === "presupuestos") return false;
  // Una receta, una imagen o la fecha de la cita pueden acompañar el trabajo
  // en la ficha. No confundir el motivo de una reserva con una orden clínica.
  const recordTask = /\b(?:evolucion\w*|odontograma|periodont\w*|sondaje|anamnesis)\b|\b(?:abr\w*|muestr\w*|ver|consulta\w*|revisa\w*) (?:la |su )?ficha\b/;
  const administrativeTask = /\b(?:agend\w*|reagend\w*|cancel\w*|program\w*|mueve|cambia la cita|cuanto cuesta|presupuest\w*|cotiz\w*|pagos?|abonos?|cobr\w*|saldos?)\b/;
  // El visor también abre la ficha. Verificar antes de listar imágenes, incluso
  // si solo se pidió ver una radiografía y no se dijo la palabra «ficha».
  const image = /\b(?:radiograf\w*|tomograf\w*|imagen(?:es)?|fotos?|fotograf\w*|panoramic[ao]s?|periapical(?:es)?|rx|cbct|examen(?:es)?|pases?)\b/;
  if (text.split(/\b(?:y|luego|despues)\b/).some(part => !administrativeTask.test(part) &&
      (recordTask.test(part) || (image.test(part) && explicitMobileDisplay(part))))) return true;
  if (pastVisit(text) && !administrativeTask.test(text)) return true;
  return !/\b(?:agend\w*|citas?|presupuest\w*|cotiz\w*|pagos?|abonos?|cobr\w*|saldos?|recet\w*|certificados?|consentimiento|periodont\w*|radiograf\w*)\b/i.test(order);
}

const MAX_GUIDE = 3200;

/**
 * Reglas del manual para esta orden, listas para el final del instructivo. Vacío si ni el manual ni el registro la cubren.
 * Orden de prioridad (20-dic-2026): primero lo específico (arreglos registrados de lib/niza-rules.ts y frases que ya
 * fallaron), después las reglas generales del tema. Antes iban primero los temas, largos, y el recorte de MAX_GUIDE
 * dejaba fuera justo el ejemplo con «antes fallaba» (p. ej. «Recétale amoxicilina…» o «Hazle un certificado»).
 */
export function orderGuide(order: string, screen?: string, engine?: NizaEngine | null): string {
  const query = order.trim();
  // Saludos y frases sueltas («hola Niza», «gracias») no son una orden: no llevan guía.
  if (query.split(/\s+/).filter(Boolean).length < 3 && !/^(?:niza[, ]+)?cuelga[.!]?$/i.test(query)) return "";
  if(asksCapabilities(plain(query))){
    const rule=rulesForOrder("Permisos de Niza").find(r=>r.id==="paridad-operativa");
    if(rule)return "[paridad-operativa] "+rule.regla+" Consulta solo las capacidades solicitadas, sin abrir fichas ni listar la agenda.";
  }
  const answer = consultNizaManual({ query, screen }, { topics: 2, examples: 2 });
  const fixes = rulesForOrder(query);
  // Un paciente nuevo se ingresa con fill_new_patient_form: su formulario no es «Editar datos».
  const form = answer.patientIntent === "nuevo" ? "" : formGuideForOrder(query);
  if (!answer.topics.length && !answer.examples.length && !fixes.length && !form) return "";
  const head = ["", "GUÍA DEL MANUAL PARA LA ORDEN QUE ACABAS DE OÍR (la aplicó la app por ti; síguela y no la leas en voz alta):"];
  if (answer.patientIntent) head.push(answer.patientIntent === "nuevo" ? "- Es un paciente NUEVO: ingreso." : "- Es un paciente que YA tiene ficha: búscalo con find_patient y abre su ficha; no crees una ficha nueva.");
  if (engine) head.push(`- Ya está cargado el motor «${engine}»: no vuelvas a pedirlo con select_engine.`);
  if (form) head.push("- " + form);
  for (const rule of fixes) head.push(`- Regla fija [${rule.id}]: ${rule.regla}`);
  for (const example of answer.examples) head.push(`- Parecida a «${example.phrase}»: ${example.action}${example.before ? ` (antes fallaba: ${example.before})` : ""}`);
  const topics: string[] = [];
  for (const topic of answer.topics) {
    topics.push(`- ${topic.title}:`);
    for (const rule of topic.rules) topics.push(`  · ${rule}`);
  }
  const closing = "Si esta guía no calza con lo que pidió, pregunta en vez de adivinar.";
  const fixed = head.join("\n");
  const room = MAX_GUIDE - fixed.length;
  const rest = topics.join("\n");
  const tail = room <= 0 || !rest ? "" : "\n" + (rest.length > room ? rest.slice(0, room).replace(/\s+\S*$/, "") + " …" : rest);
  return fixed + tail + "\n" + closing;
}
