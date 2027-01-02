// node --experimental-strip-types scripts/bench-patient-search.mjs [copia-local-de-la-version-anterior.ts]
// Mismo corpus de identificación, sin crear pacientes ni acceder a datos de la consulta.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { searchPatients } from "../lib/patient-search.ts";

const { patients } = JSON.parse(readFileSync(new URL("../tests/fixtures/patient-identify-corpus.json", import.meta.url), "utf8"));
const queries = patients.flatMap(({ name, rut }) => [name.split(" ")[0], name, rut].filter(Boolean));
const rows = Array(100).fill(patients).flat();
const iterations = 10;
const searches = queries.length * iterations;
function run(search) {
  const started = performance.now();
  const cpu = process.cpuUsage();
  let matches = 0;
  for (let pass = 0; pass < iterations; pass++) {
    for (const query of queries) matches += search(rows, query).length;
  }
  const { user, system } = process.cpuUsage(cpu);
  return { ms: performance.now() - started, cpuMs: (user + system) / 1000, matches };
}
const variants = [{ label: "current", search: searchPatients, samples: [] }];
if (process.argv[2]) {
  const { searchPatients: reference } = await import(pathToFileURL(process.argv[2]));
  for (const query of queries) assert.deepEqual(searchPatients(rows, query), reference(rows, query));
  variants.push({ label: "reference", search: reference, samples: [] });
}
// Dos tandas de calentamiento. Alternar el orden para limitar el sesgo de la carga del entorno.
for (let i = -2; i < 9; i++) {
  for (const variant of variants.reverse()) {
    const sample = run(variant.search);
    if (i >= 0) variant.samples.push(sample);
  }
}
for (const { label, samples } of variants) {
  const median = samples.map(x => x.ms).sort((a, b) => a - b)[4];
  console.log(JSON.stringify({
    label, node: process.version, rows: rows.length, repeatedCorpus: 100, searchesPerSample: searches,
    samples, medianMs: median, searchesPerSecond: searches * 1000 / median,
  }));
}
