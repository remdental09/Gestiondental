import { audioRetention, consentWindow, evidenceId, type Entry } from "./niza-audio-incident.ts";

// El prefijo no participa en adjuntos, fichas, historial de operaciones ni exportaciones.
const incidents={root:"niza-incidents/v1/",keep:audioRetention};
export type Space=typeof incidents;
const day=(at:number)=>new Date(at).toISOString().slice(0,10);
const encoder=new TextEncoder();
const prefixOf=(root:string,at:number,owner:string)=>root+day(at)+"/"+owner+"/";
const keyOf=(root:string,e:Entry,owner:string)=>prefixOf(root,e.at,owner)+e.at+"-"+e.id;

export async function incidentVault(bucket:R2Bucket,secret:string,owner:string,visualDayEnd?:(issued:number)=>number,space:Space=incidents,most=100){
  const {root,keep}=space;
  const prefix=(at:number,o:string)=>prefixOf(root,at,o),key=(e:Entry,o:string)=>keyOf(root,e,o);
  const valid=(e:Entry,now:number)=>Number.isSafeInteger(e.at)&&e.at>now-keep&&e.at<=now+60000&&evidenceId(e.id);
  const consent=visualDayEnd?"visual-day-v1":"consent";
  const expires=visualDayEnd??((issued:number)=>issued+consentWindow);
  if(!/^[a-f0-9]{64}$/.test(owner)||secret.length<24)throw Error("unavailable");
  const material=await crypto.subtle.importKey("raw",encoder.encode(secret),"HKDF",false,["deriveKey"]);
  const aes=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:encoder.encode(owner),info:encoder.encode(root)},
    material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  async function seal(body:Uint8Array,context:string){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(context)},aes,new Uint8Array(body));
    const out=new Uint8Array(data.byteLength+12);
    out.set(iv);out.set(new Uint8Array(data),12);
    return out;
  }
  async function decode(body:Uint8Array,context:string){
    return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:body.slice(0,12),additionalData:encoder.encode(context)},aes,body.slice(12)));
  }
  return {
    async arm(now=Date.now()){
      const bytes=await seal(encoder.encode(String(now)),consent);
      return {scope:owner,grant:btoa(String.fromCharCode(...bytes)),until:expires(now)};
    },
    async authorized(token:string,now=Date.now()){
      try{
        if(!token||token.length>120)return false;
        const issued=Number(new TextDecoder().decode(await decode(Uint8Array.from(atob(token),v=>v.charCodeAt(0)),consent)));
        return issued<=now&&now<expires(issued)?issued:0;
      }catch{return 0;}
    },
    async store(e:Entry,bytes:Uint8Array,now=Date.now(),customMetadata?:Record<string,string>){
      if(!valid(e,now))return false;
      const path=key(e,owner);
      return !!await bucket.put(path,await seal(bytes,path),{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{cacheControl:"private, no-store"},...(customMetadata?{customMetadata}:{})});
    },
    async open(e:Entry,now=Date.now()){
      if(!valid(e,now))return null;
      const path=key(e,owner),obj=await bucket.get(path);
      return obj?decode(new Uint8Array(await obj.arrayBuffer()),path):null;
    },
    async remove(e:Entry,now=Date.now()){
      if(!valid(e,now))return false;
      await bucket.delete(key(e,owner));
      return true;
    },
    // Notas del propietario (p. ej. su autorización), cifradas y fuera de las carpetas por día.
    async note(name:string,text?:string){
      const path=root+"note/"+owner+"/"+name;
      if(text!==undefined){await bucket.put(path,await seal(encoder.encode(text),path));return text;}
      const obj=await bucket.get(path);
      return obj?new TextDecoder().decode(await decode(new Uint8Array(await obj.arrayBuffer()),path)):null;
    },
    async dropNote(name:string){await bucket.delete(root+"note/"+owner+"/"+name);},
    async list(now=Date.now()){
      const entries:(Entry&{meta?:Record<string,string>})[]=[];
      for(let i=0;i<=keep/86400000+1;i++){
        const p=prefix(now+60000-i*86400000,owner);
        let cursor:string|undefined;
        do{
          const page:R2Objects=await bucket.list({prefix:p,cursor,limit:500,...(space===incidents?{}:{include:["customMetadata" as const]})});
          for(const obj of page.objects){
            const tail=obj.key.slice(p.length);
            const e={id:tail.slice(14),at:Number(tail.slice(0,13))};
            if(valid(e,now)&&obj.key===key(e,owner))entries.push(space===incidents?e:{...e,meta:obj.customMetadata});
          }
          cursor=page.truncated?page.cursor:undefined;
        }while(cursor);
        if(entries.length>=most)break;
      }
      return {scope:owner,entries:entries.sort((a,b)=>b.at-a.at).slice(0,most)};
    }
  };
}

// Las claves se ordenan por día UTC. Si una página contiene objetos aún vigentes,
// se recorren igualmente los demás propietarios del día de corte.
export async function purgeVoiceIncidents(bucket:R2Bucket,now=Date.now(),{root,keep}:Space=incidents){
  const cutoff=now-keep,until=root+day(cutoff+86400000)+"/";
  let cursor:string|undefined;
  do{
    const page:R2Objects=await bucket.list({prefix:root,cursor,limit:500});
    const keys:string[]=[];
    for(const obj of page.objects){
      if(obj.key>=until)break;
      const [date,scope,tail,extra]=obj.key.slice(root.length).split("/");
      if(extra!==undefined||!tail||!/^[a-f0-9]{64}$/.test(scope))continue;
      const e={at:Number(tail.slice(0,13)),id:tail.slice(14)};
      if(e.at<=cutoff&&evidenceId(e.id)&&day(e.at)===date&&keyOf(root,e,scope)===obj.key)keys.push(obj.key);
    }
    if(keys.length)await bucket.delete(keys);
    cursor=page.truncated&&page.objects.at(-1)!.key<until?page.cursor:undefined;
  }while(cursor);
}
