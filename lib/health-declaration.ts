import { emptyAnamnesis, type Anamnesis, type ConditionId } from "./anamnesis.ts";

/**
 * Declaración de salud que el paciente completa en el preingreso (PROTOTIPO).
 * Cada pregunta se traduce a un campo de la anamnesis existente: no hay un modelo clínico paralelo.
 * Lo declarado es lo que el paciente afirma; el profesional lo confirma al crear la ficha y en la consulta.
 */
export type HealthAnswer = { a: "si" | "no"; d: string };
export type HealthDeclaration = {
  answers: Record<string, HealthAnswer>;
  pregnancy: "" | "no" | "embarazada" | "lactancia" | "no-aplica";
  /** Nombre de quien declara (el paciente o su representante): firma simple. */
  signer: string;
  /** Instante de la aceptación (ISO). */
  declaredAt: string;
  /** Texto exacto que el paciente aceptó (declaración + consentimiento), para saber qué firmó si el texto cambia. */
  accepted?: string;
  version: 1;
};

type Target =
  | { kind: "allergies" } | { kind: "medications" } | { kind: "anticoagulants" } | { kind: "condition"; id: ConditionId }
  | { kind: "otherConditions" } | { kind: "anesthesia" } | { kind: "surgeries" } | { kind: "smoking" } | { kind: "bruxism" } | { kind: "gumBleeding" };

/** Preguntas en el orden en que se muestran. `detail`: qué pedir cuando la respuesta es «Sí». */
export const HEALTH_QUESTIONS: ReadonlyArray<{ id: string; text: string; detail: string; target: Target; key?: boolean }> = [
  { id: "alergias", text: "¿Tienes alergia a algún medicamento, a la anestesia, al látex u otra sustancia?", detail: "¿A qué? ¿Qué te pasó?", target: { kind: "allergies" }, key: true },
  { id: "medicamentos", text: "¿Tomas algún medicamento en forma habitual?", detail: "¿Cuáles y en qué dosis?", target: { kind: "medications" } },
  { id: "anticoagulantes", text: "¿Tomas anticoagulantes o antiagregantes? (aspirina diaria, clopidogrel, acenocumarol, rivaroxabán, apixabán…)", detail: "¿Cuál?", target: { kind: "anticoagulants" }, key: true },
  { id: "hipertension", text: "¿Tienes presión alta (hipertensión)?", detail: "¿Está controlada?", target: { kind: "condition", id: "hipertension" } },
  { id: "diabetes", text: "¿Tienes diabetes?", detail: "¿Tipo y tratamiento?", target: { kind: "condition", id: "diabetes" } },
  { id: "cardiopatia", text: "¿Tienes alguna enfermedad del corazón (infarto, stent, arritmia, marcapasos)?", detail: "¿Cuál y cuándo?", target: { kind: "condition", id: "cardiopatia" } },
  { id: "valvular", text: "¿Tienes una válvula cardíaca protésica o tuviste endocarditis o fiebre reumática?", detail: "Cuéntanos más", target: { kind: "condition", id: "valvular" } },
  { id: "coagulacion", text: "¿Sangras mucho al cortarte o tienes un problema de coagulación?", detail: "Cuéntanos más", target: { kind: "condition", id: "coagulacion" } },
  { id: "asma", text: "¿Tienes asma u otra enfermedad respiratoria?", detail: "¿Cuál?", target: { kind: "condition", id: "asma" } },
  { id: "epilepsia", text: "¿Tienes epilepsia o has tenido convulsiones?", detail: "Cuéntanos más", target: { kind: "condition", id: "epilepsia" } },
  { id: "osteoporosis", text: "¿Recibes o recibiste tratamiento para la osteoporosis (por ejemplo, alendronato o inyecciones)?", detail: "¿Qué medicamento y desde cuándo?", target: { kind: "condition", id: "osteoporosis" } },
  { id: "cancer", text: "¿Has tenido cáncer o recibido quimioterapia o radioterapia?", detail: "¿Dónde y cuándo?", target: { kind: "condition", id: "cancer" } },
  { id: "inmuno", text: "¿Tienes defensas bajas, VIH o tomas corticoides o inmunosupresores?", detail: "Cuéntanos más", target: { kind: "condition", id: "inmuno" } },
  { id: "otra", text: "¿Tienes otra enfermedad (hígado, riñón, tiroides, autoinmune, psiquiátrica u otra)?", detail: "¿Cuál?", target: { kind: "otherConditions" } },
  { id: "anestesia", text: "¿Has tenido una mala reacción con la anestesia del dentista?", detail: "¿Qué te pasó?", target: { kind: "anesthesia" }, key: true },
  { id: "cirugias", text: "¿Te han operado o hospitalizado alguna vez?", detail: "¿De qué y cuándo?", target: { kind: "surgeries" } },
  { id: "tabaco", text: "¿Fumas?", detail: "¿Cuánto al día?", target: { kind: "smoking" } },
  { id: "bruxismo", text: "¿Aprietas o rechinas los dientes?", detail: "¿De día, de noche o ambos?", target: { kind: "bruxism" } },
  { id: "encias", text: "¿Te sangran las encías al cepillarte?", detail: "", target: { kind: "gumBleeding" } },
];

