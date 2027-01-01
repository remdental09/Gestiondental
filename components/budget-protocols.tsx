"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BILLING_UNITS, budgetLineAmount, parseBudgetDecimal, type BillingUnit } from "@/lib/budget-pricing";
import { appendProtocolRows, EXAMPLE_PROTOCOLS, instantiateProtocol, MAX_PROTOCOL_ROWS, normalizeProtocol, type ProtocolDraft, type ProtocolRow, type SavedProtocol, type ProtocolPriceLookup } from "@/lib/budget-protocols";
import { type BudgetItem } from "@/lib/budget-plans";

type EditableRow = Omit<ProtocolRow,"quantity"> & {quantity:string};
type EditableDraft = {name:string;rows:EditableRow[]};
const freshRow = ():EditableRow => ({label:"",phase:"1 · Planificación",quantity:"1",billingUnit:"prestación"});
const fresh = ():EditableDraft => ({name:"",rows:[freshRow()]});
const editable = (source:ProtocolDraft):EditableDraft => ({name:source.name,rows:source.rows.map(row=>({...row,quantity:String(row.quantity).replace(".",",")}))});
const money = (amount:number) => "$" + amount.toLocaleString("es-CL");

export function BudgetProtocols({personalOnly=false,items,lookup,onApply,renderPrestacion,canApply=true}:{personalOnly?:boolean;items:BudgetItem[];lookup:ProtocolPriceLookup;onApply:(items:BudgetItem[])=>void;renderPrestacion:(row:EditableRow,onChange:(patch:Partial<EditableRow>)=>void)=>ReactNode;canApply?:boolean}) {
  const [open,setOpen]=useState(false);
  const [saved,setSaved]=useState<SavedProtocol[]>([]);
  const [draft,setDraft]=useState<EditableDraft>(fresh);
  const [editing,setEditing]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    if(!open)return;
    let cancelled=false;
    setLoading(true);
    fetch("/api/presupuesto/protocolos").then(async r=>{
      const data=await r.json() as {items?:SavedProtocol[];error?:string};
      if(!r.ok)throw new Error(data.error||"No se pudieron leer los protocolos.");
      if(!cancelled)setSaved(data.items??[]);
    }).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"No se pudieron leer los protocolos.");}).finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[open]);
  const normalized=normalizeProtocol({...draft,rows:draft.rows.map(row=>({...row,quantity:parseBudgetDecimal(row.quantity,3)}))});
  // Preview contains no stored patient data; UUIDs are generated only for rows that will be inserted.
  const preview=normalized?.rows.map(row=>({row,price:lookup(row)?.price??null}))??[];
  const previewTotal=preview.reduce((sum,{row,price})=>sum+(budgetLineAmount(row.quantity,price??0)??0),0);
  const setRow=(index:number,patch:Partial<EditableRow>)=>setDraft(previous=>({...previous,rows:previous.rows.map((row,i)=>i===index?{...row,...patch}:row)}));
  const select=(source:ProtocolDraft,id:string|null)=>{setDraft(editable(source));setEditing(id);setError("");setMessage("");};
  const reset=()=>{setDraft(fresh());setEditing(null);setError("");setMessage("");};
  const save=async()=>{
    if(!normalized||busy)return;
    setBusy(true);setError("");setMessage("");
    try {
      const response=await fetch("/api/presupuesto/protocolos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...normalized,...(editing?{id:editing}:{})})});
      const data=await response.json() as {item?:SavedProtocol;error?:string};
      if(!response.ok||!data.item)throw new Error(data.error||"No se pudo guardar.");
      const item=data.item;
      setSaved(previous=>[...previous.filter(row=>row.id!==item.id),item].sort((a,b)=>a.name.localeCompare(b.name,"es")));
      setEditing(item.id);setMessage("Protocolo personal guardado.");
    }catch(e){setError(e instanceof Error?e.message:"No se pudo guardar.");}
    finally{setBusy(false);}
  };
  const remove=async()=>{
    if(!editing||busy||!window.confirm("¿Eliminar esta plantilla personal? No modifica ningún presupuesto existente."))return;
    setBusy(true);setError("");
    try{
      const response=await fetch("/api/presupuesto/protocolos",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:editing})});
      if(!response.ok)throw new Error("No se pudo eliminar.");
      setSaved(previous=>previous.filter(row=>row.id!==editing));reset();setMessage("Protocolo eliminado.");
    }catch(e){setError(e instanceof Error?e.message:"No se pudo eliminar.");}
    finally{setBusy(false);}
  };
  const apply=()=>{
    if(!normalized||!canApply)return;
    const rows=instantiateProtocol(normalized,lookup);
    const merged=appendProtocolRows(items,rows);
    if(!merged){setError("Revisa las prestaciones existentes o el máximo de filas y monto del presupuesto. No se cambió nada.");return;}
    onApply(merged);setOpen(false);setError("");
  };
  return <section className="rounded-xl border border-[#e9e0d8] bg-white p-3" aria-label="Protocolos reutilizables">
    <button type="button" className="flex w-full items-center justify-between gap-2 text-left font-semibold text-[#594775]" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>Protocolos y plantillas <span>{open?"−":"+"}</span></button>
    {open&&<div className="mt-3 space-y-3">
      <p className="text-xs text-[#6e6b7b]">Ejemplos de organización, no indicaciones clínicas. Personaliza el protocolo sin datos de pacientes; al aplicarlo, las prestaciones quedan pendientes de tu revisión.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={reset} disabled={busy}>Crear desde cero</Button>
        {!personalOnly && EXAMPLE_PROTOCOLS.map(example=><Button key={example.name} type="button" size="sm" variant="outline" disabled={busy} onClick={()=>select(example,null)}>{example.name}</Button>)}
      </div>
      {loading?<p role="status" className="text-sm">Cargando mis protocolos…</p>:saved.length>0&&<div><p className="mb-1 text-xs font-semibold">Mis protocolos</p><div className="flex flex-wrap gap-1">{saved.map(item=><Button key={item.id} type="button" size="sm" variant="outline" disabled={busy} onClick={()=>select(item,item.id)}>{item.name}</Button>)}</div></div>}
      <label className="block space-y-1 text-sm">Nombre genérico de la plantilla<Input maxLength={100} value={draft.name} onChange={e=>setDraft(previous=>({...previous,name:e.target.value}))} placeholder="Ej.: rehabilitación por arcada"/></label>
      {draft.rows.map((row,index)=><div key={index} className="grid min-w-0 gap-2 rounded-lg border border-[#e9e0d8] p-2 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-medium sm:col-span-2">Prestación {index+1}{renderPrestacion(row,patch=>setRow(index,patch))}</label>
        <label className="space-y-1 text-xs font-medium">Etapa clínica<Input maxLength={80} value={row.phase} onChange={e=>setRow(index,{phase:e.target.value})}/></label>
        <label className="space-y-1 text-xs font-medium">Cantidad<Input inputMode="decimal" value={row.quantity} onChange={e=>setRow(index,{quantity:e.target.value})}/></label>
        <label className="space-y-1 text-xs font-medium">Unidad<select className="block min-h-9 w-full rounded border border-[#e9e0d8] bg-white px-2" value={row.billingUnit} onChange={e=>setRow(index,{billingUnit:e.target.value as BillingUnit})}>{BILLING_UNITS.map(unit=><option key={unit}>{unit}</option>)}</select></label>
        <div className="flex flex-wrap items-end justify-between gap-1 text-xs"><span className="text-[#6e6b7b]">{preview[index]?.price!=null?"Arancel: "+money(preview[index].price!):"Precio por definir"}</span>{draft.rows.length>1&&<Button type="button" size="sm" variant="outline" onClick={()=>setDraft(previous=>({...previous,rows:previous.rows.filter((_,i)=>i!==index)}))}>Quitar</Button>}</div>
      </div>)}
      <Button type="button" size="sm" variant="outline" disabled={draft.rows.length>=MAX_PROTOCOL_ROWS} onClick={()=>setDraft(previous=>({...previous,rows:[...previous.rows,freshRow()]}))}>Agregar prestación al protocolo</Button>
      {normalized&&<div className="flex flex-wrap justify-between gap-2 rounded-lg bg-[#f7f1eb] p-2 text-sm"><span>Subtotal conocido · {preview.filter(item=>!item.price).length} por definir</span><strong>{money(previewTotal)}</strong></div>}
      <p className="text-xs text-[#6e6b7b]">Los valores se consultan al aplicar. Los que no existan en tu arancel quedan por definir. No se copian descuentos, fechas ni piezas.</p>
      {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
      {message&&<p role="status" className="text-sm text-emerald-700">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!normalized||!canApply||busy} onClick={apply}>Agregar al presupuesto</Button>
        <Button type="button" variant="outline" disabled={!normalized||busy||loading} onClick={()=>void save()}>{busy?"Guardando…":editing?"Actualizar mi protocolo":"Guardar como mi protocolo"}</Button>
        {editing&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void remove()}>Eliminar plantilla</Button>}
      </div>
      <p className="text-xs text-[#6e6b7b]">Agregar no guarda ni emite el presupuesto. Revisa zonas, prestaciones y valores antes de guardar.</p>
    </div>}
  </section>;
}
