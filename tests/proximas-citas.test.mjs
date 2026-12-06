import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("«Próximas citas» de la ficha no lista citas que ya pasaron", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const upcomingAppointmentsFor=\(patientId:number\)=>appointments\.filter\(a=>\{[^}]*chileLocalToIso\(a\.day,a\.time\)[^}]*Date\.now\(\)/);
  assert.doesNotMatch(page, /Próximas citas<\/h3>.{0,400}appointments\.filter\(a=>a\.patientId===selectedId\)/s);
  assert.equal((page.match(/upcomingAppointmentsFor\(selectedId\)/g) ?? []).length, 2);
});
