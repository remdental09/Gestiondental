export function androidHandsFree(ua: string, floating: boolean, chat: boolean) {
  return floating && !chat && /Android/i.test(ua);
}

// Supervisor de la sesión existente. Los contadores RTP acreditan transporte, no que se oyó el altavoz.
export type AudioNotice = "mic" | "voice" | "connection" | null;
export const audioStages = {
  audio_perio_waiting:"Niza en espera con ambas pistas desactivadas",
  audio_perio_overlap:"Pista de Niza activa durante la cesión",
  audio_perio_unknown:"Sin evidencia de ambas pistas",
  audio_perio_back:"Niza recuperó ambas pistas",
  audio_perio_held:"Niza conserva alguna pista desactivada",
  audio_perio_offline:"Niza sin conexión de voz",
  audio_perio_archived:"Audio periodontal guardado en Simulación",
  audio_perio_unavailable:"No se pudo archivar la respuesta periodontal",
  audio_perio_claim:"La guía periodontal tomó la voz",
  audio_perio_return:"La guía periodontal liberó la voz",
  audio_perio_capture:"Captura periodontal iniciada",
  audio_perio_no_final:"Voz sin transcripción final",
  audio_perio_silence:"Sin voz detectada",
  audio_perio_noise:"El navegador no identificó palabras",
  audio_perio_count:"Cantidad de valores incompatible",
  audio_perio_resume:"Guía reanudada",
  audio_perio_retry:"Repetición necesaria",
  audio_perio_recovered:"Respuesta recuperada",
  audio_perio_sample:"Respuesta de la guía periodontal",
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
  audio_recovery_no_speech:"El transcriptor devolvió texto vacío (HTTP 422)",
  audio_recovery_provider:"Error de transcripción sin causa confirmada (HTTP 502)",
  audio_recovery_service:"Servicio de transcripción no disponible (HTTP 503)",
  audio_recovery_http:"Otro rechazo HTTP del rescate",
  audio_recovery_network:"Conexión del rescate interrumpida",
  audio_recovery_format:"Respuesta de transcripción vacía o ilegible",
  audio_recovery_incompatible:"Transcripción recuperada incompatible con el fragmento de voz",
  audio_recovery_unbound:"Texto compatible, pero no se pudo vincular al turno y la pregunta vigentes",
  audio_output_generated:"Evento de salida de Live (audio o transcripción)",
  audio_greeting_retry:"Saludo sin señal, se volvió a pedir a Live",
  audio_greeting_stalled:"Llegó la voz del saludo y el teléfono no la reprodujo",
  audio_greeting_verified:"Señal de salida detectada antes de la primera intervención",
  audio_greeting_missing:"Sin señal de voz antes de la primera intervención",
  audio_capture_suspended:"Captura de respaldo suspendida en el navegador",
  audio_capture_resumed:"Captura de respaldo reanudada",
  audio_library_ready:"Permiso de grabación activo en el panel",
  audio_library_unavailable:"No se pudo comprobar el permiso de grabación",
  audio_library_off:"Grabación de órdenes desactivada",
  audio_library_context:"Web Audio no disponible para grabar la orden",
  audio_library_interrupted:"Pista del micrófono interrumpida antes de vincular la voz",
  audio_library_mixed:"Sin voz aislada tras solapamiento de audio",
  audio_library_expired:"El segmento ya había vencido al recibir las palabras",
  audio_library_context_change:"Grabación descartada por cambio de ficha",
  audio_library_capacity:"Se agotó el espacio de turnos pendientes",
  audio_library_no_words:"Operación sin turno de voz vinculado",
  audio_library_assigned:"El segmento disponible ya pertenece a otro turno",
  audio_capture_early:"Inicio de voz anterior a la ventana de captura",
  audio_capture_output:"Salida de Niza durante la captura",
  audio_capture_short:"Voz insuficiente para recuperar la orden",
  audio_capture_limit:"Se alcanzó la duración máxima de captura",
  audio_capture_interrupted:"Se interrumpió la captura de respaldo",
  audio_capture_turn:"Cambió la intervención durante la captura",
  audio_library_no_clip:"Operación sin audio aislado del mismo turno",
  audio_library_receipt:"Falta el acuse de la operación para guardar la grabación",
  audio_library_upload:"No se confirmó la entrega de la grabación",
  audio_library_linked:"Evaluación tardía vinculada a la grabación confirmada del mismo turno",
  audio_library_saved:"Grabación vinculada a las operaciones del turno",
  audio_capture_cut:"Captura descartada al cambiar de turno o interrumpirse el audio",
  audio_capture_overlap:"Captura descartada por solapamiento con la salida",
  audio_greeting_sent:"Solicitud de saludo con reproductor activo",
  audio_greeting_skipped:"Se omitió el saludo porque ya comenzó la conversación",
  audio_output_play:"Inicio de reproducción en el navegador",
  audio_output_denied:"El navegador bloqueó la reproducción automática",
  audio_output_signal:"Se midió energía en el audio recibido",
  audio_output_silent:"Llegaron muestras sin señal apreciable tras la respuesta",
  audio_signal_unknown:"No hay medición suficiente de la señal recibida",
  audio_halo_signal:"El analizador del halo detectó señal",
  audio_halo_inactive:"Analizador del halo suspendido o no disponible",
  audio_halo_unconfirmed:"Señal recibida sin actividad del halo",
  audio_output_rebind:"Reactivación de la salida local solicitada",
  audio_output_recovered:"Se detectó señal tras reactivar la salida",
  audio_stats_unavailable:"Estadísticas de audio no disponibles",
  audio_measure_packets:"Paquetes de voz recibidos",
  audio_measure_bytes:"Bytes de voz recibidos",
  audio_measure_lost:"Paquetes de voz perdidos en la red",
  audio_measure_discarded:"Paquetes de voz descartados por el teléfono",
  audio_measure_played:"Audio entregado al reproductor (ms)",
  audio_measure_concealed:"Audio rellenado por falta de paquetes (ms)",
  audio_measure_silence:"Relleno en silencio (ms)",
  audio_measure_energy:"Energía recibida (millonésimas)",
  audio_measure_sent:"Paquetes del micrófono enviados",
} as const;
export type AudioStage = keyof typeof audioStages;
export type AudioMeasure = Extract<AudioStage,`audio_measure_${string}`>;
/** Contadores numéricos para saber si la voz llegó vacía o si el teléfono la descartó. Sin audio, texto ni identificadores. */
export function audioMeasures(stats: Iterable<Record<string,unknown>>): Partial<Record<AudioMeasure,number>> {
  const result:Partial<Record<AudioMeasure,number>>={};
  const put=(key:AudioMeasure,value:unknown,scale=1)=>{
    if(typeof value!=="number"||!Number.isFinite(value*scale))return;
    result[key]=Math.min(300_000,(result[key]??0)+Math.max(0,Math.round(value*scale)));
  };
  for(const row of stats){
    if((row.kind??row.mediaType)!=="audio")continue;
    if(row.type==="outbound-rtp")put("audio_measure_sent",row.packetsSent);
    if(row.type!=="inbound-rtp")continue;
    put("audio_measure_packets",row.packetsReceived);
    put("audio_measure_bytes",row.bytesReceived);
    put("audio_measure_lost",row.packetsLost);
    put("audio_measure_discarded",row.packetsDiscarded);
    put("audio_measure_played",row.totalSamplesDuration,1000);
    put("audio_measure_energy",row.totalAudioEnergy,1_000_000);
    // Las muestras se pasan a tiempo con la frecuencia que declara el propio navegador.
    const samples=Number(row.totalSamplesReceived),ms=samples>0?Number(row.totalSamplesDuration)*1000/samples:NaN;
    put("audio_measure_concealed",row.concealedSamples,ms);
    put("audio_measure_silence",row.silentConcealedSamples,ms);
  }
  return result;
}
export type AudioCode = "ok" | "failed" | "uncertain";
export type RtpSample = { sent?:number; received?:number; energy?:number; remoteEnergy?:number; remoteDuration?:number };
// Usar solo audio, sin SSRC, identificadores, direcciones IP ni valores de texto.
export function audioRtpSample(stats: Iterable<Record<string,unknown>>): RtpSample {
  const result:RtpSample={};
  for(const row of stats){
    if((row.kind??row.mediaType)!=="audio")continue;
    const add=(key:keyof RtpSample,value:unknown)=>{
      if(typeof value==="number"&&Number.isFinite(value)&&value>=0)result[key]=(result[key]??0)+value;
    };
    if(row.type==="outbound-rtp")add("sent",row.packetsSent);
    if(row.type==="inbound-rtp"){
      add("received",row.packetsReceived);
      add("remoteEnergy",row.totalAudioEnergy);
      add("remoteDuration",row.totalSamplesDuration);
    }
    if(row.type==="media-source")add("energy",row.totalAudioEnergy);
  }
  return result;
}
type OutputState={now:number;responseAt:number;haloAt:number;haloRunning:boolean};

