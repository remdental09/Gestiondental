import {env} from "cloudflare:workers";
import {loadAnamnesis} from "@/app/anamnesis-db";
import type {RxSnapshot,RxDecision} from "@/lib/pharmacology-issuance";
import {ISSUANCE_REVIEW_VERSION} from "@/lib/pharmacology-issuance";
import {PHARMACOLOGY_REVIEW_VERSION} from "@/lib/pharmacology-review";
const DDL="CREATE TABLE IF NOT EXISTS prescription_review_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL UNIQUE, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, reviewer_id TEXT NOT NULL, reviewed_at TEXT NOT NULL, fingerprint TEXT NOT NULL, content_hash TEXT NOT NULL, review_version TEXT NOT NULL, engine_version TEXT NOT NULL, alert_counts TEXT NOT NULL, reason TEXT NOT NULL, source TEXT NOT NULL)";
export async function loadRxSnapshot(owner:string,documentId:number,patientId:number){
 if(!env.DB)throw Error("Base de datos no disponible.");
 // Inicializa la tabla de anamnesis y verifica que pueda leerse; no escribe antecedentes.
 await loadAnamnesis(owner,patientId,true);
 return env.DB.prepare("SELECT d.id,d.owner_id,d.patient_id,d.kind,d.title,d.content,d.created_by,d.created_by_name,d.replaces_id,d.status,p.birth_date,p.allergies,p.history,p.updated_at AS patient_updated_at,a.data AS anamnesis_data,a.updated_at AS anamnesis_updated_at FROM patient_documents d JOIN patients p ON p.id=d.patient_id AND p.owner_id=d.owner_id LEFT JOIN patient_anamnesis a ON a.owner_id=d.owner_id AND a.patient_id=d.patient_id WHERE d.owner_id=? AND d.id=? AND d.patient_id=?").bind(owner,documentId,patientId).first<RxSnapshot>();
}
/** D1 batch es atómico: la emisión y el comprobante se confirman juntos. El UPDATE compara contenido y antecedentes crudos. */
export async function issueReviewedRx(s:RxSnapshot,actor:string,decision:RxDecision,counts:{major:number;precaution:number;coverage:number},issuedAt:string,verifyToken:string,contentHash:string){
 if(!env.DB)throw Error("Base de datos no disponible.");
 const db=env.DB;
 await db.prepare(DDL).run();
 const update=db.prepare("UPDATE patient_documents SET status='emitido',issued_at=?,verify_token=?,content_hash=? WHERE id=? AND owner_id=? AND patient_id=? AND created_by=? AND kind=? AND status='borrador' AND content=? AND title=? AND created_by_name=? AND replaces_id IS ? AND (replaces_id IS NULL OR EXISTS (SELECT 1 FROM patient_documents old WHERE old.id=patient_documents.replaces_id AND old.id<>patient_documents.id AND old.owner_id=patient_documents.owner_id AND old.patient_id=patient_documents.patient_id AND old.status='emitido')) AND EXISTS (SELECT 1 FROM patients p LEFT JOIN patient_anamnesis a ON a.owner_id=p.owner_id AND a.patient_id=p.id WHERE p.id=? AND p.owner_id=? AND p.birth_date=? AND p.allergies=? AND p.history=? AND p.updated_at=? AND a.data IS ? AND a.updated_at IS ?) AND EXISTS (SELECT 1 FROM professional_registrations r WHERE r.professional_id=? AND r.status='aprobado')")
 .bind(issuedAt,verifyToken,contentHash,s.id,s.owner_id,s.patient_id,actor,s.kind,s.content,s.title,s.created_by_name,s.replaces_id,s.patient_id,s.owner_id,s.birth_date,s.allergies,s.history,s.patient_updated_at,s.anamnesis_data,s.anamnesis_updated_at,actor);
 const replacement=db.prepare("UPDATE patient_documents SET status='reemplazado',revoked_at=?,revoked_reason='reemplazado' WHERE id=? AND owner_id=? AND patient_id=? AND status='emitido' AND EXISTS (SELECT 1 FROM patient_documents d WHERE d.id=? AND d.owner_id=? AND d.patient_id=? AND d.verify_token=? AND d.status='emitido' AND d.replaces_id=patient_documents.id)")
 .bind(issuedAt,s.replaces_id,s.owner_id,s.patient_id,s.id,s.owner_id,s.patient_id,verifyToken);
 // Un reemplazo omitido inesperadamente aborta el batch mediante document_id NOT NULL.
 const receipt=db.prepare("INSERT INTO prescription_review_receipts(document_id,owner_id,patient_id,reviewer_id,reviewed_at,fingerprint,content_hash,review_version,engine_version,alert_counts,reason,source) SELECT CASE WHEN d.replaces_id IS NULL OR EXISTS (SELECT 1 FROM patient_documents old WHERE old.id=d.replaces_id AND old.owner_id=d.owner_id AND old.patient_id=d.patient_id AND old.status='reemplazado' AND old.revoked_at=d.issued_at AND old.revoked_reason='reemplazado') THEN d.id ELSE NULL END,d.owner_id,d.patient_id,?,?,?,?,?,?,?,?,? FROM patient_documents d WHERE d.id=? AND d.owner_id=? AND d.verify_token=? AND d.status='emitido'")
 .bind(actor,issuedAt,decision.fingerprint,contentHash,ISSUANCE_REVIEW_VERSION,PHARMACOLOGY_REVIEW_VERSION,JSON.stringify(counts),decision.reason,decision.source,s.id,s.owner_id,verifyToken);
 const [written,replaced,audit]=await db.batch([update,replacement,receipt]);
 return written.meta.changes===1&&replaced.meta.changes===(s.replaces_id===null?0:1)&&audit.meta.changes===1;
}
