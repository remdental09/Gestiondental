import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {AI_USAGE_DDL} from '../lib/ai-usage.ts';
import {reserveLive,attachLive,heartbeatLive,closeGuard} from '../app/live-guard.ts';
import {closeLiveSideband,terminalLiveEvent} from '../lib/live-sideband.ts';
import {emptyEfficiency,countEfficiency,normalizeEfficiency,LIVE_LEASE_MS,LIVE_HEARTBEAT_MS} from '../lib/live-efficiency.ts';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
test('classifies speech, internal work and silence without double counting or fabricating background time',()=>{
 let m=emptyEfficiency();m=countEfficiency(m,1000,true,true);m=countEfficiency(m,1000,false,true);m=countEfficiency(m,60000,false,false);
 assert.deepEqual(m,{observed:4,speech:1,work:1,quiet:2});
 assert.deepEqual(normalizeEfficiency(m,4),m);
 assert.equal(normalizeEfficiency({...m,speech:9},4),null);
 assert.equal(normalizeEfficiency({...m,observed:500},4),null);
 assert.ok(LIVE_LEASE_MS>LIVE_HEARTBEAT_MS*3);
});
test('migration preserves old usage and every guard, then allows independent sessions per owner',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(read('../drizzle/0058_gpt_live_usage.sql'));db.exec(read('../drizzle/0065_niza_live_guard.sql'));
 db.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at,billable_seconds) VALUES ('old','a','gpt-live-1.1','2026-12-12','t','t',20)").run();
 const insert=db.prepare("INSERT OR IGNORE INTO live_session_guard(owner_id,token,lease_until,hard_until) VALUES (?,?,?,?)");
 assert.equal(Number(insert.run('a','one',100,100).changes),1);
 assert.equal(Number(insert.run('a','two',100,100).changes),0);
 assert.equal(Number(insert.run('b','three',100,100).changes),1);
 db.exec(read('../drizzle/0068_live_multi_session_guard.sql'));
 assert.equal(Number(db.prepare('SELECT COUNT(*) n FROM live_session_guard').get().n),2);
 assert.equal(Number(insert.run('a','two',100,100).changes),1);
 assert.equal(Number(insert.run('b','three',100,100).changes),0);
 db.prepare("UPDATE live_session_guard SET session_id='session_a',state='active' WHERE owner_id='a' AND token='one'").run();
 db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND session_id IS NULL AND lease_until<=?").run('a',200);
 assert.equal(Number(insert.run('a','two',300,300).changes),1);
 assert.equal(Number(db.prepare("SELECT COUNT(*) n FROM live_session_guard WHERE owner_id='a'").get().n),2);
 assert.equal(Number(db.prepare("SELECT billable_seconds AS n FROM live_session_usage WHERE session_id='old'").get().n),20);
 db.close();
});
test('server-side close only after owner and session match; cron and client fallback wired',()=>{
 const guard=read('../app/live-guard.ts');
 assert.match(guard,/WHERE owner_id=\? AND session_id=\?/);
 assert.match(guard,/const terminal=await closeLiveSideband\(id,key,fetcher\)/);
 assert.doesNotMatch(guard,/\/hangup/);
 assert.match(guard,/state='active' AND lease_until>\? AND hard_until>\?/);
 assert.match(read('../app/scheduled.ts'),/sweepLiveGuards/);
 assert.match(read('../wrangler.cloudflare.jsonc'),/"\* \* \* \* \*"/);
 assert.match(read('../components/gpt-live-panel.tsx'),/requestLiveClose\(closingId,efficiencyRef.current\)/);
});

