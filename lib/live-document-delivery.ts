import {documentFolio,describeDocumentFolio} from "./document-folio.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "./live-voice-confirm.ts";
import {consentDeliveryMode} from "./live-consent-delivery.ts";
type Document={id:number;patientId:number;kind:string;status:string;title:string;content:string;createdAt:string;issuedAt?:string;signature?:{status:string}|null};
type Patient={id:number;name:string};
type Prepared={ok:true;confirmedTo?:string}|{ok:false;result:Record<string,unknown>};
/** Una autorización de voz ligada al borrador persistido, destinatario, acción y huella actual.
 * Nunca emite ni envía aquí; el manejador ejecuta después de verificar ok.
 * fetch se intercepta únicamente en pruebas sintéticas. */
export async function prepareLiveDocumentDelivery(args:Record<string,unknown>,saved:Document,patient:Patient,request:typeof fetch=fetch):Promise<Prepared>{
 if(saved.patientId!==patient.id||!["borrador","emitido"].includes(saved.status))return {ok:false,result:{done:false,emitted:false,emailed:false,message:"El folio no corresponde a esta ficha o no está vigente."}};
 // La receta no pasa por cribado farmacológico: solo el envío por correo pide confirmar destinatario.
 if(args.email!==true)return {ok:true};
 try{
  let confirmedTo:string|undefined,recipientName=patient.name;
  if(args.email===true){
   const response=await request(`/api/documentos/enviar?id=${saved.id}`,{cache:"no-store"});
   const data=await response.json() as {preview?:{patientName:string;to:string;from:string};error?:string};
   if(!response.ok||!data.preview||typeof data.preview.to!=="string"||!data.preview.to.trim())throw Error(data.error||"No se pudo preparar el correo.");
   confirmedTo=data.preview.to;recipientName=data.preview.patientName;
  }
  const deliveryMode=consentDeliveryMode(saved);
  const confirmArgs={...args,deliveryMode,patientId:patient.id,recipient:confirmedTo,documentId:saved.id,status:saved.status,content:saved.content};
  const question=`¿Confirmas ${saved.status==="borrador"?"emitir":args.email===true?"enviar":"imprimir"}${saved.status==="borrador"&&args.email===true?" y enviar":saved.status==="borrador"&&args.print===true?" e imprimir":""} ${saved.title}, folio ${documentFolio(saved.id)},${args.email===true&&deliveryMode==="signature"?" para firma remota":""} de ${recipientName}${confirmedTo?" a "+confirmedTo:""}?`;
  // Consume incluso una confirmación incompleta; no conserva autorizaciones anteriores reutilizables.
  const authorized=takeVoiceConfirmation("fill_clinical_document",confirmArgs);
  if(!authorized)return {ok:false,result:{...askVoiceConfirmation("fill_clinical_document",confirmArgs,question),documentId:saved.id,candidates:[describeDocumentFolio(saved)],emitted:false,emailed:false}};
  return {ok:true,confirmedTo};
 }catch(failure){return {ok:false,result:{done:false,emitted:false,emailed:false,message:failure instanceof Error?failure.message:"No se pudo preparar la operación."}};}
}
