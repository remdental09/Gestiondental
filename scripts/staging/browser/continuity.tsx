import React, {type ComponentProps} from "react";
import {createRoot} from "react-dom/client";
import type {ClinicalDictation} from "../../../components/clinical-dictation";
import {emptyOdontogram} from "../../../app/clinical-data";
import {liveDictationBridge} from "../../../lib/live-dictation-bridge";
import {DictationHandoff,handoffPhase,HANDOFF_TEXT} from "../../../lib/live-dictation-handoff";
import {LiveOrchestrator} from "../../../lib/live-orchestrator";
import {getLiveDocumentHandler} from "../../../lib/live-document-bridge";
import {structureTranscript} from "../../../lib/dictation/proposal";
import "./continuity.css";

// No se conecta a SpeakDent, D1, correo ni IA: Playwright intercepta todas las API.
const patient={id:1,name:"Paciente ficticio de prueba",birthDate:"",rut:"",phone:"",email:"fiction@example.invalid"};
const odontogram=emptyOdontogram();
Object.assign(window,{
  stagingPrepareClinical:(transcript:string)=>liveDictationBridge.prepare({patientId:1,transcript,clinicalDate:"2026-12-01",isCurrent:()=>true}),
  stagingClinicalPlan:(reviewId:string)=>liveDictationBridge.inspect(1,reviewId),
  stagingStartHandoff:(transcript:string)=>{
    const voice=new LiveOrchestrator(),epoch=voice.beginSession();
    const state={accepted:false,voiceClosed:false,phase:"processing",text:HANDOFF_TEXT.processing};
    const handoff=new DictationHandoff(()=>voice.isCurrent(epoch),()=>true,true);
    const pending=liveDictationBridge.prepare({patientId:1,transcript,clinicalDate:"2026-12-01",isCurrent:handoff.isCurrent,onAccepted:()=>{
      handoff.accept();
      state.accepted=handoff.detached;
    }});
    if(handoff.detached){voice.endSession();state.voiceClosed=!voice.isCurrent(epoch);}
    Object.assign(window,{stagingHandoffState:state,stagingHandoffPending:pending.then(result=>{
      const phase=handoffPhase(result);state.phase=phase;state.text=HANDOFF_TEXT[phase];return result;
    })});
    return {...state};
  },
  stagingHandoffProposal:(transcript:string)=>({engine:"local",model:null,notice:null,aiError:null,proposal:structureTranscript(transcript)}),
  stagingSaveClinical:(reviewId:string,revision:string)=>liveDictationBridge.saveReview({patientId:1,reviewId,revision,isCurrent:()=>true}),
  stagingLocalFailure:(transcript:string)=>({engine:"local",model:null,notice:null,aiError:"Fallo simulado",proposal:structureTranscript(transcript)}),
  stagingDocumentReady:()=>getLiveDocumentHandler()?.patientId===1,
  stagingDocument:(args:Record<string,unknown>)=>getLiveDocumentHandler()?.run(args),
});
const persist:ComponentProps<typeof ClinicalDictation>["persist"]=async input=>{
  const response=await fetch("/api/clinical",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
  if(!response.ok)throw Error("Escritura sintética rechazada");
  const data=await response.json() as {note?:{id:number;title:string;body:string;clinicalDate?:string}};
  if(!data.note||!Number.isSafeInteger(data.note.id)||typeof data.note.title!=="string"||typeof data.note.body!=="string")throw Error("Respuesta sintética inválida");
  return data;
};
// Next.js aporta process.env al navegador en producción; Vite no lo hace.
// Valores sintéticos únicamente en este fixture, nunca variables del entorno del runner.
if (typeof globalThis.process === "undefined") Object.defineProperty(globalThis,"process",{value:{env:{NODE_ENV:"development"},browser:true},configurable:true});
const documentMode=new URLSearchParams(location.search).has("documents");
async function mount(){
 const root=createRoot(document.getElementById("root")!);
 if(documentMode){
  const {DocumentationPanel}=await import("../../../components/documentation-panel");
  root.render(<main className="mx-auto max-w-5xl p-3"><p>ENTORNO SINTÉTICO · NO ES UNA FICHA REAL</p><DocumentationPanel patients={[patient]} embeddedPatientId={1} budgetCounts={{}} onOpenBudgets={()=>{}}/></main>);
 }else{
  const {ClinicalDictation}=await import("../../../components/clinical-dictation");
  root.render(<main className="mx-auto max-w-5xl p-3"><p>ENTORNO SINTÉTICO · NO ES UNA FICHA REAL</p><ClinicalDictation prominent patientId={1} patientName={patient.name} odontogram={odontogram} latestNote={null} persist={persist} onApplied={()=>{}}/></main>);
 }
}
void mount().catch(error=>{console.error("Error de montaje sintético",error instanceof Error ? error.stack : String(error));throw error;});
