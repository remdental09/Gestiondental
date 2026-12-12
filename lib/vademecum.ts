/**
 * Vademécum y motor de apoyo farmacológico de Niza (encendido con NIZA_VADEMECUM=1).
 *
 * Capacidades:
 * 1. Núcleo dental SDCEP (Reino Unido) + núcleo odontológico ampliado para Chile (MINSAL / AHA / ADA / ISP).
 * 2. Puente con el registro sanitario ISP Chile (`/datos/medicamentos-isp.json`): reconoce marcas comerciales
 *    chilenas (Ambilan, Amoval, Nefersil, Zaldiar…) y advierte control legal (Estupefaciente / Psicotrópico).
 * 3. Cruce determinista de seguridad (`evaluateDrugSafety`) con la ficha abierta: alergias y reactividad cruzada,
 *    anticoagulantes, interacciones medicamentosas, embarazo/lactancia, función renal/hepática/cardíaca y edad,
 *    respetando siempre que «sin registrar» no equivale a «niega».
 * 4. Calculadoras deterministas por peso en código (nunca aritmética mental del modelo): suspensiones pediátricas
 *    en mg y mL/toma y máximo de tubos de anestesia local de 1,8 mL (con tope cardíaco de 0,04 mg de epinefrina).
 * 5. Sugerencias orientativas por escenario clínico prefiltradas según la seguridad del paciente.
 *
 * Frontera clínica: Niza NUNCA inventa dosis ni prescribe por su cuenta. Propone citando la fuente y el
 * cirujano dentista decide, valida y confirma con su «sí» antes de anotar.
 */
import {
  EXTENDED_DENTAL_DRUGS,
  calculateLocalAnesthetics,
  calculatePediatricSuspension,
  consultClinicalScenario,
  filterBandsByWeight,
  type AnestheticCalculation,
  type PediatricWeightCalc,
  type ScenarioRecommendation,
} from "./dental-pharmacology.ts";
import { evaluateDrugSafety, type PatientSafetyInput, type SafetyEvaluation } from "./drug-safety.ts";
import { controlNotice, loadCatalog, searchCatalog, type CatalogFile, type CatalogProduct } from "./medication-catalog.ts";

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
export type VademecumData = { nucleo: NucleoFile; fda: FdaFile; isp?: CatalogProduct[] };

export type IspMatchSummary = {
  consultado: string;
  principioDetectado?: string;
  controlReceta: "" | "Psicotrópico" | "Estupefaciente";
  avisoControl?: string;
  productosChile: Array<{ nombre: string; principioActivo: string; control: string }>;
};

export type VademecumSource =
  | "nucleo_dental"
  | "nucleo_chile"
  | "ficha_fda"
  | "guia_escenario"
  | "calculadora_anestesia"
  | "catalogo_isp";

export const fold = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

const SALTS = /\b(clorhidrato|sodico|sodica|potasico|calcico|sulfato|fosfato|acetato|citrato|maleato|tartrato|besilato|mesilato|bromuro|trometamol|trometamina|digluconato|gluconato|trihidrato|dihidrato|monohidrato|oral|de|con)\b/g;
const baseName = (value: string) => fold(value).replace(SALTS, " ").replace(/\s+/g, " ").trim();

const SYNONYMS: Record<string, string> = {
  penicilina: "fenoximetilpenicilina",
  "penicilina v": "fenoximetilpenicilina",
  aspirina: "acido acetilsalicilico",
  asa: "acido acetilsalicilico",
  amoxicilina: "amoxicilina",
  "amoxicilina clavulanico": "amoxicilina acido clavulanico",
  "amoxicilina acido clavulanico": "amoxicilina acido clavulanico",
  "acido clavulanico amoxicilina": "amoxicilina acido clavulanico",
  "clavulanico amoxicilina": "amoxicilina acido clavulanico",
  "co amoxiclav": "amoxicilina acido clavulanico",
  coamoxiclav: "amoxicilina acido clavulanico",
  dipirona: "metamizol",
  metamizol: "metamizol",
  acetaminofeno: "paracetamol",
  acetaminofen: "paracetamol",
  clonixinio: "clonixinato lisina",
  "clonixinato lisina": "clonixinato lisina",
  "paracetamol tramadol": "tramadol",
  "tramadol paracetamol": "tramadol",
  benzidamina: "bencidamina",
  "clorhexidina 0 12": "clorhexidina",
  "clorhexidina 012": "clorhexidina",
  "pasta 5000": "fluoruro sodio 5000 ppm",
  "fluor 5000": "fluoruro sodio 5000 ppm",
  "fluoruro sodio 5000": "fluoruro sodio 5000 ppm",
  "profilaxis endocarditis": "profilaxis endocarditis infecciosa",
  "profilaxis antibiotica": "profilaxis endocarditis infecciosa",
};

