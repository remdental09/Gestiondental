import { IncidentCapture } from "../lib/niza-audio-capture.ts";
import { readRecording } from "../lib/niza-audio-incident.ts";

// 0d966498. Solo la secuencia de herramientas y latencias. PCM de control, sin conversación real.
export async function checkTurnAudio(platform,earlyFinal=false) {
  const sent=[], lost=[];
  const flow=crypto.randomUUID();
  const cap=new IncidentCapture(Date.now()+30000,()=>"ok",()=>undefined,
    async (e,body)=>{sent.push(body);return true;},()=>{},true,code=>lost.push(code));
  const frame=n=>new Int16Array(3200).fill(n);
  const operations=[["open_patient_record","selected",1610],["fill_form","waiting",262],["close_window","executed",316]];
  try {
    for(const [i,[tool,result,ms]] of operations.entries()){
      if(i)cap.frame(frame(0),false,true);
      // El cambio de turno y su único parcial pueden llegar antes del siguiente cuadro.
      if(i===2||i===1&&earlyFinal)cap.words(i+1,"turno "+i,false,false,200,true);
      if(i===1&&earlyFinal)cap.words(i+1,"turno "+i,true,false,200,false);
      cap.frame(frame(400+i),true,true);
      if(i!==2&&!(i===1&&earlyFinal))cap.words(i+1,"turno "+i,false,false,200,true);
      cap.observe({flow,id:crypto.randomUUID(),at:Date.now(),build:Date.now()-1000,
        platform,browser:platform==="ios"?"safari":platform==="pc"?"edge":"chrome",
        mode:"screen",tool,result,signal:"none",ms,requested:0,confirmed:0,checked:null,points:[]},i+1);
      if(i===2){
        cap.outputEvent({type:"response.event",event:{type:"response.output_audio_transcript.done",response_id:"r",transcript:"Listo."}});
        cap.remote(frame(808),true);
      }
    }
    cap.finish();
    if(sent.length!==3||lost.length)throw Error("Turnos guardados "+sent.length+" · "+lost.join(","));
    for(const [i,b] of sent.entries()){
      const raw=new Uint8Array(await b.arrayBuffer());
      const r=readRecording(raw,Date.now(),true);
      if(!r||r.info.event.tool!==operations[i][0]||r.info.capture.turn!==i+1)throw Error("Vínculo incorrecto "+i);
      for(const [k,value] of [["order",400+i],["output",808]]){
        if(k==="output"&&i!==2)continue;
        const clip=r.clips[k];
        if(!clip)throw Error("Falta pista "+k);
        const audio=new Int16Array(await clip.arrayBuffer(),44).filter(Boolean);
        if(audio.length!==3200||!audio.every(n=>n===value))throw Error("PCM cruzado o duplicado "+k);
      }
      if(r.clips.question||r.clips.reply||readRecording(raw))throw Error("La salida de Niza no es una respuesta del usuario");
    }
    return sent.length;
  } finally {cap.stop();}
}
