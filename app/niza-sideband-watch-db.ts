import type {WatchReport} from "../lib/niza-sideband.ts";

/** La fila existe solo mientras la observación está activada. Vale para todos los equipos de la cuenta y no vence. */
export async function watching(db:D1Database,owner:string){
  return !!await db.prepare("SELECT 1 FROM niza_sideband_watch WHERE owner_id=?").bind(owner).first();
}
export async function setWatching(db:D1Database,owner:string,on:boolean,now=Date.now()){
  await (on?db.prepare("INSERT INTO niza_sideband_watch(owner_id,updated_at) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET updated_at=excluded.updated_at").bind(owner,now):
    db.prepare("DELETE FROM niza_sideband_watch WHERE owner_id=?").bind(owner)).run();
  return watching(db,owner);
}
/** Señales de todos los desarrolladores: el diagnóstico no guarda de quién es cada sesión. */
export async function watchReport(db:D1Database,now=Date.now()):Promise<WatchReport>{
  const {results}=await db.prepare(`SELECT json_extract(points,'$[0].stage') AS stage,platform,count(*) AS n,max(at_ms) AS last
    FROM niza_operations WHERE tool='audio_route_check' AND at_ms>=?
      AND json_extract(points,'$[0].stage') IN ('side_connected','side_lost','side_missing','side_server_final')
    GROUP BY 1,2`).bind(now-30*86400000).all<{stage:string;platform:"pc"|"android"|"ios";n:number;last:number}>();
  const total=(stage:string)=>results.reduce((sum,r)=>sum+(r.stage===stage?r.n:0),0);
  const last=results.filter(r=>r.stage==="side_connected").sort((a,b)=>b.last-a.last)[0];
  return {last:last?{at:last.last,platform:last.platform}:null,connected:total("side_connected"),lost:total("side_lost"),
    missing:total("side_missing"),finals:total("side_server_final")};
}
