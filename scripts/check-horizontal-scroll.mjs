import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative } from "node:path";

const roots = ["app", "components"];
const allowedExtensions = new Set([".css", ".html", ".jsx", ".tsx"]);
const pattern = /overflow-x-(?:auto|scroll)|overflow-x\s*:\s*(?:auto|scroll)/i;
const violations = [];

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await visit(path);
      continue;
    }
    if (!allowedExtensions.has(extname(entry.name))) continue;

    const source = await readFile(path, "utf8");
    const lines = source.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (!pattern.test(line)) return;
      const documented = lines
        .slice(Math.max(0, index - 2), index)
        .some(previous => /horizontal-scroll-exception:/i.test(previous));
      if (!documented) violations.push(relative(process.cwd(), path) + ":" + (index + 1) + ": " + line.trim());
    });
  }
}

for (const root of roots) await visit(root);

if (violations.length) {
  console.error("Se detectó scroll lateral sin excepción documentada:");
  for (const violation of violations) console.error("  " + violation);
  console.error("Haz que el contenido se adapte al ancho; si el desplazamiento es clínicamente imprescindible, documenta la excepción justo antes del contenedor.");
  process.exitCode = 1;
} else {
  console.log("Correcto: no hay scroll lateral horizontal sin excepción documentada.");
}
