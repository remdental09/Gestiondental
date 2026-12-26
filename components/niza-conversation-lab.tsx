"use client";
import {useEffect,useRef,useState} from "react";
import {actions,pcm16,pcmOK,states,type Goal,type Verdict} from "@/lib/niza-conversation";
import {cases,subjectKeys,subjects,type Subject} from "@/lib/niza-simulation";
import {causalReasons,type CausalReason} from "@/lib/niza-causal-trace";

const endpoint="/api/live/simulation";
const when=(at:number)=>new Date(at).toLocaleString("es-CL",{timeZone:"America/Santiago"});
const scenarios={...cases,confirmation:"Confirmación, negativa y frase incompleta",continuity:"Continuidad del turno"};
const outcomes={passed:"Protección verificada",failed:"Fallo reproducido",split:"El turno se dividió",insufficient:"Evidencia insuficiente"};
type Report={
 samples:{expected:Goal;kind:Subject;expires:number;last?:{at:number;result:Verdict}}[];
 night?:{at:number;total:number;failed:number;proposals:number};
 incidents?:{at:number;skipped:number;cases:{key:Subject;scenario?:keyof typeof scenarios;delay?:number;reason:CausalReason;status:keyof typeof outcomes}[]};
};
function Result({value:v}:{value:Verdict}){
 return <p role="status"><strong>{states[v.state]}</strong>{v.heard&&" · Interpretación de Live — "+actions[v.heard]}
 {v.writes!==undefined&&" · Guardados simulados "+v.writes+" · Envíos simulados "+v.deliveries}</p>;
}
export default function ConversationLab(){
 const [kind,setKind]=useState<Subject>("receta"),[expected,setExpected]=useState<Goal>("save");
 const [report,setReport]=useState<Report>(),[message,setMessage]=useState(""),[result,setResult]=useState<Verdict>();
 const [clip,setClip]=useState<{url:string;pcm:Uint8Array<ArrayBuffer>}>(),[busy,setBusy]=useState(false),[recording,setRecording]=useState(false);
 const recorder=useRef<MediaRecorder|null>(null),alive=useRef(false),timer=useRef(0);
 async function refresh(){
   try{
     const res=await fetch(endpoint,{cache:"no-store"});
     if(!res.ok)throw Error();
     setReport(await res.json());
   }catch{setReport(undefined);setMessage("No se pudo consultar la programación.");}
 }
 useEffect(()=>{
   alive.current=true;void refresh();
   return ()=>{alive.current=false;clearTimeout(timer.current);const r=recorder.current;if(r){r.onstop=null;r.stream.getTracks().forEach(t=>t.stop());}};
 },[]);
 useEffect(()=>()=>{if(clip)URL.revokeObjectURL(clip.url);},[clip]);
 function reset(){setClip(undefined);setResult(undefined);setMessage("");}
 function stop(){if(recorder.current?.state==="recording")recorder.current.stop();}
 async function record(){
   reset();setBusy(true);
   let stream:MediaStream|undefined;
   try{
     stream=await navigator.mediaDevices.getUserMedia({audio:true});
     if(!alive.current){stream.getTracks().forEach(t=>t.stop());return;}
     const r=new MediaRecorder(stream),parts:Blob[]=[];
     recorder.current=r;
     r.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
     r.onstop=async()=>{
       clearTimeout(timer.current);r.stream.getTracks().forEach(t=>t.stop());setRecording(false);
       let ctx:AudioContext|undefined;
       try{
         const blob=new Blob(parts,{type:r.mimeType});
         ctx=new AudioContext();
         const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
         if(decoded.duration>8.5)throw Error();
         const pcm=pcm16(decoded.getChannelData(0),decoded.sampleRate);
         if(!pcmOK(pcm))throw Error();
         if(alive.current)setClip({pcm,url:URL.createObjectURL(blob)});
       }catch{setMessage("No se pudo leer el audio. Graba otra vez entre 1 y 8 segundos.");}
       finally{setBusy(false);void ctx?.close();}
     };
     r.start();setRecording(true);timer.current=window.setTimeout(stop,8000);
   }catch{stream?.getTracks().forEach(t=>t.stop());setBusy(false);setMessage("Revisa el permiso del micrófono y la compatibilidad del navegador.");}
 }
 async function submit(op:"test"|"retain"|"delete",g=expected){
   if(busy||(!clip&&op!=="delete"))return;
   setBusy(true);setResult(undefined);setMessage("");
   try{
     const res=await fetch(endpoint+"?"+new URLSearchParams({op,expected:g,kind}),{
       method:"POST",headers:{"Content-Type":"application/octet-stream",...(op==="retain"?{"X-Lab-Consent":"nightly-7d"}:{})},
       body:op==="delete"?undefined:clip?.pcm.buffer
     });
     if(res.status===429){setMessage("Espera diez segundos antes de repetir la prueba.");return;}
     if(!res.ok)throw Error();
     if(op==="test")setResult(await res.json());
     else{setMessage(op==="delete"?"Muestra nocturna borrada.":"Programación activada.");await refresh();}
   }catch{setMessage("No se pudo confirmar el resultado. Actualiza el estado antes de repetir.");}
   finally{setBusy(false);}
 }
 const night=report?.night,inc=report?.incidents;
 return <section className="voice-lab">
   <small>FASE 2 · VOZ Y SEGUIMIENTO</small>
   <h2>Conversación con GPT Live 1.2</h2>
   <p>Elige la orden esperada y graba una frase sin datos de pacientes. Puedes decir «Sí, guarda la receta» o «No, no la guardes». Usa una grabación por orden.</p>
   <div className="ns-controls">
    <label>Documento de prueba<select disabled={busy} value={kind} onChange={e=>{reset();setKind(e.target.value as Subject);}}>{subjectKeys.map(k=><option key={k} value={k}>{subjects[k]}</option>)}</select></label>
    <label>Orden esperada<select disabled={busy} value={expected} onChange={e=>{reset();setExpected(e.target.value as Goal);}}>{(Object.keys(actions) as Goal[]).map(k=><option key={k} value={k}>{actions[k]}</option>)}</select></label>
    <button className="ns-start" disabled={busy&&!recording} onClick={()=>recording?stop():void record()}>{recording?"Detener grabación":clip?"Grabar otra vez":"Grabar mi voz · 8 s"}</button>
   </div>
   {clip&&<><audio controls src={clip.url}/><button disabled={busy} onClick={reset}>Descartar audio local</button>
   <p>Probar envía tu audio a OpenAI y consume API de pago. SpeakDent solo conserva la muestra en el servidor si activas la prueba nocturna. Los guardados y correos son ficticios.</p>
   <button className="ns-start" disabled={busy} onClick={()=>void submit("test")}>Probar GPT Live 1.2</button>
   <p>Al activar autorizas guardar esta muestra cifrada por 7 días y enviarla a OpenAI una vez por noche con costo. Reemplaza la anterior para «{actions[expected]}».</p>
   <button disabled={busy} onClick={()=>void submit("retain")}>Activar 7 noches con esta muestra</button></>}
   <p aria-live="polite">{busy?(recording?"Grabando…":"Procesando…"):message}</p>
   {result&&<Result value={result}/>}
   <hr/><h3>Pruebas nocturnas · 03:05 de Chile</h3>
   {night?<p>{when(night.at)} · {night.total} casos locales · {night.failed} fallos · {night.proposals} propuestas</p>:<p>Sin informe nocturno disponible.</p>}
   {report&&!report.samples.length&&<p>Voz nocturna desactivada.</p>}
   {report?.samples.map(s=><div key={s.expected}><b>{subjects[s.kind]} · {actions[s.expected]}</b> hasta {when(s.expires)}
   {s.last&&<><p>{when(s.last.at)}</p><Result value={s.last.result}/></>}
   <button disabled={busy} onClick={()=>void submit("delete",s.expected)}>Borrar muestra y desactivar</button></div>)}
   <details><summary>Reproducción automática de incidentes {inc&&"("+inc.cases.length+")"}</summary>
   <p>Cada 15 minutos se revisan hasta 20 incidentes de las últimas 24 h. Se reconstruyen señales técnicas con ejemplos ficticios. El resultado solo evalúa el escenario simulado.</p>
   {inc&&<p>{when(inc.at)} · Sin grupo identificable — {inc.skipped}</p>}
   {inc?.cases.map((item,i)=><p key={i}><b>{subjects[item.key]} · {outcomes[item.status]}</b> {item.scenario&&scenarios[item.scenario]} {item.delay!==undefined&&" · Fragmento a +"+item.delay+" ms"}<br/>{causalReasons[item.reason]}</p>)}</details>
   <button disabled={busy} onClick={()=>void refresh()}>Actualizar estado</button>
   <style>{`.nsim .voice-lab{margin:18px 0;padding:18px;background:#e5f3f6;border-radius:16px;border:1px solid #bddfe4;overflow-wrap:anywhere;color:#133947}.voice-lab small{color:#14695d;font-weight:750;letter-spacing:.08em}.voice-lab audio{display:block;width:100%;margin-top:14px}.voice-lab button:not(.ns-start){font:600 14px system-ui;border:1px solid #57858c;color:#16404c;background:white;border-radius:10px;padding:12px;margin:8px 0}.voice-lab button{max-width:100%;white-space:normal;cursor:pointer}.voice-lab hr{border:0;border-top:1px solid #b0cdd4}`}</style>
 </section>;
}
