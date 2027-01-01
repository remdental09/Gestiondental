import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tidyPopups, popupsLeftOpen, leftOpenMessage, isEmptyFormDialog } from "../lib/live-cleanup.ts";
import { LIVE_VIEW_INSTRUCTION } from "../lib/live-view.ts";

const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

// Ventana falsa con lo justo de la API del DOM que usa lib/live-cleanup.ts. Al pulsar «Cerrar» pasa a data-state="closed".
function dialog({ title = "", values = [], selects = 0, closeButton = true, fields = values.length > 0 || selects > 0, saved = false } = {}) {
  const node = {
    state: "open", clicks: 0,
    getAttribute: name => name === "data-state" ? node.state : name === "data-live-saved" && saved ? "true" : null,
    querySelector: selector => {
      if (selector.includes("dialog-close")) return closeButton ? { click: () => { node.clicks += 1; node.state = "closed"; } } : null;
      if (selector.includes("dialog-title")) return title ? { textContent: title } : null;
      return fields ? {} : null;
    },
    querySelectorAll: selector => selector === "select:not(:disabled)" ? Array.from({ length: selects }, () => ({})) : values.map(value => ({ value, getAttribute: () => null })),
  };
  return node;
}
function page({ dialogs = [], alerts = [], popper = false } = {}) {
  const root = {
    popper,
    querySelectorAll: selector => selector.includes("alert-dialog-content") ? alerts : selector.includes("dialog-content") ? dialogs : [],
    querySelector: selector => selector.includes("data-radix-popper") ? (root.popper ? {} : null) : null,
  };
  return root;
}
const noWait = async () => {};

test("al volver a manos libres se cierra la ventana terminada y la que ya guardó lo suyo aunque tenga campos", async () => {
  const sent = dialog({ title: "Correo enviado" });
  const savedForm = dialog({ title: "Evolución", values: ["Texto ya guardado"], saved: true });
  const root = page({ dialogs: [savedForm, sent] });
  const out = await tidyPopups(root, noWait, () => {});
  assert.equal(out.closed, 2);
  assert.equal(sent.clicks, 1);
  assert.equal(savedForm.clicks, 1);
  assert.deepEqual(out.left, []);
  assert.equal(leftOpenMessage(out.left), "");
});

test("una ventana con campos vacíos NO se cierra sola: puede tener trabajo pendiente fuera de las cajas (Codex, PR 984)", async () => {
  // Dictado de una pieza: con el diagnóstico ya confirmado se ve como texto y la caja del plan está vacía.
  const toothDictation = dialog({ title: "Dictado de la pieza 3.6", values: ["", ""] });
  assert.equal(isEmptyFormDialog(toothDictation), false);
  const out = await tidyPopups(page({ dialogs: [toothDictation] }), noWait, () => {});
  assert.equal(toothDictation.clicks, 0);
  assert.deepEqual(out.left, [{ kind: "sin-guardar", title: "Dictado de la pieza 3.6" }]);
  assert.match(leftOpenMessage(out.left), /puede tener trabajo sin guardar/);
});

test("una ventana con algo escrito no se cierra sola y Niza queda avisada para preguntarlo", async () => {
  const typed = dialog({ title: "Nueva cita", values: ["Control en seis meses"] });
  const out = await tidyPopups(page({ dialogs: [typed] }), noWait, () => {});
  assert.equal(typed.clicks, 0);
  assert.deepEqual(out.left, [{ kind: "sin-guardar", title: "Nueva cita" }]);
  assert.match(leftOpenMessage(out.left), /«Nueva cita» puede tener trabajo sin guardar.*close_window/);
});

test("una ventana con lista elegida tampoco se cierra sola (se perdería lo elegido)", async () => {
  const withSelect = dialog({ title: "Estado de la cita", selects: 1 });
  assert.equal(isEmptyFormDialog(withSelect), false);
  const out = await tidyPopups(page({ dialogs: [withSelect] }), noWait, () => {});
  assert.equal(withSelect.clicks, 0);
  assert.equal(out.left[0].kind, "sin-guardar");
});

test("una confirmación pendiente (eliminar, anular, cobrar) nunca se cierra ni se acepta sola: se le dice a Niza", async () => {
  const confirm = dialog({ title: "¿Anular la cita?" });
  const root = page({ alerts: [confirm] });
  const out = await tidyPopups(root, noWait, () => {});
  assert.equal(confirm.clicks, 0);
  assert.deepEqual(out.left, [{ kind: "confirmacion", title: "¿Anular la cita?" }]);
  const message = leftOpenMessage(out.left);
  assert.match(message, /confirmación «¿Anular la cita\?» espera una respuesta/);
  assert.match(message, /no la aceptes ni la canceles sin su sí o no/);
});

test("una ventana sin campos y sin botón «Cerrar» queda avisada, no se da por cerrada", async () => {
  const stuck = dialog({ title: "Sin cierre", closeButton: false });
  const out = await tidyPopups(page({ dialogs: [stuck] }), noWait, () => {});
  assert.equal(out.left.length, 1);
  assert.equal(out.left[0].kind, "sigue-abierta");
  assert.match(leftOpenMessage(out.left), /sigue abierta/);
});

test("un menú desplegado se cierra con Escape y una pantalla despejada vuelve al instante", async () => {
  let pressed = 0;
  const root = page({ popper: true });
  const out = await tidyPopups(root, noWait, () => { pressed += 1; root.popper = false; });
  assert.equal(pressed, 1);
  assert.equal(out.closed, 1);
  let waits = 0;
  const clean = await tidyPopups(page(), async () => { waits += 1; }, () => {});
  assert.deepEqual(clean, { closed: 0, left: [] });
  assert.equal(waits, 0, "sin nada que cerrar no hay esperas fijas");
  assert.deepEqual(popupsLeftOpen(null), []);
});

test("show_microphone despeja las ventanas aunque ya se estuviera en el micrófono, avisa lo pendiente y la pantalla del micrófono lo repite al volver", () => {
  const panel = source("components/gpt-live-panel.tsx");
  assert.match(panel, /item\.name === "show_microphone" && result\.shown && !draftRef\.current \? await tidyPopups\(\) : null/);
  assert.match(panel, /leftOpen: tidy\?\.left/);
  assert.match(panel, /useEffect\(\(\) => \{\s*if \(!launcher\) return;[\s\S]*?void tidyPopups\(\)[\s\S]*?\[launcher\]\)/);
  assert.doesNotMatch(panel, /closeFinishedDialogs\(\)/, "las salidas al micrófono pasan todas por tidyPopups");
  assert.match(LIVE_VIEW_INSTRUCTION, /leftOpen/);
  assert.match(LIVE_VIEW_INSTRUCTION, /nunca aceptes, canceles ni cierres eso sin su respuesta/);
});
