import test from "node:test";
import assert from "node:assert/strict";
import { budgetRecordHash, budgetVerificationUrl } from "../lib/budget-verification.ts";

test("identidad estable del registro, sensible a cambios y separada por espacio, autor y modo", async () => {
  const b = {id: 3, patientId: 9, title: "Plan", items: "[]", createdAt: "2026-12-17"};
  const hash = await budgetRecordHash("space", "professional", b, "detailed");
  assert.equal(hash, await budgetRecordHash("space", "professional", {...b}, "detailed"));
  for (const args of [["other", "professional", b, "detailed"], ["space", "other", b, "detailed"], ["space", "professional", {...b, items: "[1]"}, "detailed"], ["space", "professional", b, "no-prices"]]) {
    assert.notEqual(hash, await budgetRecordHash(...args));
  }
  assert.equal(budgetVerificationUrl("opaque-token"), "https://speakdent.cl/api/verificar?b=opaque-token");
});
