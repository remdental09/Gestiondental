"use client";
import {useState} from "react";
import {Button} from "@/components/ui/button";
import {checkBlock,type AgendaBlock} from "@/lib/agenda-box";

export function AgendaBlockEditor({block,save,disabled}:{block:AgendaBlock;save:(data:Record<string,unknown>)=>Promise<boolean>;disabled?:boolean}){
  const [draft,setDraft]=useState<AgendaBlock|null>(null);
  const [original,setOriginal]=useState(block);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  if(block.repeat!=="none")return null;
  if(!draft)return <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={()=>{setOriginal(block);setDraft(block);}}>Editar bloqueo</Button>;
  const checked=checkBlock(draft);
  async function submit(previous:AgendaBlock, value:AgendaBlock){
    setBusy(true);setError("");
    try{
      if(await save({action:"editarBloqueo",id:previous.id,previous,start:value.start,end:value.end,reason:value.reason,note:value.note}))setDraft(null);
    }catch(e){setError(e instanceof Error?e.message:"Consulta la agenda antes de repetir.");}
    finally{setBusy(false);}
  }
  const dirty = busy || (["start","end","reason","note"] as const).some(key => draft[key] !== original[key]);
  return <fieldset data-live-dirty={dirty} className="my-3 grid gap-2 rounded-lg bg-white p-3 text-sm text-gray-900" disabled={busy||disabled}>
    <legend>Editar bloqueo del {draft.day}</legend>
    {(["start","end","reason","note"] as const).map(k=><label key={k} className="grid gap-1">
      {{start:"Desde (HH:MM)",end:"Hasta (HH:MM o 24:00)",reason:"Motivo opcional",note:"Observación opcional"}[k]}
      <input className="min-w-0 rounded border p-2" value={draft[k]} maxLength={k==="reason"?120:k==="note"?500:5} onChange={e=>setDraft({...draft,[k]:e.target.value})}/>
    </label>)}
    {!checked.ok&&<p role="alert">{checked.error}</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button type="button" disabled={!checked.ok} onClick={()=>void submit(original,draft)}>Guardar cambios</Button>
    <Button type="button" variant="outline" onClick={()=>{setDraft(null);setError("");}}>Cancelar</Button></div>
  </fieldset>;
}
