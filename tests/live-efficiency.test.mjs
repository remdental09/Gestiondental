import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {reserveLive,attachLive,heartbeatLive,closeGuard} from '../app/live-guard.ts';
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
test('migration preserves old usage and unique owner serializes sessions across devices',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(read('../drizzle/0058_gpt_live_usage.sql'));db.exec(read('../drizzle/0065_niza_live_guard.sql'));
 db.prepare("INSERT INTO live_session_usage(session_id,owner_id,model,day,created_at,updated_at,billable_seconds) VALUES ('old','a','gpt-live-1.1','2026-12-12','t','t',20)").run();
 const insert=db.prepare("INSERT OR IGNORE INTO live_session_guard(owner_id,token,lease_until,hard_until) VALUES (?,?,?,?)");
 assert.equal(Number(insert.run('a','one',100,100).changes),1);
 assert.equal(Number(insert.run('a','two',100,100).changes),0);
 assert.equal(Number(insert.run('b','three',100,100).changes),1);
 db.prepare("UPDATE live_session_guard SET session_id='session_a',state='active' WHERE owner_id='a'").run();
 db.prepare("DELETE FROM live_session_guard WHERE owner_id=? AND session_id IS NULL AND lease_until<=?").run('a',200);
 assert.equal(Number(insert.run('a','two',300,300).changes),0);
 assert.equal(Number(db.prepare("SELECT billable_seconds AS n FROM live_session_usage WHERE session_id='old'").get().n),20);
 db.close();
});
test('server-side close only after owner and session match; cron and client fallback wired',()=>{
 const guard=read('../app/live-guard.ts');
 assert.match(guard,/WHERE owner_id=\? AND session_id=\?/);
 assert.match(guard,/if\(!await hangupLive\(id,key,fetcher\)\)return false/);
 assert.match(guard,/state='active' AND lease_until>\? AND hard_until>\?/);
 assert.match(read('../app/scheduled.ts'),/sweepLiveGuards/);
 assert.match(read('../wrangler.cloudflare.jsonc'),/"\* \* \* \* \*"/);
 assert.match(read('../components/gpt-live-panel.tsx'),/action:"close",sessionId:closingId/);
});

function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(read('../drizzle/0058_gpt_live_usage.sql'));sql.exec(read('../drizzle/0065_niza_live_guard.sql'));
 const db={prepare(query){const stmt=sql.prepare(query);return {bind(...args){return {async run(){return {meta:{changes:Number(stmt.run(...args).changes)}}},async first(){return stmt.get(...args)??null},async all(){return {results:stmt.all(...args)}}}}}}};
 return {sql,db};
}
test('real guard: two concurrent starts, owner isolation, expiry, provider failure and retry',async()=>{
 const {sql,db}=fixture();
 try{
  const now=Date.now();
  const results=await Promise.all([reserveLive(db,'owner','t1',now),reserveLive(db,'owner','t2',now)]);
  assert.equal(results.filter(Boolean).length,1);
  const token=results[0]?'t1':'t2';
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
  assert.equal(await reserveLive(db,'owner','t3',now+50000),false);
  assert.equal(await heartbeatLive(db,'owner','s1',emptyEfficiency(),now+50000),false);
  const success=async()=>new Response(null,{status:204});
  assert.equal(await closeGuard(db,'owner','s1','fake','server_timeout',now+50000,success),true);
  assert.equal(sql.prepare("SELECT status FROM live_session_usage WHERE session_id='s1'").get().status,'unconfirmed');
  assert.equal(Number(sql.prepare("SELECT server_closed FROM live_session_efficiency WHERE session_id='s1'").get().server_closed),1);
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
