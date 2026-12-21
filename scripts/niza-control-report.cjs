// Sólo se acepta una pareja de órdenes sobre el mismo elemento de la pantalla.
const fs = require("node:fs");
const out = ".niza-audit/";
const read = (name) =>
  JSON.parse(fs.readFileSync(out + name + ".json", "utf8"));
const { files, rows } = read("source");
const baseline = require("./niza-screen-baseline.json");
// Índices del inventario en b069b2d. Ignorar desplazamientos de línea, nunca cambios de estructura.
const shape = require("node:crypto")
  .createHash("sha256")
  .update(
    JSON.stringify(
      rows.map((x) => [x.id.split(":")[0], x.owner, x.tag, x.type]),
    ),
  )
  .digest("hex");
const comparable = shape === baseline.shape;
const pending = new Set(
  comparable ? baseline.pending.map((i) => rows[i].id) : [],
);
const priorFocus = new Set(
  comparable ? baseline.pending790.map((i) => rows[i].id) : [],
);
const focus = new Set(
  comparable ? baseline.pending531.map((i) => rows[i].id) : [],
);
// Incluye 12 candidatas anteriores al grupo de 531.
const current = new Set(
  comparable ? baseline.pending306.map((i) => rows[i].id) : [],
);
const latest = new Set(
  comparable ? baseline.pending178.map((i) => rows[i].id) : [],
);
const lastGroup = new Set(
  comparable ? baseline.pending84.map((i) => rows[i].id) : [],
);
if (
  comparable &&
  (lastGroup.size !== 84 || [...lastGroup].some((id) => !latest.has(id)))
)
  throw Error("Grupo de 84 inconsistente");
function setting(view) {
  if (!view) return "";
  if (view.startsWith("Página pública"))
    return "Página pública · motor inyectado";
  if (
    /^(Desarrollador|Importación|Recuperación) ·/.test(view) ||
    ["Consultas de soporte", "Borrador de respuesta de soporte"].includes(view)
  )
    return "Ruta auxiliar · motor inyectado";
  if (view.startsWith("Niza ·")) return "Panel en ensayo sin conexión";
  return "Aplicación de ensayo";
}
const { observations, screens, errors, repeats = [] } = read("runtime");
const repeated = new Set(repeats.flatMap((r) => r.views));
const disabled = new Set();
const onlyBehindDialog = new Set(),
  seenOutsideDialog = new Set();
const observed = new Map(),
  positive = new Map(),
  failed = new Set();
const both = (r) =>
  r.tested === "Señalado" &&
  ["Nombre", "Nombre y sección", "Nombre y orden"].includes(r.byName) &&
  r.number > 0 &&
  !!r.command;
const bad = (r) =>
  r.tested === "Revisar número" ||
  r.byName === "Revisar nombre" ||
  r.state === "Sin nombre" ||
  (r.state === "Fuera del motor" &&
    ["button", "input", "textarea", "select", "summary"].includes(r.tag));
for (const r of observations) {
  for (const id of new Set([r.id, ...(r.sources || [])].filter(Boolean))) {
    (r.state === "Tras diálogo" ? onlyBehindDialog : seenOutsideDialog).add(id);
    if (!observed.has(id)) observed.set(id, new Set());
    observed.get(id).add(r.view);
    if (bad(r)) failed.add(id);
    if (r.state === "Deshabilitado") disabled.add(id);
    const prev = positive.get(id);
    if (both(r) && (!prev || r.byName.length < prev.byName.length))
      positive.set(id, r);
  }
}
const buttons = rows.filter((r) => r.type === "Botón" || r.type === "Campo");
const verified = buttons.filter((r) => positive.has(r.id) && !failed.has(r.id));
const reviewed = comparable
  ? require("./niza-control-disposition.cjs").review({
      rows,
      group: lastGroup,
      observations,
      positive,
      failed,
    })
  : new Map();
const pendingCheck = (r) =>
  !reviewed.has(r.id) && (!positive.has(r.id) || failed.has(r.id));
