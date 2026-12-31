import {budgetPdfDigest} from "../lib/budget-document-proof.ts";
import {cleanGuides,cleanSteps,type Guide,type Transition} from "../lib/niza-demonstration.ts";

type Bucket=Pick<R2Bucket,"get"|"put">;
type Change={revision:string}&(
  {op:"approve",steps:Transition[]}|{op:"disable"|"enable"|"remove",id:string}
);
const digest=/^[a-f0-9]{64}$/;
const maxRequest=32*1024,maxStore=1024*1024;
const encoder=new TextEncoder();
const conflict=()=>guideJson({error:"Las guías cambiaron. Actualiza la lista antes de continuar."},409);
const invalid=()=>guideJson({error:"Solicitud de guía inválida."},400);
const tooLarge=()=>guideJson({error:"La solicitud excede el tamaño permitido."},413);
export const guideJson=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});

// Acotar los bytes leídos incluso en solicitudes sin Content-Length.
async function parse(request:Request,scope:string):Promise<Change|Response>{
  if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
    return guideJson({error:"Se requiere JSON."},415);
  if(Number(request.headers.get("content-length"))>maxRequest)return tooLarge();
  if(!request.body)return invalid();
  const reader=request.body.getReader(),bytes=new Uint8Array(maxRequest);
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if(size+value.byteLength>maxRequest){
        void reader.cancel().catch(()=>{});
        return tooLarge();
      }
      bytes.set(value,size);
      size+=value.byteLength;
    }
    const body:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,size)));
    if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==4)return invalid();
    const {scope:sent,revision,op,steps,id}=body as Record<string,unknown>;
    if(typeof sent!=="string"||typeof revision!=="string"||revision.length>128)return invalid();
    if(sent!==scope)return guideJson({error:"El espacio activo cambió."},403);
    if(op==="approve"){
      const clean=cleanSteps(steps);
      return clean?.length?{revision,op,steps:clean}:invalid();
    }
    if((op==="disable"||op==="enable"||op==="remove")&&typeof id==="string"&&digest.test(id))
      return {revision,op,id};
    return invalid();
  }catch{return invalid();}
  finally{reader.releaseLock();}
}

function guideId(steps:Transition[]){
  // El orden de las propiedades en el JSON del navegador no cambia la identidad.
  const canonical=steps.map(({from,dialog,control,expect})=>({from,dialog,control,expect}));
  return budgetPdfDigest(encoder.encode(JSON.stringify(canonical)));
}

async function read(bucket:Bucket,key:string){
  const item=await bucket.get(key);
  if(!item)return {revision:"",etag:"",guides:[] as Guide[]};
  if(!item.etag||item.size>maxStore)throw Error("Almacén de guías inválido");
  const data=await item.json<{revision?:unknown,guides?:unknown}>();
  const guides=cleanGuides(data?.guides);
  if(!guides||typeof data?.revision!=="string"||!/^[0-9a-f-]{36}$/.test(data.revision)||
     Object.keys(data).length!==2)
    throw Error("Almacén de guías inválido");
  const ids=await Promise.all(guides.map(g=>guideId(g.steps)));
  if(guides.some((g,i)=>g.id!==ids[i]))throw Error("Identidad de guía inválida");
  return {revision:data.revision,etag:item.etag,guides};
}

// Una sola instantánea privada por espacio y profesional. No hay historial,
// grabación, texto libre ni referencias a elementos de una sesión anterior.
export async function serveGuides(request:Request,bucket:Bucket,scope:string):Promise<Response>{
  try{
    if(!digest.test(scope))return guideJson({error:"Acceso no permitido."},403);
    const key="private/niza-guides/v1/"+scope+".json";
    const change=request.method==="POST"?await parse(request,scope):undefined;
    if(change instanceof Response)return change;
    const current=await read(bucket,key);
    const {revision,guides}=current;
    const existing=()=>guideJson({scope,revision,guides});
    if(!change)return existing();
    if(change.revision!==revision)return conflict();
    if(change.op==="approve"){
      const id=await guideId(change.steps),index=guides.findIndex(g=>g.id===id);
      if(guides[index]?.enabled)return existing();
      const guide={id,enabled:true,approvedAt:Date.now(),steps:change.steps};
      if(index===-1)guides.push(guide);
      else guides[index]=guide;
    }else{
      const index=guides.findIndex(g=>g.id===change.id);
      if(index===-1)return guideJson({error:"La guía no existe."},404);
      if(change.op==="remove")guides.splice(index,1);
      else{
        const enabled=change.op==="enable";
        if(guides[index].enabled===enabled)return existing();
        guides[index]={...guides[index],enabled};
      }
    }
    // La revisión cambia aunque se vuelva al conjunto anterior de guías.
    const next={revision:crypto.randomUUID(),guides};
    const body=JSON.stringify(next);
    if(encoder.encode(body).byteLength>maxStore||cleanGuides(guides)?.length!==guides.length)
      return guideJson({error:"No cabe otra guía. Las guías existentes se conservan."},413);
    const stored=await bucket.put(key,body,{
      onlyIf:current.etag?{etagMatches:current.etag}:{etagDoesNotMatch:"*"},
      httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"},
    });
    if(!stored)return conflict();
    const checked=await read(bucket,key);
    if(checked.etag!==stored.etag||checked.revision!==next.revision)return conflict();
    if(JSON.stringify(checked.guides)!==JSON.stringify(guides))throw Error("No se verificó la escritura");
    return guideJson({scope,revision:checked.revision,guides:checked.guides});
  }catch{return guideJson({error:"No se pudieron verificar las guías. Actualiza la lista."},503);}
}
