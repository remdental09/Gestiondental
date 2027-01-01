import test from "node:test";
import assert from "node:assert/strict";
import { VoiceConfirmationTurns, repeatProposal, writtenProposal } from "../lib/niza-coordination.ts";
import { ReviewReply } from "../lib/niza-review-acceptance.ts";
import { mobileVoiceQuestions, pendingVoiceConfirmation, takeVoiceConfirmation, voiceActionKey,
  withoutVoiceConfirmation, VOICE_CONFIRM_TTL_MS } from "../lib/live-voice-confirm.ts";
import { NizaClinicOperations } from "../lib/live-clinic-operations.ts";

const tool="manage_clinic_operations";
const current=()=>true;
const prepare={action:"prepare",operation:"tariff_custom_create",fields:{specialty:"operatoria",name:"Prestación de prueba",price:"21.000"}};
async function proposed(){
  let turn=1,items=[],reads=0,writes=0;
  const engine=new NizaClinicOperations(async(path,{method,body})=>{
    assert.equal(path,"/api/aranceles/custom");
    if(method==="GET"){reads++;return Response.json({items});}
    assert.equal(method,"POST");
    writes++;
    const data=JSON.parse(body);
    items=[{...data.items[0],id:1,specialty:data.specialty}];
    return Response.json({items,created:1,skipped:0,ids:[1]});
  });
  const c=new VoiceConfirmationTurns(mobileVoiceQuestions(()=>turn),()=>turn,()=>1);
  const reply=new ReviewReply();
  const offer=async args=>{
    const plan=await engine.run(args,current);
    assert.ok(plan.reviewId,plan.error);
    const apply={action:"apply",reviewId:plan.reviewId};
    const {confirmationId:id}=c.ask(tool,apply,plan.question);
    c.askedFor(id,tool,args,5);
    reply.offered(id,turn,plan.question,tool);
    const written={id,name:tool,args:apply,question:plan.question,origin:voiceActionKey(tool,args),patient:5,turn,scope:1};
    turn++;
    return {id,plan,exact:{...apply,confirmationId:id},written};
  };
  const initial=await offer(prepare);
  return {...initial,offer,engine,c,reply,reads:()=>reads,writes:()=>writes,items:()=>items,
    bind:args=>c.repeatedOrder(tool,args,5,engine.matchesProposal)};
}

test("2e84 · la respuesta posterior a la llamada vincula prepare o apply con la misma revisión sin otra consulta",async()=>{
  for(const text of ["Perfecto, sí","Sí, sí"]){
    const s=await proposed();
    const {reviewId}=s.plan,reads=s.reads();
    const again={...prepare,reviewId,confirmationId:s.id,fields:s.plan.fields};
    for(const args of [again,{...prepare,reviewId},prepare,{...prepare,fields:s.plan.fields},
      {...prepare,...s.exact},{...s.exact,fields:s.plan.fields},s.exact]){
      assert.deepEqual(s.bind(args),s.exact);
      assert.deepEqual(s.engine.confirmationArgs({...prepare,...s.exact}),s.exact);
      const accepted=writtenProposal(s.written,s.id,{turn:2,scope:1,patient:5,text});
      assert.deepEqual(repeatProposal(tool,args,accepted,s.engine.matchesProposal),s.exact);
    }
    assert.equal(s.reply.agreed(s.id),false);
    assert.equal(s.reads(),reads);
    assert.equal(s.writes(),0);
    s.reply.hear(2,text);
    assert.equal(s.reply.problem(s.id),undefined);
    s.reply.grant(s.id);
    assert.equal(s.reply.agreed(s.id),true);
    const exact=s.bind(again);
    assert.equal(takeVoiceConfirmation(tool,exact),true);
    assert.equal(takeVoiceConfirmation(tool,exact),false);
    const apply=withoutVoiceConfirmation(exact);
    const results=await Promise.all([s.engine.run(apply,current,true),s.engine.run(apply,current,true)]);
    assert.equal(results.filter(result=>result.verified).length,1);
    assert.equal(s.writes(),1);
    assert.equal(s.items()[0].price,21000);
    assert.equal(s.bind(again),undefined);
  }
});

test("ningún dato extra, destino distinto o parche incompleto puede consumir el permiso",async()=>{
  const s=await proposed();
  const {reviewId}=s.plan,reads=s.reads();
  const again={...prepare,reviewId,confirmationId:s.id};
  for(const change of [
    {reviewId:"otra"},{confirmationId:"otra"},{operation:"tariff_custom_delete"},{answer:"sí"},{confirmed:true},
    {patientId:5},{area:"aranceles"},{fields:{}},{fields:{price:21000}},{fields:{...prepare.fields,price:22000}},
    {fields:{...prepare.fields,name:"Otra"}},{fields:{...prepare.fields,answer:"sí"}},
    {fields:{...s.plan.fields,items:[{...s.plan.fields.items[0],extra:true}]}}
  ]){
    for(const args of [{...again,...change},{...s.exact,...change}]){
      if(args.action==="apply"&&change.fields&&Object.keys(change.fields).length===0)continue;
      assert.equal(s.bind(args),undefined,JSON.stringify(change));
      assert.equal(repeatProposal(tool,args,s.written,s.engine.matchesProposal),undefined);
    }
  }
  assert.equal(s.c.repeatedOrder(tool,again,6,s.engine.matchesProposal),undefined);
  assert.equal(pendingVoiceConfirmation(tool,s.exact),true);
  assert.equal(s.reads(),reads);
  assert.equal(s.writes(),0);
  s.c.revoke();
});

test("el precio corregido exige la nueva propuesta y nunca revive la anterior",async()=>{
  const s=await proposed();
  const patch={action:"prepare",operation:prepare.operation,reviewId:s.plan.reviewId,fields:{price:25000}};
  const changed=await s.offer(patch);
  assert.notEqual(changed.plan.reviewId,s.plan.reviewId);
  assert.equal(s.bind(s.exact),undefined);
  assert.equal(s.bind(patch),undefined);
  assert.equal(s.bind(prepare),undefined);
  assert.equal(s.bind({...patch,reviewId:changed.plan.reviewId}),undefined);
  assert.deepEqual(s.bind({...prepare,fields:changed.plan.fields}),changed.exact);
  assert.equal(s.writes(),0);
  s.reply.hear(3,"Sí, sí");
  assert.ok(s.reply.agreed(changed.id));
  assert.ok(takeVoiceConfirmation(tool,changed.exact));
  assert.equal((await s.engine.run(withoutVoiceConfirmation(changed.exact),current,true)).verified,true);
  assert.equal(s.writes(),1);
  assert.equal(s.items()[0].price,25000);
});

test("un intento de edición inválido o el vencimiento dejan la propuesta sin permiso utilizable",async t=>{
  const s=await proposed();
  const invalid=await s.engine.run({...prepare,reviewId:s.plan.reviewId,fields:{price:-1}},current);
  assert.ok(invalid.error);
  assert.equal(s.bind(prepare),undefined);
  assert.equal(s.bind(s.exact),undefined);
  assert.equal(s.writes(),0);
  s.c.revoke();
  const another=await proposed();
  const after=Date.now()+VOICE_CONFIRM_TTL_MS+1;
  t.mock.method(Date,"now",()=>after);
  assert.equal(another.bind(prepare),undefined);
  assert.equal(another.engine.matchesProposal(prepare,another.plan.reviewId,true),false);
  assert.equal(another.writes(),0);
  another.c.revoke();
});
