import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as hangup from "../lib/live-hangup.ts";
import { ClinicalMonitor } from "../lib/niza-operation-client.ts";
import { validOperation } from "../lib/niza-operations.ts";

const read = path => readFileSync(new URL("../"+path, import.meta.url),"utf8");
const panel = read("components/gpt-live-panel.tsx");
function between(source,start,end) {
  const a=source.indexOf(start), b=source.indexOf(end,a);
  assert.ok(a>=0 && b>a,start);
  return source.slice(a,b);
}

// Ejecutar el listener real del panel con reloj de temporizadores controlado y sin micrófono.
function fixture() {
  const ref=current=>({current});
  const timers=new Set(), closed=[];
  const deps={
    ...hangup,
    window:{setTimeout:f=>{timers.add(f);return f;},clearTimeout:f=>timers.delete(f)},
    voiceStatusRef:ref("connected"), nizaSaidRef:ref(""), nizaSaidAtRef:ref(0),
    nizaVoiceAtRef:ref(0), nizaFarewellTimerRef:ref(null), pendingCallsRef:ref(1),
    saving:ref(false), liveDictationBridge:{isSaving:()=>false}, screenRef:ref({}),
    hangUpByVoiceRef:ref(()=>closed.push(true)), hangUpRef:ref(new hangup.HangUpListener()),
    hangUpSettleTimerRef:ref(null), callResumeConfirmationPendingRef:ref(false),
    hangUpRequestedRef:ref(false), finalizedRef:ref(false),
    orchestratorRef:ref({isCurrent:()=>true}),operationEpoch:1,
  };
  const code=between(panel,"const listenForHangUp =", "const workingNow =");
  const start=between(panel,'if (voiceStatusRef.current === "closing" || finalizedRef.current', "const item=initialItem;");
  const actions=Function(...Object.keys(deps),stripTypeScriptTypes(code+"\nfunction begin(){"+start+"}\n")+"return {listenForHangUp,begin}")(...Object.values(deps));
  return {...actions,closed,flush:()=>{for(const f of [...timers]){timers.delete(f);f();}},pending:deps.pendingCallsRef};
}
test("una despedida de Niza no interrumpe una receta ni se arrastra al finalizarla",()=>{
  const f=fixture();
  const bye={type:"session.output_transcript.delta",delta:"Chao."};
  f.listenForHangUp(bye);f.flush();
  assert.equal(f.closed.length,0);
  f.listenForHangUp(bye);f.begin();f.pending.current=0;f.flush();
  assert.equal(f.closed.length,0);
  f.listenForHangUp(bye);f.flush();
  assert.equal(f.closed.length,1);
});
test("se descarta el fragmento anterior y se respeta la orden de cierre completa",()=>{
  const f=fixture();
  f.listenForHangUp({type:"session.input_transcript.delta",delta:"terminar"});
  f.begin();f.pending.current=0;f.flush();
  assert.equal(f.closed.length,0);
  f.listenForHangUp({type:"session.input_transcript.done",transcript:"Terminar la conversación"});
  assert.equal(f.closed.length,1);
});
test("la primera causa de interrupción queda registrada una vez sin datos clínicos",()=>{
  for(const reason of ["manual_end","voice_end","credit_end","idle_end","remote_end","work_end","unmounted","replaced"]){
    const events=[], m=new ClinicalMonitor(e=>events.push(e));
    const op=m.begin("fill_clinical_document","hands",performance.now(),()=>[],undefined,{kind:"receta"});
    m.stop(reason);m.stop("closed");op.finish({message:"PRIVADO"});
    assert.equal(events.length,1);assert.ok(validOperation(events[0]));
    assert.equal(events[0].result,"interrupted");assert.equal(events[0].signal,reason);
    assert.ok(!JSON.stringify(events).includes("PRIVADO"));
  }
});
test("solo el plan dental necesita la lectura intermedia y siempre se verifica al final",async()=>{
  const source=read("components/clinical-dictation.tsx");
  const middle=between(source,"if (acceptedTeeth.length) {\n          const readBack", "// Cada cambio del odontograma");
  const verify=between(source,"const finalRead = await reload();","const noteConfirmed");
  const run=Function("acceptedTeeth","reload","onApplied","patientId","before",
    "return (async()=>{let after=before; if(true){"+middle+verify+"return {after,finalRead}})()");
  for(const n of [0,1]){
    let calls=0;
    const result=await run(Array(n),async()=>({toothStatuses:{1:++calls}}),()=>{},1,0);
    assert.equal(calls,n+1);assert.equal(result.after,n);assert.equal(result.finalRead.toothStatuses[1],n+1);
  }
  assert.match(source,/const finalRead = await reload\(\);[\s\S]*?verifyDictationSave\(/);
});
