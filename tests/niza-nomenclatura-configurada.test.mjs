import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dictationWithNumbering, nizaToothLabel, numberingInstruction, numberingMatters, setNizaNumbering, untaggedTooth, withNumberingInstruction } from "../lib/dental-numbering-preference.ts";
import { describeToothMarks, planToothMarks, spokenTooth } from "../lib/live-chart.ts";
import { parseLiveNavigation } from "../lib/live-navigation.ts";
import { toothFromLabel } from "../lib/live-tooth-target.ts";
import { teethFrom, teethInOrder } from "../lib/niza-task-plan.ts";
import { androidTooth } from "../lib/android-clinical.ts";
import { ClinicalContext } from "../lib/live-clinical-context.ts";
import { EngineSwitch } from "../lib/niza-engines.ts";
import { structureTranscript } from "../lib/dictation/proposal.ts";
import { chileToFdiTooth } from "../lib/tooth-numbering.ts";

afterEach(() => setNizaNumbering("chile"));
const open = args => parseLiveNavigation("open_patient_record", { patientId: 1, tab: "odontograma", ...args })?.tooth;
const mark = tooth => planToothMarks({ patientId: 1, fullName: "Ana Prueba", changes: [{ tooth, status: "Corona" }] });

test("«pieza 14» es la 1.4 con FDI y la 2.6 con la chilena, en todas las funciones de Niza", async () => {
  for (const [numbering, tooth] of [["fdi", 14], ["chile", 26]]) {
    setNizaNumbering(numbering);
    assert.equal(open({ tooth: "14" }), tooth);
    assert.equal(mark("14").actions[0].args.toothFDI, tooth);
    assert.equal(toothFromLabel("la pieza 14"), tooth);
    assert.deepEqual(teethFrom("14"), [tooth]);
    assert.deepEqual(teethInOrder("resina en la pieza 14"), [tooth]);
    assert.equal(androidTooth("14"), tooth);
    const context = new ClinicalContext(); context.focus(1);
    const found = await context.resolve({ patientId: 1, intent: "pieza", tooth: "14" }, { today: "2026-12-23", current: () => true, read: async () => null, budgets: async () => null });
    assert.equal(found.toothFDI, tooth);
  }
});

test("lo que nombra su sistema o lleva punto manda sobre la preferencia", () => {
  for (const numbering of ["fdi", "chile", null]) {
    setNizaNumbering(numbering);
    assert.equal(spokenTooth("2.6"), 26);
    assert.equal(spokenTooth("14", "chile"), 26);
    assert.equal(spokenTooth("14", "fdi"), 14);
    assert.equal(open({ tooth: "14", numbering: "fdi" }), 14);
    assert.equal(open({ tooth: "14", numbering: "chile" }), 26);
    assert.deepEqual(teethFrom("chilena 14"), [26]);
    assert.deepEqual(teethFrom("FDI 14"), [14]);
    assert.equal(androidTooth("universal 19"), 36);
  }
});

test("una pieza que solo existe en la otra numeración vale; sin preferencia, lo ambiguo se pregunta", () => {
  assert.equal(untaggedTooth("36", "chile"), 36);
  assert.equal(untaggedTooth("5", "fdi"), chileToFdiTooth(5));
  assert.equal(untaggedTooth("36", null), 36);
  assert.equal(untaggedTooth("14", null), null);
  assert.equal(untaggedTooth("50", "fdi"), null);
  setNizaNumbering(null);
  assert.equal(mark("14").actions.length, 0);
  assert.match(mark("14").questions[0], /FDI o en numeración chilena/);
});

test("Niza nombra primero la pieza en la nomenclatura elegida", () => {
  assert.equal(nizaToothLabel(26, "chile"), "14 (FDI 2.6)");
  assert.equal(nizaToothLabel(14, "fdi"), "1.4 (Chile 5)");
  setNizaNumbering("fdi");
  assert.match(describeToothMarks(mark("14"), "Ana Prueba"), /pieza 1\.4 \(Chile 5\): corona/);
});

