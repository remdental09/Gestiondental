/**
 * Guía automática por orden (20-dic-2026, Luis: «no podemos depender de que Niza se acuerde»).
 * Antes el motor correcto lo cargaba Niza si se acordaba de llamar select_engine, y el manual solo llegaba si dudaba y llamaba
 * consult_speakdent_manual. Ahora el panel, apenas oye la orden, hace las dos cosas por ella:
 * - elige el motor que la orden necesita (engineForOrder),
 * - consulta el manual con la frase tal como se oyó y entrega las reglas y ejemplos pertinentes (orderGuide),
 * y ambas cosas viajan en un solo session.update (EngineSwitch.prepare). Todo se resuelve en el navegador, sin red.
 */
import type { NizaEngine } from "./niza-engines.ts";
import { consultNizaManual } from "./niza-manual.ts";

const plain = (text: string) => " " + text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9.]+/g, " ") + " ";

// Raíces sin tildes; el espacio inicial exige comienzo de palabra.
const CLINICAL = / (evoluci|dicta|dictado|anota |hoy le hice|odontograma|periodont|sondaje|pieza|diente|molar|caries|corona|obturaci|resina|endodonci|exodonci|implante|radiograf|tomograf|imagen|foto|anamnesis|receta|recet|certificado|consentimiento|farmac|dosis|medicamento|antibiotic|alergi|diagnostic|tratamiento|limpieza|higiene|ortodonci|cad cam)/;
const MANAGEMENT = / (agenda|agend|cita|reagend|disponibilidad|horas? libres?|presupuest|cotiz|pagos?|pagad|pagu|abono|cobr|caja|saldo|deuda|boleta|recordator|recuerdame|avisame|anotame|rut |run |telefono|celular|correo|mail |direccion|bloque|confirmacion|lista de llamadas|nuevo ingreso|nuevo paciente)/;

/** Motor que necesita la orden; null si no se reconoce o si pide ambos (entonces decide Niza). */
export function engineForOrder(order: string): NizaEngine | null {
  const text = plain(order.slice(0, 400));
  const clinical = CLINICAL.test(text), management = MANAGEMENT.test(text);
  if (clinical && !management) return "clinico";
  if (management && !clinical) return "gestion";
  return null;
}

const MAX_GUIDE = 3200;

/** Reglas del manual para esta orden, listas para el final del instructivo. Vacío si el manual no cubre la frase. */
export function orderGuide(order: string, screen?: string, engine?: NizaEngine | null): string {
  const query = order.trim();
  // Saludos y frases sueltas («hola Niza», «gracias») no son una orden: no llevan guía.
  if (query.split(/\s+/).filter(Boolean).length < 3) return "";
  const answer = consultNizaManual({ query, screen }, { topics: 2, examples: 2 });
  if (!answer.topics.length && !answer.examples.length) return "";
  const lines = ["", "GUÍA DEL MANUAL PARA LA ORDEN QUE ACABAS DE OÍR (la aplicó la app por ti; síguela y no la leas en voz alta):"];
  if (answer.patientIntent) lines.push(answer.patientIntent === "nuevo" ? "- Es un paciente NUEVO: ingreso." : "- Es un paciente que YA tiene ficha: búscalo con find_patient y abre su ficha; no crees una ficha nueva.");
  if (engine) lines.push(`- Ya está cargado el motor «${engine}»: no vuelvas a pedirlo con select_engine.`);
  for (const topic of answer.topics) {
    lines.push(`- ${topic.title}:`);
    for (const rule of topic.rules) lines.push(`  · ${rule}`);
  }
  for (const example of answer.examples) lines.push(`- Parecida a «${example.phrase}»: ${example.action}${example.before ? ` (antes fallaba: ${example.before})` : ""}`);
  const closing = "Si esta guía no calza con lo que pidió, pregunta en vez de adivinar.";
  const text = lines.join("\n");
  return (text.length > MAX_GUIDE ? text.slice(0, MAX_GUIDE).replace(/\s+\S*$/, "") + " …" : text) + "\n" + closing;
}
