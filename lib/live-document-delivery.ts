import {documentFolio,describeDocumentFolio} from "./document-folio.ts";
import {askVoiceConfirmation,takeVoiceConfirmation} from "./live-voice-confirm.ts";
import {consentDeliveryMode} from "./live-consent-delivery.ts";
import {briefPrescription, liveDocumentNext, liveDocumentReady} from "./live-document.ts";
type Document={id:number;patientId:number;kind:string;status:string;title:string;content:string;createdAt:string;issuedAt?:string;signature?:{status:string}|null};
type Patient={id:number;name:string};
type Prepared={ok:true;confirmedTo?:string}|{ok:false;result:Record<string,unknown>};
/** Una autorización de voz ligada al borrador persistido, destinatario, acción y huella actual.
 * Nunca emite ni envía aquí; el manejador ejecuta después de verificar ok.
 * fetch se intercepta únicamente en pruebas sintéticas. */
export async function prepareLiveDocumentDelivery(args:Record<string,unknown>,saved:Document,patient:Patient,request:typeof fetch=fetch):Promise<Prepared>{
 if(saved.patientId!==patient.id||!["borrador","emitido"].includes(saved.status))return {ok:false,result:{done:false,emitted:false,emailed:false,message:"El folio no corresponde a esta ficha o no está vigente."}};
 // La orden expresa de enviar una receta completa es suficiente; los demás documentos conservan confirmación.
 if(args.email!==true)return {ok:true};
 try{
  let confirmedTo:string|undefined,recipientName=patient.name;
  if(args.email===true){
   const response=await request(`/api/documentos/enviar?id=${saved.id}`,{cache:"no-store"});
   const data=await response.json() as {preview?:{patientName:string;to:string;from:string};error?:string};
   if(!response.ok||!data.preview||typeof data.preview.to!=="string"||!data.preview.to.trim())throw Error(data.error||"No se pudo preparar el correo.");
   confirmedTo=data.preview.to;recipientName=data.preview.patientName;
  }
  const prescription=briefPrescription(saved.kind);
  // Read persisted content, not a model assertion; no new pharmacological review.
  if(prescription){
   const kind=saved.kind==="receta"?"receta":"receta_magistral";
   let content:Record<string,string>;
   try {
    const raw:unknown=JSON.parse(saved.content);
    if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.values(raw).some(v=>typeof v!=="string"))throw Error("Contenido inválido");
    content=raw as Record<string,string>;
    if(kind==="receta"&&content.medicamentos){const rows:unknown=JSON.parse(content.medicamentos);if(!Array.isArray(rows))throw Error("Medicamentos inválidos");}
   } catch {return {ok:false,result:{done:false,emitted:false,emailed:false,message:"No pude verificar que la receta esté completa. Revisa el documento; no se envió."}};}
   const skipped=kind==="receta_magistral"?["instrucciones"]:[];
   if(!liveDocumentReady(kind,content,skipped))return {ok:false,result:{done:false,emitted:false,emailed:false,nextQuestion:liveDocumentNext(kind,content,skipped)?.question,message:"Receta incompleta. Falta completar los datos pendientes; no se envió."}};
  }
  // email=true se invoca únicamente por orden expresa del profesional. No pedir un segundo sí para recetas.
  if(prescription)return {ok:true,confirmedTo};
  const deliveryMode=consentDeliveryMode(saved);
  // La autorización queda atada solo a lo que importa: este folio, su contenido, su estado y el correo de destino.
  // No a los detalles de cómo Niza repite la llamada (si agrega o quita documentId, emit, print o kind), porque una
  // diferencia así volvía a preguntar «¿confirmas enviar…?» una y otra vez (Luis, 16-dic-2026: «pregunta una vez nomás»).
  const confirmArgs={action:"email",deliveryMode,patientId:patient.id,recipient:confirmedTo,documentId:saved.id,status:saved.status,content:saved.content,confirmationId:args.confirmationId};
  const question=`¿${saved.status==="borrador"?"Emito y envío":"Envío"} ${saved.title}, folio ${documentFolio(saved.id)},${args.email===true&&deliveryMode==="signature"?" para firma remota":""} de ${recipientName}${confirmedTo?" a "+confirmedTo:""}?`;
  // Consume incluso una confirmación incompleta; no conserva autorizaciones anteriores reutilizables.
  const authorized=takeVoiceConfirmation("fill_clinical_document",confirmArgs);
  if(!authorized)return {ok:false,result:{...askVoiceConfirmation("fill_clinical_document",confirmArgs,question),documentId:saved.id,candidates:[describeDocumentFolio(saved)],emitted:false,emailed:false}};
  return {ok:true,confirmedTo};
 }catch(failure){return {ok:false,result:{done:false,emitted:false,emailed:false,message:failure instanceof Error?failure.message:"No se pudo preparar la operación."}};}
}