// La salida puede terminar antes del primer sondeo. Conservar la ventana de la
// respuesta aunque llegue «done». Nunca usar paquetes solos como señal acústica.
function outputProbe(report:(stage:AudioStage,code:AudioCode)=>void){
  let seen=0, pending=0, signalAt=0, silenceSince=0, measuredAt=0;
  let repairedAt=0, haloRepairAt=0;
  function reset(at:number){
    seen=at;pending=signalAt=silenceSince=measuredAt=repairedAt=haloRepairAt=0;
  }
  function withdraw(){
    pending=repairedAt=0;
  }
  function observe(state:OutputState,next?:RtpSample,prev?:RtpSample){
    const {now,responseAt,haloAt}=state;
    if(haloAt>0)report("audio_halo_signal","ok");
    if(next?.remoteEnergy!==undefined&&next.remoteDuration!==undefined){
      const energy=next.remoteEnergy-(prev?.remoteEnergy??0);
      const duration=next.remoteDuration-(prev?.remoteDuration??0);
      // RMS de intervalo, no energía histórica acumulada. Un reinicio de
      // contadores o una lectura perdida no cuenta como silencio.
      if(duration>0&&energy>=0&&(!prev||prev.remoteEnergy!==undefined&&prev.remoteDuration!==undefined)){
        if(energy>duration*0.000001){
          signalAt=now;silenceSince=0;report("audio_output_signal","ok");
        }else if(prev&&Number(next.received)>Number(prev.received)){
          if(!silenceSince||now-measuredAt>2200)silenceSince=now;
          measuredAt=now;
        }else silenceSince=0;
      }else silenceSince=0;
    }
    if(!responseAt)withdraw();
    if(repairedAt&&Math.max(signalAt,haloAt)>repairedAt){
      repairedAt=0;report("audio_output_recovered","ok");
    }
    if(responseAt>seen){
      if(!pending&&now-responseAt<5000)pending=responseAt;
      seen=responseAt;
    }
    if(!pending||now-pending<4000)return;
    const start=pending;pending=0;
    if(now-start>5500||haloAt>0&&haloAt>=start-750)return;
    if(signalAt>0&&signalAt>=start-750){
      if(haloRepairAt&&now-haloRepairAt<10000)return;
      haloRepairAt=now;
      const stage=state.haloRunning?"audio_halo_unconfirmed":"audio_halo_inactive";
      report(stage,state.haloRunning?"uncertain":"failed");
      return stage;
    }
    if(!silenceSince||measuredAt-silenceSince<900||now!==measuredAt||silenceSince>start+3200){
      report("audio_signal_unknown","uncertain");return;
    }
    if(repairedAt)return;
    repairedAt=now;
    report("audio_output_silent","uncertain");
    report("audio_output_rebind","ok");
    return "audio_output_silent";
  }
  return {observe,reset,withdraw,needsGesture:(now:number)=>!!repairedAt&&now-repairedAt>=2000};
}

