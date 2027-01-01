import test from "node:test";
import assert from "node:assert/strict";
import {claimClinicalVoice,observeClinicalVoice,takePeriodontalVoice,trackClinicalVoice,hidePeriodontalView} from "../lib/clinical-voice-owner.ts";
import {hasUnsavedTyping} from "../lib/live-cleanup.ts";
test("Dos motores solapados mantienen la espera hasta la última liberación",()=>{
 const a=claimClinicalVoice(),b=claimClinicalVoice();
 a();a();assert.ok(trackClinicalVoice()());assert.equal(takePeriodontalVoice(),undefined);
 b();assert.equal(trackClinicalVoice()(),false);
});
test("4d635668 · voz exclusiva, sin ejecutar órdenes en espera al volver",()=>{
 const log=[],before=trackClinicalVoice();
 const off=observeClinicalVoice(()=>log.push(trackClinicalVoice()()));
 assert.equal(before(),false);
 const release=takePeriodontalVoice(),during=trackClinicalVoice();
 assert.equal(takePeriodontalVoice(),undefined);
 release();assert.ok(before()&&during());assert.equal(trackClinicalVoice()(),false);
 const again=takePeriodontalVoice();release();assert.ok(trackClinicalVoice()());again();off();
 assert.deepEqual(log,[false,true,false,true,false]);
});
test("4d635668 · ocultar la vista sin confundirlo con finalizar, negar o dictar medidas",()=>{
 for(const text of ["Cierra la ventana emergente","Niza, cierra la ventana.","Oculta la pieza"])assert.ok(hidePeriodontalView(text));
 for(const text of ["no cierres la ventana","¿cierro la ventana?","cerrar y guardar","terminar","dos tres cuatro"])assert.ok(!hidePeriodontalView(text));
});
test("4d635668 · opacidad visual sola no justifica descarte, una medición sí",()=>{
 const slider={value:"72",getAttribute:k=>({type:"range","data-perio-opacity":""}[k]??null)};
 const modal=(fields,dirty=null)=>({getAttribute:k=>k==="data-live-dirty"?dirty:null,querySelectorAll:()=>fields});
 assert.equal(hasUnsavedTyping(modal([slider])),false);
 assert.ok(hasUnsavedTyping(modal([slider,{value:"2"}])));
 assert.ok(hasUnsavedTyping(modal([slider],"true")));
 assert.ok(hasUnsavedTyping(modal([{value:"72",getAttribute:k=>k==="type"?"range":null}])));
});
