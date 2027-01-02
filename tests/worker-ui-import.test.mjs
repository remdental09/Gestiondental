import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve("wrangler"))("miniflare");

test("el Worker puede cargar la espera del DOM sin abrir recursos fuera de una petición", async () => {
  const code = readFileSync(new URL("../lib/live-ui-wait.ts", import.meta.url), "utf8");
  const mf = new Miniflare({
    cf: false, modules: true, compatibilityDate: "2026-05-01",
    script: stripTypeScriptTypes(code) + "\nexport default {fetch(){return new Response('ok')}}"
  });
  try {
    const response = await mf.dispatchFetch("http://localhost/");
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "ok");
  } finally {
    await mf.dispose();
  }
});
