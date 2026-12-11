/**
 * Motor determinista de seguridad farmacológica odontológica para Niza y recetas.
 *
 * Cruza un fármaco consultado o propuesto contra el contexto del paciente (anamnesis estructurada,
 * alergias/antecedentes heredados de la ficha, edad y datos dictados en la consulta).
 *
 * Reglas clínicas (AGENTS.md):
 * - Nunca convierte "sin registrar" en "niega": si alergias o medicamentos están vacíos, avisa que faltan por registrar.
 * - Respeta negaciones explícitas ("niega alergia a penicilina", "no toma anticoagulantes").
 * - No diagnostica ni prescribe por su cuenta: entrega alertas deterministas para que el cirujano dentista decida.
 */
import type { Anamnesis, ConditionId } from "./anamnesis.ts";

export type SafetyLevel = "contraindicado" | "interaccion_mayor" | "precaucion" | "aviso_registro";

export type SafetyAlert = {
  nivel: SafetyLevel;
  categoria: "alergia" | "interaccion" | "condicion" | "pediatria" | "embarazo_lactancia" | "registro";
  motivo: string;
  conductaSugerida: string;
};

export type PatientSafetyInput = {
  /** Edad del paciente en años (decimales permitidos para lactantes). */
  ageYears?: number | null;
  /** Anamnesis estructurada de la ficha abierta, si existe. */
  anamnesis?: Anamnesis | null;
  /** Campo allergies heredado de la tabla patients. */
  legacyAllergies?: string;
  /** Campo history heredado de la tabla patients. */
  legacyHistory?: string;
  /** Alergias adicionales mencionadas verbalmente en la consulta a Niza. */
  spokenAllergies?: string;
  /** Medicamentos actuales mencionados verbalmente en la consulta a Niza. */
  spokenMedications?: string;
  /** Condiciones mencionadas verbalmente (embarazo, anticoagulantes, insuficiencia renal, etc.). */
  spokenConditions?: string;
};

export type DrugFamily =
  | "penicilina"
  | "cefalosporina"
  | "macrolido_cyp3a4"
  | "azitromicina"
  | "lincosamida"
  | "nitroimidazol"
  | "azol_sistemico_o_miconazol"
  | "polieno_topico"
  | "aine"
  | "coxib"
  | "asa"
  | "pirazolona"
  | "paracetamol"
  | "opioide_tramadol"
  | "opioide_codeina"
  | "corticoide"
  | "tetraciclina"
  | "fluoroquinolona"
  | "antiviral_aciclovir"
  | "anestesico_local"
  | "vasoconstrictor_adrenergico"
  | "antiseptico_topico";

const fold = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9+%.\s/-]/g, " ").replace(/\s+/g, " ").trim();

const EMPTY_VALUE = /^(?:|sin registrar|no registrad[oa]s?|—|-|\?)$/i;
const EXPLICIT_NONE = /^(?:niega(?: alergias?(?: a medicamentos?)?| medicamentos?)?|sin alergias?(?: conocidas| a medicamentos?)?|sin medicamentos?(?: habituales)?|ningun[oa]|no|no refiere|no toma|no usa|nada)\.?$/i;

function isNegatedBefore(sentence: string, matchIndex: number): boolean {
  const prefix = sentence.slice(Math.max(0, matchIndex - 36), matchIndex);
  return /\b(?:niega|no|sin|nunca|descarta|descartad[oa]|tampoco|ni|dejo de|suspendi\w*)\b[^,.;:]*$/.test(prefix);
}

function hasAffirmativeMatch(rawText: string, pattern: RegExp): boolean {
  if (!rawText.trim()) return false;
  for (const clause of fold(rawText).split(/[.;\n!?]+/)) {
    const trimmed = clause.trim();
    if (!trimmed || EXPLICIT_NONE.test(trimmed)) continue;
    const globalRe = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g");
    for (const match of trimmed.matchAll(globalRe)) {
      if (!isNegatedBefore(trimmed, match.index ?? 0)) return true;
    }
  }
  return false;
}

/** Calcula edad exacta en años desde fecha YYYY-MM-DD (con decimales por mes en menores de 2 años para bandas de lactantes). */
export function ageYearsFromBirthDate(birthDate?: string | null, todayIso?: string): number | null {
  const m = (birthDate ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const ref = (todayIso ?? new Date().toISOString().slice(0, 10)).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!ref) return null;
  const [y1, m1, d1] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [y2, m2, d2] = [Number(ref[1]), Number(ref[2]), Number(ref[3])];
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  if (months < 0 || months > 125 * 12) return null;
  if (months < 24) return Math.max(0.08, Math.round((months / 12) * 100) / 100);
  return Math.floor(months / 12);
}

