// node --experimental-strip-types tests/bench-clinical.mjs [directorio-local-de-referencia]
// Para comparar, ambas revisiones deben resolver las mismas dependencias y usar el mismo esquema.
// Misma ruta y fixture que la prueba de integridad. D1 efímera, sin red externa.
// Mide el controlador GET y la lectura del JSON en Node, no el transporte HTTP ni un Worker remoto.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { withClinicalD1 } from "./helpers/clinical-d1.mjs";

const copies = 500, runs = 15, warmups = 3;
const referenceRoot = process.argv[2] && pathToFileURL(process.argv[2] + "/");
await withClinicalD1(async ({ get, reference, db }) => {
  const seed = await get("");
  assert.equal(seed.status, 200);
  // Replicar solo las filas del primer caso. Las claves se desplazan juntas.
  for (const table of ["patients", "evolutions", "budgets", "payments", "appointments", "tooth_statuses", "periodontal_exams", "evolution_diagnoses"]) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
    const fields = results.map(({ name }) => ["id", "patient_id", "budget_id", "evolution_id"].includes(name) ? `t.${name}+offset_id` : `t.${name}`);
    const key = table === "patients" ? "id" : "patient_id";
    await db.prepare(`WITH RECURSIVE copies(offset_id) AS (
      SELECT 100 UNION ALL SELECT offset_id+1 FROM copies WHERE offset_id < ?
    ) INSERT INTO ${table} SELECT ${fields.join(",")} FROM ${table} t CROSS JOIN copies WHERE t.${key}=1`).bind(99 + copies).run();
  }
  for (const [table, key] of [["evolutions","evolution_id"], ["budgets","budget_id"]]) {
    const authors = key === "evolution_id" ? "evolution_authors" : "budget_authors";
    await db.prepare(`INSERT INTO ${authors} (owner_id,${key},author_id,author_email,author_name,recorded_at)
      SELECT owner_id,id,owner_id,'','','' FROM ${table}`).run();
  }

  for (const query of ["", "?paciente=1"]) {
    const versions = [{ version: "actual", read: get, times: [], cpuMs: [] }];
    if (reference) versions.push({ version: "referencia", read: reference, times: [], cpuMs: [] });
    let digest;
    for (let i = -warmups; i < runs; i++) {
      // Alternar el orden antes/después para repartir los efectos de carga del equipo.
      for (const { read, times, cpuMs } of versions.reverse()) {
        const cpu = process.cpuUsage(), start = performance.now();
        const { status, body } = await read(query);
        const ms = performance.now() - start, used = process.cpuUsage(cpu);
        assert.equal(status, 200);
        for (const field of ["patients","budgets","payments","appointments","notes"]) assert.equal(body[field].length, query ? 1 : seed.body[field].length + copies);
        const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
        digest ??= hash;
        assert.equal(hash, digest, "las lecturas devuelven el mismo contenido");
        if (i >= 0) { times.push(ms); cpuMs.push((used.user + used.system) / 1000); }
      }
    }
    const median = values => [...values].sort((a, b) => a - b)[Math.floor(runs / 2)];
    for (const { version, times, cpuMs } of versions) {
      console.log(JSON.stringify({ version, route: "/api/clinical"+query, copies, warmups, runs, digest, medianMs: median(times), medianNodeCpuMs: median(cpuMs), times, cpuMs }));
    }
  }
}, referenceRoot);
