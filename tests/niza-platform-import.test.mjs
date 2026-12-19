import test from "node:test";
import assert from "node:assert/strict";
import { prepareNizaPlatformImport } from "../lib/niza-platform-import.ts";
import { runNizaFileTool } from "../lib/niza-file-tools.ts";
import { takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";

const patients=()=>new File(["DNI;Nombre;Apellido;Fecha de Nacimiento\n12345678-5;Ana;Pérez;1980-01-01"],"pacientes.csv");
test("reconoce CSV, convierte numeración solo cuando la elige el profesional",async()=>{
  const parsed=await prepareNizaPlatformImport(patients(),null);
  assert.equal(parsed.result.totals.pacientes,1);
  assert.equal(parsed.result.bundles[0].patient.document,"123456785");
  const zones=new File(["Número Plan de tratamiento;Tratamiento;Precio Original;Zona\n1;Corona;100000;30"],"planes.csv");
  assert.equal((await prepareNizaPlatformImport(zones,null)).needsNumbering,true);
  assert.equal((await prepareNizaPlatformImport(zones,"chile")).needsNumbering,false);
  await assert.rejects(prepareNizaPlatformImport(new File(["nada"],"sin.csv"),null));
});
test("importa CSV solo después de comprobar identidad, confirmar y releer",async()=>{
  const calls=[],file=patients(),ctx={file,conversation:{},approved:false,current:()=>true,request:async(_path,options)=>{
    const body=JSON.parse(options.body);calls.push(body.action);
    return Response.json(body.action==="fichas"?{result:{patientsCreated:1,failed:0,discarded:0}}:{unresolved:0});
  }};
  const q=await runNizaFileTool("import_clinical_records",{},ctx);
  assert.equal(q.needsVoiceConfirmation,true);assert.deepEqual(calls,["previsualizar_niza"]);
  const args={confirmationId:q.confirmationId};assert.equal(takeVoiceConfirmation("import_clinical_records",args),true);
  const result=await runNizaFileTool("import_clinical_records",args,{...ctx,approved:true});
  assert.equal(result.imported,true);assert.equal(result.verified,true);
  assert.deepEqual(calls,["previsualizar_niza","previsualizar_niza","fichas","verificar_niza"]);
});
test("identidades ambiguas impiden escribir y una lectura posterior fallida avisa importación parcial",async()=>{
  const calls=[],ctx={file:patients(),conversation:{},approved:false,current:()=>true,request:async(_path,options)=>{
    const {action}=JSON.parse(options.body);calls.push(action);
    return Response.json(action==="fichas"?{result:{failed:0,discarded:0}}:{unresolved:1});
  }};
  assert.equal((await runNizaFileTool("import_clinical_records",{},ctx)).ok,false);
  assert.deepEqual(calls,["previsualizar_niza"]);
  ctx.request=async(_path,options)=>{
    const {action}=JSON.parse(options.body);calls.push(action);
    return Response.json(action==="fichas"?{result:{failed:0,discarded:0}}:{unresolved:action==="verificar_niza"?1:0});
  };
  const q=await runNizaFileTool("import_clinical_records",{},ctx),args={confirmationId:q.confirmationId};
  assert.equal(takeVoiceConfirmation("import_clinical_records",args),true);
  const result=await runNizaFileTool("import_clinical_records",args,{...ctx,approved:true});
  assert.equal(result.uncertain,true);assert.equal(result.changed,true);
});
