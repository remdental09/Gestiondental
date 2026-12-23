import test from "node:test";
import assert from "node:assert/strict";
import {recordArguments,parseLiveNavigation,uniqueRecordId,recordProblem} from "../lib/live-navigation.ts";
import {cause,signals,classify} from "../lib/niza-operations.ts";
const open=args=>parseLiveNavigation("open_patient_record",args,"2026-12-23");
test("abre la ficha con opciones vacías y conserva el destino expreso",()=>{
  const args={patientId:42,tab:"Ficha clínica",imageId:null,tooth:""};
  assert.equal(open(args),null);
  assert.deepEqual(open(recordArguments(args)),{kind:"patient",patientId:42,tab:"evoluciones"});
  assert.equal(open(recordArguments({...args,tab:"odontograma"},66)).patientId,42);
  assert.equal(open(recordArguments({...args,tab:"odontograma"},66)).tab,"odontograma");
});
test("recuperación limitada a una coincidencia sin dudas ni otra identidad",()=>{
  const v={foundInApp:true,needsClarification:false,matchCount:1,matches:[{id:42}]};
  assert.equal(open(recordArguments({},uniqueRecordId(v))).patientId,42);
  for(const change of [{foundInApp:false},{needsClarification:true},{matchCount:2},{matches:[]},{matches:[{id:0}]},{error:true}])
    assert.equal(open(recordArguments({},uniqueRecordId({...v,...change}))),null);
  for(const bad of [{patientId:true},{patientId:0},{patientId:[42]},{name:"otra persona"},{imageId:1},{tooth:"1.2"}])
    assert.equal(open(recordArguments(bad,42)),null);
});
test("el motivo específico prevalece sobre el contexto sin copiar argumentos",()=>{
  for(const [args,key] of [[{},"record_missing"],[{patientId:-1},"record_id"],[{patientId:1,tab:"privado"},"record_tab"],
    [{patientId:1,imageId:2},"record_image"],[{patientId:1,tooth:"x"},"record_tooth"],[{patientId:1,evolutionIds:[-1]},"record_notes"]]){
    assert.equal(open(args),null);
    assert.equal(recordProblem(args),key);
    const points=["context",key].map(stage=>({stage,code:"blocked",ms:0}));
    assert.equal(cause(classify("open_patient_record",{},points),points),key);
    assert.ok(signals[key]&&!signals[key].includes("privado"));
  }
});
