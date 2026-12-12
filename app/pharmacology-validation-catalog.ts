import nucleus from "@/public/datos/vademecum/nucleo-dental-sdcep.json";
import {EXTENDED_DENTAL_DRUGS} from "@/lib/dental-pharmacology";
import {candidateFingerprint,type Candidate} from "@/lib/pharmacology-validation";
import type {NucleoDrug} from "@/lib/vademecum";
const pilot:Record<string,string>={
 "amoxicilina-oral":"Cotejo documental 12-12-2026 (SDCEP): la pauta adulta, cantidad y revisión temporal coinciden con la página original. Falta reflejar la preferencia por penicilina V cuando la adherencia lo permite y contrastar contraindicaciones, indicación y aplicabilidad en Chile. No es aprobación clínica.",
 "paracetamol-oral":"Cotejo documental 12-12-2026 (SDCEP): pauta adulta, cantidad y máximo general coinciden con la página original. Revisar factores individuales de hepatotoxicidad, duplicidad con combinados y límites en poblaciones especiales; consultar contraindicaciones y ficha chilena. No es aprobación clínica."
};
export async function validationCandidates():Promise<Candidate[]>{
 const groups=[["sdcep",nucleus.farmacos],["chile",EXTENDED_DENTAL_DRUGS]] as const;
 return Promise.all(groups.flatMap(([source,drugs])=>drugs.map(async raw=>{
  const drug=raw as NucleoDrug;
  const precheck=source==="sdcep"&&pilot[drug.id]?pilot[drug.id]:"Sin cotejo documental individual en esta fase. Contrasta la fuente y sus discrepancias.";
  return {id:source+":"+drug.id,source,drug,precheck,hash:await candidateFingerprint(source,drug,precheck)};
 })));
}
