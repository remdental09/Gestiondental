// Ejecutar tras pnpm build. Solo importaciones síncronas, sin abrir fichas ni iniciar la aplicación.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const client = process.argv[2] ?? "dist/client";
const manifest = JSON.parse(readFileSync(join(client, ".vite/manifest.json"), "utf8"));
const home = "app/page.tsx";
const entries = Object.keys(manifest).filter(id => /^app\/(?:.*\/)?(?:page|error|global-error)\.tsx$/.test(id));
assert.ok(entries.includes(home), "Falta Inicio en la compilación");
const deferred = [
  "components/clinical-dictation.tsx", "components/global-dictation.tsx",
  "components/gpt-live-panel.tsx", "components/odontogram.tsx", "components/periodontogram.tsx",
];
for (const id of deferred) assert.ok(manifest[id]?.isDynamicEntry, `Falta la entrada diferida de ${id}`);
for (const entry of entries) {
  const initial = new Set([entry]);
  for (const id of initial) {
    for (const child of manifest[id].imports ?? []) initial.add(child);
  }
  const chunks = [...initial].map(id => manifest[id]);
  const shared = chunks.some(chunk => chunk.name === "home-shared");
  assert.equal(shared, entry === home, `Agrupación inesperada de Inicio en ${entry}`);
  if (entry === home) {
    for (const id of deferred) assert.ok(!initial.has(id), `Carga anticipada de ${id}`);
    assert.ok(!chunks.some(chunk => /^(three\.module|xlsx)$/.test(chunk.name)), "Visor o importador anticipado");
  }
  console.log(entry, chunks.length);
}
