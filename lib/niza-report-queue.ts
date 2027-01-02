import {needsEvidence} from "./niza-audio-incident.ts";
import {libraryEvent} from "./niza-voice-library.ts";
import {issues, type Operation} from "./niza-operations.ts";
import {maxBatchBytes,maxBatchSize,validClientOperation} from "./niza-operation-input.ts";

const key="speakdent.operations.v1";
const maxPending=512;
const encoder=new TextEncoder();
export type Ack=Pick<Operation,"id"|"result">;
type Delivery=boolean|Ack[];
type Entry={
  event:Operation;
  id:string;
  result:Operation["result"];
  json:string;
  bytes:number;
  confirm?:(ok:boolean)=>void;
};

// Solo el objeto observado en esta pestaña puede obtener el recibo que habilita
// su grabación. Restaurar el JSON no restaura ni esta asociación ni el propietario.
const receipts=new WeakMap<Operation,Promise<boolean>>();
export const operationReceipt=(event:Operation)=>receipts.get(event);
export function recordingReceipts(main:Operation,linked:Operation[]){
  return Promise.all([main,...linked].map(operationReceipt)).then(acks=>acks.every(ok=>ok===true));
}

export function isTechnicalFailure(event:Operation){
  return (issues.includes(event.result)||event.result==="correction")&&
    event.signal!=="human_stop"&&event.signal!=="record_stop";
}

function needsReceipt(event:Operation){
  return event.tool.startsWith("stall_")||isTechnicalFailure(event)||needsEvidence(event)||
    libraryEvent(event)||event.mode!=="text"&&event.result==="running";
}

/** Conserva el orden por UUID. Un acuse tardío de inicio no consume su desenlace. */
export class ReportQueue {
  private pending=new Map<string,Entry>();
  private sending?:Entry[];
  private retry?:ReturnType<typeof setTimeout>;
  private stopped=false;
  private delay=1500;
  private store?:Pick<Storage,"getItem"|"setItem">;
  private send:(batch:Operation[])=>Promise<Delivery>;

  constructor(send:(batch:Operation[])=>Promise<Delivery>,store?:Pick<Storage,"getItem"|"setItem">){
    this.send=send;
    this.store=store;
    try {
      const saved=JSON.parse(store?.getItem(key)||"[]");
      if(Array.isArray(saved))for(const entry of saved)this.enqueue(entry,false);
    }catch{/* Una cola ilegible se descarta. */}
    this.persist();
  }

  private persist(){
    if(!this.store)return;
    try{
      // Mantener el formato v1 sin volver a serializar todas las trazas al agregar una.
      this.store.setItem(key,"["+Array.from(this.pending.values(),item=>item.json).join(",")+"]");
    }catch{/* El teléfono puede denegar almacenamiento. */}
  }

  private retire(item:Entry){
    this.pending.delete(item.id);
    if(!this.sending?.includes(item))item.confirm?.(false);
  }

  private enqueue(event:unknown,live:boolean){
    if(!validClientOperation(event))return false;
    const json=JSON.stringify(event),bytes=encoder.encode(json).byteLength;
    if(bytes+2>maxBatchBytes)return false;
    const previous=this.pending.get(event.id);
    if(previous?.event===event&&previous.json===json)return false;
    if(previous)this.retire(previous);
    if(this.pending.size>=maxPending)this.retire(this.pending.values().next().value!);
    const entry:Entry={event,id:event.id,result:event.result,json,bytes};
    if(live&&needsReceipt(event))receipts.set(event,new Promise(resolve=>{entry.confirm=resolve;}));
    this.pending.set(event.id,entry);
    return true;
  }

  push(event:Operation){
    if(!this.enqueue(event,true))return;
    this.persist();
    void this.flush();
  }

  private batch(){
    const batch:Entry[]=[];
    let size=2,removed=false;
    for(const item of this.pending.values()){
      if(!validClientOperation(item.event)||JSON.stringify(item.event)!==item.json){
        this.retire(item);
        removed=true;
        continue;
      }
      size+=item.bytes+(batch.length?1:0);
      if(size>maxBatchBytes)break;
      batch.push(item);
      if(batch.length===maxBatchSize)break;
    }
    if(removed)this.persist();
    return batch;
  }

  private acknowledge(batch:Entry[],ack:Delivery){
    let missing=false;
    for(const item of batch){
      const accepted=ack===true||Array.isArray(ack)&&ack.some(v=>v?.id===item.id&&v.result===item.result);
      const current=this.pending.get(item.id)===item;
      if(accepted||!current)item.confirm?.(accepted&&Array.isArray(ack));
      if(!current||!ack)continue;
      this.pending.delete(item.id);
      if(!accepted){
        this.pending.set(item.id,item);
        missing=true;
      }
    }
    if(ack)this.persist();
    return !!ack&&!missing;
  }

  async flush(){
    this.stopped=false;
    if(this.sending)return;
    clearTimeout(this.retry);
    try{
      while(this.pending.size&&!this.stopped){
        const batch=this.batch();
        if(!batch.length)break;
        this.sending=batch;
        let ack:Delivery=false;
        try{ack=await this.send(batch.map(item=>item.event));}
        catch{/* Reintentar solo la entrega de diagnóstico. */}
        this.sending=undefined;
        if(!this.acknowledge(batch,ack))break;
        this.delay=1500;
      }
    }finally{
      this.sending=undefined;
      if(!this.stopped&&this.pending.size){
        this.retry=setTimeout(()=>void this.flush(),this.delay);
        this.delay=Math.min(this.delay*2,60000);
      }
    }
  }

  stop(){this.stopped=true;clearTimeout(this.retry);}
}