const attempts = observations.filter(
  (r) =>
    r.tested === "Señalado" ||
    r.tested === "Revisar número" ||
    r.byName === "Revisar nombre",
);
const proofs = attempts.filter(both);
// La cuenta por pantalla conserva las repeticiones de la misma plantilla.
const countsByView = new Map();
for (const row of observations) {
  if (!countsByView.has(row.view))
    countsByView.set(row.view, { pares: 0, fallos: 0 });
  const count = countsByView.get(row.view);
  if (both(row) && row.number === count.pares + 1) count.pares++;
  else if (row.number || both(row)) count.fallos++;
  if (bad(row)) count.fallos++;
}
const screenResults = screens.map(({ view, section, tab }) => ({
  vista: view,
  repetida: repeated.has(view),
  seccion: section,
  pestana: tab,
  entorno: setting(view),
  pares: countsByView.get(view)?.pares ?? 0,
  fallos: countsByView.get(view)?.fallos ?? 0,
}));
fs.writeFileSync(
  out + "pantallas.json",
  JSON.stringify(screenResults, null, 2),
);
const summary = {
  verificadas790: verified.filter((r) => priorFocus.has(r.id)).length,
  verificadas178: verified.filter((r) => latest.has(r.id)).length,
  verificadas306: verified.filter((r) => current.has(r.id)).length,
  verificadas531: verified.filter((r) => focus.has(r.id)).length,
  entornos: Object.fromEntries(
    [...new Set(verified.map((r) => setting(positive.get(r.id).view)))].map(
      (k) => [
        k,
        verified.filter((r) => setting(positive.get(r.id).view) === k).length,
      ],
    ),
  ),
  archivos: files,
  declaraciones: rows.length,
  vistas: screens.length,
  vistasRepetidas: repeated.size,
  vistasConPruebaDoble: screenResults.filter((x) => x.pares > 0 && !x.fallos)
    .length,
  vinculadas: observed.size,
  pendientesIniciales: pending.size,
  pendientesVerificadas: verified.filter((r) => pending.has(r.id)).length,
  botonesYCampos: buttons.length,
  conNombreYNumero: verified.length,
  botones: verified.filter((r) => r.type === "Botón").length,
  campos: verified.filter((r) => r.type === "Campo").length,
  porNombre: verified.filter((r) => positive.get(r.id).byName === "Nombre")
    .length,
  porSeccion: verified.filter(
    (r) => positive.get(r.id).byName === "Nombre y sección",
  ).length,
  porOrden: verified.filter(
    (r) => positive.get(r.id).byName === "Nombre y orden",
  ).length,
  pruebasEnVista: attempts.length,
  aciertosEnVista: proofs.length,
  verificadas84: verified.filter((r) => lastGroup.has(r.id)).length,
  sinPruebaDirecta: buttons.length - verified.length,
  sinDestinoPropio: reviewed.size,
  porComprobar: buttons.filter(pendingCheck).length,
  errores: errors.length + observations.filter(bad).length,
  motivosSinDestino: Object.fromEntries(
    Object.entries(Object.groupBy([...reviewed.values()], (x) => x.reason)).map(
      ([reason, items]) => [reason, items.length],
    ),
  ),
};
if (
  summary.porComprobar ||
  [...repeated].some((view) => !countsByView.has(view)) ||
  screens.some((s, i) => s.pares !== screenResults[i].pares) ||
  !screens.length ||
  new Set(screens.map((s) => s.view)).size !== screens.length ||
  !attempts.length ||
  summary.vistasConPruebaDoble !== screens.length ||
  screenResults.reduce((n, x) => n + x.pares, 0) !== proofs.length ||
  summary.errores ||
  proofs.length !== attempts.length
)
  process.exitCode = 1;