export type VademecumQuery = {
  farmaco?: unknown;
  escenario?: unknown;
  anestesico?: unknown;
  via?: unknown;
  edad_anos?: unknown;
  peso_kg?: unknown;
  alergias_dichas?: unknown;
  medicamentos_dichos?: unknown;
  condiciones_dichas?: unknown;
};

export type VademecumOptions = {
  safety?: PatientSafetyInput;
};

export type VademecumAnswer =
  | { found: false; message: string }
  | {
      found: true;
      farmaco: string;
      fuente: VademecumSource;
      avisoFuente: string;
      necesita: string[];
      presentaciones: unknown[];
      reglas: string[];
      marcaConsultada?: string;
      seguridadPaciente?: SafetyEvaluation;
      calculoPediatria?: PediatricWeightCalc;
      calculoAnestesia?: AnestheticCalculation[] | { necesitaPeso: true; mensaje: string; referenciaAdulto70kg: AnestheticCalculation[] };
      guiaEscenario?: ScenarioRecommendation;
      registroIspChile?: IspMatchSummary;
    };

const RULES = [
  "Propón la dosis habitual citando la fuente y pregunta «¿la anoto así?». Anota solo con su sí; si ya dictó una dosis, no la cambies: compárala y avisa si se sale de lo habitual.",
  "La decisión y la validación son del cirujano dentista. No elijas fármaco por tu cuenta ni des la dosis como orden.",
  "Revisa seguridadPaciente y patientAlerts (alergias, anticoagulantes, interacciones, embarazo) antes de proponer y menciónalos; nunca trates «sin registrar» como «niega».",
];

const number = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

const cleanStr = (value: unknown, max = 120): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

/** ¿La banda de edad del texto («1–4 años», «6–11 meses», «todas») contiene esa edad en años? Las bandas por peso no se evalúan. */
export function bandMatchesAge(label: string, ageYears: number): boolean {
  const text = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[–—]/g, "-");
  if (/^todas\b/.test(text)) return true;
  if (/\bkg\b/.test(text)) return false;
  const match = text.match(/(\d+)\s*-\s*(\d+)\s*(meses|anos|ano)/) ?? text.match(/(\d+)()\s*(meses|anos|ano)/);
  if (!match) return false;
  const low = Number(match[1]); const high = match[2] ? Number(match[2]) : low;
  const age = match[3] === "meses" ? ageYears * 12 : ageYears;
  return age >= low && age < high + 1;
}

function canonicalKey(query: string): string {
  const b = baseName(query);
  return SYNONYMS[b] ?? b;
}

function filterByVia(hits: NucleoDrug[], via: string): NucleoDrug[] {
  if (!via || !hits.length) return hits;
  const viaKey = fold(via);
  const filtered = hits.filter(drug => fold(drug.via).includes(viaKey) || viaKey.includes(fold(drug.via).split(" ")[0]));
  return filtered.length ? filtered : hits;
}

function findNucleoExact(list: NucleoDrug[], query: string, via: string): NucleoDrug[] {
  const wanted = canonicalKey(query);
  if (!wanted) return [];
  const strippedDose = canonicalKey(wanted.replace(/\b\d+(?:[.,]\d+)?\s*(?:mg|g|ml|mcg|ui)\b.*$/i, ""));
  const exact = list.filter(drug => {
    const p = canonicalKey(drug.principio);
    return p === wanted || (strippedDose && strippedDose !== wanted && p === strippedDose);
  });
  return filterByVia(exact, via);
}

function findNucleoPrefix(list: NucleoDrug[], query: string, via: string): NucleoDrug[] {
  const wanted = canonicalKey(query);
  if (!wanted) return [];
  const hits = list.filter(drug => {
    if (drug.principio.includes("+")) return false;
    const p = canonicalKey(drug.principio);
    return p.startsWith(wanted + " ");
  });
  return filterByVia(hits, via);
}

