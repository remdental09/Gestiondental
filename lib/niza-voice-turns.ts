import {HANGUP_GAP_MS} from "./live-hangup.ts";
import type {IntentMonitor} from "./niza-intent.ts";
import type {Operation} from "./niza-operations.ts";

type Mode=Operation["mode"];
type Message=Record<string,unknown>;
const key=(v:unknown)=>typeof v==="string"&&v.length<=160?v:"";
function remember(map:Map<string,number>,id:string,n:number){
  if(!id)return;
  map.set(id,n);
  if(map.size>128)map.delete(map.keys().next().value!);
}

// Observador de la conexión. No modifica el turno que autoriza acciones ni envía
// palabras, identificadores del proveedor o argumentos al servidor de diagnóstico.
export class VoiceTurns{
  private intent:IntentMonitor;
  private seq=0;
  private buffer="";
  private final=false;
  private spoken=false;
  private fresh=false;
  private stopped=false;
  private replied=false;
  private hasCall=false;
  private lastAt=0;
  private endMs?:number;
  private item="";
  private items=new Map<string,number>();
  private calls=new Map<string,number>();
  private replies=new Map<string,number>();
  private events=new Map<string,number>();
  private clear?:ReturnType<typeof setTimeout>;
  constructor(intent:IntentMonitor){this.intent=intent;}
  private next(mode:Mode){
    this.seq++;
    this.buffer="";this.item="";this.endMs=undefined;this.lastAt=0;
    this.spoken=this.fresh=this.stopped=this.final=this.replied=this.hasCall=false;
    this.intent.begin(this.seq,mode);
  }
  event(raw:Message,mode:Mode,boundary?:boolean){
    try{
      if(mode==="text")return;
      const m=raw.type==="response.event"?raw.event as Message:raw;
      if(!m||typeof m.type!=="string")return;
      if(m.type==="input_audio_buffer.speech_started"){this.fresh=true;return;}
      if(m.type==="input_audio_buffer.speech_stopped"){this.stopped=true;return;}
      if(m.type==="response.created"||m.type==="response.done"){
        const id=key((m.response as Message)?.id??m.response_id);
        if(!id)return;
        if(m.type==="response.created"){
          if(this.spoken&&!this.fresh&&this.intent.active(this.seq)){
            remember(this.replies,id,this.seq);
            this.intent.response(this.seq,id,true);
          }
        }else{
          const owner=this.replies.get(id);
          if(owner!==undefined)this.intent.response(owner,id,false);
        }
        return;
      }
      if(m.type.startsWith("session.output_transcript.")){
        if(this.spoken)this.replied=true;
        return;
      }
      if(!/^(session\.input_transcript|conversation\.item\.input_audio_transcription)\.(delta|done|completed)$/.test(m.type))return;
      const id=key(m.event_id),item=key(m.item_id);
      const eventId=id?m.type+":"+id:"";
      if(eventId&&this.events.has(eventId))return;
      remember(this.events,eventId,this.seq);
      const done=!m.type.endsWith(".delta");
      const value=done?m.transcript??m.text:m.delta;
      const text=typeof value==="string"?value:"";
      const words=/[\p{L}\p{N}]/u.test(text);
      const known=this.items.get(item);
      if(known!==undefined&&(known!==this.seq||this.final)){
        if(done&&words&&known!==this.seq)this.intent.observedFinal(known,text);
        return;
      }
      if(!words&&(!this.spoken||this.fresh||this.final))return;
      const now=performance.now();
      const gap=typeof m.start_ms==="number"&&this.endMs!==undefined?
        m.start_ms-this.endMs>HANGUP_GAP_MS:now-this.lastAt>HANGUP_GAP_MS;
      const distinct=!!(item&&this.item&&item!==this.item);
      if(done&&this.final&&!this.fresh&&!distinct&&!this.replied&&!gap&&text.trim()===this.buffer.trim())return;
      // El ejecutor conoce el límite aceptado. El observador nunca concede autorización.
      if(!this.seq||!this.intent.active(this.seq)||this.fresh||this.spoken&&(distinct||this.final||
        known===undefined&&(boundary??(!done&&(this.stopped||this.replied||gap)))))this.next(mode);
      this.fresh=this.stopped=this.replied=false;
      if(item){this.item=item;remember(this.items,item,this.seq);}
      this.lastAt=now;
      this.endMs=typeof m.end_ms==="number"?m.end_ms:undefined;
      this.buffer=(done&&words?text:this.buffer+(done?"":text)).slice(-4000);
      this.spoken=true;
      this.final=done;
      clearTimeout(this.clear);
      this.clear=setTimeout(()=>{this.buffer="";},45000);
      if(done)this.intent.heard(this.seq,mode,this.buffer);
      else this.intent.preview(this.seq,mode,this.buffer);
      return {turn:this.seq,text:this.buffer,final:done};
    }catch{/* Un evento incompleto no interrumpe la voz. */}
  }
  // El audio de salida puede llegar después de otra entrada. La identidad
  // del proveedor se usa solo en memoria y nunca modifica la ejecución.
  reply(raw:Message,text:string){
    const owner=this.replies.get(key(raw.response_id));
    const call=this.calls.get(key(raw.call_id));
    if(owner!==undefined&&call!==undefined&&owner!==call)return;
    this.intent.reply(text,false,owner??call);
  }
  // Fijar el turno al recibir la llamada, antes de esperar la cola o una subacción.
  bind(raw:Message,mode:Mode){
    if(mode==="text")return;
    const inner=raw.event as Message|undefined;
    const id=key(inner?.response_id??raw.response_id);
    const owner=this.replies.get(id);
    const call=key(((inner??raw).item as Message|undefined)?.call_id);
    if(owner!==undefined){remember(this.calls,call,owner);return owner;}
    // Si ya terminó un ruido sin palabras, conservar la orden en curso.
    const pending=this.fresh&&!(this.stopped&&this.spoken&&!this.hasCall);
    if(!this.seq||pending||!this.intent.active(this.seq)||!this.spoken&&id&&this.hasCall)this.next(mode);
    remember(this.replies,id,this.seq);
    remember(this.calls,call,this.seq);
    this.hasCall=true;
    return this.seq;
  }
  stop(){
    clearTimeout(this.clear);
    this.buffer="";this.item="";
    this.items.clear();this.events.clear();this.calls.clear();this.replies.clear();
  }
}

