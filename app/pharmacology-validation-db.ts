import {env} from "cloudflare:workers";
import type {ReviewEvent,parseValidation} from "@/lib/pharmacology-validation";
type Decision=NonNullable<ReturnType<typeof parseValidation>>;
const DDL="CREATE TABLE IF NOT EXISTS pharmacology_validation_events (id INTEGER PRIMARY KEY AUTOINCREMENT, candidate_id TEXT NOT NULL, candidate_hash TEXT NOT NULL, previous_id INTEGER NOT NULL, decision TEXT NOT NULL, reviewer_email TEXT NOT NULL, reviewed_at TEXT NOT NULL, note TEXT NOT NULL, scope TEXT NOT NULL, evidence TEXT NOT NULL, UNIQUE(candidate_id,candidate_hash,previous_id))";
async function database(){if(!env.DB)throw Error("Base de datos no disponible");await env.DB.prepare(DDL).run();return env.DB;}
export async function validationHistory(){const db=await database();return (await db.prepare("SELECT e.* FROM pharmacology_validation_events e WHERE e.id=(SELECT MAX(i.id) FROM pharmacology_validation_events i WHERE i.candidate_id=e.candidate_id AND i.candidate_hash=e.candidate_hash) ORDER BY e.id DESC LIMIT 1000").all<ReviewEvent>()).results;}
export async function recordValidation(v:Decision,email:string){
 const db=await database();
 const result=await db.prepare("INSERT INTO pharmacology_validation_events(candidate_id,candidate_hash,previous_id,decision,reviewer_email,reviewed_at,note,scope,evidence) SELECT ?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(id) FROM pharmacology_validation_events WHERE candidate_id=? AND candidate_hash=?),0)=?")
 .bind(v.id,v.hash,v.previousId,v.decision,email,new Date().toISOString(),v.note,v.scope,v.evidence,v.id,v.hash,v.previousId).run();
 return result.meta.changes===1;
}
