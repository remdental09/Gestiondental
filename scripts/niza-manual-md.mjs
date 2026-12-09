// Regenera docs/NIZA-MANUAL.md desde lib/niza-manual.ts:
//   node --experimental-strip-types scripts/niza-manual-md.mjs
import { writeFileSync } from "node:fs";
import { nizaManualMarkdown } from "../lib/niza-manual.ts";

writeFileSync(new URL("../docs/NIZA-MANUAL.md", import.meta.url), nizaManualMarkdown());
console.log("docs/NIZA-MANUAL.md actualizado.");
