import {documentFolio,describeDocumentFolio} from "./document-folio.ts";
import {isPrescriptionKind} from "./clinical-documents.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "./live-voice-confirm.ts";
import {consentDeliveryMode} from "./live-consent-delivery.ts";
import type {RxDecision} from "./pharmacology-issuance.ts";
type Document={id:number;patientId:number;kind:string;status:string;title:string;content:string;createdAt:string;issuedAt?:string;signature?:{status:string}|null};
type Patient={id:number;name:string};
type Prepared={ok:true;confirmedTo?:string;rxReview?:RxDecision}|{ok:false;result:Record<string,unknown>};
/** Una autorización de voz ligada al borrador persistido, destinatario, acción y huella actual.
 * Nunca emite ni envía aquí; el manejador ejecuta después de verificar ok.
 * fetch se intercepta únicamente en pruebas sintéticas. */
export async function prepareLiveDocumentDelivery(args:Record<string,unknown>,saved:Document,patient:Patient,request:typeof fetch=fetch):Promise<Prepared>{
 const rxDraft=saved.status==="borrador"&&isPrescriptionKind(saved.kind);
 if(saved.patientId!==patient.id||!["borrador","emitido"].includes(saved.status))return {ok:false,result:{done:false,emitted:false,emailed:false,message:"El folio no corresponde a esta ficha o no está vigente."}};
 if(!(args.email===true||rxDraft&&(args.emit===true||args.print===true)))return {ok:true};
 try{
  let confirmedTo:string|undefined,recipientName=patient.name;
  if(args.email===true){
   const response=await request(`/api/documentos/enviar?id=${saved.id}`,{cache:"no-store"});
   const data=await response.json() as {preview?:{patientName:string;to:string;from:string};error?:string};
   if(!response.ok||!data.preview||typeof data.preview.to!=="string"||!data.preview.to.trim())throw Error(data.error||"No se pudo preparar el correo.");
   confirmedTo=data.preview.to;recipientName=data.preview.patientName;
  }
  let fingerprint="",clinicalAlerts:string[]=[],requiresClinicalReason=false;
  if(rxDraft){
   const response=await request("/api/documentos/revision-emision",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:saved.id,patientId:patient.id}),cache:"no-store"});
   const data=await response.json() as {documentId?:number;patientId?:number;content?:string;fingerprint?:string;review?:{issues:{kind:string;message:string}[]};error?:string};
   if(!response.ok||data.documentId!==saved.id||data.patientId!==patient.id||data.content!==saved.content||typeof data.fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(data.fingerprint)||!Array.isArray(data.review?.issues))throw Error(data.error||"No se pudo comprobar la receta; verifica el borrador.");
   fingerprint=data.fingerprint;
   clinicalAlerts=data.review.issues.filter(i=>i.kind==="major").map(i=>i.message);
   requiresClinicalReason=clinicalAlerts.length>0;
  }
  const deliveryMode=consentDeliveryMode(saved);
  const confirmArgs={...args,deliveryMode,patientId:patient.id,recipient:confirmedTo,documentId:saved.id,status:saved.status,content:saved.content,fingerprint};
  const question=`¿Confirmas ${saved.status==="borrador"?"emitir":args.email===true?"enviar":"imprimir"}${saved.status==="borrador"&&args.email===true?" y enviar":saved.status==="borrador"&&args.print===true?" e imprimir":""} ${saved.title}, folio ${documentFolio(saved.id)},${args.email===true&&deliveryMode==="signature"?" para firma remota":""} de ${recipientName}${confirmedTo?" a "+confirmedTo:""}?${requiresClinicalReason?" Hay una alerta clínica importante; indica tu fundamento.":""}`;
  const reason=requiresClinicalReason&&typeof args.answer==="string"?args.answer.trim():"";
  // Consume incluso una confirmación incompleta; no conserva autorizaciones anteriores reutilizables.
  const authorized=takeVoiceConfirmation("fill_clinical_document",confirmArgs);
  if(!authorized||(requiresClinicalReason&&!reason))return {ok:false,result:{...askVoiceConfirmation("fill_clinical_document",confirmArgs,question),clinicalAlerts,requiresClinicalReason,documentId:saved.id,candidates:[describeDocumentFolio(saved)],emitted:false,emailed:false}};
  return {ok:true,confirmedTo,...(rxDraft?{rxReview:{fingerprint,confirmed:true,reason,source:"",channel:"voice"}}:{})};
 }catch(failure){return {ok:false,result:{done:false,emitted:false,emailed:false,message:failure instanceof Error?failure.message:"No se pudo preparar la operación."}};}
}
