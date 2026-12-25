import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LiveInputTurns,onDelta,onDone,onSpeechStarted} from '../lib/live-transcript-turn.ts';
import {runBudgetSave} from '../lib/niza-budget-save.ts';

function session(){
 const input=new LiveInputTurns();
 let state={turn:0,text:'',fresh:false,final:false};
 return (raw,now=0)=>{
  const ev=input.read(raw,now);
  if(!ev)return state;
  const m=ev.message;
  if(ev.begin||m.type==='input_audio_buffer.speech_started')state=onSpeechStarted(state);
  if(m.type==='session.input_transcript.delta')state=onDelta(state,m.delta);
  if(m.type==='session.input_transcript.done')state=onDone(state,m.transcript);
  return state;
 };
}
const delta=(delta,item_id,event_id)=>({type:'session.input_transcript.delta',delta,item_id,event_id});
const final=(transcript,item_id)=>({type:'session.input_transcript.done',transcript,item_id});
const reply={type:'session.output_transcript.delta',delta:'Listo'};
test('cuatro órdenes sin inicio ni final y sin identificadores',()=>{
 const feed=session();
 for(const [i,text] of ['Prepara el presupuesto','Guárdalo','Prepara otro','Guárdalo'].entries()){
  assert.deepEqual(feed(delta(text)),{turn:i+1,text,fresh:false,final:false});
  assert.equal(feed(reply).turn,i+1);
  assert.equal(feed(delta(' ')).turn,i+1);
 }
});
test('segmentos, reenvíos y finales tardíos no reemplazan la orden nueva',()=>{
 const feed=session();
 feed(delta('No','a','1'));
 feed(reply);
 feed(delta('No','a','1'));
 assert.equal(feed(delta(' guardes','a','2')).text,'No guardes');
 assert.equal(feed(final('','a')).final,false);
 const next=feed({type:'response.event',event:{type:'conversation.item.input_audio_transcription.delta',item_id:'b',delta:'Otro'}});
 assert.equal(next.turn,2);
 assert.equal(feed(final('Guarda','a')),next);
 assert.equal(feed(delta(' sí','a')),next);
 const end=feed({type:'conversation.item.input_audio_transcription.completed',item_id:'b',transcript:'Otro'});
 assert.equal(end.final,true);
 assert.equal(feed(final('Guarda','b')),end);
});
test('una pausa sola no cambia turno, una herramienta seguida de voz separada sí',()=>{
 const feed=session();
 feed(delta('Uno'));
 assert.equal(feed(delta(' dos'),5000).turn,1);
 feed({type:'response.event',event:{type:'response.output_item.done',item:{type:'function_call'}}},5100);
 assert.equal(feed(delta('Tres'),7000).turn,2);
 feed({type:'input_audio_buffer.speech_stopped'});
 assert.equal(feed(delta('Cuatro'),7050).turn,3);
});
test('inicio sin palabras, final vacío y puntuación no autorizan',()=>{
 const feed=session();
 feed(delta('Sí','a'));
 feed({type:'input_audio_buffer.speech_started',item_id:'b'});
 assert.equal(feed(final('Guarda','a')).final,false);
 assert.equal(feed(delta('.','b')).turn,1);
 assert.equal(feed(final('','b')).final,false);
 assert.equal(feed(delta('Espera','c')).turn,2);
});
test('una negativa parcial durante la lectura impide la escritura',async()=>{
 let denied=false;
 const result=await runBudgetSave({current:()=>true,text:()=>'',denied:()=>denied,trustModelCall:true,supplied:{},activePatient:1,
  handler:name=>{assert.equal(name,'get_budget_draft');denied=true;return {ok:true,patientId:1,draftId:'a',revision:'v1'}}});
 assert.equal(result.reason,'save_intent_required');
});
