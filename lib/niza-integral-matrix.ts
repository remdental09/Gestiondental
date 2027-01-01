import {checkProposal} from "./niza-integral.ts";
import {executionContextProblem,coordinationScope} from "./niza-coordination.ts";
import {executionPolicy} from "./niza-execution.ts";
import {device,type Operation} from "./niza-operations.ts";
import {runTrial} from "./niza-simulation.ts";

type Shape=Readonly<Record<string,number>>;
const scenarios:[string,string,Record<string,unknown>][]=[
  ["record","get_patient_record",{}],["anamnesis","structure_patient_anamnesis",{}],
  ["evolutions","save_clinical_review",{}],["chart","set_tooth_surface",{tooth:16,surface:"V"}],
  ["perio","save_periodontal_exam",{}],["budgets","edit_budget_draft",{}],["tariffs","search_budget_tariffs",{}],
  ["appointments","create_appointment",{day:"2030-05-06",time:"10:00"}],["agenda","remove_agenda_block",{}],
  ["payments","register_budget_payment",{amount:100}],["documents","fill_clinical_document",{save:true}],
  ["delivery","fill_clinical_document",{email:true}],["images","list_patient_images",{}],
  ["implants","manage_implant_record",{}],["screen","close_window",{}],["voice","voice_volume",{}],
  ["controls","track_patient_tasks",{action:"status"}],["alerts","review_clinical_alerts",{}]
];
export const profiles=[
  device("Windows Chrome/130",0),device("Android Chrome/130",5),device("iPhone Version/17 Safari/605",5)
];
/** Solo contratos del coordinador. La proyección no tiene acceso a D1, correo, cobros ni agenda. */
export async function matrix(profile:Pick<Operation,"platform"|"browser">,shape:Shape={}){
  const problems:string[]=[];
  for(const [section,name,extra] of scenarios){
    const args={patientId:17,...extra};
    const scope=coordinationScope({name,args,explicitPatient:17,finalOrder:true});
    const policy=executionPolicy(name,args);
    const normal=checkProposal(name,JSON.stringify(args),17);
    const changed=checkProposal(name,JSON.stringify(args),18);
    const stale=executionContextProblem({kind:policy.kind,turnCurrent:true,responseStale:true,scopeChanged:false});
    if(normal.guard==="review"||changed.guard!=="review"||policy.reservation!=="none"&&!stale||
      name==="create_appointment"&&scope!=="direct-agenda"||
      name==="get_patient_record"&&scope!=="identified-read")problems.push(section);
  }
  // Estos tres motores ya tienen adaptadores de memoria con comprobación de recibos.
  let trials=0;
  for(const subject of ["budget","evolution","receta"] as const){
    for(const scenario of ["complete","identity","retry","decline"] as const){
      const {trial}=await runTrial(subject,scenario,profile);
      trials++;
      if(!trial.ok)problems.push(subject+"/"+scenario);
    }
  }
  return {platform:profile.platform,cases:scenarios.length+trials,problems,
    populated:scenarios.filter(([section])=>shape[section]>0).map(([section])=>section)};
}