export const PREGNANCY_OPTIONS: ReadonlyArray<[HealthDeclaration["pregnancy"], string]> = [
  ["no", "No"], ["embarazada", "Sí, estoy embarazada"], ["lactancia", "Estoy amamantando"], ["no-aplica", "No aplica"],
];

export const HEALTH_DECLARATION_TEXT = "Declaro que la información entregada es verdadera y completa según mi conocimiento, y que avisaré a la clínica si cambia.";
/** Consentimiento para tratar datos sensibles de salud (decidido por Luis el 9-dic-2026: lo ve todo el personal de la clínica y se guarda siempre en la ficha). Pendiente de revisión legal. */
export const HEALTH_CONSENT_TEXT = "Autorizo a la clínica a registrar estos datos de salud, que son datos sensibles, en mi ficha clínica y a usarlos solo para mi atención. Entiendo que puede verlos el personal de la clínica (cirujanos dentistas, asistentes y recepción), que debe mantenerlos en reserva, y que se conservan como parte de mi ficha clínica, de acuerdo con la Ley 19.628 sobre protección de la vida privada y la Ley 20.584 sobre derechos y deberes de los pacientes.";

const DETAIL_MAX = 300;
/** Las enfermedades comparten el campo «Otras enfermedades» de la anamnesis (2.000 caracteres): su detalle es más corto para que todo quepa sin recortes. */
const CONDITION_DETAIL_MAX = 120;
/** Tabaco y reacción a anestesia van a campos cortos de la anamnesis (300 caracteres). */
const SHORT_FIELD_DETAIL_MAX = 200;
export const detailMax = (q: { target: Target }) => q.target.kind === "condition" || q.target.kind === "otherConditions" ? CONDITION_DETAIL_MAX
  : q.target.kind === "smoking" || q.target.kind === "anesthesia" ? SHORT_FIELD_DETAIL_MAX : DETAIL_MAX;
const clean = (v: unknown, max: number) => typeof v === "string" ? v.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Valida lo que envía el formulario público. Devuelve la declaración limpia o el motivo del rechazo.
 * Todas las preguntas deben responderse (sí/no) y la declaración debe aceptarse con un nombre.
 */
export function parseHealthDeclaration(input: unknown, now = new Date()): { ok: true; value: HealthDeclaration } | { ok: false; error: string } {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const raw = (r.answers && typeof r.answers === "object" ? r.answers : {}) as Record<string, unknown>;
  const answers: Record<string, HealthAnswer> = {};
  for (const q of HEALTH_QUESTIONS) {
    const item = (raw[q.id] && typeof raw[q.id] === "object" ? raw[q.id] : {}) as Record<string, unknown>;
    if (item.a !== "si" && item.a !== "no") return { ok: false, error: "Responde todas las preguntas de la declaración de salud." };
    answers[q.id] = { a: item.a, d: item.a === "si" ? clean(item.d, detailMax(q)) : "" };
  }
  const pregnancy = PREGNANCY_OPTIONS.some(([v]) => v === r.pregnancy) ? r.pregnancy as HealthDeclaration["pregnancy"] : "";
  if (!pregnancy) return { ok: false, error: "Responde la pregunta sobre embarazo o lactancia (puedes marcar «No aplica»)." };
  if (r.accepted !== true) return { ok: false, error: "Para enviar, confirma que la información de salud es verdadera y autoriza su registro en tu ficha." };
  const signer = clean(r.signer, 120);
  if (signer.length < 3) return { ok: false, error: "Escribe tu nombre para firmar la declaración de salud." };
  return { ok: true, value: { answers, pregnancy, signer, declaredAt: now.toISOString(), accepted: `${HEALTH_DECLARATION_TEXT} ${HEALTH_CONSENT_TEXT}`, version: 1 } };
}

/** Lee una declaración guardada (JSON). Lo dañado o ausente devuelve null: nunca inventa respuestas. */
export function readHealthDeclaration(json: string | null | undefined): HealthDeclaration | null {
  if (!json) return null;
  try {
    const r = JSON.parse(json) as HealthDeclaration;
    return r && r.version === 1 && r.answers && typeof r.signer === "string" ? r : null;
  } catch { return null; }
}

