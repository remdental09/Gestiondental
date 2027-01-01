type Data=Record<string,unknown>;
const positive=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
export const receiptId=(id:unknown)=>typeof id==="string"&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
export function contradictory(v:Data){
  return !!(v.error||v.blocked||v.uncertain||v.verificationFailed||v.verificationUnavailable||
    v.partial===true||v.cancelled===true||v.pending||v.failed||v.inProgress||v.ok===false||
    v.success===false||v.done===false||v.verified===false||v.executed===false&&!v.previouslyVerified);
}
export function matchesMailReceipt(v:Data,proof:Data){
  return v.ok===true&&!contradictory(v)&&receiptId(v.receiptId)&&["to","from","digest","issuedAt"].every(
    k=>typeof proof[k]==="string"&&!!proof[k]&&proof[k]===v[k]);
}
export function budgetReceipt(name:string,v:Data,request:Data){
  if(contradictory(v))return false;
  if(name==="send_budget_email")return v.receiptVerified===true&&receiptId(v.receiptId)&&
    v.sent===true&&!v.previouslyVerified&&!v.replayed&&positive(v.budgetId)&&v.budgetId===request.budgetId&&
    (request.patientId==null||v.patientId==null||request.patientId===v.patientId);
  return v.saved===true&&v.verified===true&&positive(v.patientId)&&positive(v.budgetId)&&
    typeof v.draftId==="string"&&!!v.draftId&&
    (request.patientId==null||request.patientId===v.patientId)&&
    (request.draftId==null||request.draftId===v.draftId);
}
// Solo la revisión que recibió el dictado puede indicar que falló su corrección.
export function confirmedDictationFailure(value:Data) {
  return value.motorFailed===true && value.prepared===true && value.handedToFicha===true &&
    value.saved===false && typeof value.reviewId==="string" && !!value.reviewId.trim() && !contradictory(value);
}

export function verifiedMark(v:Data){
  const failed=Array.isArray(v.failed)?v.failed.length>0:v.failed;
  return v.saved===true&&v.verified===true&&!contradictory({...v,failed})&&
    (v.total==null?v.applied==null||positive(v.applied):positive(v.total)&&v.total===v.applied);
}

export function checkedAnnouncement(name:string,output:string,request:Data){
  if(name==="save_clinical_review"||name==="mark_teeth"){
    try{
      const v=JSON.parse(output);
      if(v?.saved!==true)return output;
      const same=v.patientId==null||request.patientId==null||v.patientId===request.patientId;
      const confirmed=same&&(name==="mark_teeth"?verifiedMark(v):v.verified===true&&!contradictory(v));
      // Conservar el comprobante original. El alcance de la respuesta verbal
      // termina en esta acción aunque haya una segunda pregunta en el turno.
      const announcement=confirmed
        ?name==="mark_teeth"?"Confirma únicamente la marca verificada en el odontograma.":"Confirma únicamente la evolución guardada. Una marca propuesta todavía requiere su propio comprobante."
        :"No anuncies un guardado verificado. Indica que falta comprobar el resultado y no repitas la escritura.";
      return JSON.stringify({...v,announcement});
    }catch{return output;}
  }
  if(name==="structure_clinical_evolution"){
    try{
      const result=JSON.parse(output);
      if(result?.motorFailed===true&&!confirmedDictationFailure(result))
        return JSON.stringify({prepared:false,saved:false,uncertain:true,message:"No se confirmó el resultado del dictado. Revisa la ficha antes de reintentar."});
    }catch{ /* Sin comprobante no se atribuye un fallo al motor. */ }
    return output;
  }
  if(!["make_budget","save_budget_draft","send_budget_email","prepare_budget_email","list_patient_budgets","list_budget_drafts"].includes(name))return output;
  try{
    const v=JSON.parse(output);
    const mail=name==="send_budget_email";
    if(mail ? v?.sent!==true||budgetReceipt(name,v,request) :
      v?.sent!==true&&(v?.saved!==true||budgetReceipt(name,v,request)))return output;
    return JSON.stringify({uncertain:true,verificationUnavailable:true,
      message:"No hay un comprobante coincidente. Consulta el estado antes de anunciar el resultado. No repitas la operación."});
  }catch{return output;}
}

// Se reinicia por orden. Una consulta, un borrador y un correo preparado
// no pueden prestar su resultado a una afirmación de guardado o envío.
export class BudgetAnnouncements {
  private turn=-1;
  private saved=false;
  private sent=false;
  private budget=false;
  begin(turn:number,text:string){
    this.turn=turn;this.saved=false;this.sent=false;
    this.budget=/\b(?:presupuestos?|cotizaci[oó]n)\b/i.test(text);
  }
  observe(turn:number,name:string,output:string,request:Data){
    if(!["make_budget","save_budget_draft","send_budget_email","prepare_budget_email","edit_budget_draft","list_patient_budgets","list_budget_drafts"].includes(name))return;
    if(turn<this.turn)return;
    if(turn!==this.turn)this.begin(turn,"");
    if(name==="send_budget_email"||name==="prepare_budget_email"||name==="make_budget"||name==="save_budget_draft")this.sent=false;
    this.budget=true;
    try{
      const v=JSON.parse(output);
      if(name==="send_budget_email")this.sent=budgetReceipt(name,v,request);
      if(name==="make_budget"||name==="save_budget_draft")this.saved=budgetReceipt(name,v,request);
    }catch{/* No hay comprobante. */}
  }
  mailCorrection(turn:number,text:string){
    const checked=this.reply(turn,text);
    if(checked!==text&&checked.includes("comprobar el envío"))return checked;
  }
  reply(turn:number,text:string){
    if(turn!==this.turn)return text;
    const words=text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
    if(!this.budget&&!/\b(?:presupuestos?|cotizacion)\b/.test(words))return text;
    for(const part of words.split(/[.!;\n]/)){
      if(/[?¿]|\b(?:no|sin|falta|pendiente|antes de|si se|cuando|no pude|aun|ya estaba)\b/.test(part))continue;
      if(!this.sent&&/\b(?:envie|se envio|enviad[oa]|mande|se mando|mandad[oa])\b/.test(part))
        return this.saved?"El presupuesto se guardó. Falta comprobar el envío.":"Falta comprobar el envío del presupuesto.";
      if(!this.saved&&/\b(?:guarde|guardad[oa])\b/.test(part))return "Falta comprobar el guardado del presupuesto.";
    }
    return text;
  }
}

// No se almacena el relato. Un fallo puntual tampoco demuestra una caída del servicio.
export class DictationAnnouncements {
  private turn=-1;
  private failed=false;
  observe(turn:number,name:string,output:string){
    if(name!=="structure_clinical_evolution"&&name!=="amend_clinical_review"&&name!=="open_patient_record")return;
    this.turn=turn;
    this.failed=false;
    if(name==="structure_clinical_evolution"){
      try{this.failed=confirmedDictationFailure(JSON.parse(output));}catch{/* Sin evidencia. */}
    }
  }
  correction(turn:number,text:string){
    const words=text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
    if(!/\b(?:motor (?:de )?(?:dictado|clinico)|dictado clinico)\b/.test(words) ||
       !/\b(?:no (?:esta |estuvo |se encuentra |se encuentra actualmente |esta actualmente )?disponible|no (?:funciona|responde)|indisponible|caido|fuera de servicio|fallo)\b/.test(words))return;
    if(turn===this.turn&&this.failed)return "Falló la corrección de este dictado. Puedes revisar el texto literal en la ficha.";
    return "No hay una falla confirmada del motor de dictado. Revisa el estado de la evolución en la ficha.";
  }
}
