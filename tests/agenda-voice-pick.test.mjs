import test from "node:test";
import assert from "node:assert/strict";
import { pickByName, voiceBoxChoice } from "../lib/agenda-voice-pick.ts";
import { readFileSync } from "node:fs";
import { verifyWrite } from "../lib/live-write-verify.ts";

const boxes = [{ id: 1, name: "Box 1" }, { id: 2, name: "Box 2" }, { id: 3, name: "Pabellón" }];
const pros = [{ id: 10, name: "Ana Pérez Soto" }, { id: 11, name: "Bruno Pérez" }, { id: 12, name: "Carla Díaz" }];

test("box dicho de varias formas", () => {
  assert.equal(pickByName(boxes, "box dos").item?.id, 2);
  assert.equal(pickByName(boxes, "el 2").item?.id, 2);
  assert.equal(pickByName(boxes, "pabellon").item?.id, 3);
  const none = pickByName(boxes, "box 9");
  assert.equal(none.item, null);
  assert.deepEqual(none.options, ["Box 1", "Box 2", "Pabellón"]);
});

test("profesional por apellido o nombre; si calzan dos, no elige", () => {
  assert.equal(pickByName(pros, "la doctora Díaz").item?.id, 12);
  assert.equal(pickByName(pros, "Ana Pérez").item?.id, 10);
  const two = pickByName(pros, "doctor Pérez");
  assert.equal(two.item, null);
  assert.equal(two.ambiguous, true);
});

test("Niza pregunta el box real antes de agendar: uno, varios, ninguno, deshabilitado y nombres ambiguos", () => {
  const config = [{id: 1, name: "Box Norte", enabled: true}, {id: 2, name: "Box Sur", enabled: true}, {id: 3, name: "Box 3", enabled: false}];
  const missing = voiceBoxChoice(config, undefined);
  assert.equal(missing.ok, false);
  assert.equal(missing.response.created, false);
  assert.equal(missing.response.needsBoxSelection, true);
  assert.deepEqual(missing.response.options, ["Box Norte", "Box Sur"]);
  assert.equal(voiceBoxChoice(config.slice(0,1), "").response.nextQuestion, "¿Agendo en Box Norte?");
  assert.equal(voiceBoxChoice(config, "Box 3").ok, false);
  assert.equal(voiceBoxChoice(config, "box").ok, false);
  assert.equal(voiceBoxChoice(config, "sur").box.id, 2);
  assert.equal(voiceBoxChoice(config.slice(2), "Box 3").response.created, false);
});
test("el servidor valida el box de la clínica antes de la escritura; el sobrecupo no lo omite", () => {
  const route = readFileSync(new URL("../app/api/live/action/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("voiceBoxChoice(await listBoxes(user.userId), args.box)") < route.indexOf("const result = await clinicalRpc("));
  assert.match(route, /if \(!choice.ok\) return Response.json\(choice.response/);
  assert.match(route, /args.box = choice.box.name/);
  assert.match(route, /selectedBoxId = choice.box.id/);
});
test("la relectura verifica el box seleccionado y no certifica uno distinto", async () => {
  const args = {patientId:17,day:"2099-04-02",time:"11:00",minutes:30,box:"Box Sur"};
  const output = JSON.stringify({created:true,selectedBoxId:2,appointment:{id:41,patient_id:17,day:args.day,time:args.time,minutes:30}});
  const read = boxId => async () => ({appointments:[{appointmentId:41,patientId:17,day:args.day,time:args.time,minutes:30,status:"agendada",boxId}]});
  assert.equal(JSON.parse(await verifyWrite("create_appointment",args,output,read(2))).verified,true);
  assert.equal(JSON.parse(await verifyWrite("create_appointment",args,output,read(1))).verificationFailed,true);
  assert.equal(JSON.parse(await verifyWrite("create_appointment",args,output,read(null))).verificationFailed,true);
});

test("agendar rápido: boxesOnly no sincroniza Google ni llama MCP; datos incompletos no generan confirmación", async () => {
  const route = readFileSync(new URL("../app/api/live/action/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf('args.boxesOnly === true') < route.indexOf('const result = await clinicalRpc('));
  assert.match(route, /bookingSetup:true, boxes/);
  const { appointmentMissingFields } = await import("../lib/live-voice-confirm.ts");
  assert.deepEqual(appointmentMissingFields({patientId:17,day:"2099-04-02",time:"11:00"}), ["duración","motivo"]);
  assert.deepEqual(appointmentMissingFields({patientId:17,day:"2099-04-02",time:"11:00",minutes:30,reason:"Control"}), []);
  const { nextReasoning } = await import("../lib/live-adaptive-reasoning.ts");
  assert.equal(nextReasoning("get_appointment_availability", '{"bookingSetup":true,"boxes":[]}', "medium", false), "medium");
  const { screenActivity } = await import("../lib/live-screen-activity.ts");
  assert.equal(screenActivity("get_appointment_availability",{boxesOnly:true}).target,undefined);
});

test("la relectura exacta del servidor evita recorrer otra vez la agenda", async()=> {
 const {verifyWrite}=await import("../lib/live-write-verify.ts");
 const args={patientId:17,day:"2099-01-02",time:"11:00",minutes:30,reason:"Control"};
 const output=JSON.stringify({created:true,verified:true,verifiedBy:"booking_readback",selectedBoxId:2,appointment:{id:41,patient_id:17,day:args.day,time:args.time,minutes:30,reason:"Control",box_id:2}});
 let reads=0;const read=async()=>{reads++;return {appointments:[]}};
 assert.equal(JSON.parse(await verifyWrite("create_appointment",args,output,read)).verified,true);assert.equal(reads,0);
 const wrong=JSON.parse(output);wrong.appointment.box_id=1;
 assert.equal(JSON.parse(await verifyWrite("create_appointment",args,JSON.stringify(wrong),read)).verificationFailed,true);assert.equal(reads,1);
});