export function androidAudioGuard(env: {
  active: () => boolean;
  mic: () => MediaStreamTrack | null;
  audio: () => HTMLAudioElement | null;
  replace: () => Promise<boolean>;
  notify: (notice: AudioNotice) => void;
  expectedOutput?:()=>boolean;
  output?:()=>OutputState;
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
  const probe=outputProbe(report);
  const play=(reason=issue)=>{
    try{env.restoreOutput?.(reason);}catch{/* Una API de audio ausente no debe interrumpir la sesión. */}
    const audio=env.audio();
    if(audio?.srcObject&&audio.paused){try{void audio.play().then(()=>{
      if(active()&&env.audio()===audio)report("audio_output_play","ok");
    },error=>{
      if(active()&&env.audio()===audio&&error?.name!=="AbortError")
        report(error?.name==="NotAllowedError"?"audio_output_denied":"audio_output_play","failed");
    });}catch{/* Se conserva la falla visible. */}}
  };
  const replace=()=>{
    if(replacing)return;
    replacing=true;
    void env.replace().catch(()=>false).finally(()=>{replacing=false;});
  };
  const reset=()=>{
    probe.reset(env.output?.().responseAt??0);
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
    const fresh=current!==lastSample?current:undefined, prior=lastSample;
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
    const state=env.output?.();
    if(state&&!fault){
      const repair=probe.observe(state,fresh,prior);
      if(repair==="audio_output_silent")play(repair);
      else if(repair)try{env.restoreOutput?.(repair);}catch{/* El halo es opcional. */}
    }
    const retryVoice=state&&probe.needsGesture(state.now);
    const healthy=!fault&&!retryVoice;
    if(ready!==healthy){ready=healthy;env.ready?.(ready);}
    const visible=fault?(count>=limit?notice:null):retryVoice?"voice":null;
    if(visible!==previous){env.notify(previous=visible);}
  }
  function threshold(stage:AudioStage){return stage==="audio_output_paused"?3:stage==="audio_output_missing"?6:4;}
  function retry(){
    if(!active())return;
    if(previous==="mic")replace();
    else if(previous==="voice"){
      if(!issue){
        if(!env.output?.().responseAt)return;
        probe.withdraw();
        previous=null;env.notify(null);
      }
      play(issue??"audio_output_silent");
    }
  }
  return {check,retry,withdrawOutput:probe.withdraw,stop(){stopped=true;generation++;}};
}
