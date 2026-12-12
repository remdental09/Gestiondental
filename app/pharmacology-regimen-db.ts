import {env} from "cloudflare:workers";
import {REGIMEN_SCHEMA_VERSION,type RegimenRecord,type parseRegimenRegistration} from "@/lib/pharmacology-regimens";
type Registration=NonNullable<ReturnType<typeof parseRegimenRegistration>>;
const DDL="CREATE TABLE IF NOT EXISTS pharmacology_regimens (id INTEGER PRIMARY KEY AUTOINCREMENT,candidate_id TEXT NOT NULL,candidate_hash TEXT NOT NULL,review_id INTEGER NOT NULL UNIQUE,schema_version TEXT NOT NULL,regimen_json TEXT NOT NULL,reviewer_email TEXT NOT NULL,created_at TEXT NOT NULL)";
async function database(){if(!env.DB)throw Error("Base de datos no disponible");await env.DB.prepare(DDL).run();return env.DB;}
export async function currentRegimens(){
 const db=await database();
 return (await db.prepare("SELECT r.* FROM pharmacology_regimens r JOIN pharmacology_validation_events v ON v.id=r.review_id AND v.candidate_id=r.candidate_id AND v.candidate_hash=r.candidate_hash WHERE v.decision='reviewed' AND v.id=(SELECT MAX(e.id) FROM pharmacology_validation_events e WHERE e.candidate_id=r.candidate_id AND e.candidate_hash=r.candidate_hash) ORDER BY r.id DESC LIMIT 1000").all<RegimenRecord>()).results;
}
export async function registerRegimen(v:Registration,email:string){
 const db=await database();
 const result=await db.prepare("INSERT INTO pharmacology_regimens(candidate_id,candidate_hash,review_id,schema_version,regimen_json,reviewer_email,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM pharmacology_validation_events e WHERE e.id=? AND e.candidate_id=? AND e.candidate_hash=? AND e.decision='reviewed' AND e.reviewer_email=? AND e.id=(SELECT MAX(i.id) FROM pharmacology_validation_events i WHERE i.candidate_id=e.candidate_id AND i.candidate_hash=e.candidate_hash)) ON CONFLICT(review_id) DO NOTHING")
 .bind(v.candidateId,v.candidateHash,v.reviewId,REGIMEN_SCHEMA_VERSION,JSON.stringify(v.regimen),email,new Date().toISOString(),v.reviewId,v.candidateId,v.candidateHash,email).run();
 return result.meta.changes===1;
}
