export type YesNo = "" | "si" | "no";

export const CONDITIONS = [
  ["hipertension", "Hipertensión arterial"], ["diabetes", "Diabetes"], ["cardiopatia", "Enfermedad cardíaca"],
  ["valvular", "Prótesis valvular / endocarditis / fiebre reumática"], ["asma", "Asma / enfermedad respiratoria"],
  ["epilepsia", "Epilepsia / convulsiones"], ["hepatitis", "Hepatitis / enfermedad hepática"], ["renal", "Enfermedad renal"],
  ["tiroides", "Enfermedad de tiroides"], ["coagulacion", "Trastorno de coagulación / sangrado"], ["osteoporosis", "Osteoporosis / bifosfonatos"],
  ["cancer", "Cáncer / quimio o radioterapia"], ["inmuno", "Inmunosupresión / VIH"], ["psiquiatrica", "Condición psiquiátrica"],
  ["gastrica", "Gastritis / reflujo / úlcera"], ["autoinmune", "Enfermedad autoinmune"],
] as const;
export type ConditionId = typeof CONDITIONS[number][0];
const CONDITION_IDS = new Set<string>(CONDITIONS.map(([id]) => id));

export type Anamnesis = {
  allergies: string;            // medicamentos, látex, anestésicos, alimentos…
  medications: string;          // fármacos de uso habitual
  anticoagulants: YesNo;        // anticoagulantes/antiagregantes
  conditions: ConditionId[];
  otherConditions: string;
  surgeries: string;
  hospitalizations: string;
  anesthesiaReactions: string;
  pregnancy: "" | "no" | "embarazada" | "lactancia" | "no-aplica";
  smoking: string;
  alcohol: string;
  bruxism: YesNo;
  gumBleeding: YesNo;
  lastDentalVisit: string;
  dentalHistory: string;        // trauma, ortodoncia, cirugías orales, sensibilidad, molestias
  observations: string;
  /** Respuestas de un toque a las preguntas de las alertas clínicas. */
  followUps?: Record<string, FollowUp>;
  updatedAt?: string;
};

/** `on`: día de la respuesta (AAAA-MM-DD). `basis`: lo registrado que motivó la pregunta; si cambia, se vuelve a preguntar. */
export type FollowUp = { v: string; on: string; basis: string };
const FOLLOW_UP_ID = /^[a-z0-9-]{3,40}$/;

/** Texto de cada opción: es el de los botones y el que se copia al respaldo. */
export const FOLLOW_UP_OPTIONS: Record<string, string> = {
  manana: "En la mañana", noche: "En la noche", tolera: "Sí, sin problemas", "no-tolera": "No o le dio crisis",
  "menos-6-semanas": "Menos de 6 semanas", "6-semanas-6-meses": "6 semanas a 6 meses", "mas-6-meses": "Más de 6 meses",
  metalico: "Metálico", farmacoactivo: "Con fármaco", "no-sabe": "No sabe", protesis: "Válvula protésica o reparada", endocarditis: "Endocarditis previa",
  congenita: "Cardiopatía congénita de riesgo", trasplante: "Trasplante con valvulopatía", ninguna: "Ninguna de estas",
  cancer: "Cáncer", osteoporosis: "Osteoporosis", si: "Sí", no: "No",
};
/** Nombre de cada pregunta, para el respaldo. */
const FOLLOW_UP_TEXT: Record<string, string> = {
  "hora-rivaroxaban": "Hora de la dosis de rivaroxabán", "hora-edoxaban": "Hora de la dosis de edoxabán", "asma-aine": "Tolera antiinflamatorios",
  "coronario-fecha": "Antigüedad del infarto o stent", "stent-tipo": "Tipo de stent", "cardiopatia-cual": "Cardiopatía de riesgo de endocarditis",
  "antirresortivo-motivo": "Motivo del antirresortivo", "antirresortivo-uso": "Ha recibido antirresortivos", "radioterapia-zona": "Radioterapia en cabeza o cuello",
};
export const followUpText = (id: string, v: string) => `${FOLLOW_UP_TEXT[id] ?? id}: ${FOLLOW_UP_OPTIONS[v] ?? v}`;

