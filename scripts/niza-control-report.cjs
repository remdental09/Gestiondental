// El informe sólo usa el catálogo del repositorio y el DOM de ensayo aislado.
const fs = require("node:fs");
const out = ".niza-audit/";
const { files, rows } = JSON.parse(
  fs.readFileSync(out + "source.json", "utf8"),
);
const { observations, screens, errors } = JSON.parse(
  fs.readFileSync(out + "runtime.json", "utf8"),
);
const observed = new Map();
for (const r of observations)
  if (r.id) {
    if (!observed.has(r.id)) observed.set(r.id, new Set());
    observed.get(r.id).add(r.view);
  }
const isolated = JSON.parse(fs.readFileSync(out + "cases.json", "utf8"));
const byId = new Map(isolated.map((p) => [p.id, p]));
if (rows.length !== byId.size || rows.some((r) => !byId.has(r.id)))
  throw Error("Catálogo y pruebas de componentes de distinta versión");
const baseline =
  fs.existsSync(out + "before-source.json") &&
  fs.existsSync(out + "before-runtime.json");
const original = baseline
  ? JSON.parse(fs.readFileSync(out + "before-source.json", "utf8")).rows
  : [];
const previous = new Set(
  baseline
    ? JSON.parse(
        fs.readFileSync(out + "before-runtime.json", "utf8"),
      ).observations.map((r) => r.id)
    : [],
);
// Una edición puede desplazar líneas. Sólo comparar si se conserva el orden de archivo, etiqueta y propietario.
const comparable =
  original.length === rows.length &&
  rows.every(
    (r, i) =>
      r.id.split(":")[0] === original[i].id.split(":")[0] &&
      r.tag === original[i].tag &&
      r.owner === original[i].owner,
  );
const pending = new Set(
  comparable
    ? rows.filter((_, i) => !previous.has(original[i].id)).map((r) => r.id)
    : [],
);
const witnessed = new Set(
  observations.filter((r) => r.tested === "Señalado").map((r) => r.id),
);
const labels = new Map();
for (const r of observations)
  if (r.id && r.name && !labels.has(r.id)) labels.set(r.id, r.name);