function findFdaEntry(fda: FdaFile, query: string) {
  const wanted = canonicalKey(query);
  if (!wanted) return undefined;
  return Object.entries(fda.principiosActivos).find(([name]) => canonicalKey(name) === wanted);
}

function summarizeIsp(catalog: CatalogProduct[] | undefined, query: string): {
  summary?: IspMatchSummary;
  detectedIngredient?: string;
  isMultiIngredientCombination?: boolean;
} {
  if (!catalog?.length || query.trim().length < 2) return {};
  const hits = searchCatalog(catalog, query, 6);
  if (!hits.length) return {};
  const first = hits[0];
  const detectedIngredient = first.kind === "producto"
    ? (first.detalle !== "Sin principio activo informado" ? first.detalle : undefined)
    : first.nombre;
  const isMultiIngredientCombination = Boolean(detectedIngredient && detectedIngredient.includes("+"));
  const topControl = first.control;
  const avisoControl = topControl === "Estupefaciente"
    ? controlNotice("Estupefaciente")
    : topControl === "Psicotrópico"
      ? "Psicotrópico registrado en el ISP Chile: verificar condición de venta oficial (receta retenida o receta cheque según corresponda)."
      : undefined;

  return {
    detectedIngredient,
    isMultiIngredientCombination,
    summary: {
      consultado: query,
      ...(detectedIngredient ? { principioDetectado: detectedIngredient } : {}),
      controlReceta: topControl,
      ...(avisoControl ? { avisoControl } : {}),
      productosChile: hits.slice(0, 5).map(item => ({
        nombre: item.nombre,
        principioActivo: item.kind === "producto" ? item.detalle : item.nombre,
        control: item.control || "Venta bajo receta / registro ISP",
      })),
    },
  };
}

const ANESTHETIC_QUERY_RE = /\b(lidocain\w*|articain\w*|mepivacain\w*|bupivacain\w*|anestesi\w*\s+local\w*|tubos?\s+de\s+anestesia|carpul\w*)\b/;
const NON_DENTAL_INFILTRATION_RE = /\b(parche|crema|unguento|pomada|intravenos\w*|endovenos\w*|colirio|oftalmic\w*)\b/;