fs.writeFileSync(out + "resumen.json", JSON.stringify(summary, null, 2));
console.log(summary);
function reason(r) {
  if (failed.has(r.id)) return "Revisar en pantalla";
  if (positive.has(r.id)) return "Nombre y número";
  if (reviewed.has(r.id)) return reviewed.get(r.id).reason;
  if (r.input === "hidden") return "Campo oculto";
  if (r.filePresentation === "hidden") return "Selector de archivo oculto";
  if (r.filePresentation === "sr-only")
    return "Selector de archivo para lector de pantalla";
  if (disabled.has(r.id))
    return r.props?.disabled === true
      ? "Indicador siempre deshabilitado"
      : "Deshabilitado en el recorrido";
  if (onlyBehindDialog.has(r.id) && !seenOutsideDialog.has(r.id))
    return "Fondo fuera del diálogo activo";
  if (observed.has(r.id)) return "Visto sin ambas pruebas";
  if (r.source === "Plantilla HTML") return "Plantilla HTML fuera de la ficha";
  if (r.id.includes("gpt-live-panel.tsx"))
    return "Estado pendiente del panel de Niza";
  if (r.id.includes("components/ui/")) return "Componente reutilizable";
  if (r.id.startsWith("app/") && !r.id.startsWith("app/page.tsx"))
    return "Otra ruta";
  return "Estado sin comprobar";
}
const outstanding = (focus) =>
  buttons
    .filter((r) => focus.has(r.id) && pendingCheck(r))
    .map((r) => ({
      archivo: r.id,
      tipo: r.type,
      componente: r.owner,
      nombre: r.name || r.key || r.binding || r.calls?.[0] || r.tag,
      motivo: reason(r),
    }));
if (comparable)
  fs.writeFileSync(
    out + "pendientes531.json",
    JSON.stringify(outstanding(focus), null, 2),
  );
if (comparable)
  fs.writeFileSync(
    out + "pendientes790.json",
    JSON.stringify(outstanding(priorFocus), null, 2),
  );
if (comparable) {
  if (latest.size !== 178 || [...latest].some((id) => !current.has(id)))
    throw Error("Grupo de 178 inconsistente");
  fs.writeFileSync(
    out + "pendientes178.json",
    JSON.stringify(outstanding(latest), null, 2),
  );
  if (
    current.size !== 306 ||
    [...current].some((id) => !buttons.some((x) => x.id === id))
  )
    throw Error("Grupo de 306 inconsistente");
  fs.writeFileSync(
    out + "pendientes306.json",
    JSON.stringify(outstanding(current), null, 2),
  );
  for (const [set, total] of [
    [focus, 531],
    [priorFocus, 790],
    [pending, 1378],
  ]) {
    if (
      set.size !== total ||
      [...set].some((id) => !pending.has(id)) ||
      (set === focus && [...set].some((id) => !priorFocus.has(id)))
    )
      throw Error("Grupo de auditoría inconsistente: " + total);
  }
}
const evidence = (r) =>
  r?.command
    ? "Niza, " + r.command + " · Niza, señala el número " + r.number
    : "";
const status = (r) =>
  reviewed.has(r.id)
    ? "Sin destino propio"
    : pendingCheck(r)
      ? "Pendiente"
      : "Verificado";
