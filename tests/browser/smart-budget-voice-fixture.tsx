import {useState} from "react";
import {createRoot} from "react-dom/client";
import {BudgetPrintDialog} from "@/components/budget-print-dialog";
import {waitBudgetDelivery} from "@/lib/live-budget-delivery";
import {askVoiceConfirmation,takeVoiceConfirmation} from "@/lib/live-voice-confirm";
import {DEFAULT_FORMAT} from "@/lib/budget-format";
import type {BudgetPlan} from "@/components/budget-plan";
import "@/app/globals.css";
const plan:BudgetPlan={id:99,patientId:77,title:"Plan ficticio",date:"12 dic 2026",status:"Borrador",items:[{label:"Control ficticio",amount:10000}],isAlternative:false,parentBudgetId:null};
Object.assign(window,{fixtureFormat:DEFAULT_FORMAT,voiceBudget:async(name:string,args:Record<string,unknown>)=>{
 const handler=await waitBudgetDelivery(Number(args.patientId),Number(args.budgetId),()=>true,1000);
 if(!handler)return {ok:false,message:"Ficha o folio no disponible."};
 const approved=takeVoiceConfirmation(name,args);
 const result=await handler.run(name,args,approved);
 return typeof result.question==="string"&&!approved?askVoiceConfirmation(name,args,result.question):result;
}});
function Fixture(){
 const [open,setOpen]=useState(true);
 return <main><button onClick={()=>setOpen(true)}>Abrir PDF ficticio</button><BudgetPrintDialog open={open} budget={open?plan:null} patientName="Paciente ficticio" onOpenChange={setOpen}/></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
