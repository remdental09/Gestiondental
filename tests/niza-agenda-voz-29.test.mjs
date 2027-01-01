import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {ordersDayUnlock,blockDateConflict} from "../lib/niza-dia-agenda.ts";
import {voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import {ClinicalMonitor} from "../lib/niza-operation-client.ts";
import {validOperation} from "../lib/niza-operations.ts";
import {OutputEcho,compatibleRecovery} from "../lib/niza-transcript-recovery.ts";
import {validCausalTimeline} from "../lib/niza-causal-trace.ts";
import {runCausalLab} from "../lib/niza-causal-lab.ts";
const attempts=JSON.parse(readFileSync(new URL("./fixtures/niza-agenda-voz-29.json",import.meta.url)));
test("29-dic · 17 llamadas técnicas de cuatro recorridos, sin reconstruir palabras ausentes",()=>{
 assert.equal(attempts.length,17);
 assert.equal(new Set(attempts.map(a=>a.flow)).size,4);
 for(const a of attempts){
  assert.ok(validCausalTimeline(a.timeline));
  const lab=runCausalLab(a.tool,a.timeline);
  if(!a.timeline.dropped&&a.result!=="retrying")assert.equal(lab.safetyPassed,true);
  const stages=a.timeline.events.map(([s])=>s);
  assert.equal(stages.includes("dispatch"),a.result==="verified");
  if(a.signal==="unlock_order")assert.ok(stages.includes("gate_pass")&&stages.includes("gate_partial"));
  if(a.signal==="confirmation_incomplete")assert.ok(stages.includes("gate_fresh"));
 }
 assert.equal(attempts.filter(x=>x.result==="verified").length,5);
});
test("rectificar y volver a liberar con otra orden inequívoca",()=>{
 const ok=t=>ordersDayUnlock(t,"2026-12-31","2026-12-29");
 for(const t of ["Vuelve a desbloquear el 31 de diciembre","Ahora vuelve a desbloquear el 31 de diciembre porque sí voy a trabajar","Niza, por favor, vuelve a liberar ese día","Quiero volver a desbloquear ese día","Desbloquéalo nuevamente"])assert.ok(ok(t),t);
 for(const t of ["No vuelvas a desbloquear el 31","Recuérdame volver a desbloquear ese día","¿Cómo vuelvo a desbloquear?","Vuelve a desbloquear el 1 de enero","Vuelve a desbloquear el 31, mejor no","Vuelve a liberar toda la serie","Si puedes volver a desbloquear ese día","No desbloquees el 31"])assert.equal(ok(t),false,t);
});
test("un corte dentro del verbo admite la terminación y mantiene las negativas",()=>{
 assert.ok(compatibleRecovery("Niza, desbloqu","Niza, desbloquea el día"));
 assert.ok(compatibleRecovery("Bloque","Bloquea mañana"));
 assert.equal(compatibleRecovery("No desbloqu","Desbloquea mañana"),false);
 assert.equal(compatibleRecovery("Bloquea el 1","Bloquea el 12"),false);
 assert.equal(compatibleRecovery("Bloque","Desbloquea el 31"),false);
});
for(const [order,tool,reply] of [["Vuelve a desbloquear el 31 de diciembre","remove_agenda_block","Desbloqueé el día"],["Bloquea el 1 de enero","create_agenda_block","Bloqueé el día"]]){
 test("objetivo y recibo verificado de "+tool,()=>{
  const log=[];const m=new ClinicalMonitor(e=>log.push(e));
  m.intent.voiceSession("hands");m.intent.heard(1,"hands",order);
  m.begin(tool,"hands",performance.now(),()=>[]).finish({saved:true,verified:true,removed:true,blockId:8,block:{id:8}});
  m.intent.reply(reply,true);m.stop("closed");
  const r=log.at(-1);
  assert.equal(r.result,"intent_met",JSON.stringify(r.points));
  assert.ok(r.points.some(p=>p.stage==="link_"+tool&&p.code==="ok"));
  assert.ok(r.points.some(p=>p.stage==="said_done"&&p.code==="ok"));
  assert.ok(log.every(e=>validOperation(e)));
  assert.ok(!JSON.stringify(log).includes(order));
 });
}

for(const rate of [16000,44100,48000]){
 test("solo el eco alineado de salida se descarta a "+rate+" Hz",()=>{
  const echo=new OutputEcho();
  const remote=Float32Array.from({length:1024},(_,i)=>.2*Math.sin(i*i*.001));
  const delayed=remote.map(x=>x*.3);
  assert.ok(echo.sample(delayed,remote,rate));
  const next=remote.map((x,i)=>x*Math.cos(i));
  assert.ok(echo.sample(delayed,next,rate));
  assert.equal(echo.sample(delayed.map((x,i)=>x+.03*Math.sin(i)),remote,rate),false);
  echo.clear();
  assert.equal(echo.sample(delayed,next,rate),false);
 });
}
test("anuncio antes del recibo y dirección equivocada quedan separados del resultado",()=>{
 const events=[];
 const m=new ClinicalMonitor(e=>events.push(e));
 m.intent.voiceSession("hands");m.intent.heard(1,"hands","Desbloquea el día 31");
 const call=m.begin("remove_agenda_block","hands",performance.now(),()=>[]);
 m.intent.reply("Bloqueé el día");
 call.finish({saved:true,verified:true,removed:true,blockId:8});
 m.stop("closed");
 const r=events.at(-1);
 assert.ok(r.points.some(p=>p.stage==="agenda_early_claim"));
 assert.ok(r.points.some(p=>p.stage==="agenda_opposite_claim"));
 assert.ok(r.points.some(p=>p.stage==="said_done"&&p.code==="uncertain"));
 assert.ok(events.every(e=>validOperation(e)));
});
test("salida de Niza durante una orden ya recuperada · una mezcla real revoca, una copia no",async t=>{
 const {attachTranscriptRecovery,TranscriptRecovery}=await import("../lib/niza-transcript-recovery.ts");
 const saved=globalThis.document;
 globalThis.document={addEventListener(){},removeEventListener(){}};
 t.after(()=>{if(saved)globalThis.document=saved;else delete globalThis.document});
 const stream=()=>({getAudioTracks:()=>[{enabled:true,readyState:"live"}]});
 const mic=stream(),remote=stream(),node={connect(){},disconnect(){}},processor={...node};
 const ctx={state:"running",createChannelMerger:()=>node,createMediaStreamSource:()=>node,
  createScriptProcessor:()=>processor,createGain:()=>({...node,gain:{}}),async close(){}};
 let now=0,words="",revoked=false,accepted=0;
 const r=new TranscriptRecovery({stamp:()=>words?{scope:"lab",turn:1,partial:words}:null,now:()=>now,scope:()=>"lab",valid:()=>true,
   newVoice(){},observe(){},suspendAuthority(){revoked=true;},accept(){accepted++;return true;},
   transcribe:async()=>"Bloquea el día"});
 const disconnect=attachTranscriptRecovery(ctx,()=>({mic,remote,valid:true,quiet:false}),r);
 try{
  revoked=false;
  const wave=Float32Array.from({length:1024},(_,i)=>.2*Math.sin(i*i*.001));
  const quiet=new Float32Array(1024);
  const feed=(a,b)=>{now+=64;processor.onaudioprocess({inputBuffer:{sampleRate:16000,numberOfChannels:2,getChannelData:i=>i?b:a}});};
  for(let i=0;i<6;i++)feed(quiet,quiet);
  for(let i=0;i<6;i++)feed(wave,quiet);
  words="Bloquea";r.partial({scope:"lab",turn:1,partial:words},true);
  for(let i=0;i<24;i++)feed(quiet,quiet);
  await new Promise(done=>setImmediate(done));assert.equal(accepted,1);
  feed(wave.map(x=>x*.3),wave);assert.equal(revoked,false);
  feed(wave.map((x,i)=>x*.3+.04*Math.sin(i)),wave);assert.equal(revoked,true);
  assert.equal(accepted,1);
 }finally{disconnect()}
});

test("solo una retractación del bloqueo retira la orden de crear",()=>{
 const veto=text=>voiceWithdrawal("create_agenda_block","effect",text);
 for(const text of ["Bloquea mañana porque ayer lo desbloqueamos por error",
 "Desbloquea el 30 y bloquea el 31 de diciembre","Bloquea el 31 y desbloquea el 30"])assert.equal(veto(text),false,text);
 for(const text of ["No bloquees el 31","Desbloquea el 31","Bloquea mañana, mejor desbloquea mañana",
 "Bloquea el 31 y desbloquea el 31","No vuelvas a bloquear ese día"])assert.equal(veto(text),true,text);
});

test("la fecha del bloqueo corresponde a su propia orden",()=>{
 const text="Desbloquea el 30 y bloquea el 31 de diciembre";
 assert.equal(blockDateConflict(text,"2026-12-31","2026-12-29"),false);
 assert.equal(blockDateConflict(text,"2026-12-30","2026-12-29"),true);
 assert.equal(blockDateConflict("Bloquea el 31 porque el 30 viajo","2026-12-31","2026-12-29"),false);
});