export function consultVademecumData(
  query: VademecumQuery,
  data: VademecumData,
  options: VademecumOptions = {},
): VademecumAnswer {
  const farmaco = cleanStr(query.farmaco, 80);
  const escenario = cleanStr(query.escenario, 80);
  const anestesico = cleanStr(query.anestesico, 80);
  const via = cleanStr(query.via, 40);
  const explicitAge = number(query.edad_anos);
  const chartAge = typeof options.safety?.ageYears === "number" && Number.isFinite(options.safety.ageYears) && options.safety.ageYears > 0
    ? options.safety.ageYears
    : null;
  const ageYears = explicitAge ?? chartAge;
  const weight = number(query.peso_kg);

  const spokenAllergies = cleanStr(query.alergias_dichas, 200);
  const spokenMedications = cleanStr(query.medicamentos_dichos, 200);
  const spokenConditions = cleanStr(query.condiciones_dichas, 200);

  const hasSafetyContext = Boolean(options.safety || spokenAllergies || spokenMedications || spokenConditions);
  const effectiveSafety: PatientSafetyInput = {
    ...(options.safety ?? {}),
    ageYears,
    ...(spokenAllergies ? { spokenAllergies: [options.safety?.spokenAllergies, spokenAllergies].filter(Boolean).join(". ") } : {}),
    ...(spokenMedications ? { spokenMedications: [options.safety?.spokenMedications, spokenMedications].filter(Boolean).join(". ") } : {}),
    ...(spokenConditions ? { spokenConditions: [options.safety?.spokenConditions, spokenConditions].filter(Boolean).join(". ") } : {}),
  };

  const evaluateForDrug = (drugLabel: string): SafetyEvaluation | undefined => {
    const evaluation = evaluateDrugSafety(drugLabel, effectiveSafety);
    if (hasSafetyContext) return evaluation;
    const nonRegistration = evaluation.alertas.filter(a => a.categoria !== "registro");
    return nonRegistration.length ? { ...evaluation, alertas: nonRegistration } : undefined;
  };

  const notes = ["Pregunta la edad y el peso del paciente si es niño (menor de 18 años) y aún no los sabes."];
  const child = ageYears !== null && ageYears < 18;
  const missingAgeWeight = ageYears === null && weight === null ? ["edad_anos", "peso_kg"] : child && weight === null ? ["peso_kg"] : [];

  // ── 1. Calculadora de anestésicos locales (tubos / carpules de 1,8 mL) ──────
  const foldedAnesthCheck = fold(anestesico || `${farmaco} ${via}`);
  if (anestesico || (farmaco && ANESTHETIC_QUERY_RE.test(fold(farmaco)) && !NON_DENTAL_INFILTRATION_RE.test(foldedAnesthCheck))) {
    const target = anestesico || farmaco;
    const probeVaso = evaluateDrugSafety("lidocaina con epinefrina 1:100.000", effectiveSafety);
    const cardiacRisk = probeVaso.alertas.some(a => a.categoria === "condicion" && /vasoconstrictor/i.test(a.motivo));
    const calc = calculateLocalAnesthetics(target, weight, { cardiacRisk, ageYears });
    const plainOnly = /mepivacain/.test(fold(target)) && !/epinefrin|adrenalin|vasoconstrictor/.test(fold(target));
    const safetyLabel = plainOnly || /sin vasoconstrictor|simple/.test(fold(target)) ? target : `${target} con epinefrina 1:100.000`;
    const safetyEv = evaluateForDrug(safetyLabel);
    const list = Array.isArray(calc) ? calc : calc.referenciaAdulto70kg;
    return {
      found: true,
      farmaco: list.length === 1 ? list[0].anestesico : "Anestesia local odontológica (tubos de 1,8 mL)",
      fuente: "calculadora_anestesia",
      avisoFuente: "Cálculo determinista en tubos dentales de 1,8 mL (AAPD / ADA / Malamed). El cirujano dentista valida la técnica y dosis a infiltrar.",
      necesita: weight === null ? ["peso_kg"] : [],
      presentaciones: list,
      calculoAnestesia: calc,
      ...(safetyEv ? { seguridadPaciente: safetyEv } : {}),
      reglas: [
        "Lee el máximo de tubos seguros de 1,8 mL y los mg totales calculados para el peso del paciente; si falta peso_kg, pídelo antes de cerrar el cálculo.",
        "Si hay cardiopatía o alerta de vasoconstrictor/sulfitos en seguridadPaciente, adviértela explícitamente.",
      ],
    };
  }

  // ── 2. Consulta directa por escenario clínico («¿qué sugiere la guía para…?») ─
  if (escenario && !farmaco) {
    const rec = consultClinicalScenario(escenario, effectiveSafety);
    if (!rec) {
      return {
        found: false,
        message: `No tengo una guía estructurada para ese escenario (${escenario}). Pide al cirujano dentista el fármaco específico que desea consultar.`,
      };
    }
    const baseSafety = hasSafetyContext ? evaluateDrugSafety("", effectiveSafety) : undefined;
    return {
      found: true,
      farmaco: rec.titulo,
      fuente: "guia_escenario",
      avisoFuente: `${rec.fuenteGuia}. Opciones orientativas cruzadas con la ficha; el cirujano dentista decide y valida.`,
      necesita: missingAgeWeight,
      presentaciones: rec.opciones,
      guiaEscenario: rec,
      ...(baseSafety ? { seguridadPaciente: baseSafety } : {}),
      reglas: [
        "Menciona primero el principio clínico general (el control local dental es prioritario) y luego las opciones con aptoParaEstePaciente=true citando su fuente.",
        "Si alguna opción habitual aparece con aptoParaEstePaciente=false, explica en una frase por qué se descartó en este paciente (alergia, anticoagulante, embarazo, etc.).",
        ...RULES,
      ],
    };
  }

  if (!farmaco) return { found: false, message: "Pregunta qué fármaco quiere consultar." };

  // ── 3. Búsqueda de fármaco (SDCEP → Núcleo Chile → Marca ISP → FDA) ─────────
  const ispInfo = summarizeIsp(data.isp, farmaco);
  const scenarioAddon = escenario ? (consultClinicalScenario(escenario, effectiveSafety) ?? undefined) : undefined;

  const formatNucleoAnswer = (
    drugs: NucleoDrug[],
    source: "nucleo_dental" | "nucleo_chile",
    brandFromIsp?: string,
  ): VademecumAnswer => {
    const resolvedName = drugs[0].principio;
    const safetyTarget = ispInfo.detectedIngredient ? `${resolvedName} ${ispInfo.detectedIngredient}` : resolvedName;
    const safetyEv = evaluateForDrug(safetyTarget);
    const pedCalc = calculatePediatricSuspension(resolvedName, weight, ageYears);
    const avisoFuente = source === "nucleo_dental"
      ? (data.nucleo.verificado
          ? "Guía SDCEP (Reino Unido) para uso dental."
          : "Guía SDCEP (Reino Unido) para uso dental. Tabla en revisión: dilo así y que el cirujano dentista confirme.")
      : `${drugs[0].fuente.titulo}. Guía de referencia odontológica; el cirujano dentista valida la indicación.`;

    return {
      found: true,
      farmaco: resolvedName,
      fuente: source,
      avisoFuente,
      necesita: missingAgeWeight,
      ...(brandFromIsp ? { marcaConsultada: brandFromIsp } : {}),
      presentaciones: drugs.map(drug => {
        if (!child) {
          return {
            id: drug.id, via: drug.via, forma: drug.forma, indicacion: drug.indicacion, adulto: drug.adulto,
            pediatrico: drug.pediatrico,
            ...(drug.grave ? { infeccionGrave: drug.grave } : {}),
            contraindicaciones: drug.contraindicaciones, precauciones: drug.precauciones, fuente: drug.fuente,
          };
        }
        const byAge = drug.pediatrico.filter(band => bandMatchesAge(band.edad, ageYears as number));
        const byWeight = filterBandsByWeight(drug.pediatrico, weight);
        const mergedBands = [...byAge, ...byWeight.filter(b => !byAge.includes(b))];
        return {
          id: drug.id, via: drug.via, forma: drug.forma, indicacion: drug.indicacion, adulto: drug.adulto,
          bandaPediatrica: mergedBands,
          todasLasBandas: drug.pediatrico,
          ...(drug.maximo24h_ninos ? { maximo24hNinos: drug.maximo24h_ninos } : {}),
          ...(drug.grave ? { infeccionGrave: drug.grave } : {}),
          contraindicaciones: drug.contraindicaciones, precauciones: drug.precauciones, fuente: drug.fuente,
        };
      }),
      ...(safetyEv ? { seguridadPaciente: safetyEv } : {}),
      ...(pedCalc ? { calculoPediatria: pedCalc } : {}),
      ...(scenarioAddon ? { guiaEscenario: scenarioAddon } : {}),
      ...(ispInfo.summary ? { registroIspChile: ispInfo.summary } : {}),
      reglas: [...RULES, ...notes],
    };
  };

  const formatFdaAnswer = (
    resolvedLabel: string,
    entry: { claveFda: string; presentaciones: FdaPresentation[] },
    brandFromIsp?: string,
  ): VademecumAnswer => {
    const viaKey = fold(via);
    const matching = viaKey ? entry.presentaciones.filter(item => fold(item.via).includes(viaKey)) : [];
    const chosen = matching.length ? matching : entry.presentaciones;
    const safetyTarget = ispInfo.detectedIngredient ? `${resolvedLabel} ${ispInfo.detectedIngredient}` : resolvedLabel;
    const safetyEv = evaluateForDrug(safetyTarget);
    const pedCalc = calculatePediatricSuspension(resolvedLabel, weight, ageYears);
    return {
      found: true,
      farmaco: resolvedLabel,
      fuente: "ficha_fda",
      avisoFuente: "Ficha pública de la FDA (EE. UU.), en inglés; puede diferir de lo registrado en Chile. Dilo así, traduce solo lo necesario y que el cirujano dentista confirme la dosis.",
      necesita: missingAgeWeight,
      ...(brandFromIsp ? { marcaConsultada: brandFromIsp } : {}),
      presentaciones: chosen.map(item => ({
        via: item.via,
        nombreFda: item.nombreFda,
        tipo: item.tipo,
        fechaFicha: item.fecha,
        fuente: { titulo: "FDA, ficha del producto (set_id " + item.setId + ")", url: "https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=" + item.setId },
        dosis: (item.extractos.dosage_and_administration ?? "").slice(0, 1800),
        ...(item.extractos.pediatric_use ? { usoPediatrico: item.extractos.pediatric_use.slice(0, 500) } : {}),
        ...(item.extractos.contraindications ? { contraindicaciones: item.extractos.contraindications.slice(0, 500) } : {}),
      })),
      ...(safetyEv ? { seguridadPaciente: safetyEv } : {}),
      ...(pedCalc ? { calculoPediatria: pedCalc } : {}),
      ...(scenarioAddon ? { guiaEscenario: scenarioAddon } : {}),
      ...(ispInfo.summary ? { registroIspChile: ispInfo.summary } : {}),
      reglas: [...RULES, ...notes, "Si hay varias vías o presentaciones, pregunta cuál receta; no mezcles sus dosis."],
    };
  };

  // 3a. Coincidencia exacta primero (evita que «amoxicilina + ácido clavulánico» caiga en «amoxicilina» sola)
  const exactSdcep = findNucleoExact(data.nucleo.farmacos, farmaco, via);
  if (exactSdcep.length) return formatNucleoAnswer(exactSdcep, "nucleo_dental");

  const exactChile = findNucleoExact(EXTENDED_DENTAL_DRUGS, farmaco, via);
  if (exactChile.length) return formatNucleoAnswer(exactChile, "nucleo_chile");

  // 3b. Coincidencia por prefijo en monofármacos (p. ej. «fluoruro de sodio» → «Fluoruro de sodio 5000 ppm»)
  const prefixSdcep = findNucleoPrefix(data.nucleo.farmacos, farmaco, via);
  if (prefixSdcep.length) return formatNucleoAnswer(prefixSdcep, "nucleo_dental");

  const prefixChile = findNucleoPrefix(EXTENDED_DENTAL_DRUGS, farmaco, via);
  if (prefixChile.length) return formatNucleoAnswer(prefixChile, "nucleo_chile");

  // 3c. Coincidencia directa en extractos FDA
  const directFda = findFdaEntry(data.fda, farmaco);
  if (directFda) return formatFdaAnswer(farmaco, directFda[1]);

  // 3d. Resolución de marca comercial chilena a principio activo mediante catálogo ISP
  if (ispInfo.detectedIngredient) {
    const ing = ispInfo.detectedIngredient;
    const brandExactSdcep = findNucleoExact(data.nucleo.farmacos, ing, via);
    if (brandExactSdcep.length) return formatNucleoAnswer(brandExactSdcep, "nucleo_dental", farmaco);

    const brandExactChile = findNucleoExact(EXTENDED_DENTAL_DRUGS, ing, via);
    if (brandExactChile.length) return formatNucleoAnswer(brandExactChile, "nucleo_chile", farmaco);

    const brandPrefixSdcep = findNucleoPrefix(data.nucleo.farmacos, ing, via);
    if (brandPrefixSdcep.length) return formatNucleoAnswer(brandPrefixSdcep, "nucleo_dental", farmaco);

    const brandPrefixChile = findNucleoPrefix(EXTENDED_DENTAL_DRUGS, ing, via);
    if (brandPrefixChile.length) return formatNucleoAnswer(brandPrefixChile, "nucleo_chile", farmaco);

    if (!ispInfo.isMultiIngredientCombination) {
      const brandFda = findFdaEntry(data.fda, ing);
      if (brandFda) return formatFdaAnswer(ing, brandFda[1], farmaco);
    }

    // Producto registrado en ISP (p. ej. polifármaco comercial) sin tabla posológica propia: no inventar dosis.
    if (ispInfo.summary) {
      const safetyEv = evaluateForDrug(ing);
      return {
        found: true,
        farmaco: ispInfo.summary.productosChile[0]?.nombre ?? farmaco,
        fuente: "catalogo_isp",
        marcaConsultada: farmaco,
        avisoFuente: "Registro sanitario ISP Chile (identificación de principio activo y presentaciones, sin tabla posológica propia en el vademécum). No inventes la dosis: informa sus principios activos y pide al cirujano dentista que dicte la posología.",
        necesita: [],
        presentaciones: ispInfo.summary.productosChile,
        registroIspChile: ispInfo.summary,
        ...(safetyEv ? { seguridadPaciente: safetyEv } : {}),
        ...(scenarioAddon ? { guiaEscenario: scenarioAddon } : {}),
        reglas: [
          "Informa qué principios activos contiene esta marca según el ISP Chile y cualquier alerta de seguridadPaciente o control de receta.",
          "Como este producto combinado no tiene tabla de dosis propia en el vademécum, NO inventes su posología: pídele al cirujano dentista que la dicte.",
        ],
      };
    }
  }

  // 3e. Si el texto en `farmaco` era en realidad un escenario clínico («dolor posoperatorio», «infección dental»)
  const fallbackScenario = consultClinicalScenario(farmaco, effectiveSafety);
  if (fallbackScenario) {
    return consultVademecumData({ ...query, farmaco: "", escenario: farmaco }, data, options);
  }

  return {
    found: false,
    message: `No tengo ese fármaco en el vademécum (${farmaco}). No inventes la dosis: dile al cirujano dentista que no la tienes y que la dicte él.`,
  };
}

