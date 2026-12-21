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
const records = [
  ...rows.map((r) => [
    "Código",
    r.type,
    r.name || r.key || "Sin nombre fijo",
    r.owner || r.tag,
    r.scope,
    r.source + (r.repeat ? " · repetible" : ""),
    observed.has(r.id) ? "Visto" : "Pendiente",
    r.id,
    [r.tag, r.input, r.action, r.key, r.binding, ...(r.calls || [])]
      .filter(Boolean)
      .join(" · "),
    [...(observed.get(r.id) || [])].join(" · "),
  ]),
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
        [5, 6],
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
<style>body{background:#faf9fc;color:#34284a;font:15px/1.45 system-ui;margin:auto;padding:3vw;max-width:1300px}h1{letter-spacing:-.04em;line-height:1.1}small{letter-spacing:.1em}section{display:flex;gap:8px;flex-wrap:wrap;padding:12px 0}input,button,select{font:inherit;border:1px solid #bdb4ce;border-radius:7px;padding:7px;background:white;color:inherit;max-width:100%}input{flex:1 1 280px}button{cursor:pointer}button:disabled{opacity:.45}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:14px;text-align:left}td,th{padding:10px;overflow-wrap:anywhere;vertical-align:top}th{background:#49346e;color:white;position:sticky;top:0}td{border-bottom:1px solid #dbd5e7}tr:nth-child(odd){background:white}td div{font-size:13px;color:#645a76;margin-top:4px}@media(max-width:620px){td,th{padding:4px;font-size:12px}td div{font-size:11px}}</style>
<small>SPEAKDENT / NIZA NATIVE · ENSAYO LOCAL</small>
<h1>Botones, campos y destinos</h1>
<p><b>${rows.length} declaraciones</b> en ${files} archivos examinados · <b>${screens.length} vistas</b> · ${observations.length} apariciones · ${observations.filter((x) => x.tested === "Señalado").length} señalamientos comprobados · ${errors.length} incidencias de recorrido.</p>
<p>Código incluye componentes, opciones y plantillas. «Visto» enlaza directamente la declaración con algún elemento del ensayo. «Pendiente» requiere abrir el estado correspondiente o verificar la asociación. Pantalla incluye repeticiones. «Señalado» verifica el destino con una orden de texto por número, sin pulsar ni usar el micrófono.</p>
<section id="tools"><input id="filter" type="search" placeholder="Buscar un nombre, módulo o archivo…" aria-label="Buscar"><select id="mode" aria-label="Origen"><option value="">Código y pantalla</option></select><select id="kind" aria-label="Tipo"><option value="">Todos los tipos</option></select><select id="place" aria-label="Vista"><option value="">Todas las vistas y componentes</option></select><select id="state" aria-label="Nombre"><option value="">Todas las etiquetas</option></select><select id="status" aria-label="Prueba"><option value="">Toda la evidencia</option></select><button id="reset">Limpiar</button></section>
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
