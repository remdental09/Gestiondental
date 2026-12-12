import React from "react";
import {createRoot} from "react-dom/client";
import {ClinicalDictation} from "../../../components/clinical-dictation";
import {DocumentationPanel} from "../../../components/documentation-panel";
import {emptyOdontogram} from "../../../app/clinical-data";
import {liveDictationBridge} from "../../../lib/live-dictation-bridge";
import {getLiveDocumentHandler} from "../../../lib/live-document-bridge";
import {structureTranscript} from "../../../lib/dictation/proposal";
import "./continuity.css";

// No se conecta a SpeakDent, D1, correo ni IA: Playwright intercepta todas las API.
const patient={id:1,name:"Paciente ficticio de prueba",birthDate:"",rut:"",phone:"",email:"fiction@example.invalid"};
const odontogram=emptyOdontogram();
Object.assign(window,{
  stagingPrepareClinical:(transcript:string)=>liveDictationBridge.prepare({patientId:1,transcript,clinicalDate:"2026-12-01",isCurrent:()=>true}),
  stagingClinicalPlan:(reviewId:string)=>liveDictationBridge.inspect(1,reviewId),
  stagingSaveClinical:(reviewId:string,revision:string)=>liveDictationBridge.saveReview({patientId:1,reviewId,revision,isCurrent:()=>true}),
  stagingLocalFailure:(transcript:string)=>({engine:"local",model:null,notice:null,aiError:"Fallo simulado",proposal:structureTranscript(transcript)}),
  stagingDocumentReady:()=>getLiveDocumentHandler()?.patientId===1,
  stagingDocument:(args:Record<string,unknown>)=>getLiveDocumentHandler()?.run(args),
});
const persist=async(input:Record<string,unknown>)=>{
  const response=await fetch("/api/clinical",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)});
  if(!response.ok)throw Error("Escritura sintética rechazada");
  return response.json();
};
const documentMode=new URLSearchParams(location.search).has("documents");
createRoot(document.getElementById("root")!).render(<main className="mx-auto max-w-5xl p-3"><p>ENTORNO SINTÉTICO · NO ES UNA FICHA REAL</p>{documentMode?<DocumentationPanel patients={[patient]} embeddedPatientId={1} budgetCounts={{}} onOpenBudgets={()=>{}}/>:<ClinicalDictation prominent patientId={1} patientName={patient.name} odontogram={odontogram} latestNote={null} persist={persist} onApplied={()=>{}}/>}</main>);