export const liveVademecumNames = new Set(["consult_vademecum","consult_reviewed_regimen","assess_reviewed_regimen"]);
export const liveVademecumFunctions = [{
  type: "function" as const, name: "consult_vademecum", strict: false,
  description: "Apoyo farmacológico odontológico y vademécum clínico (adultos y niños) cruzado con la ficha abierta y el registro ISP Chile. Úsalo para: (1) consultar dosis, frecuencia, duración o presentaciones de un principio activo o marca comercial chilena (amoxicilina, Ambilan, ketoprofeno, Nefersil, clorhexidina…); (2) pedir opciones de guía por escenario clínico (`escenario`: dolor agudo, infección odontogénica, profilaxis de endocarditis, candidiasis oral, herpes, edema posquirúrgico); (3) calcular dosis pediátricas exactas en mg y mL por peso (`edad_anos` y `peso_kg`); (4) calcular tubos máximos de 1,8 mL de anestesia local (`anestesico` + `peso_kg`); o (5) verificar alergias cruzadas, interacciones con medicamentos crónicos, anticoagulantes o embarazo. Nunca inventes una dosis: si found=false, dilo.",
  parameters: { type: "object", properties: {
    farmaco: { type: "string", description: "Principio activo o marca comercial chilena (ej. amoxicilina, Ambilan BID, ketoprofeno, Nefersil, clorhexidina)" },
    escenario: { type: "string", description: "Situación clínica cuando el cirujano dentista pregunta qué opciones o alternativas sugiere la guía (ej. dolor agudo, infección odontogénica, profilaxis endocarditis, candidiasis, herpes, edema posquirúrgico)" },
    anestesico: { type: "string", description: "Anestésico local para calcular máximo de tubos de 1,8 mL según peso y riesgo cardíaco (lidocaína, articaína, mepivacaína, bupivacaína o todos)" },
    via: { type: "string", description: "oral, sublingual, tópica, enjuague bucal… si se especificó" },
    edad_anos: { type: "number", description: "Edad del paciente en años (decimales para lactantes, ej. 0.75 para 9 meses)" },
    peso_kg: { type: "number", description: "Peso del paciente en kg (obligatorio para cálculo pediátrico en mL y tubos de anestesia)" },
    alergias_dichas: { type: "string", description: "Alergias mencionadas verbalmente en la conversación si aún no están guardadas en la ficha" },
    medicamentos_dichos: { type: "string", description: "Medicamentos actuales del paciente mencionados verbalmente (ej. warfarina, atorvastatina, litio, sertralina)" },
    condiciones_dichas: { type: "string", description: "Condiciones clínicas dichas verbalmente (ej. embarazada, lactancia, cardiopatía, insuficiencia renal, diabetes)" },
  }, required: [], additionalProperties: false },
}, {type:"function" as const,name:"consult_reviewed_regimen",strict:false,description:"Busca una referencia farmacológica revisada por combinación exacta de principio activo, indicación y presentación especificadas por el profesional. Solo referencia, no pauta posológica ni autorización de receta. No infieras campos.",parameters:{type:"object",properties:{drug:{type:"string"},indication:{type:"string"},presentation:{type:"string"}},required:["drug","indication","presentation"],additionalProperties:false}}, {type:"function" as const,name:"assess_reviewed_regimen",strict:false,description:"Cribado de una referencia revisada contra los antecedentes actuales de la ficha ABIERTA. Requiere principio activo, indicación y presentación exactos dictados por el profesional. No determina idoneidad, no prescribe, no guarda ni entrega dosis.",parameters:{type:"object",properties:{drug:{type:"string"},indication:{type:"string"},presentation:{type:"string"}},required:["drug","indication","presentation"],additionalProperties:false}}];