test("el relato de una evolución llega al motor en la nomenclatura elegida", () => {
  const toFdi = text => dictationWithNumbering(text, "fdi");
  assert.equal(toFdi("Resina en la pieza 14 y corona en la catorce"), "Resina en la pieza 1.4 y corona en la 1.4");
  assert.equal(toFdi("Piezas 14, 15 y 26 sanas; pieza veintiséis"), "Piezas 1.4, 1.5 y 2.6 sanas; pieza 2.6");
  assert.equal(toFdi("la 14 y la 15 con caries"), "la 1.4 y la 1.5 con caries");
  assert.equal(toFdi("primer molar superior 16, diente número 11"), "primer molar superior 1.6, diente número 1.1");
  for (const same of ["pieza chilena 14", "pieza 14 en numeración chilena", "pieza 1.4", "control a las 15:30", "a las 15 horas", "en la 12 semana",
    "instrumentación con limas hasta la 25", "torque de 35 Ncm, implante de 11 mm", "controlar en 15 días", "folio 14", "resina en la pieza 3.6, 15 minutos de espera"])
    assert.equal(toFdi(same), same);
  assert.equal(toFdi("resina oclusal en piezas 14,15."), "resina oclusal en piezas 1.4,1.5.");
  assert.equal(toFdi("piezas 14,15,16 y 24"), "piezas 1.4,1.5,1.6 y 2.4");
  assert.equal(toFdi("piezas 14/15, piezas 14-15 y piezas 1.4,15"), "piezas 1.4/1.5, piezas 1.4-1.5 y piezas 1.4,1.5");
  assert.equal(toFdi("piezas 14 o 15"), "piezas 1.4 o 1.5");
  for (const same of ["pieza 1,4", "la 12,5 mm", "piezas 1.4,1.5"]) assert.equal(toFdi(same), same);
  const once = toFdi("pieza 14"); assert.equal(toFdi(once), once);
  assert.equal(dictationWithNumbering("pieza 14", "chile"), "pieza 14");
  assert.equal(numberingMatters("pieza 14"), true);
  assert.equal(numberingMatters("pieza 3.6, control en 15 días"), false);
  const teeth = text => [...new Set(structureTranscript(text).odontogram.map(item => item.tooth))];
  const said = "Se realiza restauración de resina compuesta en la pieza 14 cara oclusal.";
  assert.deepEqual(teeth(toFdi(said)), [14]);
  assert.deepEqual(teeth(toFdi("Se realiza resina oclusal en piezas 14,15.")), [14, 15]);
  assert.deepEqual(teeth(dictationWithNumbering(said, "chile")), [26]);
});

test("voz y chat reciben la regla de la preferencia y se reemplaza si cambia", () => {
  const chile = numberingInstruction("chile"), fdi = numberingInstruction("fdi");
  assert.match(chile, /«Pieza 14» es FDI 2\.6/);
  assert.match(fdi, /«pieza 14» o «la catorce» es 1\.4/);
  assert.equal(withNumberingInstruction("antes" + chile + " después", "fdi"), "antes" + fdi + " después");
  assert.equal(withNumberingInstruction("sin regla", "fdi"), "sin regla");
  for (const [first, last, teeth] of [[1, 8, [18, 11]], [9, 16, [21, 28]], [17, 24, [48, 41]], [25, 32, [31, 38]]])
    assert.deepEqual([chileToFdiTooth(first), chileToFdiTooth(last)], teeth);
  const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
  assert.match(read("app/api/live/session/route.ts"), /numberingInstruction\(numbering\)/);
  assert.match(read("app/api/niza/chat/route.ts"), /numberingInstruction\(numbering\)/);
  // El catálogo MCP conserva su texto, pero Niza no lo recibe con la numeración chilena fija.
  const pattern = new RegExp(read("lib/live-clinical.ts").match(/MCP_NUMBERING = \/(.+)\/;/)[1]);
  assert.match(read("app/mcp/route.ts"), pattern);
});

test("al cambiar la preferencia con la voz abierta, la sesión recibe el instructivo nuevo sin cambiar de motor", async () => {
  const sent = [], old = "base" + numberingInstruction("chile");
  const engines = new EngineSwitch(event => { sent.push(event); queueMicrotask(() => engines.handle({ type: "session.updated", client_event_id: event.event_id })); return true; }, [{ name: "find_patient" }], 500, { directo: old, clinico: old });
  engines.mapInstructions(text => withNumberingInstruction(text, "fdi"));
  assert.equal(await engines.reload(), true);
  assert.equal(engines.engine, "directo");
  assert.equal(sent[0].session.delegation.responses.instructions, "base" + numberingInstruction("fdi"));
});