function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(read('../drizzle/0058_gpt_live_usage.sql'));sql.exec(read('../drizzle/0065_niza_live_guard.sql'));sql.exec(read('../drizzle/0068_live_multi_session_guard.sql'));sql.exec(AI_USAGE_DDL);
 const db={prepare(query){const stmt=sql.prepare(query);const bind=(...args)=>({async run(){return {meta:{changes:Number(stmt.run(...args).changes)}}},async first(){return stmt.get(...args)??null},async all(){return {results:stmt.all(...args)}}});return {...bind(),bind}}};
 return {sql,db};
}
test('la reserva usa un lote si D1 lo admite y conserva sesiones activas',async()=>{
 const {sql,db}=fixture();
 try{
  let batches=0;
  db.batch=async statements=>{batches++;const results=[];for(const statement of statements)results.push(await statement.run());return results;};
  const now=Date.now();
  assert.equal(await reserveLive(db,'owner','old',now),true);
  assert.equal(await attachLive(db,'owner','old','active',120,now),true);
  assert.equal(await reserveLive(db,'owner','expired',now),true);
  assert.equal(await reserveLive(db,'owner','new',now+91000),true);
  assert.equal(batches,4); // tres reservas y un registro conjunto de sesión y métricas
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM live_session_efficiency WHERE session_id='active'").get().n,1);
  assert.equal(sql.prepare("SELECT session_id FROM live_session_guard WHERE token='old'").get().session_id,'active');
  assert.equal(sql.prepare("SELECT token FROM live_session_guard WHERE token='expired'").get(),undefined);
 }finally{sql.close()}
});
test('real guard: two concurrent starts, owner isolation, expiry, provider failure and retry',async()=>{
 const {sql,db}=fixture();
 try{
  const now=Date.now();
  const results=await Promise.all([reserveLive(db,'owner','t1',now),reserveLive(db,'owner','t2',now)]);
  assert.equal(results.filter(Boolean).length,2);
  const token='t1';
  assert.equal(await attachLive(db,'owner',token,'s1',120,now),true);
  sql.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at) VALUES ('s1','owner','gpt-live-1.1','2026-12-12','t','t')").run();
  assert.equal(await heartbeatLive(db,'other','s1',emptyEfficiency(),now+1000),false);
  assert.equal(await heartbeatLive(db,'owner','s1',{observed:1,speech:1,work:0,quiet:0},now+1000),true);
  let calls=0;const failed=async()=>{calls++;return new Response(null,{status:503})};
  assert.equal(await closeGuard(db,'other','s1','fake','client_close',now+1000,failed),false);
  assert.equal(await closeGuard(db,'owner','s1','fake','server_timeout',now+1000,failed),false);
  assert.equal(calls,0);
  assert.equal(await closeGuard(db,'owner','s1','fake','server_timeout',now+47000,failed),false);
  assert.equal(calls,1);
  assert.equal(await reserveLive(db,'owner','t3',now+50000),true);
  assert.equal(await reserveLive(db,'another-owner','t4-other',now+50000),true);
  assert.equal(await attachLive(db,'owner','t3','s3',120,now+50000),true);
  assert.equal(await attachLive(db,'another-owner','t4-other','s4',120,now+50000),true);
  assert.equal(await heartbeatLive(db,'owner','s4',emptyEfficiency(),now+51000),false);
  assert.equal(await heartbeatLive(db,'owner','s1',emptyEfficiency(),now+50000),false);
  const success=async()=>socketResponse('s1');
  assert.equal(await closeGuard(db,'owner','s1','fake','server_timeout',now+50000,success),true);
  assert.equal(sql.prepare("SELECT status FROM live_session_usage WHERE session_id='s1'").get().status,'final');
  assert.equal(Number(sql.prepare("SELECT server_closed FROM live_session_efficiency WHERE session_id='s1'").get().server_closed),1);
  assert.equal(Number(sql.prepare("SELECT billable_seconds FROM live_session_usage WHERE session_id='s1'").get().billable_seconds),23);
  assert.equal(Number(sql.prepare("SELECT audio_seconds FROM ai_usage WHERE owner_id='owner'").get().audio_seconds),23);
  assert.equal(await reserveLive(db,'owner','t4',now+50000),true);
 }finally{sql.close()}
});
test('late startup cannot replace a newer reservation',async()=>{
 const {sql,db}=fixture();
 try{
  const now=Date.now();
  assert.equal(await reserveLive(db,'owner','old',now),true);
  assert.equal(await reserveLive(db,'owner','new',now+91000),true);
  assert.equal(await attachLive(db,'owner','old','old_session',10,now+91000),false);
  assert.equal(await attachLive(db,'owner','new','new_session',10,now+91000),true);
 }finally{sql.close()}
});

