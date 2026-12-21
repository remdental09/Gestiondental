import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookingBoxChoice, defaultBoxFor } from "../lib/professional-box.ts";

const boxes = [{id:1,name:"Box Norte",enabled:true},{id:2,name:"Box Sur",enabled:true},{id:3,name:"Box Cerrado",enabled:false}];
const pros = [
  {id:10,name:"Ana Prueba",active:true,isOwner:true,email:"ana@example.org",defaultBoxId:1},
  {id:11,name:"Bruno Prueba",active:true,isOwner:false,email:"bruno@example.org",defaultBoxId:null},
  {id:12,name:"Carla Prueba",active:true,isOwner:false,email:"carla@example.org",defaultBoxId:3},
  {id:13,name:"Dani Prueba",active:false,isOwner:false,email:"dani@example.org",defaultBoxId:2},
];
test("usa el box del profesional identificado y respeta el box explícito", () => {
  const byOwner = bookingBoxChoice(boxes,pros,{}, {isOwner:true});
  assert.equal(byOwner.box.id,1); assert.equal(byOwner.professional.id,10); assert.equal(byOwner.usedDefault,true);
  const explicit = bookingBoxChoice(boxes,pros,{professional:"Ana Prueba",box:"box sur"},{});
  assert.equal(explicit.box.id,2); assert.equal(explicit.usedDefault,false);
  const own = bookingBoxChoice(boxes,pros,{}, {email:" BRUNO@example.org "});
  assert.equal(own.response.needsBoxSelection,true);
  const shared = bookingBoxChoice(boxes,pros,{professional:"Bruno Prueba",box:"Box Sur"},{isOwner:true});
  assert.equal(shared.professional.id,11); assert.equal(shared.box.id,2);
});
test("pregunta con box deshabilitado, elección inválida o profesional ambiguo", () => {
  assert.equal(bookingBoxChoice(boxes,pros,{professional:"Carla Prueba"},{}).response.needsBoxSelection,true);
  assert.equal(bookingBoxChoice(boxes,pros,{box:"Box Cerrado"},{isOwner:true}).response.needsBoxSelection,true);
  assert.equal(bookingBoxChoice(boxes,pros,{box:"Box Sur",professional:"Dani Prueba"},{isOwner:true}).response.needsProfessionalSelection,true);
  assert.equal(bookingBoxChoice(boxes,pros,{professional:"Prueba"},{isOwner:true}).response.needsProfessionalSelection,true);
  assert.equal(bookingBoxChoice(boxes,pros,{},{}).response.needsProfessionalSelection,true);
  assert.equal(defaultBoxFor(pros[0],boxes),1);
  assert.equal(defaultBoxFor(pros[2],boxes),null);
  assert.equal(defaultBoxFor(pros[1],boxes),null);
});
test("ruta de voz y chat aplica la elección antes de escribir y conserva la selección", () => {
  const route = readFileSync(new URL("../app/api/live/action/route.ts",import.meta.url),"utf8");
  assert.ok(route.indexOf("bookingBoxChoice(boxes, professionals, args") < route.indexOf("const result = await clinicalRpc("));
  assert.match(route,/args.professional = choice.professional.name/);
  assert.match(route,/selectedBoxId = choice.box.id/);
});

// 21-dic-2026: «le dije que estaba predeterminado el 1, según Niza no». Ningún profesional tenía box guardado.
test("«el predeterminado es el 1» agenda en Box 1 y lo deja guardado; «el predeterminado» sin número pregunta claro", async () => {
  const { DEFAULT_BOX_WORDS, spokenBoxName } = await import("../lib/agenda-voice-pick.ts");
  const clinic = [{id:4,name:"Box 1",enabled:true},{id:5,name:"Box 2",enabled:true},{id:6,name:"Vitacura",enabled:true}];
  const owner = [{id:2,name:"Ana Prueba",active:true,isOwner:true,email:"",defaultBoxId:null}];
  for (const said of ["el predeterminado es el 1", "está predeterminado el uno", "el de siempre, box 1", "por defecto el 1"]) {
    const choice = bookingBoxChoice(clinic, owner, {box: said}, {isOwner:true});
    assert.equal(choice.ok, true, said); assert.equal(choice.box.id, 4, said); assert.equal(choice.rememberDefault, true, said);
  }
  const plain = bookingBoxChoice(clinic, owner, {box: "box 2"}, {isOwner:true});
  assert.equal(plain.box.id, 5); assert.equal(plain.rememberDefault, false);
  assert.equal(bookingBoxChoice(clinic, owner, {box: "box 2", rememberBox: true}, {isOwner:true}).rememberDefault, true);
  const vague = bookingBoxChoice(clinic, owner, {box: "el predeterminado"}, {isOwner:true});
  assert.equal(vague.response.needsBoxSelection, true);
  assert.match(vague.response.nextQuestion, /No tienes un box predeterminado guardado/);
  assert.match(vague.response.message, /rememberBox=true/);
  // Con uno guardado, «el predeterminado» usa ese.
  const saved = bookingBoxChoice(clinic, [{...owner[0], defaultBoxId: 6}], {box: "el predeterminado"}, {isOwner:true});
  assert.equal(saved.box.id, 6); assert.equal(saved.usedDefault, true); assert.equal(saved.rememberDefault, false);
  assert.equal(spokenBoxName("el predeterminado es el 1"), "1");
  assert.ok(DEFAULT_BOX_WORDS.test("de siempre"));
  const route = readFileSync(new URL("../app/api/live/action/route.ts",import.meta.url),"utf8");
  assert.match(route, /choice\.rememberDefault && \(spaceRoleOf\(user\) === "titular"/);
  assert.match(route, /delete args\.rememberBox/);
});

test("una pregunta de box no se registra como relectura fallida", async () => {
  const { postReadCode } = await import("../lib/live-diagnostic-trace.ts");
  assert.equal(postReadCode(JSON.stringify({created:false,needsBoxSelection:true,nextQuestion:"¿En qué box agendo?"})), "waiting");
  assert.equal(postReadCode(JSON.stringify({created:false,needsProfessionalSelection:true})), "waiting");
  assert.equal(postReadCode(JSON.stringify({created:true,verified:true})), "ok");
  assert.equal(postReadCode(JSON.stringify({created:true,verified:false,verificationFailed:true})), "failed");
  assert.equal(postReadCode("no json"), "failed");
});