function proof(r) {
  const p = byId.get(r.id);
  if (p.status !== "Señalado") return p.status;
  if (r.tag === "option") return "A través de la lista";
  if (p.named === p.targets) return "Nombre y número";
  if (p.named) return "Nombre parcial y número";
  return p.duplicate ? "Repetido · por número" : "Por número";
}
const buttons = rows.filter((r) => r.type === "Botón" || r.type === "Campo");
const verified = buttons.filter((r) => byId.get(r.id).status === "Señalado");
const missed = buttons.filter((r) => byId.get(r.id).status === "Revisar");
const failures = observations.filter(
  (r) =>
    r.tested === "Revisar número" ||
    r.state === "Sin nombre" ||
    (r.state === "Fuera del motor" &&
      ["button", "input", "textarea", "select", "summary", "a"].includes(
        r.tag,
      )),
);
const summary = {
  archivos: files,
  declaraciones: rows.length,
  vistas: screens.length,
  vinculadas: observed.size,
  pendientesIniciales: pending.size,
  pendientesVistas: [...pending].filter((id) => observed.has(id)).length,
  botonesYCampos: buttons.length,
  habilitadosAislados: verified.length + missed.length,
  verificadosAislados: verified.length,
  conNombreYNumero: verified.filter((r) => proof(r) === "Nombre y número")
    .length,
  pruebasEnVista: observations.filter((r) => r.tested === "Señalado").length,
  errores:
    errors.length +
    failures.length +
    isolated.filter((p) => p.status === "Revisar").length,
};
fs.writeFileSync(out + "resumen.json", JSON.stringify(summary, null, 2));
if (summary.errores) process.exitCode = 1;
const records = [
  ...rows.map((r) => {
    const p = byId.get(r.id);
    const label =
      labels.get(r.id) ||
      r.name ||
      p.names?.find(Boolean) ||
      r.key ||
      r.binding ||
      r.tag;
    return [
      "Código",
      r.type,
      label,
      r.owner || r.tag,
      r.scope,
      r.source + (r.repeat ? " · repetible" : ""),
      observed.has(r.id) ? "Visto" : "Sin vínculo en vista",
      r.id,
      [r.tag, r.input, r.action, r.key, r.binding, ...(r.calls || [])]
        .filter(Boolean)
        .join(" · "),
      [...(observed.get(r.id) || [])].join(" · "),
      proof(r),
      comparable
        ? pending.has(r.id)
          ? "Pendientes iniciales"
          : "Vistas iniciales"
        : "",
      witnessed.has(r.id) ? "Señalado en vista" : "",
    ];
  }),
  ...observations.map((r) => [
    "Pantalla",
    r.field ? "Campo" : r.kind,
    r.name || "Sin etiqueta",
    r.view,
    r.scope,
    r.state,
    r.tested || "Sin prueba individual",
    r.id || "Sin enlace directo",
    r.tag,
    r.inView ? "En primer plano" : "Fuera de vista o cubierto",
    "",
    "",
    "",
  ]),
];
function report(data) {
  const $ = (id) => document.getElementById(id);
  const fold = (s) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const text = data.map((x) => fold(x.join(" ")));
  let start = 0;
  for (const [id, col] of [
    ["mode", 0],
    ["kind", 1],
    ["status", 6],
    ["state", 5],
    ["place", 3],
    ["case", 10],
    ["baseline", 11],
  ]) {
    for (const name of [...new Set(data.map((x) => x[col]))]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "es"))) {
      $(id).add(new Option(name, name));
    }
  }
  function show() {
    const words = fold($("filter").value).split(/\s+/);
    const results = data.filter(
      (x, i) =>
        words.every((w) => text[i].includes(w)) &&
        [
          ["mode", 0],
          ["kind", 1],
          ["status", 6],
          ["state", 5],
          ["place", 3],
          ["case", 10],
          ["baseline", 11],
        ].every(([id, j]) => !$(id).value || x[j] === $(id).value),
    );
    $("count").textContent =
      (results.length ? start + 1 : 0) +
      "–" +
      Math.min(start + 75, results.length) +
      " de " +
      results.length;
    $("prev").disabled = start === 0;
    $("next").disabled = start + 75 >= results.length;
    $("list").replaceChildren();
    for (const row of results.slice(start, start + 75)) {
      const tr = $("list").insertRow();
      for (const cols of [
        [2, 1, 8],
        [3, 4],
        [5, 6, 10, 12, 11],
        [7, 9],
      ]) {
        const cell = tr.insertCell();
        for (const i of cols)
          if (row[i]) {
            const el = document.createElement(i === cols[0] ? "strong" : "div");
            el.textContent = row[i];
            cell.appendChild(el);
          }
      }
    }
  }
  $("tools").oninput = () => {
    start = 0;
    show();
  };
  $("prev").onclick = () => {
    start -= 75;
    show();
  };
  $("next").onclick = () => {
    start += 75;
    show();
  };
  $("reset").onclick = () => {
    document.querySelectorAll("select,input").forEach((el) => (el.value = ""));
    start = 0;
    show();
  };
  show();
}
const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SpeakDent · Inventario de controles</title>
<style>body{background:#faf9fc;color:#34284a;font:15px/1.45 system-ui;margin:auto;padding:3vw;max-width:1300px}h1{letter-spacing:-.04em;line-height:1.1}small{letter-spacing:.1em}section{display:flex;gap:8px;flex-wrap:wrap;padding:12px 0}input,button,select{font:inherit;border:1px solid #bdb4ce;border-radius:7px;padding:7px;background:white;color:inherit;max-width:100%}input{flex:1 1 280px}button{cursor:pointer}button:disabled{opacity:.45}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:14px;text-align:left}td,th{padding:10px;overflow-wrap:anywhere;vertical-align:top}th{background:#49346e;color:white;position:sticky;top:0}td{border-bottom:1px solid #dbd5e7}tr:nth-child(odd){background:white}td div{font-size:13px;color:#645a76;margin-top:4px}@media(max-width:620px){td,th{padding:4px;font-size:12px}td div{font-size:11px}}.metrics{display:grid;gap:1em;grid-template-columns:repeat(auto-fit,minmax(215px,1fr))}.metrics div{border:1px solid #e3ddeb;border-radius:12px;background:white;padding:14px}.metrics b{display:block;font-size:1.65rem;color:#453374}summary{cursor:pointer;font-weight:600}button:enabled:hover{background:#eee7ff}details{margin:1em 0}#count{align-self:center}</style>
<small>SPEAKDENT / NIZA NATIVE · ENSAYO LOCAL</small>
<h1>Botones, campos y destinos</h1>
<div class="metrics"><div><b>${rows.length}</b>declaraciones en ${files} archivos examinados</div><div><b>${summary.verificadosAislados} / ${summary.habilitadosAislados}</b>botones y campos habilitados en montaje aislado</div><div><b>${summary.pruebasEnVista}</b>señalamientos en ${screens.length} vistas, con repeticiones</div><div><b>${summary.errores}</b>incidencias detectadas</div></div>
<p>Se vincularon ${observed.size} declaraciones al recorrido de la aplicación. ${comparable ? "De las " + summary.pendientesIniciales + " pendientes iniciales, " + summary.pendientesVistas + " se vincularon en esta pasada." : ""}</p>
<details open><summary>Cómo leer las pruebas</summary>
<p><b>Pantalla</b> muestra elementos de SpeakDent con datos ficticios. Cada «Señalado» verifica el destino de una orden por número con desplazamiento simulado. Las opciones nativas se identifican a través de su lista. Las vistas pueden repetir controles.</p>
<p><b>Código</b> incluye plantillas públicas, componentes reutilizables y estados condicionados. El montaje aislado reproduce la etiqueta y propiedades literales con datos de ensayo, sin expresiones de la ficha, estilos de la página ni acciones de guardado. ${summary.conNombreYNumero} declaraciones de botón o campo respondieron también por nombre. Un rótulo dinámico o repetido puede requerir su número. Los componentes compuestos se desglosan en sus controles internos.</p>
<p>Las pruebas de órdenes usan texto. La cobertura aislada no garantiza la transcripción de cada nombre con un micrófono ni la disponibilidad del asistente en páginas públicas. Los controles ocultos y deshabilitados quedan fuera de la numeración.</p></details>
<section id="tools">${comparable ? '<select id="baseline" aria-label="Primera auditoría"><option value="">Primera auditoría</option></select>' : '<select id="baseline" hidden><option value=""></option></select>'}<select id="case" aria-label="Montaje aislado"><option value="">Montaje aislado</option></select><input id="filter" type="search" placeholder="Buscar un nombre, módulo o archivo…" aria-label="Buscar"><select id="mode" aria-label="Origen"><option value="">Código y pantalla</option></select><select id="kind" aria-label="Tipo"><option value="">Todos los tipos</option></select><select id="place" aria-label="Vista"><option value="">Todas las vistas y componentes</option></select><select id="state" aria-label="Nombre"><option value="">Todas las etiquetas</option></select><select id="status" aria-label="Prueba"><option value="">Toda la evidencia</option></select><button id="reset">Limpiar</button></section>
<section><button id="prev">Anterior</button><span id="count" aria-live="polite"></span><button id="next">Siguiente</button></section>
<table><thead><tr><th>Control</th><th>Ubicación</th><th>Nombre y prueba</th><th>Archivo y detalle</th></tr></thead><tbody id="list"></tbody></table>`;
const js =
  "(" +
  report.toString() +
  ")(" +
  JSON.stringify(records).replaceAll("<", "\\u003c") +
  ")";
fs.writeFileSync(
  out + "controles.html",
  html + "<script>" + js + "</script></html>",
);
fs.writeFileSync(
  out + "index.html",
  html + '<script src="/controles.js"></script></html>',
);
fs.writeFileSync(out + "controles.js", js);
console.log("Declaraciones vinculadas", observed.size, "de", rows.length);
