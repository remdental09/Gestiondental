import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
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
 assert.match(guard,/if\(!await hangupLive\(id,key\)\)return false/);
 assert.match(guard,/state='active' AND lease_until>\? AND hard_until>\?/);
 assert.match(read('../app/scheduled.ts'),/sweepLiveGuards/);
 assert.match(read('../wrangler.cloudflare.jsonc'),/"\* \* \* \* \*"/);
 assert.match(read('../components/gpt-live-panel.tsx'),/action:"close",sessionId:closingId/);
});
