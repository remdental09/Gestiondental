import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseDiagnosticIncident,incidentFromTrace,incidentDay,incidentCutoff,INCIDENT_RETENTION_DAYS,INCIDENT_LIMIT} from "../lib/live-diagnostic-history.ts";
const sample=outcome=>({group:"agenda",outcome,ms:15});
const trace=code=>({group:"agenda",points:[{stage:"http",code,ms:15}]});
test("solo códigos cerrados: no permite nombres, IDs, fechas de cliente ni campos adicionales",()=>{
 const good={group:"agenda",stage:"http",code:"http_5xx"};
 assert.deepEqual(parseDiagnosticIncident(good),good);
 for(const raw of [{...good,patientId:4},{...good,day:"2026-12-12"},{...good,code:"Paciente ficticio"},{...good,group:"desconocido"},{...good,stage:"https://example.com"},null,[]])assert.equal(parseDiagnosticIncident(raw),null);
});
test("solo recoge incidencias, excluye espera y bloqueo de seguridad",()=>{
 assert.deepEqual(incidentFromTrace(trace("http_5xx"),sample("failed")),{group:"agenda",stage:"http",code:"http_5xx"});
 assert.equal(incidentFromTrace(trace("blocked"),sample("failed")),null);
 assert.equal(incidentFromTrace(trace("failed"),sample("waiting")),null);
 assert.equal(incidentFromTrace(trace("uncertain"),sample("unverified")),null);
 assert.equal(incidentFromTrace(trace("ok"),sample("observed")),null);
 assert.deepEqual(incidentFromTrace(trace("ok"),sample("conflict")),{group:"agenda",stage:"result",code:"conflict"});
 assert.equal(incidentFromTrace(trace("ok"),{...sample("failed"),group:"chart"}),null);
});
test("ventana de 90 días incluida y fecha local de Chile",()=>{
 assert.equal(INCIDENT_RETENTION_DAYS,90);
 assert.equal(incidentDay(new Date("2026-12-12T01:00:00Z")),"2026-12-11");
 assert.equal(incidentCutoff("2026-12-12"),"2026-09-14");
 assert.equal(INCIDENT_LIMIT,300);
});
test("servidor protege lectura y limita cuerpo, escritura separada de fichas",()=>{
 const route=readFileSync(new URL("../app/api/live/diagnostic-history/route.ts",import.meta.url),"utf8");
 const db=readFileSync(new URL("../app/niza-history-db.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../components/niza-diagnostics.tsx",import.meta.url),"utf8");
 assert.match(route,/isDeveloperEmail\(user.email/);
 assert.match(route,/size>512/);
 assert.match(route,/parseDiagnosticIncident\(raw\)/);
 assert.match(db,/ON CONFLICT\(day,motor,stage,code\)/);
 assert.match(db,/DELETE FROM niza_incident_daily WHERE day < \?/);
 assert.doesNotMatch(db,/owner_id|patient_id|email|transcript/);
 assert.match(ui,/technical&&<details/);assert.match(ui,/<NizaDiagnosticHistory \/>/);
});
