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
