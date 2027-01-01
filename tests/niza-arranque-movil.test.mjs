import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

/** La ruta real con sesión y perfil simulados; cualquier lectura de fichas falla y queda anotada. */
async function loadRoute() {
  const stubs = {
    "cloudflare:workers": "export const env = {};",
    "@/app/chatgpt-auth": `export const getChatGPTUser = async () => globalThis.__arranque.user;
      export const personalIdOf = user => user.personalId ?? user.userId; export const spaceRoleOf = user => user.spaceRole;`,
    "@/app/clinician-profile-db": "export const loadProfile = async id => { const p = globalThis.__arranque.profile; if (p instanceof Error) throw p; return p; }; export const ensureProfileTable = async () => {};",
    "@/db": "export const getDb = () => { globalThis.__arranque.records++; throw new Error('sin base'); };",
  };
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
      const base = specifier.startsWith("@/") ? new URL("../" + specifier.slice(2), import.meta.url)
        : specifier.startsWith(".") && context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/") ? new URL(specifier, context.parentURL) : null;
      const file = base && ["", ".ts", ".tsx", "/index.ts"].map(end => new URL(base.href + end)).find(url => /\.\w+$/.test(url.pathname) && existsSync(url));
      return next(file ? file.href : specifier, context);
    },
  });
  try { return await import("../app/api/clinical/route.ts"); } finally { hooks.deregister(); }
}

test("?acceso=1 entrega rol y espacio sin leer ninguna ficha", async () => {
  const state = globalThis.__arranque = { user: { userId: "espacio", personalId: "persona", spaceRole: "dentista", email: "p@example.com", displayName: "Prueba" }, profile: null, records: 0 };
  const route = await loadRoute();
  const ask = async () => { const r = await route.GET(new Request("https://x.test/api/clinical?acceso=1")); return { status: r.status, body: await r.json() }; };

  const first = await ask();
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.body), ["viewer"]);
  assert.equal(first.body.viewer.spaceRole, "dentista");
  assert.match(first.body.viewer.budgetCreationScope, /^[a-f0-9]{64}$/);
  assert.equal(first.body.viewer.registered, false);
  state.profile = new Error("base ocupada");
  assert.equal((await ask()).body.viewer.registered, true, "un fallo de lectura no manda a registrarse");
  assert.equal(state.records, 0);

  assert.equal((await route.GET(new Request("https://x.test/api/clinical"))).status, 503, "la carga completa sí usa la base");
  assert.equal(state.records, 1);
  state.user = null;
  assert.equal((await ask()).status, 401);
});

test("el teléfono muestra Manos libres al conocer el rol y las funciones esperan las fichas", () => {
  const home = read("app/page.tsx"), panel = read("components/gpt-live-panel.tsx");
  assert.match(home, /if\(isPhoneUserAgent\(navigator\.userAgent\)\)void readAccess\(\);\s*void refresh\(\);/);
  assert.match(home, /if\(!active\|\|recordsLoaded\|\|/, "la carga completa manda sobre la inicial");
  assert.match(home, /\(!recordsReady && loadError\) \|\| needsRegistration/, "si las fichas no cargan se ve el error con «Reintentar»");
  const gate = panel.indexOf("if (!recordsReadyRef.current && queued.requiresRecords");
  assert.ok(gate > 0 && gate < panel.indexOf("const recordsMissing"));
  assert.match(panel, /if \(recordsMissing \|\| resumeGateAtCall/);
});

test("el contador escribe los segundos mientras se ve «Cargando Niza…», guarda el total y se detiene", () => {
  const source = read("app/layout.tsx").match(/const START_COUNTER = `([\s\S]*?)`;/)[1];
  let now = 1234, visible = true, tick = null;
  const label = { text: "", setAttribute(name, value) { assert.equal(name, "data-niza-seconds"); this.text = value; }, getClientRects: () => (visible ? [1] : []) }, events = [];
  const window = { dispatchEvent: event => events.push(event.type) };
  new Function("window", "document", "performance", "setInterval", "clearInterval", "Event", source)(
    window, { querySelectorAll: () => [label] }, { now: () => now }, run => { tick = run; return 1; }, () => { tick = null; }, class { constructor(type) { this.type = type; } });
  assert.equal(label.text, "1,2 s");
  now = 5060; tick();
  assert.equal(label.text, "5,1 s");
  visible = false; now = 6000; tick();
  assert.equal(window.__nizaStart, "6,0");
  assert.deepEqual(events, ["niza-start-time"]);
  assert.equal(tick, null);
  assert.match(read("app/page.tsx"), /aria-hidden="true" data-niza-seconds="" suppressHydrationWarning/);
});
