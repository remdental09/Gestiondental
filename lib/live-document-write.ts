// La respuesta puede perderse después del INSERT. Una duda no es permiso para repetir el POST.
// El cerrojo pertenece al borrador, nunca a una ficha global ni al último folio enviado.
export type DraftWrite = { pending?: boolean; uncertain?: boolean };
type Receipt = { id:number; patientId:number; kind:string; status:string };
type Payload = {patientId:number;kind:string;content:unknown;draftId?:number;replacesId?:number|null};
export async function writeDraftOnce<T extends Receipt>(lock:DraftWrite,request:typeof fetch,body:Payload,readPrescription=false):
 Promise<{document?:T;readback?:unknown;error?:string;reason?:"doc_busy"|"doc_unknown"|"doc_rejected"}>{
  const unknown = {reason:"doc_unknown" as const,error:"Resultado pendiente de verificar. Consulta los documentos de esta ficha antes de continuar. No repitas el guardado."};
  if(lock.uncertain)return unknown;
  if(lock.pending)return {reason:"doc_busy",error:"Ya se está guardando este borrador."};
  lock.pending=true;
  try{
    const response=await request("/api/documentos",{method:"POST",headers:{"Content-Type":"application/json",...(readPrescription?{"X-Niza-Receta":"1"}:{})},body:JSON.stringify(body)});
    const data=await response.json().catch(()=>null) as {document?:T;readback?:unknown;error?:string}|null;
    if(response.status>=400&&response.status<500&&response.status!==408)
      return {reason:"doc_rejected",error:data?.error||"Se rechazó el borrador."};
    const doc=data?.document;
    if(response.ok&&doc&&Number.isSafeInteger(doc.id)&&doc.id>0&&doc.patientId===body.patientId&&doc.kind===body.kind&&
      doc.status==="borrador"&&(body.draftId===undefined||body.draftId===doc.id))return {document:doc,...(readPrescription&&data?.readback!==undefined?{readback:data.readback}:{})};
  }catch{/* Sin recibo inequívoco, no repetir. */}
  finally{lock.pending=false;}
  lock.uncertain=true;
  return unknown;
}
