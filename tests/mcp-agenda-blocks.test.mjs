import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import * as rules from '../lib/agenda-box.ts';
import { describeLiveWrite, askVoiceConfirmation, takeVoiceConfirmation } from '../lib/live-voice-confirm.ts';
import {ListedDayUnlock,checkedUnlock} from "../lib/niza-dia-agenda.ts";
import {TurnEffects} from "../lib/niza-execution.ts";
import { toolKind } from '../lib/live-adaptive-reasoning.ts';

const source = readFileSync(new URL('../app/mcp-agenda-blocks.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const setup = (syncAgendaBlock=async () => "sincronizado") => {
  const blocks = [], rows = [{ key:'app:1', day:'2099-11-20', start:'13:30', minutes:30, boxId:7, status:'agendada', patientName:'Paciente ficticio' }];
  let googleChecked = false, seq=0;
  const stored = (owner,id) => blocks.find(b=>b.owner===owner&&b.block.id===id&&!b.removed)?.block ?? null;
  const imports = {
    '@/app/agenda-block-google': { syncAgendaBlock },
    '@/app/agenda-box-db': {
      listBlocks:async owner=>blocks.filter(b=>b.owner===owner&&!b.removed).map(b=>b.block),
      getActiveBlock:async(owner,id)=>stored(owner,id),
      editBlock:async(owner,b,v)=>{assert.equal(stored(owner,b.id),b);Object.assign(b,{start:v.start,end:v.end,reason:v.reason,note:v.note});return {ok:true,block:b};},
      addBlock:async(owner,input,deduplicate)=>{ const b={id:0,boxId:input.boxId,...(input.professionalId!=null?{professionalId:input.professionalId}:{}),day:input.day,start:input.start,end:input.end,repeat:input.repeat,until:input.until??null,reason:input.reason,note:input.note};const match=blocks.find(x=>x.owner===owner&&!x.removed&&JSON.stringify({...x.block,id:0})===JSON.stringify(b));if(deduplicate&&match)return {ok:true,block:match.block};b.id=++seq;blocks.push({owner,block:b});return {ok:true,block:b};},
      skipBlockOccurrence:async(owner,block,day)=>{const row=blocks.find(x=>x.owner===owner&&x.block.id===block.id&&!x.removed);if(!row||!rules.blockOccursOn(row.block,day))return false;row.block={...row.block,excludedDays:[...(row.block.excludedDays??[]),day].sort()};return true;},
      removeBlock:async(owner,id)=>{const row=blocks.find(x=>x.owner===owner&&x.block.id===id&&!x.removed);if(!row)return false;row.removed=true;return true;},
    },
    '@/app/box-db':{listBoxes:async()=>[{id:7,name:'Box 7',enabled:true},{id:8,name:'Box 8',enabled:true}]},
    '@/app/professionals-db':{getProfessional:async(owner,id)=>owner==='A'&&[11,12].includes(id)?{id,name:id===11?'Dra. A':'Dr. B',active:true}:null,database:async()=>({prepare:()=>({bind:owner=>({all:async()=>({results:owner==='A'?[{id:11,name:'Dra. A',active:1},{id:12,name:'Dr. B',active:1}]:[]})})})})},
    '@/app/mcp-agenda':{todayInChile:()=> '2099-11-19',loadAgendaRange:async(owner,from,to)=>({rows:rows.filter(r=>r.day>=from&&r.day<=to),googleChecked})},
    '@/lib/agenda-box':rules,
  };
  const api={};
  runInNewContext(compiled,{exports:api,require:name=>{assert.ok(name in imports,name);return imports[name];},crypto:webcrypto,TextEncoder,Date,Number,Math});
  return {api,rows,blocks,setGoogle:v=>{googleChecked=v;}};
};
const input={day:'2099-11-20',start:'13:00',end:'14:00',scope:'box',boxId:7,reason:'Almuerzo'};
test('preview no escribe, identifica impacto y advierte cobertura Google',async()=>{
 const {api,rows,blocks}=setup();
 rows.push({...rows[0],key:'cal:2',boxId:null},{...rows[0],key:'app:3',boxId:8},{...rows[0],key:'app:4',status:'cancelada'});
 const p=await api.previewAgendaBlock('A',input);
 assert.equal(p.ready,true);assert.equal(p.affectedCount,2);assert.equal(p.affected.find(x=>x.ref==='cal:2').possible,true);
 assert.equal(p.googleCheck,'imported_only');assert.equal(blocks.length,0);
 assert.equal((await api.previewAgendaBlock('A',{...input,reason:''})).ready,true);
 assert.ok((await api.previewAgendaBlock('A',{...input,scope:'all'})).error);
});
test('bloqueo confirmado, revisión nueva si cambian citas, reintento idempotente y aislamiento',async()=>{
 const {api,rows,blocks}=setup();
 const p=await api.previewAgendaBlock('A',input);
 const args={...p.normalized,previewToken:p.previewToken,confirmed:true};
 assert.equal((await api.createAgendaBlock('A',{...args,confirmed:false})).needsConfirmation,true);
 assert.equal((await api.createAgendaBlock('B',args)).needsReview,true);
 rows.push({...rows[0],key:'app:2'});
 assert.equal((await api.createAgendaBlock('A',args)).needsReview,true);
 assert.equal(blocks.length,0);
 const fresh=await api.previewAgendaBlock('A',input);
 const approved={...fresh.normalized,previewToken:fresh.previewToken,confirmed:true};
 const created=await api.createAgendaBlock('A',approved);
 assert.equal(created.verified,true);assert.equal(created.affectedCount,2);
 assert.equal((await api.createAgendaBlock('A',approved)).block.id,created.block.id);
 assert.equal(blocks.length,1);assert.equal(rows.length,2);
 assert.equal((await api.listAgendaBlocks('B',{from:input.day,to:input.day})).total,0);
});
test('día completo y repetición: no retirar una ocurrencia ni una revisión ajena',async()=>{
 const {api}=setup();
 const p=await api.previewAgendaBlock('A',{day:input.day,start:'00:00',end:'24:00',scope:'all',reason:'Vacaciones',repeat:'daily',until:'2099-11-27'});
 assert.equal(p.ready,true);
 const created=await api.createAgendaBlock('A',{...p.normalized,previewToken:p.previewToken,confirmed:true});
 assert.equal(created.verified,true);
 const list=await api.listAgendaBlocks('A',{from:'2099-11-26',to:'2099-11-26'});
 assert.equal(list.total,1);
 const b=list.blocks[0], args={blockId:b.id,revision:b.revision,removeScope:'series',day:b.day,start:b.start,end:b.end,reason:b.reason,repeat:b.repeat,until:b.until,boxName:b.boxName,confirmed:true};
 assert.equal((await api.removeAgendaBlock('B',args)).removed,false);
 assert.equal((await api.removeAgendaBlock('A',{...args,removeScope:'single'})).removed,false);
 assert.equal((await api.removeAgendaBlock('A',{...args,revision:'otra'})).removed,false);
 assert.equal((await api.removeAgendaBlock('A',{...args,confirmed:false})).needsConfirmation,true);
 assert.equal((await api.removeAgendaBlock('A',args)).verified,true);
 assert.equal((await api.listAgendaBlocks('A',{from:input.day,to:'2099-11-27'})).total,0);
});
test('confirmación hablada ligada al alcance y motivo; lecturas separadas de escrituras',()=>{
 const args={...input,boxName:'Box 7',previewToken:'test'};
 const q=askVoiceConfirmation('create_agenda_block',args,describeLiveWrite('create_agenda_block',args));
 assert.match(q.question,/Box 7.*Almuerzo/);
 assert.equal(takeVoiceConfirmation('create_agenda_block',{...args,reason:'Otro',confirmationId:q.confirmationId}),false);
 assert.equal(toolKind('preview_agenda_block'),'read');assert.equal(toolKind('list_agenda_blocks'),'read');assert.equal(toolKind('create_agenda_block'),'write');assert.equal(toolKind('remove_agenda_block'),'write');
});

test('liberar una fecha concreta requiere confirmación, mantiene la serie y no reutiliza revisiones',async()=>{
 const {api}=setup();
 const p=await api.previewAgendaBlock('A',{...input,repeat:'weekly',until:'2099-12-31'});
 assert.equal((await api.createAgendaBlock('A',{...p.normalized,previewToken:p.previewToken,confirmed:true})).verified,true);
 const b=(await api.listAgendaBlocks('A',{from:input.day,to:'2099-12-31'})).blocks[0];
 const args={blockId:b.id,revision:b.revision,removeScope:'occurrence',occurrenceDay:'2099-11-27',day:b.day,start:b.start,end:b.end,reason:b.reason,repeat:b.repeat,until:b.until,boxName:b.boxName,confirmed:true};
 assert.equal((await api.removeAgendaBlock('B',args)).removed,false);
 assert.equal((await api.removeAgendaBlock('A',{...args,occurrenceDay:'2099-11-26'})).removed,false);
 assert.equal((await api.removeAgendaBlock('A',{...args,confirmed:false})).needsConfirmation,true);
 assert.match(describeLiveWrite('remove_agenda_block',args),/otros días de la serie siguen bloqueados/);
 const result=await api.removeAgendaBlock('A',args);
 assert.equal(result.verified,true);assert.equal(result.seriesPreserved,true);
 assert.equal((await api.listAgendaBlocks('A',{from:'2099-11-27',to:'2099-11-27'})).total,0);
 assert.equal((await api.listAgendaBlocks('A',{from:'2099-12-04',to:'2099-12-04'})).total,1);
 assert.equal((await api.removeAgendaBlock('A',{...args,occurrenceDay:'2099-12-04'})).removed,false);
});

test('vacaciones de un profesional: impacto por identidad, rango inclusivo y otros profesionales libres',async()=>{
 const {api,rows}=setup();
 rows[0].professionalId=11;
 rows.push({...rows[0],key:'app:2',professionalId:12},{...rows[0],key:'cal:3',professionalId:null},{...rows[0],key:'app:4',day:'2099-12-03',professionalId:11},{...rows[0],key:'app:5',day:'2099-12-04',professionalId:11});
 const args={day:'2099-11-20',start:'00:00',end:'24:00',scope:'professional',professionalId:11,reason:'Vacaciones',repeat:'daily',until:'2099-12-03'};
 assert.ok((await api.previewAgendaBlock('B',args)).error);
 assert.ok((await api.previewAgendaBlock('A',{...args,boxId:7})).error);
 const p=await api.previewAgendaBlock('A',args);
 assert.equal(p.ready,true);assert.equal(p.affectedCount,3);assert.equal(p.affected.find(x=>x.ref==='cal:3').possible,true);
 assert.match(p.normalized.boxName,/Dra. A/);
 const saved=await api.createAgendaBlock('A',{...p.normalized,previewToken:p.previewToken,confirmed:true});
 assert.equal(saved.verified,true);assert.equal(saved.block.professionalId,11);
 assert.equal((await api.listAgendaBlocks('A',{from:'2099-12-03',to:'2099-12-03'})).total,1);
 assert.equal((await api.listAgendaBlocks('A',{from:'2099-12-04',to:'2099-12-04'})).total,0);
});

test('8a39c33c · del listado a la relectura. Día directo, por box, profesional o toda la agenda',async()=>{
 for(const scope of [{scope:"all"},{scope:"box",boxId:7},{scope:"professional",professionalId:11}])for(const series of [false,true]){
  const {api}=setup(),ctx={scope:1,turn:2},day=series?"2099-11-21":input.day,q={from:day,to:day};
  const preview=await api.previewAgendaBlock("A",{day:input.day,start:"08:00",end:"18:00",reason:"Cierre de prueba",
    ...scope,...(series?{repeat:"daily",until:"2099-11-24"}:{})});
  const created=await api.createAgendaBlock("A",{...preview.normalized,previewToken:preview.previewToken,confirmed:true});
  assert.equal(created.verified,true);
  const l=new ListedDayUnlock(),ledger=new TurnEffects();
  l.listed(q,await api.listAgendaBlocks("A",q),ctx,100);
  const request=series?{day,removeScope:"occurrence",occurrenceDay:day}:{day,removeScope:"single"};
  const plan=l.plan(request,"Desbloquea solo el día "+day,ctx,"2099-11-19",2651);
  assert.ok(plan.args,plan.message);
  const reserve=()=>ledger.reserveOrder({name:"remove_agenda_block",args:plan.args,turn:2,patient:null,stale:false});
  const receipt=reserve();
  assert.ok(plan.commit());
  const actual=checkedUnlock(plan.args,await api.removeAgendaBlock("A",{...plan.args,confirmed:true}));
  assert.equal(actual.verified,true);
  receipt.finish(JSON.stringify(actual));
  assert.equal(reserve().reason,"same_turn_retry");
  assert.equal((await api.listAgendaBlocks("A",q)).total,0);
  if(series)assert.equal((await api.listAgendaBlocks("A",{from:input.day,to:input.day})).total,1);
 }
});

test("la relectura libera el turno de voz mientras Google sigue pendiente",async()=>{
 const jobs=[],requests=[],hold=job=>jobs.push(job);
 let finish;
 const waiting=new Promise(resolve=>{finish=resolve});
 const {api}=setup((owner,id)=>{requests.push([owner,id]);return waiting;});
 const p=await api.previewAgendaBlock('A',input);
 const request={...p.normalized,previewToken:p.previewToken,confirmed:true};
 assert.equal((await api.createAgendaBlock("A",{...request,previewToken:"old"},hold)).needsReview,true);
 assert.equal(jobs.length,0);
 const added=await api.createAgendaBlock("A",request,hold);
 assert.ok(added.verified);assert.equal(added.googleSync,"pendiente");
 const b=(await api.listAgendaBlocks("A",{from:input.day,to:input.day})).blocks[0];
 const remove={...b,blockId:b.id,removeScope:"single",confirmed:true};
 const removed=await api.removeAgendaBlock("A",remove,hold);
 assert.ok(removed.verified);assert.equal(removed.googleSync,"pendiente");
 assert.equal((await api.removeAgendaBlock("A",remove,hold)).removed,false);
 assert.deepEqual(requests,[["A",b.id],["A",b.id]]);
 assert.equal(jobs.length,2);finish("sincronizado");await Promise.all(jobs);
});

test("motivo opcional al bloquear y desbloqueo con el dato original, sin otra escritura",async()=>{
 for(const reason of [undefined,"","   ","Reunión"]){
  const {api,blocks}=setup();
  const order={...input,reason};
  if(reason===undefined)delete order.reason;
  const p=await api.previewAgendaBlock("A",order);
  assert.equal(p.ready,true);
  const created=await api.createAgendaBlock("A",{...order,boxName:p.normalized.boxName,previewToken:p.previewToken,confirmed:true});
  assert.equal(created.verified,true);
  assert.equal(created.block.reason,reason?.trim()||"Bloqueado");
  const list=await api.listAgendaBlocks("A",{from:input.day,to:input.day});
  const b=list.blocks[0];
  const unlock={blockId:b.id,revision:b.revision,removeScope:"single",day:b.day,start:b.start,end:b.end,reason:b.reason,repeat:b.repeat,boxName:b.boxName,confirmed:true};
  assert.equal((await api.removeAgendaBlock("A",{...unlock,reason:"Otra cosa"})).removed,false);
  assert.equal((await api.removeAgendaBlock("A",unlock)).verified,true);
  assert.equal(blocks.length,1);
  assert.ok(blocks[0].removed);
 }
});

test("editar conserva ID, nota, alcance y rechaza revisiones viejas sin crear otro bloqueo",async()=>{
 const {api,blocks}=setup();
 const first=await api.previewAgendaBlock("A",{...input,note:"Mantener"});
 const write=p=>api.createAgendaBlock("A",{...p.normalized,previewToken:p.previewToken,confirmed:true});
 await write(first);
 const [b]=(await api.listAgendaBlocks("A",{from:input.day,to:input.day})).blocks;
 const edit={...input,editBlockId:b.id,editRevision:b.revision,end:"15:00",reason:"Cambio"};
 for(const invalid of [{boxId:8},{day:"2099-11-21"},{editRevision:"vieja"},{repeat:"daily",until:"2099-11-24"}])
   assert.ok((await api.previewAgendaBlock("A",{...edit,...invalid})).error);
 assert.ok((await api.previewAgendaBlock("B",edit)).error);
 const preview=await api.previewAgendaBlock("A",edit);
 assert.equal(preview.normalized.note,"Mantener");
 assert.equal((await api.createAgendaBlock("A",{...first.normalized,previewToken:preview.previewToken,confirmed:true})).saved,false);
 const result=await write(preview);
 assert.equal(result.verified,true);assert.equal(result.edited,true);assert.equal(result.block.id,b.id);
 assert.equal(result.block.end,"15:00");assert.equal(result.block.reason,"Cambio");
 assert.equal((await write(preview)).saved,false);
 assert.equal(blocks.length,1);
});
