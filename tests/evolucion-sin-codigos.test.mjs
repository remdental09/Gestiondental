import { test } from "node:test";
import assert from "node:assert/strict";
import { clinicalProcedureText, clinicalDiagnosisText, withoutIcdCodes } from "../lib/clinical-procedure-text.ts";
import { withPrestacionesSection } from "../lib/dictation/prestaciones.ts";
import { finalizeEvolution } from "../lib/dictation/proposal.ts";
import { evolutionHeadline } from "../lib/evolution-headline.ts";

// Pedido de Luis (dic-2026): la evolución dice en lenguaje clínico lo que se hizo, sin códigos de arancel ni CIE.

test("los nombres del arancel se dicen en lenguaje clínico, con la pieza y sin código", () => {
  assert.equal(clinicalProcedureText({ name: "COMPOSITE FOTOCURADO SIMPLE ANTERIOR", tooth: 21, surfaces: ["M"] }), "Restauración de resina compuesta en pieza 2.1, cara M");
  assert.equal(clinicalProcedureText({ name: "COMPOSITE FOTOCURADO COMPUESTO POSTERIOR", teeth: [36], surfaces: ["O", "P", "M"] }), "Restauración de resina compuesta en pieza 3.6, caras MOL");
  assert.equal(clinicalProcedureText({ name: "DESTARTRAJE SUPRAGINGIVAL Y LIMPIEZA CORONARIA,AMBAS ARCADAS" }), "Destartraje supragingival y pulido coronario en ambas arcadas");
  assert.equal(clinicalProcedureText({ name: "DESTARTRAJE SUBGINGIVAL POR SEXTANTE", zone: "perm:sext-2" }).startsWith("Destartraje subgingival y pulido radicular en sextante"), true);
  assert.equal(clinicalProcedureText({ name: "TRATAMIENTO CONDUCTOS PREMOLARES CON LESION APICAL", tooth: 15 }), "Tratamiento de conductos (pieza con lesión apical) en pieza 1.5");
  assert.equal(clinicalProcedureText({ name: "EXODONCIA DE TERCEROS MOLARES INCLUIDOS", tooth: 38 }), "Exodoncia quirúrgica de tercer molar incluido en pieza 3.8");
  assert.equal(clinicalProcedureText({ name: "PROTESIS FIJA UNITARIA O INSERCION PFP METAL CERAMICA", tooth: 46 }), "Corona metal-cerámica en pieza 4.6");
  assert.equal(clinicalProcedureText({ name: "INSTALACION DE IMPLANTE ENDO OSEO (NO INCLUYE IMPLANTE)", tooth: 36 }), "Instalación de implante en pieza 3.6");
  // Nombre propio del profesional (no del arancel): se respeta.
  assert.equal(clinicalProcedureText({ name: "Blanqueamiento en consulta" }), "Blanqueamiento en consulta");
});

test("un diagnóstico guardado no lleva el código CIE", () => {
  assert.equal(clinicalDiagnosisText("FDI 4.1: Enfermedades de los tejidos duros de los dientes, no especificadas (CIE-11 DA08.Z)"), "Pieza 4.1: Enfermedades de los tejidos duros de los dientes, no especificadas");
  assert.equal(clinicalDiagnosisText("FDI 2.6 movilidad grado II: Periodontitis (CIE-11 DA0C.Z, sugerido; confirma o precisa periodontitis con estadio y grado)"), "Pieza 2.6 movilidad grado II: Periodontitis");
  assert.equal(withoutIcdCodes("FDI 1.6: caries de dentina O (CIE-11 DA08.0&XA6FX3 Caries dental)."), "FDI 1.6: caries de dentina O.");
});

test("la nota guardada no tiene códigos de arancel ni CIE y el titular sigue saliendo", () => {
  const body = "Procedimientos realizados\nSe realiza destartraje supragingival.";
  const withDx = finalizeEvolution(body, [], [{ id: "a", tooth: 41, code: "DA08.Z", title: "Enfermedades de los tejidos duros de los dientes, no especificadas", label: "", evidence: "", findings: "" }]);
  const note = withPrestacionesSection(withDx, [{ code: "5001030", name: "DESTARTRAJE SUPRAGINGIVAL Y LIMPIEZA CORONARIA,AMBAS ARCADAS", tooth: null }, { code: "5005005", name: "COMPOSITE FOTOCURADO SIMPLE ANTERIOR", tooth: 41 }]);
  assert.doesNotMatch(note, /\b\d{7}\b|CIE|arancel|DA08/);
  assert.match(note, /Diagnósticos registrados\nPieza 4\.1: Enfermedades de los tejidos duros/);
  assert.match(note, /Prestaciones realizadas\nDestartraje supragingival y pulido coronario en ambas arcadas\.\nRestauración de resina compuesta en pieza 4\.1\./);
  assert.equal(evolutionHeadline({ title: "", body: "Prestaciones realizadas\nRestauración de resina compuesta en pieza 4.1." }), "Restauración de resina compuesta en pieza 4.1");
});

