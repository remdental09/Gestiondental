import test from "node:test";
import assert from "node:assert/strict";
import { NizaClinicOperations } from "../lib/live-clinic-operations.ts";
import { ClinicalMonitor } from "../lib/niza-operation-client.ts";
import { validOperation } from "../lib/niza-operations.ts";
import { stats, readFilters } from "../lib/niza-operation-report.ts";

function setup() {
  const state = { digest: { mailConnected:true, from:"prueba@example.org", toEmail:"turno@example.org" }, posts:[], events:[], status:200, teamReads:0 };
  const monitor = new ClinicalMonitor(event => state.events.push(event));
  const ops = new NizaClinicOperations(async (url, options) => {
    if (url === "/api/equipo") {
      state.teamReads++;
      return Response.json({team:{members:[{name:"Marta Ejemplo",email:"otra@example.org",role:"asistente",status:"activa"}]}});
    }
    assert.equal(url, "/api/agenda-digest");
    if (options.method === "GET") return Response.json({digest:state.digest});
    assert.equal(options.method, "POST");
    state.posts.push(JSON.parse(options.body));
    return Response.json(state.status === 200 ? {ok:true} : {error:"Texto privado de prueba"}, {status:state.status});
  });
  async function run(args, yes=false) {
    const m = monitor.begin("manage_clinic_operations","hands",performance.now(),()=>[],undefined,{agendaMail:ops.leavesScreenAlone(args)});
    const result = await ops.run(args,()=>true,yes,(s,c)=>m.step(s,c));
    m.finish(result);
    assert.ok(validOperation(state.events.at(-1)));
    assert.doesNotMatch(JSON.stringify(state.events),/@|Marta|Texto privado|Ejemplo/);
    return result;
  }
  state.prepare = (recipient, toEmail) => run({action:"prepare",operation:"digest_send",fields:{recipient,...(toEmail?{toEmail}:{})}});
  state.send = plan => run({action:"apply",reviewId:plan.reviewId},true);
  return state;
}

test("Enviar ahora por voz toma el turno guardado, incluso con otra asistente activa y envíos anteriores",async()=>{
  const s=setup();
  for(const words of ["personal técnico","al correo del técnico de turno","asistente registrada","correo de turno","la TENS de turno"]){
    const count=s.posts.length;
    const plan=await s.prepare(words);
    assert.match(plan.question,/turno arroba/);
    assert.equal(s.posts.length,count);
    assert.equal(s.events.at(-1).result,"waiting");
    assert.equal((await s.send(plan)).sent,true);
    assert.equal(s.posts.length,count+1);
    assert.deepEqual(s.posts.at(-1),{accion:"enviar",toEmail:"turno@example.org"});
    assert.equal(s.events.at(-1).result,"mail_sent");
  }
  assert.equal(s.teamReads,0);
});

test("un nombre o correo explícito no se reemplaza por el turno",async()=>{
  const s=setup();
  await s.send(await s.prepare("técnica Marta"));
  await s.send(await s.prepare("personal técnico","otro@example.org"));
  assert.deepEqual(s.posts.map(p=>p.toEmail),["otra@example.org","otro@example.org"]);
  assert.ok((await s.prepare("técnica Julia")).error);
  assert.equal(s.events.at(-1).signal,"recipient");
});

test("fallos de destino, remitente y cambio de configuración antes del sí",async()=>{
  const s=setup();
  const plan=await s.prepare("técnico");
  s.digest.toEmail="";
  assert.ok((await s.send(plan)).error);
  assert.equal(s.events.at(-1).signal,"agenda_changed");
  assert.ok((await s.prepare("personal técnico")).error);
  assert.equal(s.events.at(-1).signal,"recipient");
  s.digest.mailConnected=false;
  assert.ok((await s.prepare("técnico")).error);
  assert.equal(s.events.at(-1).signal,"sender");
  assert.equal(s.posts.length,0);
});

test("Centro de Diagnóstico distingue denegación de envío incierto y no repite a ciegas",async()=>{
  const s=setup();
  s.status=403;
  await s.send(await s.prepare("técnico"));
  const event=s.events.at(-1);
  assert.equal(event.signal,"agenda_permission");
  assert.equal(event.result,"mail_failed");
  assert.ok(readFilters(new URLSearchParams("area=agenda&action=digest_send")));
  assert.equal(stats([{...event,n:1,elapsed:1,slow:0}]).byArea.agenda,1);
  s.status=502;
  await s.send(await s.prepare("técnico"));
  assert.equal(s.events.at(-1).result,"mail_unknown");
  await s.send(await s.prepare("técnico"));
  assert.equal(s.events.at(-1).signal,"agenda_previous");
  assert.equal(s.posts.length,2);
});
