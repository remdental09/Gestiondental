import type {EngineEvent,EngineRow} from "../lib/niza-engine-health.ts";

const day=86400000;
export async function recordEngine(db:D1Database,v:EngineEvent,now=Date.now()){
  await db.batch([
    db.prepare("INSERT INTO niza_engine_health(at_ms,build,platform,engine,bytes,ms,tool_count,split,recovered,result) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .bind(now,v.build,v.platform,v.engine,v.bytes,v.ms,v.count,+v.split,+v.recovered,v.result),
    db.prepare("DELETE FROM niza_engine_health WHERE id IN (SELECT id FROM niza_engine_health WHERE at_ms<? LIMIT 100)").bind(now-30*day)
  ]);
}

export async function engineReport(db:D1Database,now=Date.now()){
  const {results}=await db.prepare(`SELECT engine,platform,build,COUNT(*) loads,MAX(bytes) peak,
    ROUND(AVG(ms)) avgMs,MAX(ms) maxMs,SUM(result!='ok') failures,SUM(result='engine_timeout') timeouts,
    SUM(result='engine_rejected') rejected,SUM(result='engine_size') sizeErrors,
    SUM(result='engine_transport') transport,SUM(result='engine_incomplete') incomplete,
    SUM(recovered) recoveries,SUM(split) splits,MAX(at_ms) last,MAX(tool_count) maxTools
    FROM niza_engine_health WHERE at_ms>=? GROUP BY engine,platform,build ORDER BY last DESC`).bind(now-day).all<EngineRow>();
  return results;
}
