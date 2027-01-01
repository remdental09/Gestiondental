import test from "node:test";
import assert from "node:assert/strict";
import {AgendaConfirmation} from "../lib/niza-agenda-confirm.ts";
import {NizaClinicOperations} from "../lib/live-clinic-operations.ts";
import {askVoiceConfirmation,takeVoiceConfirmation,withoutVoiceConfirmation} from "../lib/live-voice-confirm.ts";
const name="manage_clinic_operations";
const prepare={action:"prepare",operation:"digest_send",fields:{recipient:"correo de personal técnico ingresado"}};

function session(){
  const state={posts:[],to:"turno@example.org",steps:[]};
  const ops=new NizaClinicOperations(async(path,opt)=>{
    if(path==="/api/equipo")return Response.json({team:{members:[]}});
    assert.equal(path,"/api/agenda-digest");
    if(opt.method==="POST"){state.posts.push(JSON.parse(opt.body));return Response.json({ok:true});}
    return Response.json({digest:{mailConnected:true,toEmail:state.to}});
  });
  const consent=new AgendaConfirmation();
  state.call=async (input,turn,words)=>{
    const args=ops.confirmationArgs(consent.resume(input,turn,words));
    const result=await ops.run(withoutVoiceConfirmation(args),()=>true,takeVoiceConfirmation(name,args),(stage,code)=>state.steps.push([stage,code]));
    if(!result.question)return result;
    const offer=askVoiceConfirmation(name,{action:"apply",reviewId:result.reviewId},result.question);
    consent.offer(args,result.reviewId,offer.confirmationId,turn);
    return {...result,...offer};
  };
  return state;
}

test("el sí siguiente resuelve una repetición de prepare con un único POST",async()=>{
  const s=session();
  const plan=await s.call(prepare,5,"Reenvía la agenda al personal técnico");
  assert.match(plan.question,/turno arroba/);
  assert.match(plan.message,/action=apply/);
  assert.doesNotMatch(plan.message,/repite la misma llamada/);
  assert.equal(s.posts.length,0);
  assert.equal((await s.call(prepare,6,"Sí, envíala por favor.")).sent,true);
  assert.deepEqual(s.steps,[["agenda_prepare","ok"],["agenda_apply","ok"]]);
  await s.call({action:"apply",reviewId:plan.reviewId,confirmationId:plan.confirmationId},6,"sí");
  assert.deepEqual(s.posts,[{accion:"enviar",toEmail:"turno@example.org"}]);
});

test("un nombre no verificado junto al turno exige leer y confirmar el correo guardado",async()=>{
  const s=session();
  const ask=await s.call({...prepare,fields:{recipient:"Julia Prueba, la técnico de turno"}},1,"agenda");
  assert.match(ask.question,/No pude verificar el nombre.*turno arroba/);
  assert.equal(s.posts.length,0);
  assert.equal((await s.call({action:"apply",reviewId:ask.reviewId},2,"Sí")).sent,true);
});

test("no recupera el permiso para dudas, correcciones, cambios de turno o destino",async()=>{
  for(const [turn,words,patch] of [[2,"no"],[2,"sí, pero espera"],[2,"¿sí?"],[2,"sí a otra persona"],[2,""],[1,"sí"],[3,"sí"],[2,"sí",{fields:{toEmail:"otra@example.org"}}],[2,"sí",{confirmationId:"otro"}],[2,"sí",{reviewId:"otro"}]]){
    const s=session();
    await s.call(prepare,1,"agenda");
    await s.call({...prepare,...patch},turn,words);
    assert.equal(s.posts.length,0);
  }
  const s=session();
  await s.call(prepare,1,"agenda");
  s.to="nuevo@example.org";
  assert.match((await s.call(prepare,2,"dale")).error,/Cambió/);
  assert.equal(s.posts.length,0);
});

test("una oferta de otro tipo o una sesión nueva no habilitan enviar",()=>{
  const c=new AgendaConfirmation();
  c.offer({...prepare,operation:"digest_update"},"a","b",1);
  assert.equal(c.resume(prepare,2,"sí"),prepare);
  c.offer(prepare,"a","b",1);
  c.clear();
  assert.equal(c.resume(prepare,2,"sí"),prepare);
});
