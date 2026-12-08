import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";

// En dictados reales, la IA dejó bajo «Plan de tratamiento» lo que se hizo en la sesión («Se instalan los alineadores»,
// «Se realizan exodoncias…», «Se administra anestesia…»), además del relato del paciente y las indicaciones.
// Dictados ficticios: la IA simulada pone TODO el dictado en «plan»; las reglas deben repartirlo según lo dictado.
const iaTodoEnPlan = (dictado) => ({
  id: "mock", model: "mock",
  async complete() {
    return JSON.stringify({
      nota: { motivo: "", anamnesis: "", alergias: "", medicamentos: "", examen: "", diagnostico: "", procedimientos: "", plan: dictado, indicaciones: "", presupuesto: "" },
      hallazgos: [], procedimientos: [], presupuesto: [], ficha: [], texto_corregido: dictado, periodonto: [], pagos: [], citas: [], diagnosticos: [], diagnosticos_sugeridos: [], dudas: [], actos: [], lista_clinica: [],
    });
  },
});

const seccion = (body, titulo) => {
  const match = body.match(new RegExp(`(?:^|\\n)${titulo}\\n([\\s\\S]*?)(?:\\n\\n|$)`));
  return match ? match[1] : "";
};

const CASOS = [
  { id: "alineadores", dictado: "Paciente refiere pérdida de alineadores. Se indica control. Se instalan los alineadores número 10 en ambas arcadas. Se indica mantenerlos dos semanas.",
    hecho: ["Se instalan los alineadores"], plan: ["Se indica control"], fueraDelPlan: ["Se instalan", "Paciente refiere", "mantenerlos"], motivo: ["Paciente refiere"], indicaciones: ["mantenerlos dos semanas"] },
  { id: "exodoncias-e-implantes", dictado: "Se realizan exodoncias de las piezas 2.4 y 2.5. Se instalan implantes en la pieza 2.4 de 3,5 por 13 y en la 2.5 de 4 por 10. Se indica amoxicilina.",
    hecho: ["Se realizan exodoncias", "Se instalan implantes"], fueraDelPlan: ["Se realizan", "Se instalan", "amoxicilina"], indicaciones: ["amoxicilina"] },
  { id: "derivacion-y-endodoncia", dictado: "Se deriva a otro colega para tratamiento. Se administra anestesia al 4 %, un tubo. Se realiza tratamiento de conductos en la pieza 1.4. Se efectúa obturación de conductos con gutapercha. Se indica analgésico.",
    hecho: ["Se administra anestesia", "tratamiento de conductos", "obturación de conductos"], plan: ["Se deriva"], fueraDelPlan: ["anestesia", "Se realiza", "Se efectúa", "analgésico"], indicaciones: ["analgésico"] },
  { id: "hoy-tras-plan", dictado: "Plan de tratamiento: resinas en 1.6 y 2.6. Hoy se realiza destartraje supragingival.",
    hecho: ["Hoy se realiza destartraje"], plan: ["resinas en 1.6 y 2.6"], fueraDelPlan: ["destartraje"] },
  { id: "plan-se-queda", dictado: "Se realiza resina en la pieza 3.6 cara oclusal. Plan: endodoncia de la pieza 4.6 en la próxima sesión.",
    hecho: ["Se realiza resina"], plan: ["endodoncia de la pieza 4.6"], fueraDelPlan: ["Se realiza resina"] },
];

for (const caso of CASOS) {
  for (const modo of ["reglas", "ia"]) {
    test(`plan vs. realizado: ${caso.id} (${modo})`, async () => {
      const { proposal } = await proposeFromTranscript({ transcript: caso.dictado, chart: [] }, modo === "ia" ? iaTodoEnPlan(caso.dictado) : null, () => {}, { today: "2026-12-06" });
      const body = proposal.evolution?.body ?? "";
      const hecho = seccion(body, "Procedimientos realizados");
      const plan = seccion(body, "Plan de tratamiento");
      for (const texto of caso.hecho) assert.ok(hecho.includes(texto), `«${texto}» debía estar en Procedimientos realizados:\n${body}`);
      for (const texto of caso.fueraDelPlan) assert.ok(!plan.includes(texto), `«${texto}» no debía quedar en el plan:\n${body}`);
      if (modo === "ia") {
        for (const texto of caso.plan ?? []) assert.ok(plan.includes(texto), `«${texto}» debía seguir en el plan:\n${body}`);
        for (const texto of caso.motivo ?? []) assert.ok(seccion(body, "Motivo de consulta").includes(texto), `«${texto}» debía ir al motivo:\n${body}`);
        for (const texto of caso.indicaciones ?? []) assert.ok(seccion(body, "Indicaciones").includes(texto), `«${texto}» debía ir a Indicaciones:\n${body}`);
      }
    });
  }
}
