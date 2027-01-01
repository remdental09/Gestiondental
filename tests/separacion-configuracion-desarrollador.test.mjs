import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {isDeveloperEmail} from "../lib/developer-dashboard.ts";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("Configuración no contiene controles globales ni diagnóstico técnico",()=>{
  const user=read("components/gpt-live-panel.tsx");
  assert.match(user,/<NizaDiagnostics \/>/);
  assert.match(user,/data-testid="gpt-live-credit"/);
  assert.doesNotMatch(user,/gpt-live-credit-input|officialOrganizationCost|niza-failures|canEditCredit/);
  const page=read("app/desarrollador/page.tsx");
  assert.match(page,/\{data && <><SystemStatus developer\/><NizaDeveloperPanel\/>/);
  const dev=read("components/niza-developer-panel.tsx");
  assert.match(dev,/<NizaAllocationPanel\s*\/>/);
  const allocation=read("components/niza-allocation-panel.tsx");
  assert.match(allocation,/type="range"/);
  assert.match(allocation,/\/api\/desarrollador\/niza-asignaciones/);
  assert.match(dev,/officialOrganizationCost/);
  assert.match(dev,/NizaDiagnostics canDevelop=\{true\}/);
  assert.match(dev,/niza-failures/);
  assert.doesNotMatch(dev,/Iniciar asistente de voz/);
});

test("Las vistas técnicas requieren autorización del servidor, no solo ocultar controles",()=>{
  const usage=read("app/api/live/usage/route.ts");
  assert.match(usage,/if \(developerView && !isDeveloper\(user.email\)\).*403/);
  assert.match(usage,/officialOrganizationCost: developerView \? official : null/);
  assert.match(usage,/if \(!isDeveloper\(user.email\)\).*403/);
  const status=read("app/api/estado/route.ts");
  assert.match(status,/if \(developerView && !isDeveloperEmail\(user.email/);
  assert.match(status,/const rows = developerView \? await db.prepare/);
  const diag=read("app/api/live/diagnostics/route.ts");
  assert.match(diag,/if\(wantsDeveloper\?!allowedDeveloper:!managesSpace\(user\)\).*403/);
  const allowed=read("wrangler.cloudflare.jsonc").match(/"DEVELOPER_EMAILS"\s*:\s*"([^"]+)"/)?.[1];
  assert.ok(allowed);
  assert.equal(isDeveloperEmail("remdental09@gmail.com",allowed),true);
  assert.equal(isDeveloperEmail("aleretamal@gmail.com",allowed),true);
  assert.equal(isDeveloperEmail("otro@ejemplo.cl",allowed),false);
});
