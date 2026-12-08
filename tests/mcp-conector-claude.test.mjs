import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consentPageCsp, consentRedirectOrigin } from "../lib/oauth-consent-csp.ts";

test("la pantalla «Autorizar» deja volver al cliente que pidió la conexión (Claude, ChatGPT)", () => {
  const claude = consentPageCsp("https://claude.ai/api/mcp/auth_callback");
  assert.match(claude, /form-action 'self' https:\/\/chatgpt\.com https:\/\/claude\.ai(;|$)/);
  assert.match(consentPageCsp("https://chatgpt.com/connector_platform_oauth_redirect"), /form-action 'self' https:\/\/chatgpt\.com$/);
  // Lo demás de la política no cambia.
  assert.match(claude, /default-src 'none'.*frame-ancestors 'none'/);
});

test("solo se permite https, o http del propio equipo; nunca otro esquema", () => {
  assert.equal(consentRedirectOrigin("http://localhost:33418/callback"), "http://localhost:33418");
  assert.equal(consentRedirectOrigin("http://127.0.0.1:5000/cb"), "http://127.0.0.1:5000");
  assert.equal(consentRedirectOrigin("http://ejemplo.cl/cb"), null);
  assert.equal(consentRedirectOrigin("javascript:alert(1)"), null);
  assert.equal(consentRedirectOrigin("com.ejemplo.app:/callback"), null);
  assert.equal(consentRedirectOrigin("no es url"), null);
  assert.match(consentPageCsp("http://ejemplo.cl/cb"), /form-action 'self' https:\/\/chatgpt\.com$/);
});

test("el worker aplica esta política en la pantalla de consentimiento", () => {
  const worker = readFileSync(new URL("../worker.ts", import.meta.url), "utf8");
  assert.match(worker, /headers\.set\("Content-Security-Policy", consentPageCsp\(details\.redirectUri\)\)/);
});
