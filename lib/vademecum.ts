/**
 * Vademécum de Niza (borrador, apagado por defecto: NIZA_VADEMECUM=1 lo enciende).
 * Dosis habituales para apoyar al profesional al recetar. NUNCA inventa: solo devuelve lo que está en las tablas,
 * con su fuente. Primero el núcleo dental (guía SDCEP, adultos y niños); si el fármaco no está ahí, el extracto de la
 * ficha pública de la FDA (EE. UU., en inglés). Si tampoco está, dice que no lo tiene. El profesional decide y valida;
 * Niza propone y solo anota con su sí. Se resuelve en el navegador con archivos públicos (sin datos de pacientes).
 */
export type DoseBand = { edad: string; dosis: string; frecuencia: string };
export type NucleoDrug = {
  id: string; principio: string; via: string; forma: string; indicacion: string;
  adulto: { dosis: string; frecuencia: string; duracion: string; cantidad?: string; maximo24h?: string };
  pediatrico: DoseBand[]; grave?: string; maximo24h_ninos?: string; contraindicaciones: string[]; precauciones: string[];
  fuente: { titulo: string; url: string };
};
export type NucleoFile = { verificado: boolean; farmacos: NucleoDrug[] };
export type FdaPresentation = { via: string; nombreFda: string; setId: string; fecha: string; tipo: string; extractos: Record<string, string> };
export type FdaFile = { principiosActivos: Record<string, { claveFda: string; presentaciones: FdaPresentation[] }> };
export type VademecumData = { nucleo: NucleoFile; fda: FdaFile };

export const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const SALTS = /\b(clorhidrato|sodico|sodica|potasico|calcico|sulfato|fosfato|acetato|citrato|maleato|tartrato|besilato|mesilato|bromuro|oral|de)\b/g;
const baseName = (value: string) => fold(value).replace(SALTS, " ").replace(/\s+/g, " ").trim();

const SYNONYMS: Record<string, string> = { penicilina: "fenoximetilpenicilina", "penicilina v": "fenoximetilpenicilina", aspirina: "acido acetilsalicilico", amoxicilina: "amoxicilina" };

export type VademecumQuery = { farmaco?: unknown; via?: unknown; edad_anos?: unknown; peso_kg?: unknown };
export type VademecumAnswer =
  | { found: false; message: string }
  | { found: true; farmaco: string; fuente: "nucleo_dental" | "ficha_fda"; avisoFuente: string; necesita: string[]; presentaciones: unknown[]; reglas: string[] };

const RULES = [
  "Propón la dosis habitual citando la fuente y pregunta «¿la anoto así?». Anota solo con su sí; si ya dictó una dosis, no la cambies: compárala y avisa si se sale de lo habitual.",
  "La decisión y la validación son del profesional. No elijas fármaco por tu cuenta ni des la dosis como orden.",
  "Revisa patientAlerts (alergias, anticoagulantes, embarazo) antes de proponer y menciónalos.",
];

const number = (value: unknown): number | null => { const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(",", ".")) : NaN; return Number.isFinite(n) && n > 0 ? n : null; };

/** ¿La banda de edad del texto («1–4 años», «6–11 meses», «todas») contiene esa edad en años? Las bandas por peso no se evalúan. */
export function bandMatchesAge(label: string, ageYears: number): boolean {
  const text = label.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[–—]/g, "-");
  if (/^todas\b/.test(text)) return true;
  if (/\bkg\b/.test(text)) return false;
  const match = text.match(/(\d+)\s*-\s*(\d+)\s*(meses|anos|ano)/) ?? text.match(/(\d+)()\s*(meses|anos|ano)/);
  if (!match) return false;
  const low = Number(match[1]); const high = match[2] ? Number(match[2]) : low;
  const age = match[3] === "meses" ? ageYears * 12 : ageYears;
  return age >= low && age < high + 1;
}

function findNucleo(nucleo: NucleoFile, query: string, via: string): NucleoDrug[] {
  const wanted = SYNONYMS[baseName(query)] ?? baseName(query);
  const hits = nucleo.farmacos.filter(drug => baseName(drug.principio) === wanted || baseName(drug.principio).startsWith(wanted + " ") || wanted.startsWith(baseName(drug.principio) + " "));
  if (!via) return hits;
  const viaKey = fold(via);
  const filtered = hits.filter(drug => fold(drug.via).includes(viaKey) || viaKey.includes(fold(drug.via).split(" ")[0]));
  return filtered.length ? filtered : hits;
}