/** Clasifica un principio activo o combinación en sus familias farmacológicas relevantes para odontología. */
export function classifyDrugFamilies(drugName: string): Set<DrugFamily> {
  const d = fold(drugName);
  const out = new Set<DrugFamily>();
  if (!d) return out;

  if (/\b(amoxicilin\w*|clavulan\w*|fenoximetilpenicilin\w*|penicilin\w*|ampicilin\w*|cloxacilin\w*|flucloxacilin\w*|aminopenicilin\w*)\b/.test(d)) {
    out.add("penicilina");
  }
  if (/\b(cefadroxil\w*|cefalexin\w*|cefuroxim\w*|ceftriaxon\w*|cefazolin\w*|cefixim\w*|cefpodoxim\w*|cefalosporin\w*)\b/.test(d)) {
    out.add("cefalosporina");
  }
  if (/\b(claritromicin\w*|eritromicin\w*)\b/.test(d)) {
    out.add("macrolido_cyp3a4");
  }
  if (/\b(azitromicin\w*)\b/.test(d)) {
    out.add("azitromicina");
  }
  if (/\b(clindamicin\w*|lincomicin\w*)\b/.test(d)) {
    out.add("lincosamida");
  }
  if (/\b(metronidazol|tinidazol|ornidazol)\b/.test(d)) {
    out.add("nitroimidazol");
  }
  if (/\b(fluconazol|miconazol|ketoconazol|itraconazol|voriconazol|posaconazol)\b/.test(d)) {
    out.add("azol_sistemico_o_miconazol");
  }
  if (/\b(nistatin\w*|anfotericin\w*)\b/.test(d)) {
    out.add("polieno_topico");
  }
  if (/\b(acido acetilsalicilico|aspirin\w*)\b/.test(d)) {
    out.add("asa");
    out.add("aine");
  }
  if (/\b(ibuprofen\w*|ketoprofen\w*|dexketoprofen\w*|naproxen\w*|diclofenac\w*|ketorolac\w*|meloxicam|piroxicam|acido mefenamico|clonixin\w*|flurbiprofen\w*|indometacin\w*|aine)\b/.test(d)) {
    out.add("aine");
  }
  if (/\b(celecoxib|etoricoxib|parecoxib)\b/.test(d)) {
    out.add("coxib");
  }
  if (/\b(metamizol|dipiron\w*)\b/.test(d)) {
    out.add("pirazolona");
  }
  if (/\b(paracetamol|acetaminofen\w*)\b/.test(d)) {
    out.add("paracetamol");
  }
  if (/\b(tramadol)\b/.test(d)) {
    out.add("opioide_tramadol");
  }
  if (/\b(codein\w*)\b/.test(d)) {
    out.add("opioide_codeina");
  }
  if (/\b(prednison\w*|prednisolon\w*|dexametason\w*|betametason\w*|deflazacort|metilprednisolon\w*|hidrocortison\w*|triamcinolon\w*)\b/.test(d)) {
    out.add("corticoide");
  }
  if (/\b(doxiciclin\w*|tetraciclin\w*|minociclin\w*)\b/.test(d)) {
    out.add("tetraciclina");
  }
  if (/\b(ciprofloxacin\w*|levofloxacin\w*|moxifloxacin\w*)\b/.test(d)) {
    out.add("fluoroquinolona");
  }
  if (/\b(aciclovir|valaciclovir|famciclovir)\b/.test(d)) {
    out.add("antiviral_aciclovir");
  }
  if (/\b(lidocain\w*|articain\w*|mepivacain\w*|bupivacain\w*|prilocain\w*)\b/.test(d)) {
    out.add("anestesico_local");
  }
  if (/\b(epinefrin\w*|adrenalin\w*|levonordefrin\w*|felipresin\w*|con vasoconstrictor|1:100\.?000|1:200\.?000|1:80\.?000|1:50\.?000)\b/.test(d)) {
    out.add("vasoconstrictor_adrenergico");
  }
  if (/\b(clorhexidin\w*|bencidamin\w*|benzidamin\w*|cetilpiridinio|fluor\w*)\b/.test(d)) {
    out.add("antiseptico_topico");
  }
  return out;
}

export type SafetyEvaluation = {
  aptoSinAlertasMayores: boolean;
  estadoRegistro: {
    alergias: "registrada" | "niega" | "sin_registrar";
    medicamentos: "registrada" | "niega" | "sin_registrar";
  };
  alertas: SafetyAlert[];
};

