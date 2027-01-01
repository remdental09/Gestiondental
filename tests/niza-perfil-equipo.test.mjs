import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { speakerFrom, speakerInstruction, speakerFirstName } from "../lib/niza-speaker.ts";
import { liveTeamFunctions, liveTeamNames, runLiveTeam } from "../lib/live-team.ts";
import { engineHomes, inEngine } from "../lib/niza-engines.ts";
import { nizaInstructions } from "../lib/niza-instructions.ts";
import { greetingName } from "../lib/live-greeting.ts";

const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const perfil = { firstName: "Ana María", lastName: "Prueba", title: "Dra.", specialty: "Endodoncia", rut: "11.111.111-1" };

test("el nombre de «Mi perfil» manda sobre el del inicio de sesión, que con código por correo llega vacío", () => {
  const conPerfil = speakerFrom(perfil, "", "dentista", "Clínica de Prueba");
  assert.equal(conPerfil.fullName, "Ana María Prueba");
  assert.equal(greetingName(conPerfil.fullName), "Ana");
  assert.equal(speakerFirstName(conPerfil), "Ana");
  assert.equal(speakerFrom(null, "Persona Google", "titular", "").fullName, "Persona Google");
  assert.equal(speakerFrom(null, "alguien@correo.cl", "titular", "").fullName, "", "nunca un correo como nombre");
});

test("Niza recibe quién habla, su rol y su clínica, sin RUT ni correo", () => {
  const line = speakerInstruction(speakerFrom(perfil, null, "dentista", "Clínica de Prueba"));
  assert.match(line, /Ana María Prueba/);
  assert.match(line, /«Ana»/);
  assert.match(line, /Endodoncia/);
  assert.match(line, /dentista de la clínica/);
  assert.match(line, /Clínica de Prueba/);
  assert.match(line, /list_team/);
  assert.doesNotMatch(line, /11\.111/);
  const sinNombre = speakerInstruction(speakerFrom(null, "", "asistente", ""));
  assert.match(sinNombre, /No conoces el nombre/);
  assert.match(sinNombre, /Mi perfil/);
});

test("la sesión de voz usa el perfil para saludar y entrega la línea a la voz y a la delegación", () => {
  const route = source("app/api/live/session/route.ts");
  assert.match(route, /loadProfile\(personalIdOf\(user\)\)/);
  assert.match(route, /instructions: LIVE_INSTRUCTIONS \+ speakerLine/);
  assert.match(route, /preferenceInstruction\(personalPreferences\) \+ "\\n" \+ speakerLine/);
  assert.doesNotMatch(route, /Greeting\(user\.fullName/);
  assert.doesNotMatch(route, /greetingInstructions\(user\.fullName/);
});

test("list_team vive en el núcleo, es de solo lectura y Niza sabe usarla", () => {
  assert.deepEqual(liveTeamFunctions.map(fn => fn.name), [...liveTeamNames]);
  assert.deepEqual(engineHomes("list_team"), ["directo"]);
  for (const engine of ["clinico", "gestion"]) assert.ok(inEngine("list_team", engine));
  for (const engine of ["directo", "clinico", "gestion"]) assert.match(nizaInstructions(engine, { engines: true }, ""), /list_team/);
  assert.match(source("lib/live-clinical.ts"), /liveTeamFunctions/);
  assert.match(source("components/gpt-live-panel.tsx"), /runLiveTeam\(/);
});

const fetcher = (routes) => async (url) => routes[url] ?? { ok: false, data: {} };

test("list_team arma perfil propio, miembros y profesionales sin RUT", async () => {
  const out = await runLiveTeam("list_team", {}, fetcher({
    "/api/profile": { ok: true, data: { profile: perfil, email: "x@y.cl" } },
    "/api/equipo": { ok: true, data: { space: { name: "Clínica de Prueba", roleLabel: "Dentista" }, team: { titular: "Dr. Titular Prueba", members: [
      { email: "a@b.cl", name: "Asistente Prueba", roleLabel: "Asistente", specialty: "", status: "activa" },
      { email: "x@y.cl", name: "Ana María Prueba", roleLabel: "Dentista", specialty: "Endodoncia", status: "activa", isMe: true },
    ] } } },
    "/api/profesionales": { ok: true, data: { professionals: [{ name: "Dr. Titular Prueba", specialty: "General", rut: "22.222.222-2", active: true, isOwner: true }] } },
  }));
  assert.equal(out.done, true);
  assert.equal(out.me.name, "Ana María Prueba");
  assert.equal(out.me.role, "Dentista");
  assert.equal(out.clinic, "Clínica de Prueba");
  assert.equal(out.members.length, 2);
  assert.equal(out.members[0].name, "Asistente Prueba");
  assert.equal(out.professionals[0].specialty, "General");
  assert.doesNotMatch(JSON.stringify(out), /111\.111|222\.222|@/);
  assert.match(out.message, /Hablas con Ana María Prueba/);
});

test("list_team sin perfil propio lo dice y si nada se lee no inventa", async () => {
  const partial = await runLiveTeam("list_team", {}, fetcher({ "/api/profile": { ok: true, data: { profile: null } }, "/api/profesionales": { ok: true, data: { professionals: [] } } }));
  assert.equal(partial.me.missingProfile, true);
  assert.deepEqual(partial.unreadable, ["miembros del equipo"]);
  const down = await runLiveTeam("list_team", {}, fetcher({}));
  assert.equal(down.done, false);
  assert.match(down.message, /No inventes/);
});

test("el equipo muestra el nombre de «Mi perfil» aunque al aceptar la invitación quedara vacío", () => {
  assert.match(source("app/api/equipo/route.ts"), /name: profileName \|\| m\.name/);
});
