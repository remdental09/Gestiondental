import test from "node:test";
import assert from "node:assert/strict";
import { proposeFromTranscript } from "../lib/dictation/proposal.ts";

// Códigos del arancel que la IA eligió mal en dictados reales: corona o provisorio sobre implante cobrados como «Instalación
// de implante», «Pulido de restauraciones antiguas» por una resina nueva, «Trepanación de urgencia» por una endodoncia
// completa y «Desobturación» cuando solo estaba planificada. Dictados ficticios: la IA simulada devuelve el procedimiento
// con el código equivocado (existe en el catálogo) y las reglas deben atajarlo, sin perder los casos en que sí corresponde.
// Cada procedimiento: [texto, código elegido por la IA].
const CASOS = [
  { id: "corona-tibase-no-implante", dictado: "Se realiza instalación de corona sobre implante en la pieza 4.6, atornillada sobre TiBase, cierre de chimenea con composite.", ia: [["Instalación de corona sobre implante en pieza 4.6", "5011001"]], cobra: ["5011045"], noCobra: ["5011001"] },
  { id: "corona-cementada-implante", dictado: "Se cementa corona de zirconio sobre implante en pieza 3.6 con cemento de resina.", ia: [["Cementación de corona sobre implante pieza 3.6", "5011001"]], cobra: ["5011046"], noCobra: ["5011001"] },
  { id: "provisorio-sobre-implante", dictado: "Se instala corona provisoria sobre implante en pieza 2.1.", ia: [["Instalación de corona provisoria sobre implante pieza 2.1", "5011001"]], cobra: ["5007005"], noCobra: ["5011001"] },
  { id: "implante-instalado-si", dictado: "Se instala implante de 4.1 por 10 milímetros en la pieza 3.6 con torque de 35 newton.", ia: [["Instalación de implante pieza 3.6", "5011001"]], cobra: ["5011001"] },
  { id: "resina-nueva-no-pulido", dictado: "Pieza 1.6 caries oclusal, se realiza obturación con composite cara O, pulido.", ia: [["Obturación composite oclusal pieza 1.6", "5005034"], ["Pulido", "5005034"]], cobra: ["5005017"], noCobra: ["5005034"] },
  { id: "pulido-antiguas-si", dictado: "Se realiza pulido de restauraciones antiguas en piezas 3.6 y 4.6.", ia: [["Pulido de restauraciones antiguas", "5005034"]], cobra: ["5005034"] },
  { id: "endodoncia-no-trepanacion", dictado: "Pieza 3.6 necrosis pulpar, se realiza conductometría, preparación y obturación de conductos con gutapercha.", ia: [["Endodoncia pieza 3.6", "5001019"]], cobra: ["5006009"], noCobra: ["5001019"] },
  { id: "trepanacion-urgencia-si", dictado: "Urgencia: pieza 2.6 con pulpitis irreversible, se realiza trepanación de urgencia y medicación.", ia: [["Trepanación de urgencia pieza 2.6", "5001019"]], cobra: ["5001019"] },
  { id: "desobturacion-plan", dictado: "Se retira corona de pieza 1.1. Plan: desobturación y retratamiento de conductos de 1.1.", ia: [["Retiro de corona pieza 1.1", ""], ["Desobturación pieza 1.1", "5006005"]], noCobra: ["5006005"] },
  { id: "desobturacion-proxima-sesion", dictado: "Se retira corona de pieza 1.1. Se debe realizar desobturación para repetir el tratamiento en próxima sesión.", ia: [["Retiro de corona pieza 1.1", ""]], noCobra: ["5006005"] },
  { id: "desobturacion-hecha-si", dictado: "Pieza 1.1 se realiza desobturación de conductos y se retira gutapercha.", ia: [["Desobturación pieza 1.1", "5006005"]], cobra: ["5006005"] },
];

const iaConCodigo = (dictado, procedimientos) => ({
  id: "mock", model: "mock",
  async complete() {
    return JSON.stringify({
      nota: { motivo: "", anamnesis: "", alergias: "", medicamentos: "", examen: "", diagnostico: "", procedimientos: dictado, plan: "", indicaciones: "", presupuesto: "" },
      hallazgos: [], procedimientos: procedimientos.map(([texto, codigo]) => ({ texto, evidencia: texto, codigo })),
      presupuesto: [], ficha: [], texto_corregido: dictado, periodonto: [], pagos: [], citas: [], diagnosticos: [], diagnosticos_sugeridos: [], dudas: [], actos: [], lista_clinica: [],
    });
  },
});

for (const caso of CASOS) {
  for (const modo of ["reglas", "ia"]) {
    test(`arancel ${caso.id} (${modo})`, async () => {
      const model = modo === "ia" ? iaConCodigo(caso.dictado, caso.ia) : null;
      const { proposal } = await proposeFromTranscript({ transcript: caso.dictado, chart: [] }, model, () => {}, { today: "2026-12-06" });
      const codes = (proposal.prestaciones ?? []).filter((item) => !item.advisory).map((item) => item.code);
      for (const code of caso.cobra ?? []) assert.ok(codes.includes(code), `debía cobrarse ${code}; quedó: ${codes.join(", ") || "—"}`);
      for (const code of caso.noCobra ?? []) assert.ok(!codes.includes(code), `no debía cobrarse ${code}; quedó: ${codes.join(", ")}`);
    });
  }
}
