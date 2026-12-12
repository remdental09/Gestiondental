import React,{useState} from "react";
import {createRoot} from "react-dom/client";
import {PrescriptionIssuanceReview} from "../../../components/prescription-issuance-review";
import {PharmacologyTransferCard} from "../../../components/pharmacology-transfer-card";
import {prepareLiveDocumentDelivery} from "../../../lib/live-document-delivery";
import {runLiveUi} from "../../../lib/live-ui";
import {runLiveComputer} from "../../../lib/live-computer";
import type {ClinicalDocumentContent} from "../../../lib/clinical-documents";
import "./fixture.css";
// Solo fixture local: sin sesión, paciente real ni claves. Los endpoints se interceptan en el navegador.
const initialContent=JSON.stringify({prescripcion:"Texto ficticio sin pauta clínica"});
Object.assign(window,{stagingPrepareDelivery:prepareLiveDocumentDelivery,stagingLiveUi:runLiveUi,stagingLiveComputer:runLiveComputer});
function Fixture(){
 const [patientId,setPatientId]=useState(1),[issued,setIssued]=useState(false),[revision,setRevision]=useState(0);
 const [draft,setDraft]=useState<ClinicalDocumentContent>({medicamentos:""});
 const content=revision?JSON.stringify({prescripcion:"Texto ficticio actualizado"}):initialContent;
 return <main className="mx-auto max-w-2xl min-w-0 p-3">
 <p role="status">ENTORNO SINTÉTICO · NO ES UNA RECETA</p>
 <button data-testid="switch-patient" onClick={()=>{setPatientId(p=>p+1);setIssued(false);setDraft({medicamentos:""});}}>Cambiar paciente ficticio</button>
 <button data-testid="change-content" onClick={()=>{setRevision(r=>r+1);setIssued(false);}}>Modificar borrador ficticio</button>
 <output data-testid="issue-state">{issued?"Emitido (simulado)":"Borrador"}</output>
 {!issued&&<PrescriptionIssuanceReview key={JSON.stringify([patientId,content])} id={7} patientId={patientId} patientName={"Paciente ficticio "+patientId} content={content} onIssued={()=>setIssued(true)}/>}
 <PharmacologyTransferCard key={JSON.stringify([patientId,draft])} patientId={patientId} content={draft} onApply={(med,expected)=>setDraft(previous=>previous===expected?{...previous,medicamentos:JSON.stringify([med])}:previous)}/>
 <output data-testid="draft-state">{draft.medicamentos?"Pauta ficticia incorporada":"Receta vacía"}</output>
 </main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
