import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consultVademecumData, VADEMECUM_INSTRUCTION } from "../lib/vademecum.ts";
import { loadCatalog } from "../lib/medication-catalog.ts";
import { ageYearsFromBirthDate, evaluateDrugSafety } from "../lib/drug-safety.ts";
import { normalizeAnamnesis } from "../lib/anamnesis.ts";

const nucleo = JSON.parse(readFileSync(new URL("../public/datos/vademecum/nucleo-dental-sdcep.json", import.meta.url), "utf8"));
const fda = JSON.parse(readFileSync(new URL("../public/datos/vademecum/fda-extractos.json", import.meta.url), "utf8"));
const isp = loadCatalog(JSON.parse(readFileSync(new URL("../public/datos/medicamentos-isp.json", import.meta.url), "utf8")));
const data = { nucleo, fda, isp };

test("núcleo ampliado Chile: entrega esquemas diarios con fuente oficial y terminología cirujano dentista", () => {
  for (const query of [
    "amoxicilina con ácido clavulánico",
    "azitromicina",
    "cefadroxilo",
    "profilaxis endocarditis",
    "ketoprofeno",
    "naproxeno",
    "ketorolaco",
    "celecoxib",
    "etoricoxib",
    "metamizol",
    "clonixinato de lisina",
    "tramadol",
    "dexametasona",
    "prednisona",
    "clorhexidina",
    "bencidamina",
    "fluor 5000",
  ]) {
    const out = consultVademecumData({ farmaco: query, edad_anos: 40 }, data);
    assert.equal(out.found, true, query);
    assert.equal(out.fuente, "nucleo_chile", query);
    assert.ok(out.presentaciones.length >= 1, query);
    assert.ok(out.presentaciones[0].fuente?.url?.startsWith("https://"), query);
  }
  assert.doesNotMatch(VADEMECUM_INSTRUCTION, /odont[oó]log[oa]/i);
  assert.match(VADEMECUM_INSTRUCTION, /cirujano dentista/i);
});

test("puente ISP Chile: resuelve marcas comerciales chilenas a principio activo y advierte estupefacientes", () => {
  const ambilan = consultVademecumData({ farmaco: "Ambilan BID", edad_anos: 38 }, data);
  assert.equal(ambilan.found, true);
  assert.equal(ambilan.fuente, "nucleo_chile");
  assert.equal(ambilan.farmaco, "Amoxicilina + ácido clavulánico");
  assert.equal(ambilan.marcaConsultada, "Ambilan BID");
  assert.ok(ambilan.registroIspChile?.productosChile.some(p => /Ambilan BID/i.test(p.nombre)));

  const amoval = consultVademecumData({ farmaco: "Amoval", edad_anos: 32 }, data);
  assert.equal(amoval.found, true);
  assert.equal(amoval.fuente, "nucleo_dental");
  assert.equal(amoval.farmaco, "Amoxicilina");

  const nefersil = consultVademecumData({ farmaco: "Nefersil", edad_anos: 45 }, data);
  assert.equal(nefersil.found, true);
  assert.equal(nefersil.farmaco, "Clonixinato de lisina");

  const codeina = consultVademecumData({ farmaco: "codeína", edad_anos: 45 }, data);
  assert.equal(codeina.found, true);
  assert.equal(codeina.registroIspChile?.controlReceta, "Estupefaciente");
  assert.match(codeina.registroIspChile?.avisoControl ?? "", /receta cheque/i);
});

