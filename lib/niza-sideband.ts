// Solo señales enumeradas llegan al diagnóstico. Los argumentos y los identificadores
// de correlación se usan en memoria y nunca se copian al registro de operaciones.
export const sideStages = {
  side_server_voice:"Servidor · inicio de transcripción observado",
  side_server_final:"Servidor · final de transcripción observado",
  side_server_call:"Servidor · solicitud de herramienta recibida",
  side_server_return:"Servidor · devolución del comprobante enviada",
  side_connected: "Sideband conectado",
  side_lost: "Sideband interrumpido",
  side_partial: "Sideband recibió fragmentos de voz",
  side_final: "Sideband recibió el final de voz",
  side_call: "Sideband y dispositivo recibieron la misma llamada",
  side_missing: "Llamada observada en un solo canal durante 3 s",
  side_verified: "Comprobante verificado en el ejecutor",
  side_primary: "Resultado enviado por el canal habitual",
  side_unavailable: "Resultado sin envío por el canal habitual",
  side_sent: "Comprobante enviado por Sideband tras cotejarlo en el servidor",
  side_response: "Live inició otra respuesta después del envío por Sideband",
  side_uncertain: "Sin confirmación del retorno por Sideband",
  side_error: "Sideband observó un error de Live",
} as const;
export type SideStage = keyof typeof sideStages;
export type Pilot = "off" | "observe" | "recover";
export const pilotKey = "speakdent.niza.sideband.v1";
export type WatchReport={last:{at:number;platform:"pc"|"android"|"ios"}|null;connected:number;lost:number;missing:number;finals:number};
/** Solo la prueba de recuperación es de este navegador. La observación se lee de la cuenta al iniciar la sesión. */
export function pilotMode():"off"|"recover" {
  try {
    const value=JSON.parse(localStorage.getItem(pilotKey) || "null");
    if(value?.mode==="recover"&&value.until>Date.now())return "recover";
  } catch { /* almacenamiento desactivado */ }
  return "off";
}
export function setPilot(mode:Pilot) {
  // La marca cambia en cada elección para cortar la conexión en curso en todas las pestañas.
  try{localStorage.setItem(pilotKey,JSON.stringify({mode,at:Date.now(),...(mode==="recover"?{until:Date.now()+1800000}:{})}));}
  finally{window.dispatchEvent(new Event(pilotKey));}
}
export const safeId=(v:unknown):v is string=>typeof v==="string" && /^[a-zA-Z0-9_-]{1,160}$/.test(v);
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
export type Proof={call:string;kind:"save_clinical_review"|"save_budget_draft";patient:number;record:number;source:string};
export function validProof(p:Partial<Proof>):p is Proof {
  return safeId(p.call)&&positive(p.patient)&&positive(p.record)&&
    (p.kind==="save_clinical_review"||p.kind==="save_budget_draft")&&
    typeof p.source==="string"&&/^[a-zA-Z0-9_.:-]{1,180}$/.test(p.source);
}
export function verifiedProof(call:string,kind:string,patient:unknown,output:string):Proof|undefined {
  try {
    const v=JSON.parse(output);
    if(kind==="save_budget_draft"&&patient===undefined)patient=v.patientId;
    if(!positive(patient)||v.saved!==true||v.verified!==true||v.partial||v.uncertain||v.error||v.blocked||
       v.failed||v.verificationFailed||v.verificationUnavailable||v.ok===false||v.cancelled||
       v.patientId!=null&&v.patientId!==patient)return;
    const note=kind==="save_clinical_review";
    if(note?(v.stage!=="verified"||v.pendingCount!==0):kind!=="save_budget_draft"||v.patientId!==patient)return;
    const proof={call,kind,patient,record:note?v.evolutionId:v.budgetId,source:note?v.reviewId:v.draftId} as Proof;
    if(validProof(proof))return proof;
  }catch{ /* respuesta sin comprobante */ }
}
