import {normalizeBudgetItems} from "./budget-plans.ts";
import {budgetPdfDigest} from "./budget-document-proof.ts";
type Pending={id:string;fingerprint:string};
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const validScope=(scope:string,patientId:number)=>/^[a-f0-9]{64}$/.test(scope)&&Number.isSafeInteger(patientId)&&patientId>0;
const storageKey=(scope:string,patientId:number)=>"gd-budget-creation-v1:"+scope+":"+patientId;
const currentStorage=()=>typeof window==="undefined"?null:window.localStorage;
export function readPendingBudgetCreation(scope:string,patientId:number,storage?:StorageLike):Pending|null{
 if(!validScope(scope,patientId))return null;
 try{const raw=(storage??currentStorage())?.getItem(storageKey(scope,patientId));if(!raw)return null;const value=JSON.parse(raw) as Pending;return /^[0-9a-f-]{36}$/.test(value.id)&&/^[a-f0-9]{64}$/.test(value.fingerprint)?value:null;}catch{return null;}
}
export async function beginBudgetCreation(scope:string,patientId:number,input:Record<string,unknown>,storage?:StorageLike):Promise<Pending>{
 if(!validScope(scope,patientId))throw new Error("No se pudo confirmar la cuenta y ficha. Actualiza la página antes de guardar.");
 const rows=normalizeBudgetItems(input.items,true);
 if(!rows)throw new Error("Revisa las prestaciones antes de guardar.");
 const fingerprint=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([String(input.title??"").trim(),input.parentBudgetId??null,input.clinicalDate??null,rows.map(({itemId:_id,...row})=>row)])));
 const claim=()=>{
  let store:StorageLike|null;try{store=storage??currentStorage();}catch{throw new Error("El navegador no permite conservar la solicitud de guardado. Activa el almacenamiento local antes de continuar.");}
  if(!store)throw new Error("No se puede conservar la solicitud de guardado.");
  const existing=readPendingBudgetCreation(scope,patientId,store);
  if(existing){if(existing.fingerprint!==fingerprint)throw new Error("Hay un guardado anterior sin verificar. Abre «Revisar guardado pendiente» antes de crear otro plan.");return existing;}
  const pending={id:crypto.randomUUID(),fingerprint};
  try{store.setItem(storageKey(scope,patientId),JSON.stringify(pending));if(readPendingBudgetCreation(scope,patientId,store)?.id!==pending.id)throw new Error();}catch{throw new Error("No se pudo conservar la solicitud de guardado. No se creó un presupuesto.");}
  return pending;
 };
 return !storage&&typeof navigator!=="undefined"&&navigator.locks?navigator.locks.request(storageKey(scope,patientId),claim):claim();
}
export function clearBudgetCreation(scope:string,patientId:number,id:string,storage?:StorageLike){
 try{const store=storage??currentStorage();if(store&&readPendingBudgetCreation(scope,patientId,store)?.id===id)store.removeItem(storageKey(scope,patientId));}catch{/* the durable receipt remains recoverable */}
}

/** Store only a digest and UUID for a tooth dictation that has not been acknowledged. */
export async function beginToothDictation(scope:string,patientId:number,tooth:number,payload:unknown,storage?:StorageLike):Promise<{id:string;key:string}>{
 if(!validScope(scope,patientId)||!Number.isSafeInteger(tooth)||tooth<=0)throw new Error("No se pudo confirmar la ficha y pieza.");
 const fingerprint=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify(payload)));
 const key="gd-tooth-dictation-v1:"+scope+":"+patientId+":"+tooth+":"+fingerprint;
 const claim=()=>{const store=storage??currentStorage();if(!store)throw new Error("No se pudo conservar la solicitud clínica.");const prior=store.getItem(key);if(prior&&/^[a-f0-9-]{36}$/.test(prior))return {id:prior,key};const id=crypto.randomUUID();store.setItem(key,id);if(store.getItem(key)!==id)throw new Error("No se pudo conservar la solicitud clínica.");return {id,key};};
 return !storage&&typeof navigator!=="undefined"&&navigator.locks?navigator.locks.request(key,claim):claim();
}
export function clearToothDictation(pending:{id:string;key:string},storage?:StorageLike){try{const store=storage??currentStorage();if(store?.getItem(pending.key)===pending.id)store.removeItem(pending.key);}catch{/* retain safe retry key */}}
