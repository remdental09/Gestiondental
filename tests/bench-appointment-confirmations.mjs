// node --experimental-strip-types tests/bench-appointment-confirmations.mjs /ruta/al/checkout/de/main
// GET y lectura del JSON en Node con la misma D1 temporal. No incluye transporte HTTP ni producción.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { withConfirmationReads } from "./helpers/appointment-confirmations.mjs";

const referenceRoot = process.argv[2] && pathToFileURL(process.argv[2] + "/");
await withConfirmationReads(async ({ current, reference, read, statements }) => {
  const versions = [{ name: "actual", route: current, times: [], counts: [] }];
  if (reference) versions.push({ name: "referencia", route: reference, times: [], counts: [] });
  const expected = await read(), warmups = 3, runs = 15;
  assert.equal(expected.via[1], "whatsapp");
  for (let i = -warmups; i < runs; i++) {
    for (const version of versions.reverse()) {
      const start = performance.now();
      const marks = await read(version.route);
      const elapsed = performance.now() - start;
      assert.deepEqual(marks, expected);
      if (i >= 0) {
        version.times.push(elapsed);
        version.counts.push(statements.length);
      }
    }
  }
  for (const { name, times, counts } of versions) {
    const medianMs = [...times].sort((a,b) => a - b)[Math.floor(runs / 2)];
    console.log(JSON.stringify({ name, runs, warmups, medianMs, counts, times }));
  }
}, referenceRoot);