test("una nota antigua con la sección de arancel se reemplaza, no se duplica", () => {
  const old = "Procedimientos realizados\nResina.\n\nPrestaciones (arancel)\n5005005 · Composite fotocurado simple anterior (FDI 4.1)\n\nDiagnósticos (CIE-11)\nFDI 4.1: Caries (CIE-11 DA08.0)";
  const note = withPrestacionesSection(finalizeEvolution(old, [], [{ id: "a", tooth: 41, code: "DA08.Z", title: "Enfermedades de los tejidos duros de los dientes, no especificadas", label: "", evidence: "", findings: "" }]), [{ code: "5005005", name: "COMPOSITE FOTOCURADO SIMPLE ANTERIOR", tooth: 41 }]);
  assert.doesNotMatch(note, /arancel|CIE|5005005/);
  assert.equal(note.match(/Prestaciones realizadas/g)?.length, 1);
});

test("Niza lee el presupuesto para la evolución: tratamientos en lenguaje clínico, sin valores", async () => {
  const { budgetTreatmentsView } = await import("../lib/budget-treatments.ts");
  const view = budgetTreatmentsView([{
    id: 7, title: "Plan 1", status: "Pendiente", createdAt: "2026-12-01T10:00:00Z", isAlternative: false,
    items: [
      { label: "DESTARTRAJE SUPRAGINGIVAL Y LIMPIEZA CORONARIA,AMBAS ARCADAS", amount: 35000, code: "5001030", doneOn: "2026-12-12" },
      { label: "COMPOSITE FOTOCURADO SIMPLE ANTERIOR", amount: 40000, code: "5005005", teeth: [41], surfaces: ["V"] },
      { label: "TRATAMIENTO CONDUCTOS MOLARES INFERIORES VITALES", amount: 180000, teeth: [36], status: "iniciada", startedOn: "2026-12-05" },
    ],
  }], "2026-12-12");
  assert.deepEqual(view.onDate.map((t) => t.clinicalSentence), ["Se realiza destartraje supragingival y pulido coronario en ambas arcadas."]);
  assert.deepEqual(view.open.map((t) => t.clinicalSentence), ["Se realiza restauración de resina compuesta en pieza 4.1, cara V.", "Se continúa tratamiento de conductos en pieza 3.6."]);
  const json = JSON.stringify(view);
  assert.doesNotMatch(json, /35000|40000|180000|amount|5001030|5005005/);
});

test("Niza tiene la lectura del presupuesto y ya no se le dice que no lo lea", async () => {
  const fs = await import("node:fs");
  // La regla de evoluciones de la voz vive en lib/live-evolution-guide.ts (una sola vez) y la ruta la importa.
  const route = fs.readFileSync(new URL("../app/api/live/session/route.ts", import.meta.url), "utf8");
  const guide = fs.readFileSync(new URL("../lib/live-evolution-guide.ts", import.meta.url), "utf8");
  assert.match(route, /EVOLUTION_VOICE_INSTRUCTION/);
  assert.match(guide, /list_budget_treatments/);
  assert.doesNotMatch(route, /con su código CIE-11/);
  const clinical = fs.readFileSync(new URL("../lib/live-clinical.ts", import.meta.url), "utf8");
  assert.match(clinical, /"list_budget_treatments"/);
});

test("no se cambia el sentido: controles, retiros o nombres propios quedan como están", () => {
  assert.equal(clinicalProcedureText({ name: "CONTROL DE LA ESPECIALIDAD (ENDODONCIA)", tooth: 36 }), "Control de la especialidad (endodoncia) en pieza 3.6");
  assert.doesNotMatch(clinicalProcedureText({ name: "EXODONCIA DE SUPERNUMERARIO INCLUIDO" }), /tercer molar/);
  assert.match(clinicalProcedureText({ name: "Retiro de resina", tooth: 11 }), /^Retiro de resina en pieza 1\.1/);
  assert.doesNotMatch(clinicalProcedureText({ name: "Retiro de resina" }), /Restauración/);
});

test("varias piezas con caras: cada pieza lleva las suyas", () => {
  assert.equal(clinicalProcedureText({ name: "COMPOSITE FOTOCURADO SIMPLE POSTERIOR", teeth: [16, 26], surfaces: ["O"] }), "Restauración de resina compuesta en piezas 1.6 (O), 2.6 (O)");
  assert.equal(clinicalProcedureText({ name: "COMPOSITE FOTOCURADO SIMPLE POSTERIOR", teeth: [16, 17], surfaces: ["O"], zone: "perm:cuad-1" }), "Restauración de resina compuesta en piezas 1.6 (O), 1.7 (O)");
});
