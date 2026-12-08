import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("El acceso rápido de la ficha lleva a «Exámenes y pases», respetando el rol", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const menu = page.slice(page.indexOf("<ClinicalModuleMenu tabs="), page.indexOf("activeTab={shownTab}", page.indexOf("<ClinicalModuleMenu tabs=")));
  assert.match(menu, /navAllowed\(spaceRole,"Exámenes y pases"\)/);
  assert.match(page, /if\(tab==="examenes-pases"\)\{openSection\("Exámenes y pases"\);return;\}/);
});
