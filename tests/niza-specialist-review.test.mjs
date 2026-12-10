import test from "node:test";
import assert from "node:assert/strict";
import { canReceiveAnamnesisProposal } from "../lib/live-specialists.ts";

test("Niza muestra la propuesta de anamnesis solo en la ficha identificada sin pisar un formulario abierto", () => {
  const proposal = { allergies: "Penicilina" };
  assert.equal(canReceiveAnamnesisProposal(14, 14, false, proposal), true);
  assert.equal(canReceiveAnamnesisProposal(14, 15, false, proposal), false);
  assert.equal(canReceiveAnamnesisProposal(14, 14, true, proposal), false);
  assert.equal(canReceiveAnamnesisProposal("14", 14, false, proposal), false);
  assert.equal(canReceiveAnamnesisProposal(14, 14, false, []), false);
});
