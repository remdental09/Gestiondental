"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {cleanGuides,currentScope,type Guide,type Transition} from "@/lib/niza-demonstration";

type Change={op:"approve";steps:Transition[]}|{op:"enable"|"disable"|"remove";id:string};
type Library={scope:string;revision:string;guides:Guide[]};
const failed="No se pudo verificar la biblioteca de guías. Vuelve a cargarla antes de continuar.";
const path="/api/live/guides";

function readLibrary(data:unknown,scope:string):Library|undefined{
 if(!data||typeof data!=="object"||!("scope" in data)||data.scope!==scope||
    !("revision" in data)||typeof data.revision!=="string"||!("guides" in data))return;
 const guides=cleanGuides(data.guides);
 if(guides)return {scope,revision:data.revision,guides};
}

// La biblioteca del servidor es la única fuente de aprobaciones. No se ponen
// en cola escrituras sin conexión ni se vuelven a enviar tras una respuesta incierta.
export function useNizaGuides(scope:string){
 const [library,setLibrary]=useState<Library>(),[warning,warn]=useState(""),[busy,setBusy]=useState(false);
 const version=useRef(0),lock=useRef(false),stale=useRef(false);
 const channel=useRef<BroadcastChannel|null>(null);
 const refresh=useCallback(async()=>{
  if(!scope||!currentScope(scope))return;
  if(lock.current){stale.current=true;return;}
  const n=++version.current;
  const active=()=>version.current===n&&currentScope(scope);
  setLibrary(undefined);
  try{
   const res=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(12000)});
   const data=res.ok&&readLibrary(await res.json(),scope);
   if(!data)throw Error();
   if(active()){setLibrary(data);warn("");}
  }catch{if(active())warn(failed);}
 },[scope]);
 useEffect(()=>{
  lock.current=false;stale.current=false;setBusy(false);setLibrary(undefined);warn("");
  void refresh();
  const check=()=>{if(!document.hidden)void refresh();};
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)check();};
  try{
   const bus=new BroadcastChannel("niza-guides-v1");
   bus.onmessage=e=>{if(e.data===scope)void refresh();};
   channel.current=bus;
  }catch{/* La vuelta a la pestaña también actualiza las guías. */}
  window.addEventListener("pageshow",restore);
  document.addEventListener("visibilitychange",check);
  window.addEventListener("online",check);
  return ()=>{
   ++version.current;channel.current?.close();channel.current=null;
   window.removeEventListener("pageshow",restore);
   document.removeEventListener("visibilitychange",check);
   window.removeEventListener("online",check);
  };
 },[refresh,scope]);

 const ready=!!library&&library.scope===scope;
 async function change(input:Change){
  if(!ready||!currentScope(scope)||lock.current)return false;
  const n=++version.current;
  lock.current=true;setBusy(true);warn("");
  try{
   const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({scope,revision:library.revision,...input}),signal:AbortSignal.timeout(15000)});
   const next=response.ok&&readLibrary(await response.json(),scope);
   if(version.current!==n||!currentScope(scope))return false;
   if(!next){
    if(response.status===409){
     setLibrary(undefined);warn("Las guías cambiaron en otra sesión. Vuelve a cargarlas y revisa el cambio.");
     return false;
    }
    throw Error();
   }
   const found=next.guides.find(g=>input.op==="approve"?JSON.stringify(g.steps)===JSON.stringify(input.steps):g.id===input.id);
   if(input.op==="remove"?!!found:!found||found.enabled!==(input.op!=="disable"))throw Error();
   setLibrary(next);
   try{channel.current?.postMessage(scope);}catch{/* Confirmado por el servidor. */}
   return true;
  }catch{
   if(version.current===n&&currentScope(scope)){
    setLibrary(undefined);warn("No se pudo comprobar el cambio. Recarga la biblioteca para consultar lo guardado.");
   }
   return false;
  }finally{
   if(version.current===n){
    lock.current=false;setBusy(false);
    if(stale.current){stale.current=false;void refresh();}
   }
  }
 }
 return {guides:ready&&!busy?library.guides:[],revision:ready?library.revision:"",ready,busy,warning,refresh,change};
}