function registrationState(values: Array<string | undefined>): "registrada" | "niega" | "sin_registrar" {
  const meaningful = values.map(v => (v ?? "").trim()).filter(v => !EMPTY_VALUE.test(v));
  if (!meaningful.length) return "sin_registrar";
  if (meaningful.every(v => EXPLICIT_NONE.test(fold(v)))) return "niega";
  return "registrada";
}

/** Evalúa de forma determinista si un fármaco presenta alergias, interacciones o contraindicaciones en el paciente. */
export function evaluateDrugSafety(drugName: string, input: PatientSafetyInput = {}): SafetyEvaluation {
  const families = classifyDrugFamilies(drugName);
  const drugKey = fold(drugName);
  const a = input.anamnesis ?? null;
  const alerts: SafetyAlert[] = [];
  const seen = new Set<string>();
  const add = (key: string, alert: SafetyAlert) => {
    if (!seen.has(key)) {
      seen.add(key);
      alerts.push(alert);
    }
  };

  const allergyState = registrationState([a?.allergies, input.legacyAllergies, input.spokenAllergies]);
  const medState = registrationState([a?.medications, input.spokenMedications]);

  const allergyText = [a?.allergies ?? "", input.legacyAllergies ?? "", input.spokenAllergies ?? ""].join(". ");
  const medText = [a?.medications ?? "", input.spokenMedications ?? "", input.legacyHistory ?? ""].join(". ");
  const conditionText = [a?.otherConditions ?? "", a?.observations ?? "", input.legacyHistory ?? "", input.spokenConditions ?? ""].join(". ");
  const condSet = new Set<ConditionId>(a?.conditions ?? []);

  // ── 1. Alergias y reactividad cruzada ────────────────────────────────────────
  const penicillinAllergy = hasAffirmativeMatch(allergyText, /\b(penicilin\w*|amoxicilin\w*|ampicilin\w*|betalactam\w*|aminan|amoval|augmentin|ambil\w*)\b/);
  const cephalosporinAllergy = hasAffirmativeMatch(allergyText, /\b(cefalosporin\w*|cefadroxil\w*|cefalexin\w*|cefuroxim\w*|ceftriaxon\w*)\b/);
  const nsaidAllergy =
    hasAffirmativeMatch(allergyText, /\b(aines?|antiinflamatori\w*|aspirin\w*|acido acetilsalicilico|ibuprofen\w*|diclofenac\w*|ketoprofen\w*|naproxen\w*|ketorolac\w*|meloxicam)\b/) ||
    a?.followUps?.["asma-aine"]?.v === "no-tolera";
  const pyrazoloneAllergy = hasAffirmativeMatch(allergyText, /\b(metamizol|dipiron\w*|pirazolon\w*)\b/);
  const macrolideAllergy = hasAffirmativeMatch(allergyText, /\b(macrolid\w*|claritromicin\w*|azitromicin\w*|eritromicin\w*)\b/);
  const clindaAllergy = hasAffirmativeMatch(allergyText, /\b(clindamicin\w*|lincomicin\w*|lincosamid\w*)\b/);
  const metroAllergy = hasAffirmativeMatch(allergyText, /\b(metronidazol|tinidazol|nitroimidazol\w*)\b/);
  const sulfiteAllergy = hasAffirmativeMatch(allergyText, /\b(sulfit\w*|bisulfit\w*|metabisulfit\w*)\b/);
  const tramadolAllergy = hasAffirmativeMatch(allergyText, /\b(tramadol|opioid\w*|codein\w*|morfin\w*)\b/);
  const chxAllergy = hasAffirmativeMatch(allergyText, /\b(clorhexidin\w*)\b/);

  // Alergia literal al mismo principio activo nombrado.
  const firstToken = drugKey.split(/\s+/)[0] ?? "";
  if (firstToken.length >= 5 && hasAffirmativeMatch(allergyText, new RegExp(`\\b${firstToken.slice(0, 6)}\\w*\\b`))) {
    add("alergia-directa", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: `Alergia registrada relacionada con ${drugName}.`,
      conductaSugerida: "No prescribir este fármaco; elegir una familia farmacológica alternativa sin reactividad cruzada.",
    });
  }

  if (penicillinAllergy && families.has("penicilina")) {
    add("alergia-penicilina", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Paciente con alergia registrada a penicilinas / betalactámicos.",
      conductaSugerida: "Contraindicado. En infección odontogénica valorar azitromicina, metronidazol (si no usa cumarínicos) o clindamicina según gravedad.",
    });
  }
  if (penicillinAllergy && families.has("cefalosporina")) {
    add("cruzada-cefalosporina", {
      nivel: "interaccion_mayor",
      categoria: "alergia",
      motivo: "Alergia a penicilina registrada: posible reactividad cruzada con cefalosporinas de 1.ª generación (cefadroxilo/cefalexina comparten cadena lateral con aminopenicilinas).",
      conductaSugerida: "Evitar cefadroxilo/cefalexina especialmente si la reacción previa fue anafilaxia, angioedema o urticaria inmediata; preferir azitromicina o metronidazol.",
    });
  }
  if (cephalosporinAllergy && (families.has("cefalosporina") || families.has("penicilina"))) {
    add("alergia-cefalosporina", {
      nivel: families.has("cefalosporina") ? "contraindicado" : "precaucion",
      categoria: "alergia",
      motivo: "Antecedente de alergia a cefalosporinas.",
      conductaSugerida: "Evitar cefalosporinas y valorar alternativa no betalactámica si hubo hipersensibilidad inmediata.",
    });
  }
  if (nsaidAllergy && (families.has("aine") || families.has("coxib"))) {
    add("alergia-aine", {
      nivel: families.has("aine") ? "contraindicado" : "interaccion_mayor",
      categoria: "alergia",
      motivo: "Hipersensibilidad registrada a AINEs / ácido acetilsalicílico (o asma intolerante a AINE).",
      conductaSugerida: "Evitar AINEs convencionales; usar paracetamol como primera línea analgésica.",
    });
  }
  if (pyrazoloneAllergy && families.has("pirazolona")) {
    add("alergia-metamizol", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia registrada a metamizol / pirazolonas.",
      conductaSugerida: "No indicar metamizol; usar paracetamol o alternativa tolerada.",
    });
  }
  if (macrolideAllergy && (families.has("macrolido_cyp3a4") || families.has("azitromicina"))) {
    add("alergia-macrolido", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia registrada a macrólidos.",
      conductaSugerida: "Evitar azitromicina, claritromicina y eritromicina.",
    });
  }
  if (clindaAllergy && families.has("lincosamida")) {
    add("alergia-clinda", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia registrada a clindamicina / lincosamidas.",
      conductaSugerida: "No prescribir clindamicina.",
    });
  }
  if (metroAllergy && families.has("nitroimidazol")) {
    add("alergia-metro", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia registrada a metronidazol / nitroimidazoles.",
      conductaSugerida: "No prescribir metronidazol.",
    });
  }
  if (tramadolAllergy && (families.has("opioide_tramadol") || families.has("opioide_codeina"))) {
    add("alergia-opioide", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia o intolerancia registrada a tramadol / opioides.",
      conductaSugerida: "Evitar tramadol y codeína.",
    });
  }
  if (sulfiteAllergy && families.has("vasoconstrictor_adrenergico")) {
    add("alergia-sulfitos", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia a sulfitos / metabisulfito: los tubos con epinefrina o levonordefrina contienen antioxidante bisulfito.",
      conductaSugerida: "Usar anestésico local sin vasoconstrictor (por ejemplo, mepivacaína 3 % simple).",
    });
  }
  if (chxAllergy && /clorhexidin/.test(drugKey)) {
    add("alergia-chx", {
      nivel: "contraindicado",
      categoria: "alergia",
      motivo: "Alergia registrada a clorhexidina (riesgo de reacción anafiláctica severa).",
      conductaSugerida: "Contraindicado incluso en colutorio o gel tópico.",
    });
  }
  if (a?.anesthesiaReactions?.trim() && families.has("anestesico_local")) {
    add("reaccion-anestesia", {
      nivel: "interaccion_mayor",
      categoria: "alergia",
      motivo: `Antecedente de reacción previa a anestesia local: «${a.anesthesiaReactions.trim()}».`,
      conductaSugerida: "Revisar el agente exacto implicado y si correspondió a vasoconstrictor o conservante antes de infiltrar.",
    });
  }

  // ── 2. Anticoagulantes, antiagregantes y coagulación ────────────────────────
  const takesCoumarin = hasAffirmativeMatch(medText + ". " + conditionText, /\b(warfarin\w*|acenocumarol|neosintrom|cumarin\w*)\b/);
  const takesDoac = hasAffirmativeMatch(medText + ". " + conditionText, /\b(rivaroxaban|xarelto|apixaban|eliquis|dabigatran|pradaxa|edoxaban)\b/);
  const takesAntiplatelet = hasAffirmativeMatch(medText + ". " + conditionText, /\b(clopidogrel|plavix|ticagrelor|prasugrel|aspirina|acido acetilsalicilico)\b/);
  const anticoagulated = a?.anticoagulants === "si" || condSet.has("coagulacion") || takesCoumarin || takesDoac || takesAntiplatelet ||
    hasAffirmativeMatch(conditionText, /\b(anticoagul\w*|antiagreg\w*|hemofili\w*|von willebrand)\b/);

  if ((takesCoumarin || a?.anticoagulants === "si") && (families.has("nitroimidazol") || families.has("azol_sistemico_o_miconazol") || families.has("macrolido_cyp3a4"))) {
    add("cumarinico-inhibidor", {
      nivel: takesCoumarin ? "contraindicado" : "interaccion_mayor",
      categoria: "interaccion",
      motivo: "Interacción grave con anticoagulantes cumarínicos (warfarina / acenocumarol): metronidazol, miconazol (incluso gel bucal), fluconazol y claritromicina elevan marcadamente el INR y el riesgo de hemorragia.",
      conductaSugerida: "Evitar. Para infección dental valorar amoxicilina (o azitromicina si alergia); para candidiasis oral preferir nistatina en suspensión tópica.",
    });
  }
  if (anticoagulated && (families.has("aine") || families.has("coxib") || families.has("asa"))) {
    add("anticoag-aine", {
      nivel: "interaccion_mayor",
      categoria: "interaccion",
      motivo: "Paciente anticoagulado, antiagregado o con trastorno de coagulación: los AINEs y el ácido acetilsalicílico aumentan significativamente el riesgo de sangrado digestivo y posoperatorio.",
      conductaSugerida: "Evitar AINEs y aspirina; preferir paracetamol como analgésico de elección y medidas hemostáticas locales.",
    });
  }

  // ── 3. Interacciones fármaco-fármaco con medicación crónica ─────────────────
  const takesLithium = hasAffirmativeMatch(medText, /\b(litio|carbonato de litio)\b/);
  const takesMethotrexate = hasAffirmativeMatch(medText, /\b(metotrexat\w*|metrotexat\w*|metotrexat\w*)\b/);
  const takesStatinCyp3a4 = hasAffirmativeMatch(medText, /\b(atorvastatin\w*|simvastatin\w*|lovastatin\w*)\b/);
  const takesSerotonergic = hasAffirmativeMatch(medText, /\b(sertralin\w*|fluoxetin\w*|escitalopram|citalopram|paroxetin\w*|venlafaxin\w*|duloxetin\w*|amitriptilin\w*|mirtazapin\w*|trazodon\w*|bupropion)\b/);
  const takesAntihypertensive = condSet.has("hipertension") || hasAffirmativeMatch(medText, /\b(losartan|valsartan|candesartan|telmisartan|irbesartan|enalapril|lisinopril|ramipril|captopril|hidroclorotiazid\w*|furosemid\w*|espironolacton\w*)\b/);
  const takesDigoxin = hasAffirmativeMatch(medText, /\b(digoxin\w*)\b/);
  const takesSulfonylurea = hasAffirmativeMatch(medText, /\b(glibenclamid\w*|glimepirid\w*|gliclazid\w*)\b/);
  const takesAntiresorptive = condSet.has("osteoporosis") || hasAffirmativeMatch(medText + ". " + conditionText, /\b(alendronat\w*|zoledron\w*|risedronat\w*|ibandronat\w*|bisfosfonat\w*|bifosfonat\w*|denosumab)\b/);

  if (takesLithium && (families.has("aine") || families.has("coxib") || families.has("nitroimidazol"))) {
    add("litio-interaccion", {
      nivel: "interaccion_mayor",
      categoria: "interaccion",
      motivo: "Paciente en tratamiento con litio: los AINEs, coxibs y metronidazol reducen la excreción renal de litio y pueden provocar toxicidad grave.",
      conductaSugerida: "Evitar AINEs y metronidazol; preferir paracetamol para analgesia.",
    });
  }
  if (takesMethotrexate && (families.has("aine") || families.has("asa") || families.has("penicilina"))) {
    add("metotrexato-interaccion", {
      nivel: families.has("aine") || families.has("asa") ? "interaccion_mayor" : "precaucion",
      categoria: "interaccion",
      motivo: "Paciente usa metotrexato: los AINEs/aspirina (y en menor medida penicilinas en dosis altas) pueden reducir su eliminación renal y aumentar toxicidad hematológica.",
      conductaSugerida: "Para analgesia preferir paracetamol; si requiere amoxicilina, vigilar signos de toxicidad o confirmar esquema de dosis baja reumatológica.",
    });
  }
  if (takesStatinCyp3a4 && (families.has("macrolido_cyp3a4") || families.has("azol_sistemico_o_miconazol"))) {
    add("estatina-cyp3a4", {
      nivel: "interaccion_mayor",
      categoria: "interaccion",
      motivo: "Interacción con atorvastatina / simvastatina: claritromicina, eritromicina, fluconazol y miconazol inhiben CYP3A4 y elevan el riesgo de miopatía y rabdomiólisis.",
      conductaSugerida: "Preferir azitromicina (no inhibe CYP3A4) como macrólido o nistatina tópica en candidiasis oral.",
    });
  }
  if ((takesSerotonergic || condSet.has("epilepsia")) && families.has("opioide_tramadol")) {
    add("tramadol-serotonina-epilepsia", {
      nivel: "interaccion_mayor",
      categoria: "interaccion",
      motivo: condSet.has("epilepsia")
        ? "Paciente con epilepsia / convulsiones: el tramadol reduce el umbral convulsivo."
        : "Paciente usa antidepresivos serotoninérgicos / tricíclicos: el tramadol aumenta el riesgo de síndrome serotoninérgico y reduce el umbral convulsivo.",
      conductaSugerida: "Evitar tramadol; optimizar analgesia con paracetamol o AINEs (si no están contraindicados) y control local.",
    });
  }
  if (takesAntihypertensive && (families.has("aine") || families.has("coxib")) && !families.has("asa")) {
    add("hta-aine", {
      nivel: "precaucion",
      categoria: "interaccion",
      motivo: "Hipertensión o uso de IECA/ARA-II/diuréticos: los AINEs pueden elevar la presión arterial y deteriorar la función renal si se prolongan.",
      conductaSugerida: "Si se indica un AINE, limitar a la menor dosis eficaz por un máximo de 3 a 5 días, o preferir paracetamol.",
    });
  }
  if (takesDigoxin && families.has("macrolido_cyp3a4")) {
    add("digoxina-macrolido", {
      nivel: "interaccion_mayor",
      categoria: "interaccion",
      motivo: "Claritromicina y eritromicina elevan los niveles plasmáticos de digoxina (riesgo de toxicidad digitálica).",
      conductaSugerida: "Evitar claritromicina/eritromicina; valorar otra familia antibiótica.",
    });
  }
  if (takesSulfonylurea && families.has("azol_sistemico_o_miconazol")) {
    add("sulfonilurea-azol", {
      nivel: "interaccion_mayor",
      categoria: "interaccion",
      motivo: "Fluconazol y miconazol potencian sulfonilureas (glibenclamida/glimepirida) con riesgo de hipoglucemia severa.",
      conductaSugerida: "Preferir nistatina tópica para candidiasis oral.",
    });
  }

  // ── 4. Embarazo, lactancia, órganos y edad ──────────────────────────────────
  const pregnant = a?.pregnancy === "embarazada" || hasAffirmativeMatch(conditionText, /\b(embarazad\w*|embarazo|gestant\w*)\b/);
  const lactating = a?.pregnancy === "lactancia" || hasAffirmativeMatch(conditionText, /\b(lactancia|amamantando)\b/);

  if (pregnant) {
    if (families.has("aine") || families.has("coxib") || families.has("pirazolona") || families.has("tetraciclina") || families.has("fluoroquinolona") || families.has("macrolido_cyp3a4")) {
      add("embarazo-contraindicado", {
        nivel: "contraindicado",
        categoria: "embarazo_lactancia",
        motivo: "Paciente embarazada: AINEs, coxibs, metamizol, claritromicina, tetraciclinas y fluoroquinolonas deben evitarse en el embarazo (riesgo fetal y cierre precoz del ductus arterioso con AINEs).",
        conductaSugerida: "Para dolor usar paracetamol; para infección bacteriana odontogénica valorar amoxicilina, penicilina V, cefadroxilo, azitromicina o clindamicina.",
      });
    }
    if (families.has("opioide_tramadol") || families.has("opioide_codeina")) {
      add("embarazo-opioide", {
        nivel: "interaccion_mayor",
        categoria: "embarazo_lactancia",
        motivo: "Paciente embarazada: evitar tramadol y codeína salvo indicación médica estricta.",
        conductaSugerida: "Preferir paracetamol y resolución local de la causa odontológica.",
      });
    }
  }
  if (lactating && (families.has("pirazolona") || families.has("opioide_codeina") || families.has("opioide_tramadol") || families.has("asa"))) {
    add("lactancia-evitar", {
      nivel: "interaccion_mayor",
      categoria: "embarazo_lactancia",
      motivo: "Paciente en lactancia: evitar codeína, tramadol, metamizol y ácido acetilsalicílico en dosis analgésicas (paso a leche materna y riesgo en lactante).",
      conductaSugerida: "En lactancia son compatibles habituales paracetamol e ibuprofeno en dosis estándar.",
    });
  }

  if (condSet.has("renal") || hasAffirmativeMatch(conditionText, /\b(insuficiencia renal|enfermedad renal|dialisis|nefropati\w*)\b/)) {
    if (families.has("aine") || families.has("coxib")) {
      add("renal-aine", {
        nivel: "contraindicado",
        categoria: "condicion",
        motivo: "Enfermedad renal registrada: los AINEs, ketorolaco y coxibs pueden agravar la función renal.",
        conductaSugerida: "Evitar AINEs; preferir paracetamol.",
      });
    } else if (families.has("penicilina") || families.has("cefalosporina") || families.has("antiviral_aciclovir") || families.has("macrolido_cyp3a4")) {
      add("renal-ajuste", {
        nivel: "precaucion",
        categoria: "condicion",
        motivo: "Enfermedad renal registrada: puede requerir ajuste de intervalo según velocidad de filtración glomerular.",
        conductaSugerida: "Verificar grado de insuficiencia renal antes de definir frecuencia de dosis.",
      });
    }
  }

  if (condSet.has("gastrica") || hasAffirmativeMatch(conditionText, /\b(ulcera|hemorragia digestiva|gastritis erosiva)\b/)) {
    if (families.has("aine") || families.has("asa")) {
      add("gastrica-aine", {
        nivel: "interaccion_mayor",
        categoria: "condicion",
        motivo: "Antecedente de gastritis / reflujo / úlcera: los AINEs convencionales y la aspirina irritan la mucosa gástrica y aumentan riesgo ulceroso.",
        conductaSugerida: "Preferir paracetamol, o si un antiinflamatorio es indispensable valorar gastroprotección con inhibidor de bomba de protones.",
      });
    } else if (families.has("corticoide")) {
      add("gastrica-corticoide", {
        nivel: "precaucion",
        categoria: "condicion",
        motivo: "Antecedente gástrico: precaución con corticoides sistémicos (especialmente si se combinan con AINEs).",
        conductaSugerida: "No combinar corticoide oral con AINE sin gastroprotección.",
      });
    }
  }

  if (condSet.has("cardiopatia") || hasAffirmativeMatch(conditionText, /\b(cardiopati\w*|infarto|insuficiencia cardiaca|angina|stent|arritmi\w*)\b/)) {
    if (/\bdiclofenac/.test(drugKey) || families.has("coxib")) {
      add("cardio-diclofenaco-coxib", {
        nivel: "contraindicado",
        categoria: "condicion",
        motivo: "Enfermedad cardíaca registrada: diclofenaco y coxibs (celecoxib/etoricoxib) están contraindicados en cardiopatía isquémica e insuficiencia cardíaca.",
        conductaSugerida: "Usar paracetamol; si se requiere antiinflamatorio y no está anticoagulado, naproxeno en pauta corta tiene mejor perfil cardiovascular que diclofenaco.",
      });
    }
    if (families.has("vasoconstrictor_adrenergico")) {
      add("cardio-vasoconstrictor", {
        nivel: "precaucion",
        categoria: "condicion",
        motivo: "Enfermedad cardíaca registrada: limitar la dosis total de vasoconstrictor adrenérgico.",
        conductaSugerida: "Máximo 0,04 mg de epinefrina por sesión (equivalente a 2 tubos de 1,8 mL al 1:100.000 o 4 tubos al 1:200.000) con aspiración previa, o usar mepivacaína 3 % sin vasoconstrictor.",
      });
    }
  }

  if (condSet.has("hepatitis") || hasAffirmativeMatch(conditionText, /\b(hepatopati\w*|cirrosis|insuficiencia hepatica|hepatitis)\b/)) {
    if (families.has("paracetamol")) {
      add("hepatico-paracetamol", {
        nivel: "precaucion",
        categoria: "condicion",
        motivo: "Antecedente hepático registrado: no usar el tope estándar de 4 g/día de paracetamol.",
        conductaSugerida: "En daño hepático limitar paracetamol a un máximo de 2 g en 24 horas (por ejemplo, 500 mg cada 8 horas).",
      });
    }
    if (/\bclavulan/.test(drugKey) || families.has("azol_sistemico_o_miconazol") || families.has("macrolido_cyp3a4")) {
      add("hepatico-metabolismo", {
        nivel: "precaucion",
        categoria: "condicion",
        motivo: "Antecedente hepático: precaución con amoxicilina + ácido clavulánico, azoles sistémicos y macrólidos.",
        conductaSugerida: "Valorar función hepática actual y pauta más corta eficaz.",
      });
    }
  }

  if (condSet.has("diabetes") && families.has("corticoide")) {
    add("diabetes-corticoide", {
      nivel: "precaucion",
      categoria: "condicion",
      motivo: "Diabetes registrada: los corticoides sistémicos (dexametasona, prednisona, betametasona) producen hiperglucemia transitoria.",
      conductaSugerida: "Usar solo si el beneficio antiinflamatorio lo justifica, en dosis única o pauta corta, advirtiendo control glucémico.",
    });
  }

  if (takesAntiresorptive) {
    add("antirresortivos-mronj", {
      nivel: "precaucion",
      categoria: "condicion",
      motivo: "Antecedente de osteoporosis / bisfosfonatos o denosumab en la ficha.",
      conductaSugerida: "Si la consulta se asocia a exodoncia o cirugía ósea, considerar protocolo preventivo de osteonecrosis mandibular asociada a medicamentos (MRONJ).",
    });
  }

  if (condSet.has("valvular") || hasAffirmativeMatch(conditionText, /\b(protesis valvular|endocarditis previa|cardiopatia congenita cianotica)\b/)) {
    add("riesgo-endocarditis", {
      nivel: "precaucion",
      categoria: "condicion",
      motivo: "Paciente con antecedente valvular / riesgo de endocarditis infecciosa.",
      conductaSugerida: "Verificar si el procedimiento manipula tejido gingival o región periapical para indicar profilaxis antibiótica 30–60 min antes.",
    });
  }

  const age = typeof input.ageYears === "number" && Number.isFinite(input.ageYears) ? input.ageYears : null;
  if (age !== null && age < 18) {
    if (families.has("asa") && age < 16) {
      add("pediatria-asa", {
        nivel: "contraindicado",
        categoria: "pediatria",
        motivo: `Paciente de ${age} años: ácido acetilsalicílico contraindicado en menores de 16 años por riesgo de síndrome de Reye.`,
        conductaSugerida: "Usar paracetamol o ibuprofeno pediátrico ajustado por peso.",
      });
    }
    if (/\b(ketorolac|diclofenac|etoricoxib|celecoxib)\b/.test(drugKey)) {
      add("pediatria-aine-adulto", {
        nivel: "interaccion_mayor",
        categoria: "pediatria",
        motivo: `Paciente pediátrico (${age} años): ${drugName} no se recomienda en odontología pediátrica ambulatoria.`,
        conductaSugerida: "Preferir paracetamol o ibuprofeno calculados por peso (mg/kg).",
      });
    }
    if (families.has("tetraciclina") && age < 8) {
      add("pediatria-tetraciclina", {
        nivel: "contraindicado",
        categoria: "pediatria",
        motivo: `Menor de 8 años (${age} años): las tetraciclinas causan pigmentación permanente e hipoplasia del esmalte en formación.`,
        conductaSugerida: "Contraindicado.",
      });
    }
    if (/\barticain/.test(drugKey) && age < 4) {
      add("pediatria-articaina", {
        nivel: "contraindicado",
        categoria: "pediatria",
        motivo: `Menor de 4 años (${age} años): articaína no está recomendada bajo los 4 años de edad.`,
        conductaSugerida: "Usar lidocaína 2 % calculada estrictamente por kg de peso.",
      });
    }
  }

  // ── 5. Aviso transparente cuando faltan antecedentes en la ficha ────────────
  if (allergyState === "sin_registrar") {
    add("registro-alergias", {
      nivel: "aviso_registro",
      categoria: "registro",
      motivo: "Alergias sin registrar en la ficha (recuerda: «sin registrar» no equivale a «niega»).",
      conductaSugerida: "Preguntar explícitamente al paciente por alergias a medicamentos antes de emitir la receta.",
    });
  }
  if (medState === "sin_registrar") {
    add("registro-medicamentos", {
      nivel: "aviso_registro",
      categoria: "registro",
      motivo: "Medicamentos habituales sin registrar en la anamnesis.",
      conductaSugerida: "Confirmar si toma anticoagulantes u otros fármacos crónicos antes de prescribir.",
    });
  }

  const hasBlocker = alerts.some(item => item.nivel === "contraindicado" || item.nivel === "interaccion_mayor");
  return {
    aptoSinAlertasMayores: !hasBlocker,
    estadoRegistro: { alergias: allergyState, medicamentos: medState },
    alertas: alerts,
  };
}