export function normalizeFollowUps(input: unknown): Record<string, FollowUp> {
  const out: Record<string, FollowUp> = {};
  if (!input || typeof input !== "object") return out;
  for (const [id, raw] of Object.entries(input as Record<string, unknown>).slice(0, 30)) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const v = typeof r.v === "string" ? r.v.slice(0, 40) : "", on = typeof r.on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.on) ? r.on : "";
    if (FOLLOW_UP_ID.test(id) && v && on) out[id] = { v, on, basis: typeof r.basis === "string" ? r.basis.slice(0, 200) : "" };
  }
  return out;
}

export const ANAMNESIS_LIMITS = { short: 300, long: 2000 } as const;
const text = (v: unknown, max: number) => typeof v === "string" ? v.replace(/[ \t]+/g, " ").trim().slice(0, max) : "";
const yn = (v: unknown): YesNo => v === "si" || v === "no" ? v : "";

export const emptyAnamnesis = (): Anamnesis => ({
  allergies: "", medications: "", anticoagulants: "", conditions: [], otherConditions: "", surgeries: "", hospitalizations: "",
  anesthesiaReactions: "", pregnancy: "", smoking: "", alcohol: "", bruxism: "", gumBleeding: "", lastDentalVisit: "", dentalHistory: "", observations: "",
});

export function normalizeAnamnesis(input: unknown): Anamnesis {
  const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const { short, long } = ANAMNESIS_LIMITS;
  const conditions = Array.isArray(r.conditions)
    ? [...new Set(r.conditions.filter((c): c is ConditionId => typeof c === "string" && CONDITION_IDS.has(c)))] : [];
  const pregnancy = ["no", "embarazada", "lactancia", "no-aplica"].includes(r.pregnancy as string) ? r.pregnancy as Anamnesis["pregnancy"] : "";
  const followUps = normalizeFollowUps(r.followUps);
  return {
    ...(Object.keys(followUps).length ? { followUps } : {}),
    allergies: text(r.allergies, long), medications: text(r.medications, long), anticoagulants: yn(r.anticoagulants), conditions,
    otherConditions: text(r.otherConditions, long), surgeries: text(r.surgeries, long), hospitalizations: text(r.hospitalizations, long),
    anesthesiaReactions: text(r.anesthesiaReactions, short), pregnancy, smoking: text(r.smoking, short), alcohol: text(r.alcohol, short),
    bruxism: yn(r.bruxism), gumBleeding: yn(r.gumBleeding), lastDentalVisit: text(r.lastDentalVisit, short),
    dentalHistory: text(r.dentalHistory, long), observations: text(r.observations, long),
  };
}

/** Anota (o borra, con `v` vacío) una respuesta sin tocar el resto de la anamnesis. */
export function withFollowUp(current: Anamnesis, id: string, v: string, basis: string, on: string): Anamnesis {
  const followUps = { ...current.followUps };
  if (v) followUps[id] = { v, on, basis }; else delete followUps[id];
  return { ...current, followUps: normalizeFollowUps(followUps) };
}

/** Une una propuesta dictada con lo ya registrado: lo dictado completa y no borra lo anterior. */
export function mergeAnamnesis(current: Anamnesis, patch: Anamnesis): Anamnesis {
  const join = (a: string, b: string) => !b ? a : !a ? b : a.toLowerCase().includes(b.toLowerCase()) ? a : `${a}. ${b}`;
  return {
    ...current,
    allergies: join(current.allergies, patch.allergies), medications: join(current.medications, patch.medications),
    anticoagulants: patch.anticoagulants || current.anticoagulants,
    conditions: [...new Set([...current.conditions, ...patch.conditions])],
    otherConditions: join(current.otherConditions, patch.otherConditions), surgeries: join(current.surgeries, patch.surgeries),
    hospitalizations: join(current.hospitalizations, patch.hospitalizations), anesthesiaReactions: join(current.anesthesiaReactions, patch.anesthesiaReactions),
    pregnancy: patch.pregnancy || current.pregnancy, smoking: patch.smoking || current.smoking, alcohol: patch.alcohol || current.alcohol,
    bruxism: patch.bruxism || current.bruxism, gumBleeding: patch.gumBleeding || current.gumBleeding,
    lastDentalVisit: patch.lastDentalVisit || current.lastDentalVisit, dentalHistory: join(current.dentalHistory, patch.dentalHistory),
    observations: join(current.observations, patch.observations),
  };
}

