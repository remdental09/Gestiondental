import test from "node:test";
import assert from "node:assert/strict";
import { runD1Setup } from "../lib/d1-setup.ts";

test("la inicialización usa un lote en orden cuando D1 lo admite", async () => {
  const calls = [];
  const db = {
    prepare(sql) { return { sql, async run() { throw Error("no debe ejecutar por separado"); } }; },
    async batch(statements) { calls.push(...statements.map(s => s.sql)); },
  };
  await runD1Setup(db, ["CREATE", "INSERT"]);
  assert.deepEqual(calls, ["CREATE", "INSERT"]);
});

test("la inicialización sin batch mantiene el orden y propaga los errores", async () => {
  const calls = [];
  const db = { prepare(sql) { return { async run() { calls.push(sql); if (sql === "FAIL") throw Error("fallo"); } }; } };
  await runD1Setup(db, []);
  await assert.rejects(runD1Setup(db, ["CREATE", "FAIL", "INSERT"]), /fallo/);
  assert.deepEqual(calls, ["CREATE", "FAIL"]);
});