export const VADEMECUM_INSTRUCTION = "Farmacología y vademécum: cuando el cirujano dentista receta sin dictar la dosis completa, consulta por un principio activo o marca chilena (p. ej. Ambilan, Amoval, Nefersil), pregunta qué opciones sugiere la guía para un cuadro (dolor agudo, infección o absceso en alérgico a penicilina, profilaxis de endocarditis, candidiasis, herpes, edema posquirúrgico) o pide calcular dosis pediátricas o tubos de anestesia local de 1,8 mL, llama consult_vademecum (pasa farmaco, escenario o anestesico según corresponda, más alergias/medicamentos/condiciones dichos verbalmente; en menores de 18 años o cálculo de anestesia pide peso_kg si falta). Revisa siempre seguridadPaciente: si hay alertas contraindicado o interaccion_mayor (alergia o reactividad cruzada, anticoagulantes, interacciones, embarazo, edad), adviértelas primero; si estadoRegistro marca sin_registrar, recuerda que «sin registrar» no equivale a «niega» y sugiere confirmarlo. En pediatría usa calculoPediatria (mg y mL según concentración de la suspensión, sin calcular de memoria); en anestesia usa calculoAnestesia; si consulta una marca chilena o fármaco controlado lee registroIspChile. Propón en una o dos frases claras citando la fuente clínica y pregunta «¿la anoto así?»; anota solo con su sí. Si el cirujano dentista dicta su propia dosis, respétala y avisa solo si se sale del rango habitual o choca con una alerta de seguridad. Nunca inventes dosis (si found=false o es un combinado sin tabla propia, dilo). La decisión y validación clínica son siempre del cirujano dentista. REGLA PRIORITARIA: si consult_vademecum devuelve proposalAllowed=false, no propongas dosis, pautas, alternativas ni cálculos a partir de esa consulta o de memoria. Informa que la fuente está pendiente de revisión clínica y pide al profesional que dicte su pauta. Una receta dictada por el profesional se puede transcribir, sin completarla por inferencia. Las alertas son un cribado parcial, no una certificación de seguridad. Para consultar si existe una referencia revisada específica, usa consult_reviewed_regimen solo con principio activo, indicación y presentación exactos dictados por el profesional. El resultado nunca autoriza completar la receta. Si el profesional pide evaluar una referencia en el paciente abierto, usa assess_reviewed_regimen con esos tres criterios exactos. Informa primero alertas mayores, luego límites y datos faltantes. Nunca interpretes ausencia de alertas como seguridad o indicación confirmada. No envíes identificadores del paciente ni inventes antecedentes en argumentos; la aplicación usa la ficha abierta. No propongas dosis ni completes receta desde el resultado.";

