import {validationCandidates} from "@/app/pharmacology-validation-catalog";
import {validationHistory} from "@/app/pharmacology-validation-db";
import {currentRegimens} from "@/app/pharmacology-regimen-db";
import {currentReview} from "@/lib/pharmacology-validation";
import {matchReviewedReference,validRegimen} from "@/lib/pharmacology-regimens";
import type {ReferenceQuery} from "@/lib/pharmacology-patient-assessment";
/** Relee versiones vigentes, sin devolver pautas completas a consumidores de voz. */
export async function findReviewedRegimenRows(query:ReferenceQuery){
 const [candidates,events]=await Promise.all([validationCandidates(),validationHistory()]);
 const rows=await currentRegimens();
 return rows.flatMap(row=>{
  const candidate=candidates.find(c=>c.id===row.candidate_id);if(!candidate)return [];
  const review=currentReview(candidate,events),r=validRegimen(candidate,review,row);
  if(!r||!matchReviewedReference(query,candidate,r))return [];
  return [{reference:{principle:candidate.drug.principio,indication:r.indication,presentation:r.presentation,route:r.route,source:r.evidence,reviewId:row.review_id,version:candidate.hash,reviewedAt:row.created_at},regimen:r,regimenId:row.id}];
 });
}

/** La voz recibe únicamente metadatos; nunca la pauta completa. */
export async function findReviewedReferences(query:ReferenceQuery){return (await findReviewedRegimenRows(query)).map(row=>row.reference);}
