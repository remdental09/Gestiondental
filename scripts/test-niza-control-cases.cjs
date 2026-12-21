// Prueba en navegador de los contratos de cada declaración. No equivale a navegar la aplicación.
const fs = require("node:fs"),
  path = require("node:path");
const load = require("node:module").createRequire(
  path.resolve(process.env.NIZA_BROWSER_MODULES || ".", "package.json"),
);
const { inventory } = require("./niza-control-source.cjs");
const folder = ".niza-audit";
fs.mkdirSync(folder, { recursive: true });
const privateComponents = {
  "priority.tsx": "PrioritySwitch",
  "cash-register.tsx": "MoneyInput",
  "patient-profile-fields.tsx": "Select",
  "budget-plan.tsx": "BudgetDecimalField",
};
function category(r) {
  if (r.tag === "FolderInput") return "Icono de Lucide";
  if (r.id.startsWith("lib/live-ui.ts:")) return "Comentario HTML";
  if (r.owner === "BreadcrumbPage" && r.tag === "span")
    return "Página actual sin enlace";
  if (r.type === "Interacción")
    return /^[A-Z]/.test(r.tag)
      ? "Componente compuesto"
      : "Superficie o contenedor";
  if (
    /^(AccordionPrimitive.Item|NavigationMenuPrimitive.Item|MessageScrollerPrimitive.Item)$/.test(
      r.tag,
    )
  )
    return "Contenedor de biblioteca";

  return "";
}
async function run(catalog) {
  const js = (
    await load("esbuild").build({
      entryPoints: ["scripts/niza-control-probe.jsx"],
      write: false,
      jsx: "automatic",
      bundle: true,
      define: {
        "process.env.NODE_ENV": '"production"',
        "process.env": "{}",
        __NIZA_TRIAL__: "true",
        __NIZA_PROFESSIONALS__: "[]",
        __BUILD_TIME__: '"2026-12-21T12:00:00Z"',
      },
      plugins: [
        {
          name: "local-fixture",
          setup(b) {
            b.onLoad({ filter: /\.tsx$/ }, (args) => {
              const name = privateComponents[path.basename(args.path)];
              if (
                name &&
                path.dirname(args.path) === path.resolve("components")
              )
                return {
                  contents:
                    fs.readFileSync(args.path, "utf8") +
                    "\nexport {" +
                    name +
                    "};",
                  loader: "tsx",
                };
            });
            b.onResolve({ filter: /wasm\?url$/ }, () => ({
              path: "empty",
              namespace: "empty",
            }));
            b.onLoad({ filter: /.*/, namespace: "empty" }, () => ({
              contents: 'export default ""',
            }));
          },
        },
      ],
    })
  ).outputFiles[0].text;
  const browser = await load("playwright").chromium.launch({
    channel: process.env.NIZA_CHANNEL || "chrome",
    headless: true,
  });
  const results = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    await page.route("**/*", (r) => r.abort());
    page.on("pageerror", (e) => console.warn(e.message.slice(0, 90)));
    await page.setContent(
      '<!doctype html><style>[data-case]{padding:3px}button,input,summary,textarea,select,[role],a,[contenteditable]{min-height:18px;min-width:18px}</style><div id="controls"></div>',
    );
    await page.addScriptTag({ content: js });
    const cases = [];
    for (const r of catalog.rows) {
      const reason = category(r);
      if (reason) results.push({ id: r.id, status: reason });
      else cases.push(r);
    }
    async function check(batch) {
      try {
        const list = await page.evaluate((rows) => window.probe(rows), batch);
        results.push(...list);
      } catch (e) {
        if (batch.length === 1) {
          results.push({
            id: batch[0].id,
            status: "Revisar",
            details: e.message.slice(0, 150),
          });
          return;
        }
        const mid = Math.floor(batch.length / 2);
        await check(batch.slice(0, mid));
        await check(batch.slice(mid));
      }
    }
    const separate = (r) =>
      /^(CameraButton|SelectScroll|SelectPrimitive\.|MessageScrollerPrimitive.Button|ComboboxPrimitive.Item|AlertDialog.*Cancel)/.test(
        r.tag,
      );
    const simple = cases.filter((r) => !separate(r));
    for (let i = 0; i < simple.length; i += 22)
      await check(simple.slice(i, i + 22));
    for (const r of cases.filter(separate)) {
      await page.evaluate(
        (android) =>
          Object.defineProperty(navigator, "userAgent", {
            value: android ? "Android" : "Chrome",
            configurable: true,
          }),
        r.tag === "CameraButton",
      );
      await check([r]);
    }
  } finally {
    fs.writeFileSync(folder + "/cases.json", JSON.stringify(results));
    await browser.close();
  }
  const bad = results.filter((r) => r.status === "Revisar");
  console.log("Resultados", results.length, "Pendientes", bad.length);
  for (const { id, details } of bad.slice(0, 40)) console.log(id, details);
  if (bad.length || results.length !== catalog.rows.length)
    process.exitCode = 1;
}
module.exports = { run };
if (require.main === module) {
  const catalog = inventory();
  fs.writeFileSync(folder + "/source.json", JSON.stringify(catalog));
  run(catalog);
}
