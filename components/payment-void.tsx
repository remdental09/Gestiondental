"use client";

import { useEffect, useRef, useState } from "react";
import { useSpaceRole } from "@/components/space-role";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NizaSpecialtyActions } from "@/lib/live-specialty-actions";
import { canAdjustPayments } from "@/lib/role-policy";

type Target = { patientId:number; budgetId:number; paymentId:number };

export function PaymentVoid({patientId,budgetId,paymentId}:Target) {
  const role=useSpaceRole();
  const [open,setOpen]=useState(false);
  const [reason,setReason]=useState("");
  const [review,setReview]=useState<{id:string;summary:string}|null>(null);
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const service=useRef<NizaSpecialtyActions|null>(null);
  const active=useRef(false);
  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;service.current=null};
  },[patientId,budgetId,paymentId,role]);
  if(!canAdjustPayments(role))return null;
  async function run(){
    if(busy||blocked||!reason.trim())return;
    setBusy(true);
    setNotice("");
    const actions=service.current??=new NizaSpecialtyActions();
    const current=()=>active.current&&service.current===actions;
    const result=await actions.run("manage_patient_finance",review?
      {patientId,action:"apply",reviewId:review.id}:
      {patientId,budgetId,paymentId,operation:"void_payment",action:"prepare",reason:reason.trim()},current,!!review);
    if(!current())return;
    setBusy(false);
    if(result.verified===true){
      setBlocked(true);
      setNotice("Pago anulado y verificado.");
      window.dispatchEvent(new Event("gd-clinical-updated"));
    }else if(typeof result.reviewId==="string"&&typeof result.summary==="string"){
      setReview({id:result.reviewId,summary:result.summary});
    }else{
      setReview(null);
      setBlocked(!!result.uncertain);
      setNotice(String(result.error??"No se pudo verificar el pago."));
    }
  }
  if(!open)return <Button type="button" size="sm" variant="outline" className="text-red-800" data-live-opens onClick={()=>setOpen(true)}>Anular pago</Button>;
  return <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
    {notice&&<p role="status" className="w-full">{notice}</p>}
    {!blocked&&<>
      {review?<p className="w-full break-words">{review.summary}</p>:
        <Input aria-label="Motivo de anulación" placeholder="Motivo de anulación" disabled={busy} value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/>}
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>{service.current=null;setOpen(false);setReview(null);setReason("");setNotice("")}}>Cancelar</Button>
      <Button type="button" size="sm" variant="destructive" disabled={busy||!reason.trim()} onClick={run}>{busy?"Verificando…":review?"Confirmar anulación":"Revisar pago"}</Button>
    </>}
  </div>;
}