/** Las respuestas de un toque no cuentan como anamnesis registrada: no deben ocultar los antecedentes antiguos de la ficha. */
export const hasAnamnesis = (a: Anamnesis | null | undefined) => !!a && JSON.stringify({ ...a, followUps: undefined, updatedAt: "" }) !== JSON.stringify({ ...emptyAnamnesis(), updatedAt: "" });

/** Datos que cambian la conducta clínica: se destacan en rojo arriba de la ficha. */
export function anamnesisAlerts(a: Anamnesis): string[] {
  const out: string[] = [];
  if (a.allergies && !/^(niega|no|sin|ninguna)\b/i.test(a.allergies)) out.push(`Alergias: ${a.allergies}`);
  if (a.anticoagulants === "si") out.push("Usa anticoagulantes / antiagregantes");
  for (const id of ["coagulacion", "valvular", "inmuno", "osteoporosis", "cancer", "diabetes", "cardiopatia", "hipertension"] as const)
    if (a.conditions.includes(id)) out.push(CONDITIONS.find(([c]) => c === id)![1]);
  if (a.pregnancy === "embarazada") out.push("Embarazo");
  if (a.anesthesiaReactions) out.push(`Reacción a anestesia: ${a.anesthesiaReactions}`);
  return out;
}

const PREGNANCY: Record<string, string> = { no: "No", embarazada: "Embarazada", lactancia: "En lactancia", "no-aplica": "No aplica" };

/** Líneas legibles «etiqueta → valor» solo de lo registrado y afirmativo (sin los «No»), para la vista rápida al pasar el mouse. */
export function anamnesisSummary(a: Anamnesis): Array<[string, string]> {
  const yes = (v: YesNo) => v === "si" ? "Sí" : v === "no" ? "No" : "";
  const rows: Array<[string, string]> = [
    ["Alergias", a.allergies], ["Medicamentos", a.medications], ["Anticoagulantes", yes(a.anticoagulants)],
    ["Enfermedades", [...a.conditions.map(id => CONDITIONS.find(([c]) => c === id)?.[1] ?? ""), a.otherConditions].filter(Boolean).join(", ")],
    ["Cirugías", a.surgeries], ["Hospitalizaciones", a.hospitalizations], ["Reacciones a anestesia", a.anesthesiaReactions],
    ["Embarazo / lactancia", PREGNANCY[a.pregnancy] ?? ""], ["Tabaco", a.smoking], ["Alcohol", a.alcohol],
    ["Bruxismo", yes(a.bruxism)], ["Sangrado de encías", yes(a.gumBleeding)], ["Última visita dental", a.lastDentalVisit],
    ["Antecedentes odontológicos", a.dentalHistory], ["Observaciones", splitDenied(a.observations).rest],
  ];
  // Los «No» (y «No aplica») no aportan: se ve solo lo que el paciente sí tiene o declaró.
  return rows.filter(([, v]) => v && !/^(no|no aplica|niega)\.?$/i.test(v.trim()));
}

/** Separa de las observaciones la lista «Niega: a, b, c.» (declaración del preingreso): lo negado no es relevante a primera vista. */
export function splitDenied(observations: string): { rest: string; denied: string[] } {
  const m = /\s*Niega: ([^.]*)\./.exec(observations);
  if (!m || /\b(pero|salvo|excepto|aunque|sin embargo|refiere|presenta|tiene|padece|toma|usa|en tratamiento|si)\b|(^|[\s,])sí(?![a-záéíóúñ])/i.test(m[1])) return { rest: observations, denied: [] };
  return { rest: (observations.slice(0, m.index) + " " + observations.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim(), denied: m[1].split(/,\s*/).map(x => x.trim()).filter(Boolean) };
}
