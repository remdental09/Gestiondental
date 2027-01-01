import {perioGate} from "./perio-handoff.ts";
import { operationReceipt, periodontalObservation } from "./niza-operation-client.ts";
import { libraryPermit, uploadIncident } from "./niza-audio-capture.ts";
import { libraryEndpoint } from "./niza-voice-library.ts";
import { packRecording } from "./niza-audio-incident.ts";
import { recoveryWave } from "./niza-transcript-recovery.ts";

export class PerioSession {
  readonly flow=crypto.randomUUID();
  private readonly started=Date.now();
  private readonly controller=new AbortController();
  private permit:Awaited<ReturnType<typeof libraryPermit>>;
  private closed=false;
  constructor(){
    this.note("claim");this.note(perioGate(true));
    void libraryPermit(this.controller.signal).then(p=>{if(!this.closed)this.permit=p;}).catch(()=>{});
  }
  note(stage:ReturnType<typeof perioGate>|"claim"|"return"|"capture"|"no_final"|"noise"|"silence"|"count"|"resume"|"retry"|"recovered"){
    if(!this.closed)periodontalObservation(this.flow,`audio_perio_${stage}`,Date.now()-this.started);
  }
  close(){
    if(this.closed)return;
    this.note("return");this.note(perioGate(false));
    this.closed=true;
    this.controller.abort();
    this.permit=undefined;
  }
  // Se decide ANTES de iniciar cada fragmento. Un permiso posterior no lo habilita.
  sample(){
    const grant=this.permit;
    if(!grant||this.closed||grant.until<=Date.now())return;
    return async (audio:Blob,words:string,guide?:import('./perio-trace.ts').GuideTrace)=>{
      let saved=false;
      try{
        if(this.closed||grant.until<=Date.now()||!audio.size||audio.size>2000000)return;
        const event=periodontalObservation(this.flow,"audio_perio_sample");
        if(!event)return;
        const decoded=await new OfflineAudioContext(1,1,16000).decodeAudioData(await audio.arrayBuffer());
        if(decoded.sampleRate!==16000||decoded.duration>15||!decoded.length)return;
        const samples=Int16Array.from(decoded.getChannelData(0),x=>Math.round(Math.max(-1,Math.min(1,x))*32767));
        const body=packRecording({event,guide,live:words.slice(0,4000),final:!!words,model:"",reference:"",origin:"",question:"",offer:""},
          {order:recoveryWave([samples],samples.length)});
        const ok=await uploadIncident(grant,operationReceipt(event),body,AbortSignal.timeout(50000),libraryEndpoint);
        saved=ok;return ok;
      }catch{return false;}finally{periodontalObservation(this.flow,saved?"audio_perio_archived":"audio_perio_unavailable");}
    };
  }
}