let cache: Promise<VademecumData> | null = null;
/** Carga las tablas (una vez) desde los archivos públicos; el catálogo ISP es opcional para no bloquear si falta en pruebas aisladas. */
export function loadVademecum(fetcher: typeof fetch = fetch): Promise<VademecumData> {
  cache ??= Promise.all([
    fetcher("/datos/vademecum/nucleo-dental-sdcep.json"),
    fetcher("/datos/vademecum/fda-extractos.json"),
    fetcher("/datos/medicamentos-isp.json").then(r => (r.ok ? (r.json() as Promise<CatalogFile>) : null)).catch(() => null),
  ])
    .then(async ([nucleo, fda, ispFile]) => {
      if (!nucleo.ok || !fda.ok) throw new Error("No se pudo cargar el vademécum");
      return {
        nucleo: await nucleo.json() as NucleoFile,
        fda: await fda.json() as FdaFile,
        ...(ispFile ? { isp: loadCatalog(ispFile) } : {}),
      };
    })
    .catch(error => { cache = null; throw error; });
  return cache;
}

export async function consultVademecum(
  query: VademecumQuery,
  fetcherOrOptions?: typeof fetch | (VademecumOptions & { fetcher?: typeof fetch }),
): Promise<VademecumAnswer> {
  const fetcher = typeof fetcherOrOptions === "function" ? fetcherOrOptions : fetcherOrOptions?.fetcher;
  const options: VademecumOptions = typeof fetcherOrOptions === "object" && fetcherOrOptions ? { safety: fetcherOrOptions.safety } : {};
  try {
    return consultVademecumData(query, await loadVademecum(fetcher), options);
  } catch {
    return { found: false, message: "El vademécum no está disponible ahora. No inventes la dosis: pídele al cirujano dentista que la dicte." };
  }
}
