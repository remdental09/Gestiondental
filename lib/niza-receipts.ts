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
    v.sent===true&&!v.previouslyVerified&&!v.replayed&&positive(v.budgetId)&&v.budgetId===request.budgetId;
  return v.saved===true&&v.verified===true&&positive(v.patientId)&&positive(v.budgetId)&&
    typeof v.draftId==="string"&&!!v.draftId&&
    (request.patientId==null||request.patientId===v.patientId)&&
    (request.draftId==null||request.draftId===v.draftId);
}
export function checkedAnnouncement(name:string,output:string,request:Data){
  if(!["make_budget","save_budget_draft","send_budget_email"].includes(name))return output;
  try{
    const v=JSON.parse(output);
    const mail=name==="send_budget_email";
    if(!(mail?v?.sent===true:v?.saved===true)||budgetReceipt(name,v,request))return output;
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
    if(turn!==this.turn||!["make_budget","save_budget_draft","send_budget_email","prepare_budget_email","edit_budget_draft"].includes(name))return;
    this.budget=true;
    try{
      const v=JSON.parse(output);
      if(name==="send_budget_email")this.sent=budgetReceipt(name,v,request);
      if(name==="make_budget"||name==="save_budget_draft")this.saved=budgetReceipt(name,v,request);
    }catch{/* No hay comprobante. */}
  }
  reply(turn:number,text:string){
    if(turn!==this.turn)return text;
    const words=text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
    if(!this.budget&&!/\b(?:presupuestos?|cotizacion)\b/.test(words))return text;
    for(const part of words.split(/[.!;\n]/)){
      if(/[?¿]|\b(?:no|sin|falta|pendiente|antes de|si se|cuando|no pude|aun|ya estaba)\b/.test(part))continue;
      if(!this.sent&&/\b(?:envie|enviad[oa]|mande|mandad[oa])\b/.test(part))
        return this.saved?"El presupuesto se guardó. Falta comprobar el envío.":"Falta comprobar el envío del presupuesto.";
      if(!this.saved&&/\b(?:guarde|guardad[oa])\b/.test(part))return "Falta comprobar el guardado del presupuesto.";
    }
    return text;
  }
}