function terminal(id='s1'){return JSON.stringify({type:'session.closed',session:{id},reason:'close_requested',usage:{seconds:23,active_seconds:18,paused_seconds:5}})}
function socketResponse(id, mode='terminal'){
 const listeners=new Map();
 const socket={accept(){},close(){},addEventListener(type,fn){listeners.set(type,fn);},
 send(raw){
  assert.equal(JSON.parse(raw).type,'session.close');
  queueMicrotask(()=>{
   if(mode==='terminal')listeners.get('message')?.({data:terminal(id)});
   else if(mode==='wrong-id'){listeners.get('message')?.({data:terminal('other')});listeners.get('close')?.({});}
   else listeners.get('close')?.({});
  });
 }};
 return {status:101,webSocket:socket};
}
test('sideband only accepts a matching session.closed with valid usage; no HTTP inference',async()=>{
 assert.equal(terminalLiveEvent(terminal('other'),'s1'),null);
 assert.equal(terminalLiveEvent(JSON.stringify({type:'session.closed',session:{id:'s1'},reason:'close_requested',usage:{seconds:null}}),'s1'),null);
 assert.deepEqual(terminalLiveEvent(terminal(),'s1').usage,{seconds:23,active_seconds:18,paused_seconds:5});
 const f=async(url,init)=>{
  assert.equal(url,'https://api.openai.com/v1/live/sessions/s1/attach');
  assert.equal(init.headers.Upgrade,'websocket');
  assert.equal(init.headers.Authorization,'Bearer fake');
  return socketResponse('s1');
 };
 assert.equal((await closeLiveSideband('s1','fake',f,50)).reason,'close_requested');
 for(const status of [200,404,410,503])assert.equal(await closeLiveSideband('s1','fake',async()=>new Response(null,{status}),50),null);
 for(const mode of ['wrong-id','disconnect'])assert.equal(await closeLiveSideband('s1','fake',async()=>socketResponse('s1',mode),50),null);
});
test('already-final browser record unlocks without a second provider call; expired unconfirmed remains distinguishable',async()=>{
 const {sql,db}=fixture();
 try{
  const now=Date.now();
  await reserveLive(db,'a','token',now);await attachLive(db,'a','token','s1',120,now,(now+60000)/1000);
  sql.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at,status,billable_seconds) VALUES ('s1','a','gpt-live-1.1','2026-12-12','t','t','final',12)").run();
  assert.equal(await closeGuard(db,'a','s1','fake','client_close',now,async()=>{throw Error('must not attach')}),true);
  assert.equal(Number(sql.prepare("SELECT billable_seconds FROM live_session_usage WHERE session_id='s1'").get().billable_seconds),12);
  await reserveLive(db,'a','t2',now);await attachLive(db,'a','t2','s2',120,now,(now+60000)/1000);
  sql.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at) VALUES ('s2','a','gpt-live-1.1','2026-12-12','t','t')").run();
  const notFound=async()=>new Response(null,{status:404});
  assert.equal(await closeGuard(db,'a','s2','fake','client_close',now+20000,notFound),false);
  assert.equal(await reserveLive(db,'a','t3',now+20000),true);
  assert.equal(await closeGuard(db,'a','s2','fake','server_timeout',now+71000,notFound),true);
  assert.equal(sql.prepare("SELECT close_reason FROM live_session_usage WHERE session_id='s2'").get().close_reason,'provider_expired_unconfirmed');
  assert.equal(Number(sql.prepare("SELECT fallback_seconds FROM live_session_efficiency WHERE session_id='s2'").get().fallback_seconds),60);
  assert.equal(Number(sql.prepare("SELECT server_closed FROM live_session_efficiency WHERE session_id='s2'").get().server_closed),0);
 }finally{sql.close()}
});

test('personal identity is used consistently for guards, billing and quota; clinical data remains scoped to the authorized space',()=>{
 const session=(read('../app/api/live/session/route.ts') + read('../lib/niza-instructions.ts'));
 assert.match(session,/const voiceOwner = personalIdOf\(user\)/);
 assert.match(session,/clinicalFunctions\(user\.userId,/);
 assert.match(session,/reserveLive\(guardDb,voiceOwner,/);
 assert.match(session,/readLiveCredit\(voiceOwner\)/);
 assert.match(session,/\.bind\(sessionId, voiceOwner,/);
 const guard=read('../app/api/live/guard/route.ts');
 assert.match(guard,/const owner=personalIdOf\(user\)/);
 assert.match(guard,/heartbeatLive\(db,owner,id,/);
 assert.match(guard,/readLiveCredit\(owner\)/);
 assert.match(guard,/closeGuard\(db,personalIdOf\(user\),id,/);
 const usage=read('../app/api/live/usage/route.ts');
 assert.match(usage,/readLiveCredit\(personalIdOf\(user\)/);
 assert.doesNotMatch(usage,/\.bind\([^\n]*user\.userId/);
});
test('sin expires_at del proveedor la reserva «cerrando» se libera tras la vida máxima y no inventa minutos',async()=>{
 const {sql,db}=fixture();
 try{
  const now=Date.now(),hour=60*60_000;
  await reserveLive(db,'a','tok',now);await attachLive(db,'a','tok','s9',30000,now,undefined);
  sql.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at,billable_seconds) VALUES ('s9','a','gpt-live-1.1','2026-12-12','t','t',40)").run();
  const notFound=async()=>new Response(null,{status:404});
  assert.equal(await closeGuard(db,'a','s9','fake','server_timeout',now+50000,notFound),false);
  assert.equal(sql.prepare("SELECT state FROM live_session_guard WHERE session_id='s9'").get().state,'closing');
  assert.equal(await closeGuard(db,'a','s9','fake','server_timeout',now+hour-60000,notFound),false);
  assert.equal(await closeGuard(db,'a','s9','fake','server_timeout',now+hour+20000,notFound),true);
  assert.equal(Number(sql.prepare("SELECT COUNT(*) n FROM live_session_guard").get().n),0);
  const u=sql.prepare("SELECT status,close_reason,billable_seconds FROM live_session_usage WHERE session_id='s9'").get();
  assert.equal(u.status,'unconfirmed');assert.equal(u.close_reason,'provider_lifetime_unconfirmed');assert.equal(Number(u.billable_seconds),40);
  assert.equal(Number(sql.prepare("SELECT fallback_seconds FROM live_session_efficiency WHERE session_id='s9'").get().fallback_seconds),0);
 }finally{sql.close()}
});