test("seguridad clínica: alergias cruzadas, cumarínicos, estatinas, litio, embarazo y regla sin registrar != niega", () => {
  // 1. Ficha vacía -> sin_registrar (nunca niega)
  const emptyCheck = evaluateDrugSafety("Amoxicilina", { anamnesis: normalizeAnamnesis({}) });
  assert.equal(emptyCheck.estadoRegistro.alergias, "sin_registrar");
  assert.equal(emptyCheck.estadoRegistro.medicamentos, "sin_registrar");
  assert.ok(emptyCheck.alertas.some(a => a.nivel === "aviso_registro"));

  // 2. Negación explícita -> estado niega y sin falsas alarmas de alergia
  const denied = evaluateDrugSafety("Amoxicilina", {
    anamnesis: normalizeAnamnesis({ allergies: "Niega alergias a medicamentos", medications: "No toma" }),
  });
  assert.equal(denied.estadoRegistro.alergias, "niega");
  assert.equal(denied.estadoRegistro.medicamentos, "niega");
  assert.equal(denied.aptoSinAlertasMayores, true);
  assert.equal(denied.alertas.length, 0);

  // Negación específica de penicilina tampoco dispara falsa alergia
  const deniedSpecific = evaluateDrugSafety("Amoxicilina", {
    anamnesis: normalizeAnamnesis({ allergies: "Niega alergia a penicilina", medications: "No toma" }),
  });
  assert.equal(deniedSpecific.aptoSinAlertasMayores, true);
  assert.equal(deniedSpecific.alertas.length, 0);

  // 3. Alergia a penicilina -> bloquea Amoxicilina + clavulánico y alerta reactividad cruzada en Cefadroxilo, pero permite Azitromicina
  const penAllergic = normalizeAnamnesis({ allergies: "Alérgica a amoxicilina", medications: "Ninguno" });
  assert.equal(evaluateDrugSafety("Amoxicilina + ácido clavulánico", { anamnesis: penAllergic }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Cefadroxilo", { anamnesis: penAllergic }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Azitromicina", { anamnesis: penAllergic }).aptoSinAlertasMayores, true);

  // 4. Paciente con acenocumarol (Neosintrom) -> bloquea metronidazol, miconazol gel e ibuprofeno; permite paracetamol y nistatina
  const coumarinPatient = normalizeAnamnesis({
    allergies: "Niega",
    anticoagulants: "si",
    medications: "Acenocumarol 4 mg",
  });
  assert.equal(evaluateDrugSafety("Metronidazol", { anamnesis: coumarinPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Miconazol", { anamnesis: coumarinPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Ibuprofeno", { anamnesis: coumarinPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Paracetamol", { anamnesis: coumarinPatient }).aptoSinAlertasMayores, true);
  assert.equal(evaluateDrugSafety("Nistatina", { anamnesis: coumarinPatient }).aptoSinAlertasMayores, true);

  // 5. Interacciones con estatinas CYP3A4, litio y antidepresivos ISRS
  const statinPatient = normalizeAnamnesis({ allergies: "Niega", medications: "Atorvastatina 20 mg, Sertralina 50 mg, Carbonato de litio" });
  assert.equal(evaluateDrugSafety("Claritromicina", { anamnesis: statinPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Azitromicina", { anamnesis: statinPatient }).aptoSinAlertasMayores, true);
  assert.equal(evaluateDrugSafety("Ibuprofeno", { anamnesis: statinPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Tramadol", { anamnesis: statinPatient }).aptoSinAlertasMayores, false);

  // 6. Embarazo -> contraindicado ketoprofeno/metamizol, apto paracetamol
  const pregnantPatient = normalizeAnamnesis({ allergies: "Niega", medications: "Ninguno", pregnancy: "embarazada" });
  assert.equal(evaluateDrugSafety("Ketoprofeno", { anamnesis: pregnantPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Metamizol", { anamnesis: pregnantPatient }).aptoSinAlertasMayores, false);
  assert.equal(evaluateDrugSafety("Paracetamol", { anamnesis: pregnantPatient }).aptoSinAlertasMayores, true);
});

test("sugerencias por escenario clínico: prefiltra y prioriza opciones seguras según la ficha del paciente", () => {
  const anticoagAnamnesis = normalizeAnamnesis({
    allergies: "Niega",
    anticoagulants: "si",
    medications: "Warfarina 5 mg",
  });
  const pain = consultVademecumData({ escenario: "dolor agudo" }, data, {
    safety: { ageYears: 68, anamnesis: anticoagAnamnesis },
  });
  assert.equal(pain.found, true);
  assert.equal(pain.fuente, "guia_escenario");
  assert.equal(pain.guiaEscenario?.opciones[0].principio, "Paracetamol");
  assert.equal(pain.guiaEscenario?.opciones[0].aptoParaEstePaciente, true);
  const ibuOption = pain.guiaEscenario?.opciones.find(o => o.principio === "Ibuprofeno");
  assert.equal(ibuOption?.aptoParaEstePaciente, false);

  const penAllergyAnamnesis = normalizeAnamnesis({ allergies: "Penicilina", medications: "Ninguno" });
  const infection = consultVademecumData({ escenario: "infección odontogénica" }, data, {
    safety: { ageYears: 34, anamnesis: penAllergyAnamnesis },
  });
  assert.equal(infection.found, true);
  assert.equal(infection.guiaEscenario?.opciones[0].aptoParaEstePaciente, true);
  assert.notEqual(infection.guiaEscenario?.opciones[0].principio, "Amoxicilina");
  const amoxOption = infection.guiaEscenario?.opciones.find(o => o.principio === "Amoxicilina");
  assert.equal(amoxOption?.aptoParaEstePaciente, false);
});

test("calculadoras deterministas por peso: suspensiones pediátricas en mL y tubos de anestesia local de 1,8 mL", () => {
  // Niño de 4 años y 16 kg -> Ibuprofeno 10 mg/kg = 160 mg/toma -> 8 mL (100 mg/5 mL) o 4 mL (200 mg/5 mL)
  const pedIbu = consultVademecumData({ farmaco: "Ibuprofeno", edad_anos: 4, peso_kg: 16 }, data);
  assert.equal(pedIbu.found, true);
  assert.deepEqual(pedIbu.necesita, []);
  assert.equal(pedIbu.calculoPediatria?.mgPorToma, 160);
  assert.deepEqual(
    pedIbu.calculoPediatria?.presentacionesLiquidasChile.map(p => p.mlPorToma),
    [8, 4],
  );
  assert.ok(pedIbu.presentaciones[0].bandaPediatrica.some(b => /4–6 años/.test(b.edad)));

  // Bandas por peso en SDCEP (Claritromicina: «1–11 años, 12–19 kg» -> 125 mg)
  const pedClari = consultVademecumData({ farmaco: "Claritromicina", edad_anos: 5, peso_kg: 16 }, data);
  assert.equal(pedClari.found, true);
  assert.ok(pedClari.presentaciones[0].bandaPediatrica.some(b => /12–19 kg/.test(b.edad) && b.dosis === "125 mg"));

  // Niño de 5 años y 18 kg -> Lidocaína 2% (4,4 mg/kg = 79,2 mg / 36 mg por tubo = 2,2 -> 2 tubos seguros)
  const pedLido = consultVademecumData({ anestesico: "lidocaína", edad_anos: 5, peso_kg: 18 }, data);
  assert.equal(pedLido.found, true);
  assert.equal(pedLido.fuente, "calculadora_anestesia");
  assert.ok(Array.isArray(pedLido.calculoAnestesia));
  assert.equal(pedLido.calculoAnestesia[0].mgMaximosAnestesico, 79.2);
  assert.equal(pedLido.calculoAnestesia[0].tubosMaximosSeguros, 2);

  // Paciente adulto de 75 kg con cardiopatía -> Lidocaína 2% c/epi 1:100.000 queda limitada a 2 tubos por tope de 0,04 mg de epinefrina
  const cardiacAnamnesis = normalizeAnamnesis({ conditions: ["cardiopatia"], allergies: "Niega", medications: "Bisoprolol" });
  const cardiacLido = consultVademecumData({ anestesico: "lidocaína", peso_kg: 75 }, data, {
    safety: { ageYears: 64, anamnesis: cardiacAnamnesis },
  });
  assert.equal(cardiacLido.found, true);
  assert.ok(Array.isArray(cardiacLido.calculoAnestesia));
  assert.equal(cardiacLido.calculoAnestesia[0].tubosMaximosSeguros, 2);
  assert.ok(cardiacLido.seguridadPaciente?.alertas.some(a => /0,04 mg de epinefrina/.test(a.conductaSugerida)));

  // Menor de 3 años -> Articaína bloqueada por edad (< 4 años)
  const toddlerArticaine = consultVademecumData({ anestesico: "articaína", edad_anos: 3, peso_kg: 14 }, data);
  assert.equal(toddlerArticaine.found, true);
  assert.ok(Array.isArray(toddlerArticaine.calculoAnestesia));
  assert.equal(toddlerArticaine.calculoAnestesia[0].contraindicadoPorEdad, true);
  assert.equal(toddlerArticaine.calculoAnestesia[0].tubosMaximosSeguros, 0);

  // Cálculo de edad desde fecha de nacimiento (incluyendo lactantes en decimales)
  assert.equal(ageYearsFromBirthDate("2026-03-11", "2026-12-11"), 0.75);
  assert.equal(ageYearsFromBirthDate("1986-06-10", "2026-12-11"), 40);
});
