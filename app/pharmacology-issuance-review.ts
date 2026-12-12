import {and,eq,sql} from "drizzle-orm";
import {getDb} from "@/db";
import {patients,patientDocuments} from "@/db/schema";
import {loadAnamnesis} from "@/app/anamnesis-db";
import {ageYearsFromBirthDate} from "@/lib/drug-safety";
import {santiagoToday} from "@/lib/dictation/spoken";
import {isPrescriptionKind,cleanClinicalDocumentContent} from "@/lib/clinical-documents";
import {issuanceReview,issuanceReviewFingerprint} from "@/lib/pharmacology-issuance";
type Doc=typeof patientDocuments.$inferSelect;
export async function preparePrescriptionIssuance(doc:Doc,actor:string){
 if(!isPrescriptionKind(doc.kind)||doc.status!=="borrador"||doc.createdBy!==actor)throw Error("Solo el profesional autor puede revisar y emitir este borrador.");
 const [p]=await getDb().select({birthDate:patients.birthDate,allergies:patients.allergies,history:patients.history,updatedAt:patients.updatedAt}).from(patients).where(and(eq(patients.ownerId,doc.ownerId),eq(patients.id,doc.patientId))).limit(1);
 if(!p)throw Error("Paciente no disponible.");
 const anamnesis=await loadAnamnesis(doc.ownerId,doc.patientId,true);
 const date=santiagoToday();
 const kind=doc.kind==="receta_magistral"?"receta_magistral":"receta";
 const raw=JSON.parse(doc.content);
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Contenido de receta no válido.");
 const content=cleanClinicalDocumentContent(kind,raw);
 const review=issuanceReview(content,{ageYears:ageYearsFromBirthDate(p.birthDate,date),legacyAllergies:p.allergies,legacyHistory:p.history,anamnesis});
 const fingerprint=await issuanceReviewFingerprint({actor,owner:doc.ownerId,id:doc.id,patientId:doc.patientId,kind:doc.kind,content:doc.content,p,anamnesis,date,review});
 // Guardas en el UPDATE final: la ficha y su anamnesis no deben haber cambiado entre la comprobación y la emisión.
 const patientGuard=sql`EXISTS (SELECT 1 FROM patients p WHERE p.id=${doc.patientId} AND p.owner_id=${doc.ownerId} AND p.updated_at=${p.updatedAt} AND p.birth_date=${p.birthDate} AND p.allergies=${p.allergies} AND p.history=${p.history})`;
 const anamnesisGuard=anamnesis?sql`EXISTS (SELECT 1 FROM patient_anamnesis a WHERE a.owner_id=${doc.ownerId} AND a.patient_id=${doc.patientId} AND a.updated_at=${anamnesis.updatedAt??""})`:sql`NOT EXISTS (SELECT 1 FROM patient_anamnesis a WHERE a.owner_id=${doc.ownerId} AND a.patient_id=${doc.patientId})`;
 return {review,fingerprint,patientGuard,anamnesisGuard};
}