const dateCl = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

const SHORT_LABEL: Record<string, string> = {
  alergias: "Alergia", medicamentos: "Medicamentos", anticoagulantes: "Anticoagulantes/antiagregantes", hipertension: "Hipertensión", diabetes: "Diabetes",
  cardiopatia: "Enfermedad cardíaca", valvular: "Válvula protésica / endocarditis / fiebre reumática", coagulacion: "Problema de coagulación", asma: "Asma / respiratoria",
  epilepsia: "Epilepsia / convulsiones", osteoporosis: "Tratamiento de osteoporosis", cancer: "Cáncer / quimio o radioterapia", inmuno: "Inmunosupresión",
  otra: "Otra enfermedad", anestesia: "Reacción a anestesia", cirugias: "Cirugías u hospitalizaciones", tabaco: "Fuma", bruxismo: "Bruxismo", encias: "Sangrado de encías",
};

/** Lo que el profesional debe ver primero: respuestas «Sí» de las preguntas que cambian la conducta. */
export function declarationHighlights(d: HealthDeclaration): string[] {
  return HEALTH_QUESTIONS.filter(q => d.answers[q.id]?.a === "si").map(q => {
    const detail = d.answers[q.id].d;
    return `${q.key ? "⚠ " : ""}${SHORT_LABEL[q.id] ?? q.id}${detail ? `: ${detail}` : ""}`;
  }).concat(d.pregnancy === "embarazada" ? ["⚠ Embarazada"] : d.pregnancy === "lactancia" ? ["En lactancia"] : []);
}

/**
 * Convierte la declaración en una anamnesis propuesta. Distingue «sin registrar» de «niega»:
 * una respuesta «No» queda como «Niega (declaración del paciente)» donde el campo lo admite,
 * y las enfermedades negadas se listan en Observaciones.
 */
export function declarationToAnamnesis(d: HealthDeclaration): Anamnesis {
  const a = emptyAnamnesis();
  const denied: string[] = [];
  const details: string[] = [];
  const conditionDetails: string[] = [];
  const NIEGA = "Niega (declaración del paciente)";
  for (const q of HEALTH_QUESTIONS) {
    const ans = d.answers[q.id];
    if (!ans) continue;
    const yes = ans.a === "si", detail = ans.d;
    switch (q.target.kind) {
      case "allergies": a.allergies = yes ? (detail || "Sí, sin detalle (confirmar)") : NIEGA; break;
      case "medications": a.medications = yes ? (detail || "Sí, sin detalle (confirmar)") : NIEGA; break;
      case "anticoagulants":
        a.anticoagulants = ans.a;
        if (yes && detail) a.medications = a.medications && a.medications !== NIEGA ? `${a.medications}. Anticoagulante/antiagregante: ${detail}` : `Anticoagulante/antiagregante: ${detail}`;
        break;
      case "condition":
        if (yes) { a.conditions.push(q.target.id); if (detail) conditionDetails.push(`${SHORT_LABEL[q.id]}: ${detail}`); }
        else denied.push(SHORT_LABEL[q.id].toLowerCase());
        break;
      case "otherConditions": if (yes) conditionDetails.push(`Otra enfermedad: ${detail || "sí, sin detalle (confirmar)"}`); else denied.push("otras enfermedades"); break;
      case "anesthesia": if (yes) a.anesthesiaReactions = detail || "Sí, sin detalle (confirmar)"; else denied.push("reacción a anestesia"); break;
      case "surgeries": a.surgeries = yes ? (detail || "Sí, sin detalle (confirmar)") : NIEGA; break;
      case "smoking": a.smoking = yes ? (detail ? `Sí: ${detail}` : "Sí") : "No"; break;
      case "bruxism": a.bruxism = ans.a; if (yes && detail) details.push(`Bruxismo: ${detail}`); break;
      case "gumBleeding": a.gumBleeding = ans.a; break;
    }
  }
  a.pregnancy = d.pregnancy;
  // Detalle de cada enfermedad declarada, en su campo propio (no en Observaciones) para que quepa completo.
  a.otherConditions = conditionDetails.join("; ");
  a.observations = [
    `Declaración de salud del paciente en el preingreso (${dateCl(d.declaredAt)}), firmada por ${d.signer}.`,
    denied.length ? `Niega: ${denied.join(", ")}.` : "",
    details.length ? `${details.join("; ")}.` : "",
    "Pendiente de confirmar en la consulta.",
  ].filter(Boolean).join(" ");
  return a;
}