const details = ({ id, proof }) => ({
  archivo: id,
  control: proof.name,
  vista: proof.view,
  entorno: setting(proof.view),
  ordenes: evidence(proof),
});
if (comparable) {
  const review = buttons
    .filter((r) => lastGroup.has(r.id))
    .map((r) => ({
      archivo: r.id,
      componente: r.owner,
      tipo: r.type,
      estado: status(r),
      motivo: reason(r),
      prueba:
        status(r) === "Verificado"
          ? details({ id: r.id, proof: positive.get(r.id) })
          : null,
      alternativas: (reviewed.get(r.id)?.links || []).map(details),
    }));
  fs.writeFileSync(out + "revision84.json", JSON.stringify(review, null, 2));
  fs.writeFileSync(
    out + "pendientes84.json",
    JSON.stringify(outstanding(lastGroup), null, 2),
  );
}
const records = [
  ...buttons.map((r) => {
    const proof = positive.get(r.id);
    const links = reviewed.get(r.id)?.links || [];
    const alternative = links
      .map(
        ({ proof, id }) =>
          "Control visible en " +
          proof.view +
          " · " +
          evidence(proof) +
          " · " +
          id,
      )
      .join(" / ");
    return [
      "Código",
      r.type,
      proof?.name || r.name || r.key || r.binding || r.calls?.[0] || r.tag,
      proof?.view || r.owner || r.tag,
      proof?.scope || r.scope,
      r.source,
      status(r),
      r.id,
      [r.tag, r.action, r.binding].filter(Boolean).join(" · "),
      alternative || evidence(proof),
      reason(r),
      comparable
        ? pending.has(r.id)
          ? "Pendientes iniciales"
          : "Vistas iniciales"
        : "",
      proof?.byName || "",
      [
        priorFocus.has(r.id) && "Grupo de 790",
        focus.has(r.id) && "Grupo de 531",
        current.has(r.id) && "Grupo de 306",
        latest.has(r.id) && "Grupo de 178",
        lastGroup.has(r.id) && "Grupo de 84",
      ]
        .filter(Boolean)
        .join(" · "),
      setting(proof?.view),
    ];
  }),
  ...observations
    .filter((r) => both(r) || bad(r))
    .map((r) => [
      "Pantalla",
      r.field ? "Campo" : r.kind,
      r.name || "Sin etiqueta",
      r.view,
      r.scope,
      r.state,
      r.tested || "Sin prueba individual",
      (r.sources || []).join(" · ") || r.id || "Sin enlace directo",
      r.tag,
      evidence(r),
      both(r) ? "Nombre y número" : "Revisar en pantalla",
      "",
      r.byName,
      "",
      setting(r.view),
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
    ["focus", 13],
    ["environment", 14],
  ]) {
    for (const name of [
      ...new Set(
        data.flatMap((x) => (id === "focus" ? x[col].split(" · ") : [x[col]])),
      ),
    ]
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
          ["focus", 13],
          ["environment", 14],
        ].every(
          ([id, j]) =>
            !$(id).value ||
            (id === "focus"
              ? x[j].split(" · ").includes($(id).value)
              : x[j] === $(id).value),
        ),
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
        [5, 6, 10, 12, 11, 13, 14],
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
  const group = $("review");
  if (group)
    group.onclick = () => {
      $("reset").click();
      $("focus").value = "Grupo de 84";
      show();
      $("tools").scrollIntoView({ block: "start" });
    };
  show();
}
const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SpeakDent · Inventario de controles</title>
<style>body{background:#faf9fc;color:#34284a;font:15px/1.45 system-ui;margin:auto;padding:3vw;max-width:1300px}h1{letter-spacing:-.04em;line-height:1.1}small{letter-spacing:.1em}section{display:flex;gap:8px;flex-wrap:wrap;padding:12px 0}input,button,select{font:inherit;border:1px solid #bdb4ce;border-radius:7px;padding:7px;background:white;color:inherit;max-width:100%}input{flex:1 1 280px}button{cursor:pointer}button:disabled{opacity:.45}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:14px;text-align:left}td,th{padding:10px;overflow-wrap:anywhere;vertical-align:top}th{background:#49346e;color:white;position:sticky;top:0}td{border-bottom:1px solid #dbd5e7}tr:nth-child(odd){background:white}td div{font-size:13px;color:#645a76;margin-top:4px}@media(max-width:620px){td,th{padding:4px;font-size:12px}td div{font-size:11px}}.metrics{display:grid;gap:1em;grid-template-columns:repeat(auto-fit,minmax(215px,1fr))}.metrics div{border:1px solid #e3ddeb;border-radius:12px;background:white;padding:14px}.metrics b{display:block;font-size:1.65rem;color:#453374}summary{cursor:pointer;font-weight:600}button:enabled:hover{background:#eee7ff}details{margin:1em 0}#count{align-self:center}</style>
<small>SPEAKDENT / NIZA NATIVE · ENSAYO LOCAL</small>
<h1>Botones y campos en pantalla</h1>
<div class="metrics">
<div><b>${proofs.length} / ${attempts.length}</b>pares de órdenes acertados en ${summary.vistasConPruebaDoble} de ${screens.length} vistas</div>
<div><b>${summary.conNombreYNumero} / ${buttons.length}</b>declaraciones con prueba directa</div>
<div><b>${summary.sinDestinoPropio}</b>declaraciones sin destino propio</div>
<div><b>${summary.porComprobar}</b>declaraciones pendientes</div></div>
<p>${summary.botones} botones y ${summary.campos} campos comprobados. El nombre bastó en ${summary.porNombre} declaraciones. En ${summary.porSeccion} se añadió la sección y en ${summary.porOrden}, el orden de coincidencia. Vistas repetidas tras agotar el tiempo de espera · ${summary.vistasRepetidas}. Incidencias pendientes de ejecución · ${summary.errores}.</p>
<p>${Object.entries(summary.entornos)
  .map(([label, n]) => label + " · " + n)
  .join(" &nbsp; / &nbsp; ")}</p>
${
  comparable
    ? '<button id="review">Ver grupo de 84</button> <span>Con prueba directa · ' +
      summary.verificadas84 +
      " &nbsp; Sin destino propio · " +
      reviewed.size +
      " &nbsp; Pendientes · " +
      outstanding(lastGroup).length +
      "</span><details><summary>¿Qué queda fuera de la numeración?</summary><ul>" +
      Object.entries(summary.motivosSinDestino)
        .map(([reason, n]) => "<li>" + reason + " · " + n + "</li>")
        .join("") +
      "</ul><p>Estas declaraciones siguen en el inventario. Cuando hay un control visible, su vista y las órdenes probadas aparecen en la última columna. Esa prueba corresponde al control indicado y se cuenta una sola vez.</p></details>"
    : ""
}
<details><summary>Cómo reproducir e interpretar las pruebas</summary>
<p>En la pantalla correspondiente di «Niza, muestra los números». Después usa el número que aparezca ahora. Los números del informe corresponden al instante de la prueba y pueden cambiar con los datos o la vista.</p>
<p><b>Código</b> contiene una fila por declaración de botón o campo. Se exige que las dos órdenes de texto resalten el mismo elemento dentro de la aplicación, al menos en una instancia y sin fallos detectados. Los componentes reutilizados pueden compartir destino. En las páginas públicas, de importación y de administración se inyectó el motor únicamente para la prueba. Estas páginas no ofrecen escucha nativa en el ensayo local. El panel de conversación se probó sin abrir una sesión. Hay ${rows.length} declaraciones en el catálogo completo, incluidas opciones y enlaces.</p>
<p><b>Pantalla</b> muestra pruebas individuales, incluidas repeticiones. Se ejecutó la interfaz de SpeakDent en Chrome con datos ficticios, respuestas locales y estados de prueba. Se bloquearon las escrituras y GPT Live. La prueba verifica el destino de la transcripción. No mide el acierto acústico del micrófono. Los campos ocultos y los controles deshabilitados quedan fuera de la numeración.</p>
</details>
<section id="tools"><select id="focus" aria-label="Grupo actual"><option value="">Todos los grupos</option></select><select id="environment" aria-label="Entorno"><option value="">Todos los entornos</option></select>${comparable ? '<select id="baseline" aria-label="Primera auditoría"><option value="">Primera auditoría</option></select>' : '<select id="baseline" hidden><option value=""></option></select>'}<select id="case" aria-label="Método o motivo"><option value="">Método o motivo</option></select><input id="filter" type="search" placeholder="Buscar un nombre, módulo o archivo…" aria-label="Buscar"><select id="mode" aria-label="Origen"><option value="">Código y pantalla</option></select><select id="kind" aria-label="Tipo"><option value="">Todos los tipos</option></select><select id="place" aria-label="Vista"><option value="">Todas las vistas y componentes</option></select><select id="state" aria-label="Nombre"><option value="">Origen o estado</option></select><select id="status" aria-label="Prueba"><option value="">Toda la evidencia</option></select><button id="reset">Limpiar</button></section>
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