export function consultVademecumData(query: VademecumQuery, data: VademecumData): VademecumAnswer {
  const farmaco = typeof query.farmaco === "string" ? query.farmaco.trim().slice(0, 80) : "";
  if (!farmaco) return { found: false, message: "Pregunta qué fármaco quiere consultar." };
  const via = typeof query.via === "string" ? query.via.trim().slice(0, 40) : "";
  const ageYears = number(query.edad_anos); const weight = number(query.peso_kg);
  const nucleo = findNucleo(data.nucleo, farmaco, via);
  const notes = ["Pregunta la edad y el peso del paciente si es niño (menor de 18 años) y aún no los sabes."];
  if (nucleo.length) {
    const child = ageYears !== null && ageYears < 18;
    return {
      found: true, farmaco: nucleo[0].principio, fuente: "nucleo_dental",
      avisoFuente: data.nucleo.verificado ? "Guía SDCEP (Reino Unido) para uso dental." : "Guía SDCEP (Reino Unido) para uso dental. Tabla en revisión: dilo así y que el profesional confirme.",
      necesita: ageYears === null && weight === null ? ["edad_anos", "peso_kg"] : child && weight === null ? ["peso_kg"] : [],
      presentaciones: nucleo.map(drug => ({
        id: drug.id, via: drug.via, forma: drug.forma, indicacion: drug.indicacion, adulto: drug.adulto,
        ...(child ? { bandaPediatrica: drug.pediatrico.filter(band => bandMatchesAge(band.edad, ageYears as number)), todasLasBandas: drug.pediatrico, ...(drug.maximo24h_ninos ? { maximo24hNinos: drug.maximo24h_ninos } : {}) } : { pediatrico: drug.pediatrico }),
        ...(drug.grave ? { infeccionGrave: drug.grave } : {}), contraindicaciones: drug.contraindicaciones, precauciones: drug.precauciones, fuente: drug.fuente,
      })),
      reglas: [...RULES, ...notes],
    };
  }
  const key = baseName(farmaco);
  const entry = Object.entries(data.fda.principiosActivos).find(([name]) => baseName(name) === (SYNONYMS[key] ?? key))?.[1];
  if (!entry) return { found: false, message: `No tengo ese fármaco en el vademécum (${farmaco}). No inventes la dosis: dile al profesional que no la tienes y que la dicte él.` };
  const viaKey = fold(via);
  const matching = viaKey ? entry.presentaciones.filter(item => fold(item.via).includes(viaKey)) : [];
  const chosen = matching.length ? matching : entry.presentaciones;
  const child = ageYears !== null && ageYears < 18;
  return {
    found: true, farmaco, fuente: "ficha_fda",
    avisoFuente: "Ficha pública de la FDA (EE. UU.), en inglés; puede diferir de lo registrado en Chile. Dilo así, traduce solo lo necesario y que el profesional confirme la dosis.",
    necesita: ageYears === null && weight === null ? ["edad_anos", "peso_kg"] : child && weight === null ? ["peso_kg"] : [],
    presentaciones: chosen.map(item => ({
      via: item.via, nombreFda: item.nombreFda, tipo: item.tipo, fechaFicha: item.fecha, fuente: { titulo: "FDA, ficha del producto (set_id " + item.setId + ")", url: "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=" + item.setId },
      dosis: (item.extractos.dosage_and_administration ?? "").slice(0, 1800),
      ...(item.extractos.pediatric_use ? { usoPediatrico: item.extractos.pediatric_use.slice(0, 500) } : {}),
      ...(item.extractos.contraindications ? { contraindicaciones: item.extractos.contraindications.slice(0, 500) } : {}),
    })),
    reglas: [...RULES, ...notes, "Si hay varias vías o presentaciones, pregunta cuál receta; no mezcles sus dosis."],
  };
}

export const liveVademecumNames = new Set(["consult_vademecum"]);
export const liveVademecumFunctions = [{
  type: "function" as const, name: "consult_vademecum", strict: false,
  description: "Vademécum de dosis habituales (adultos y niños) para apoyar al profesional al recetar. Úsalo cuando no dicte la dosis, vía, frecuencia o duración de un fármaco, o pregunte «¿cuánto era de…?» / «¿qué se usa para…?». Devuelve la dosis con su fuente, qué datos faltan del paciente (edad, peso) y avisos. Nunca inventes una dosis: si found=false, dilo. Es interno: lee en voz alta solo la propuesta corta, con la fuente.",
  parameters: { type: "object", properties: {
    farmaco: { type: "string", description: "Principio activo tal como lo dijo (amoxicilina, ibuprofeno…)" },
    via: { type: "string", description: "oral, intravenosa, tópica… si la dijo" },
    edad_anos: { type: "number", description: "Edad del paciente en años (decimales para lactantes)" },
    peso_kg: { type: "number", description: "Peso del paciente en kg" },
  }, required: ["farmaco"], additionalProperties: false },
}];

export const VADEMECUM_INSTRUCTION = "Vademécum: cuando el profesional receta y no dicta la dosis completa (cantidad, frecuencia, duración, vía) o pregunta por una dosis, llama consult_vademecum con el fármaco; si el paciente es menor de 18 años pregunta antes su edad y peso. Propón la dosis habitual con su fuente en una frase y pregunta «¿la anoto así?»; anota solo con su sí. Si él dicta una dosis, respétala tal cual y avisa solo si se sale de lo habitual o choca con una alergia o con lo que toma el paciente (patientAlerts). Nunca inventes: si found=false o falta el dato, dilo. La decisión y la validación son siempre del profesional.";

let cache: Promise<VademecumData> | null = null;
/** Carga las tablas (una vez) desde los archivos públicos; solo se pide cuando Niza consulta el vademécum. */
export function loadVademecum(fetcher: typeof fetch = fetch): Promise<VademecumData> {
  cache ??= Promise.all([fetcher("/datos/vademecum/nucleo-dental-sdcep.json"), fetcher("/datos/vademecum/fda-extractos.json")])
    .then(async ([nucleo, fda]) => { if (!nucleo.ok || !fda.ok) throw new Error("No se pudo cargar el vademécum"); return { nucleo: await nucleo.json() as NucleoFile, fda: await fda.json() as FdaFile }; })
    .catch(error => { cache = null; throw error; });
  return cache;
}

export async function consultVademecum(query: VademecumQuery, fetcher?: typeof fetch): Promise<VademecumAnswer> {
  try { return consultVademecumData(query, await loadVademecum(fetcher)); }
  catch { return { found: false, message: "El vademécum no está disponible ahora. No inventes la dosis: pídele al profesional que la dicte." }; }
}
