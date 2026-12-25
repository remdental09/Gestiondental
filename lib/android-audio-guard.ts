export function androidHandsFree(ua: string, floating: boolean, chat: boolean) {
  return floating && !chat && /Android/i.test(ua);
}

// Supervisor de la sesión existente. Los contadores RTP acreditan transporte, no que se oyó el altavoz.
export type AudioNotice = "mic" | "voice" | "connection" | null;
export const audioStages = {
  audio_mic_missing:"Pista de micrófono ausente o terminada",
  audio_mic_muted:"Micrófono silenciado por el sistema",
  audio_mic_rtp:"Entrada RTP sin avance pese a detectar voz",
  audio_output_missing:"Pista remota o reproductor ausente",
  audio_output_paused:"Reproducción pausada",
  audio_output_muted:"Salida directa silenciada o sin volumen",
  audio_output_track:"Pista de voz remota interrumpida",
  audio_output_rtp:"Salida RTP sin avance durante la respuesta",
  audio_output_clock:"Reproductor sin avance durante la respuesta",
  audio_connection:"Conexión WebRTC interrumpida",
  audio_input_packets:"Se observó transporte RTP de entrada",
  audio_output_packets:"Se observó transporte RTP de salida",
  audio_input_delta:"Fragmento de transcripción recibido",
  audio_input_final:"Evento final de transcripción recibido",
  audio_recovery_requested:"Rescate de transcripción del turno solicitado",
  audio_recovery_completed:"Transcripción completa recuperada del audio",
  audio_recovery_unresolved:"Rescate de transcripción sin evidencia suficiente",
  audio_recovery_busy:"Transcriptor ocupado (HTTP 429, reserva activa)",
  audio_recovery_quota:"Límite diario de transcripción (HTTP 429)",
  audio_recovery_timeout:"Plazo de transcripción agotado",
  audio_recovery_cancelled:"Rescate cancelado sin reutilizar el turno",
  audio_recovery_auth:"Autenticación u origen del rescate rechazado (HTTP 401/403)",
  audio_recovery_invalid:"Audio o formato de solicitud rechazado (HTTP 400/413/415)",
  audio_recovery_provider:"Transcriptor no pudo completar el audio (HTTP 502)",
  audio_recovery_service:"Servicio de transcripción no disponible (HTTP 503)",
  audio_recovery_http:"Otro rechazo HTTP del rescate",
  audio_recovery_network:"Conexión del rescate interrumpida",
  audio_recovery_format:"Respuesta de transcripción vacía o ilegible",
  audio_recovery_incompatible:"Transcripción recuperada incompatible con el turno",
  audio_output_generated:"Evento de respuesta de voz recibido",
  audio_stats_unavailable:"Estadísticas de audio no disponibles",
} as const;
export type AudioStage = keyof typeof audioStages;
export type AudioCode = "ok" | "failed" | "uncertain";
export type RtpSample = { sent?:number; received?:number; energy?:number };
// Usar solo audio, sin SSRC, identificadores, direcciones IP ni valores de texto.
export function audioRtpSample(stats: Iterable<Record<string,unknown>>): RtpSample {
  const result:RtpSample={};
  for(const row of stats){
    if((row.kind??row.mediaType)!=="audio")continue;
    const add=(key:keyof RtpSample,value:unknown)=>{
      if(typeof value==="number"&&Number.isFinite(value)&&value>=0)result[key]=(result[key]??0)+value;
    };
    if(row.type==="outbound-rtp")add("sent",row.packetsSent);
    if(row.type==="inbound-rtp")add("received",row.packetsReceived);
    if(row.type==="media-source")add("energy",row.totalAudioEnergy);
  }
  return result;
}
export function androidAudioGuard(env: {
  active: () => boolean;
  mic: () => MediaStreamTrack | null;
  audio: () => HTMLAudioElement | null;
  replace: () => Promise<boolean>;
  notify: (notice: AudioNotice) => void;
  expectedOutput?:()=>boolean;
  connection?:()=>RTCPeerConnectionState|undefined;
  sample?:()=>Promise<RtpSample>;
  report?:(stage:AudioStage,code:AudioCode)=>void;
  restoreOutput?:(fault?:AudioStage)=>void;
  ready?:(ready:boolean)=>void;
  amplified?:()=>boolean;
  /** Límite de una avería persistente; el panel decide si puede cerrar sin interrumpir trabajo. */
  stalled?:(notice:Exclude<AudioNotice,null>)=>void;
}) {
  let stopped=false, replacing=false, sampling=false, generation=0;
  let ready=false;
  let previous:AudioNotice=null, issue:AudioStage|undefined, count=0, attempted=false;
  let lastSample:RtpSample|undefined, current:RtpSample|undefined;
  let lastClock:number|undefined, clockStall=0, inboundStall=0, outboundStall=0;
  const reported=new Set<string>();
  const active=()=>!stopped&&env.active();
  const report=(stage:AudioStage,code:AudioCode)=>{
    const k=stage+":"+code;
    if(reported.has(k))return;
    reported.add(k);env.report?.(stage,code);
  };
  const play=()=>{
    try{env.restoreOutput?.(issue);}catch{/* Una API de audio ausente no debe interrumpir la sesión. */}
    const audio=env.audio();
    if(audio?.srcObject&&audio.paused){try{void audio.play().catch(()=>undefined);}catch{/* Se conserva la falla visible. */}}
  };
  const replace=()=>{
    if(replacing)return;
    replacing=true;
    void env.replace().catch(()=>false).finally(()=>{replacing=false;});
  };
  const reset=()=>{
    generation++; current=lastSample=undefined; lastClock=undefined;
    inboundStall=outboundStall=clockStall=0; issue=undefined;count=0;attempted=false;
  };
  function sample(){
    if(!env.sample||sampling)return;
    sampling=true;const version=generation;
    void env.sample().then(value=>{
      if(active()&&generation===version){current=value;
        if(value.sent===undefined&&value.received===undefined)report("audio_stats_unavailable","uncertain");
      }
    },()=>{if(active()&&generation===version)report("audio_stats_unavailable","uncertain");}).finally(()=>{sampling=false;});
  }
  let element:HTMLAudioElement|null=null, source:unknown, micTrack:MediaStreamTrack|null=null;
  function check(){
    if(!active()){reset();if(ready){ready=false;env.ready?.(false);}if(previous!==null){previous=null;env.notify(null);}return;}
    const audio=env.audio(),mic=env.mic();
    if(audio!==element||audio?.srcObject!==source||mic!==micTrack){
      // Una pista nueva puede tener sus propios contadores desde cero.
      if(mic!==micTrack){generation++;current=lastSample=undefined;outboundStall=0;}
      if(audio!==element||audio?.srcObject!==source){lastClock=undefined;clockStall=inboundStall=0;}
      element=audio;source=audio?.srcObject;micTrack=mic;
    }
    const expected=env.expectedOutput?.()??false;
    const advanced=(n:number|undefined,p:number|undefined)=>n!==undefined&&p!==undefined&&n>p;
    const stagnant=(n:number|undefined,p:number|undefined)=>n!==undefined&&p!==undefined&&n===p;
    if(current&&current!==lastSample){
      if(advanced(current.sent,lastSample?.sent)||Number(current.sent)>0)report("audio_input_packets","ok");
      if(advanced(current.received,lastSample?.received)||Number(current.received)>0)report("audio_output_packets","ok");
      outboundStall=mic?.enabled&&advanced(current.energy,lastSample?.energy)&&stagnant(current.sent,lastSample?.sent)?outboundStall+1:0;
      inboundStall=expected&&stagnant(current.received,lastSample?.received)?inboundStall+1:0;
      lastSample=current;
    }
    if(!expected)inboundStall=clockStall=0;
    const clock=audio?.currentTime;
    if(expected&&typeof clock==="number"&&!audio?.paused&&stagnant(clock,lastClock))clockStall++;
    else clockStall=0;
    lastClock=clock;sample();
    const remote=(audio?.srcObject as MediaStream|null)?.getAudioTracks?.();
    const conn=env.connection?.();
    let fault:AudioStage|undefined, notice:AudioNotice=null;
    if(conn==="failed"||conn==="disconnected"||conn==="closed"){fault="audio_connection";notice="connection";}
    else if(!mic||mic.readyState==="ended"){fault="audio_mic_missing";notice="mic";}
    else if(mic.enabled&&mic.muted){fault="audio_mic_muted";notice="mic";}
    else if(mic.enabled&&outboundStall>=3){fault="audio_mic_rtp";notice="mic";}
    else if(!audio?.srcObject){fault="audio_output_missing";notice="voice";}
    else if(audio.paused){fault="audio_output_paused";notice="voice";}
    else if((audio.muted||audio.volume===0)&&!env.amplified?.()){fault="audio_output_muted";notice="voice";}
    else if(remote&&(remote.length===0||remote.every(t=>t.readyState==="ended"||!t.enabled||expected&&t.muted))){fault="audio_output_track";notice="voice";}
    else if(inboundStall>=3){fault="audio_output_rtp";notice="voice";}
    else if(clockStall>=3&&!env.amplified?.()){fault="audio_output_clock";notice="voice";}
    if(issue!==fault){
      if(issue&&count>=threshold(issue))report(issue,"ok");
      issue=fault;count=0;attempted=false;
    }
    const limit=fault?threshold(fault):0;
    if(fault){
      count++;
      if(count>=limit-1&&!attempted){
        attempted=true;
        if(notice==="mic")replace();
        else if(notice==="voice")play();
      }
      if(count>=limit)report(fault,"failed");
      if(count>=30&&notice)env.stalled?.(notice);
    }
    if(ready!==!fault){ready=!fault;env.ready?.(ready);}
    const visible=fault&&count>=limit?notice:null;
    if(visible!==previous){env.notify(previous=visible);}
  }
  function threshold(stage:AudioStage){return stage==="audio_output_paused"?3:stage==="audio_output_missing"?6:4;}
  function retry(){
    if(!active())return;
    if(previous==="mic")replace();
    else if(previous==="voice")play();
  }
  return {check,retry,stop(){stopped=true;generation++;}};
}
