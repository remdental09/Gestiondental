"use client";

import {checks,integralReport} from "@/lib/niza-integral";
import {useEffect,useRef,useState} from "react";
import {readRecording,reviewOnly,minimumVoiced,type Entry,type Recording} from "@/lib/niza-audio-incident";
import {voiceLock} from "@/lib/niza-audio-capture";
import {libraryEndpoint,libraryRetention,outcomes,type LibraryReport,type Run} from "@/lib/niza-voice-library";
import {platforms,results,tools,type Tool} from "@/lib/niza-operations";

type Item=Entry&{meta?:Record<string,string>};
type Status={canReview?:boolean;shared?:boolean;on:boolean;since:number|null;entries:Item[];runs:Run[];report:LibraryReport;goals:[Tool,string][]};
const time=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const name=(key?:string)=>key&&Object.hasOwn(tools,key)?tools[key as Tool][1]:"Ninguna acción";
async function call(action:string,body:object={},signal?:AbortSignal){
  const res=await fetch(libraryEndpoint+action,{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal,
    body:JSON.stringify(body),headers:{"Content-Type":"application/json"}});
  if(!res.ok)throw Error(String(res.status));
  return res;
}
function Clip({clip,label}:{clip?:Blob;label:string}){
  const [url,setUrl]=useState("");
  useEffect(()=>{
    if(!clip)return;
    const src=URL.createObjectURL(clip);setUrl(src);
    return ()=>URL.revokeObjectURL(src);
  },[clip]);
  return url?<div><b>{label}</b><audio controls controlsList="nodownload" preload="none" aria-label={label} src={url}/></div>:null;
}
function Row({inline=false,remote,item,run,goals,onRun,onDelete}:{inline?:boolean;remote:boolean;item:Item;run?:Run;goals:Status["goals"];onRun:(r:Run)=>void;onDelete:()=>void}){
  const [record,setRecord]=useState<Recording>(),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [goal,setGoal]=useState<string>(run?.expected??""),unlock=useRef<(()=>void)|undefined>(undefined);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;unlock.current?.();unlock.current=undefined;};},[]);
  const periodontal=item.meta?.tool==="audio_route_check";
  const reply=item.meta?.reply==="1",key={id:item.id,at:item.at};
  function shut(){unlock.current?.();unlock.current=undefined;setRecord(undefined);}
  async function act(work:()=>Promise<void>,problem:string){
    if(busy)return;
    setBusy(true);setMessage("");
    try{await work();}catch(error){if(alive.current)setMessage(error instanceof Error&&error.message==="429"?"Espera 20 segundos antes de simular otra vez.":problem);}
    finally{if(alive.current)setBusy(false);}
  }
  const open=()=>act(async()=>{
    // Escuchar con Niza abierta haría que se oyera a sí misma.
    const release=await voiceLock("exclusive");
    if(!release){setMessage("Termina la conversación con Niza antes de escuchar.");return;}
    if(!alive.current){release();return;}
    unlock.current=release;
    try{
      const data=readRecording(new Uint8Array(await (await call(remote?"open&developer=2":"open",key)).arrayBuffer()),Date.now(),true);
      if(!data)throw Error();
      if(unlock.current===release)setRecord(data); // Cerrada mientras cargaba: ya no hay reserva.
    }catch(error){shut();throw error;} // Sin grabación abierta, Niza debe poder iniciar.
  },"No se pudo abrir la grabación.").then(()=>{if(!alive.current)unlock.current?.();});
  const mark=(expected:string)=>act(async()=>{
    onRun((await (await call("goal",{...key,expected})).json() as {run:Run}).run);setMessage("Quedó como ejemplo para el simulador.");
  },"No se pudo guardar la respuesta correcta.");
  const simulate=()=>act(async()=>{onRun((await (await call("replay",key)).json() as {run:Run}).run);},"No se pudo simular.");
  return <details className="record" onToggle={e=>{if(e.target!==e.currentTarget)return;if(e.currentTarget.open)void open();else shut();}}>
    <summary><span>{periodontal?"Dictado periodontal":name(item.meta?.tool)} · {results[item.meta?.result as keyof typeof results]??"Sin resultado"}</span>
      <small>{time.format(item.at)} · {platforms[item.meta?.platform as keyof typeof platforms]??""}{reply?" · Respuesta a Niza":""}{item.meta?.output==="1"?" · Ambas voces":item.meta?.output==="0"?" · Solo tu voz":""}
        {run?.device?" · Ensayo integral":run?.perio?" · Ensayo periodontal":item.meta?.review==="1"?" · Solo revisión":run?.outcome?" · Simulación: "+outcomes[run.outcome]:run?" · En el simulador":""}</small></summary>
    {(busy||message)&&<p role="status">{busy?"Procesando…":message}</p>}
    {record&&<>
      {record.info.capture&&<p>Turno {record.info.capture.turn} · {Math.max(0.1,Math.round(record.info.capture.voiced/1.6)/10)} ms de voz detectada</p>}
      {periodontal&&<p>Reproducción del dictado periodontal. Sin acciones sobre la ficha.</p>}
      {!periodontal&&reviewOnly(record.info)&&<p><b>Solo revisión</b> · {record.info.capture!.voiced<minimumVoiced?"Fragmento incompleto de menos de 120 ms. ":""}
        {record.info.capture!.cut==="mixed"?"Micrófono durante la voz de Niza. Puede contener eco. ":record.info.capture!.cut==="overlap"?"Audio cortado por solapamiento. ":record.info.capture!.cut==="interrupted"?"Micrófono interrumpido. ":record.info.capture!.cut==="boundary"?"Live abrió otro turno sin una pausa clara. ":record.info.capture!.cut==="limit"?"Audio cortado por duración. ":""}
        Se excluye de los ensayos y no autoriza acciones.</p>}
      <Clip clip={record.clips.order} label={periodontal?"Respuesta periodontal":remote?"Orden":"Tu orden"}/>
      <Clip clip={record.clips.question} label="Pregunta de Niza"/>
      {record.info.question&&<p><b>Pregunta de Niza según Live</b> · {record.info.question}</p>}
      <Clip clip={record.clips.reply} label={remote?"Respuesta":"Tu respuesta"}/>
      <Clip clip={record.clips.output} label="Voz de Niza"/>
      {record.info.outputCut&&<p role="status">La pista de Niza quedó incompleta.</p>}
      {!periodontal&&!record.info.final&&<p>Transcripción parcial. El audio y el texto pueden cubrir tramos distintos del turno.</p>}
      {record.info.final&&record.info.capture?.partial&&<p><b>Parcial de Live</b> · {record.info.capture.partial}</p>}
      <p><b>{periodontal?"Reconocimiento de la guía":record.info.final?"Final de Live":"Parcial de Live"}</b> · {record.info.live||"Sin palabras recibidas"}</p>
      {record.info.capture?.incompatible&&<p><b>Respaldo incompatible descartado</b> · {record.info.capture.incompatible}</p>}
      {record.info.reference&&<p><b>Transcripción recuperada</b> · {record.info.reference}</p>}
      <p><b>Operaciones de esta grabación</b></p>
      <ol className="list-decimal pl-5">{[record.info.event,...record.info.links??[]].sort((a,b)=>a.at-b.at).map(op=>
        <li key={op.id}>{name(op.tool)} · {results[op.result]} · <small>Recorrido {op.flow.slice(0,8)} · operación {op.id.slice(0,8)}</small></li>)}</ol>
    </>}
    {run?.device&&<p>Coordinador · {checks[run.guard??"missing"]}. Operaciones vinculadas · {run.linked??0}. Reintentos observados · {run.retries??0}.
      {run.collision&&" Hay más de una verificación en el turno. Revisar posibles duplicados."}
      {run.fields&&" Campos contrastados con la ficha · "+({match:"coinciden",different:"difieren",missing:"sin evidencia suficiente"}[run.fields])} </p>}
    {run?.outcome&&<p><b>Última simulación</b> · {outcomes[run.outcome]}{run.heard&&run.outcome!=="ok"?" · "+name(run.heard):""} · {time.format(run.ranAt)}</p>}
    {!remote&&!inline&&<>
    {!record||reviewOnly(record.info)||run?.device?null:reply?<p>Las respuestas dependen de la conversación, por eso no se simulan sueltas.</p>:<>
      <label>Acción correcta
        <select value={goal} disabled={busy} onChange={e=>setGoal(e.target.value)}>
          <option value="">Elige qué debía hacer Niza</option>
          {goals.map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
      <button disabled={busy||!goal||goal===run?.expected} onClick={()=>void mark(goal)}>Usar como ejemplo</button>
      {run&&<button disabled={busy} onClick={()=>void simulate()}>Simular ahora</button>}
    </>}
    <button disabled={busy} onClick={()=>{if(window.confirm("¿Eliminar esta grabación?"))void act(async()=>{await call("delete",key);onDelete();},"No se pudo eliminar.");}}>Eliminar</button>
    </>}
  </details>;
}
export function FlowEvidence({flow}:{flow:string}){
  const [data,setData]=useState<{entries:Item[];runs:Run[]}>();
  const [error,setError]=useState("");
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;
    void call("evidence",{id:flow},signal).then(res=>res.json()).then(value=>{
      if(signal.aborted)return;
      const data=value as {entries:Item[];runs:Run[]};
      if(!Array.isArray(data?.entries)||!Array.isArray(data?.runs))throw Error();
      setData(data);
    }).catch(err=>{
      if(!signal.aborted)setError(err.message==="403"?"Audio privado no disponible para esta sesión.":"No se pudo consultar el audio del recorrido.");
    });
    return ()=>controller.abort();
  },[flow]);
  if(!data)return <p role="status">{error||"Buscando grabaciones vinculadas…"}</p>;
  if(!data.entries.length)return <p>Sin grabaciones vinculadas disponibles para este recorrido.</p>;
  return <section aria-label="Voz del recorrido" style={{overflowWrap:"anywhere"}}>
    <h4>Voz del recorrido</h4>
    {data.entries.map(item=><Row key={item.id} inline remote={false} item={item}
      run={data.runs.find(r=>r.id===item.id&&r.at===item.at)} goals={[]} onRun={()=>{}} onDelete={()=>{}}/>)}
    <style>{".nd .record audio{max-width:100%}.nd .record summary{cursor:pointer}.nd .record small{display:block}"}</style>
  </section>;
}
export default function NizaVoiceLibrary(){
  const [remote,setRemote]=useState(false);
  return <Library key={String(remote)} remote={remote} switchAccount={()=>setRemote(!remote)}/>;
}
function Library({remote,switchAccount}:{remote:boolean;switchAccount:()=>void}){
  const [status,setStatus]=useState<Status>(),[agreed,setAgreed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [shown,setShown]=useState(20);
  async function load(signal?:AbortSignal){
    try{const data=await (await call(remote?"status&developer=2":"status",{},signal)).json() as Status;if(!signal?.aborted)setStatus(data);}
    catch{if(!signal?.aborted)setMessage("No se pudieron leer las grabaciones. Vuelve a actualizar.");}
  }
  useEffect(()=>{const c=new AbortController();queueMicrotask(()=>void load(c.signal));return ()=>c.abort();},[]);
  async function change(action:"enable"|"disable"|"clear",done:string){
    if(busy)return;
    setBusy(true);setMessage("");
    try{await call(action,{consent:action==="enable"});setMessage(done);setAgreed(false);await load();}
    catch{setMessage("No se pudo completar el cambio. Actualiza y revisa el estado.");}
    finally{setBusy(false);}
  }
  const [date,setDate]=useState(""),[result,setResult]=useState("");
  const day=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Santiago"});
  const entries=status?.entries.filter(item=>(!date||day.format(item.at)===date)&&(!result||item.meta?.result===result))??[];
  const r=status?.report,runs=new Map(status?.runs.map(x=>[x.id,x]));
  return <section data-testid="niza-voice-library"><h2>{remote?"Grabaciones del desarrollador 2":"Grabaciones de mis sesiones"}</h2>
    {(remote||status?.canReview)&&<button disabled={busy} onClick={switchAccount}>{remote?"Volver al desarrollador 1":"Ver desarrollador 2"}</button>}
    {status?.shared&&<p>El desarrollador 1 también puede revisar estas grabaciones.</p>}
    {!status?<p role="status">{message||"Consultando…"}</p>:<>
      {remote?<p>Solo lectura · Sesiones del desarrollador 2</p>:status.on?<>
        <p role="status"><b>● Grabación activada</b> desde el {time.format(status.since??0)}. Se guardan tus órdenes, las preguntas de Niza y tus respuestas en tus equipos.</p>
        <button disabled={busy} onClick={()=>void change("disable","Grabación desactivada. Lo ya guardado sigue aquí hasta que venza o lo borres.")}>Dejar de grabar</button>
      </>:<>
        <p>Con tu permiso, Niza conserva en memoria el inicio de tu voz y guarda tus órdenes, sus preguntas y tus respuestas junto con las transcripciones y los resultados. Los fragmentos incompletos y los respaldos incompatibles quedan solo para revisión. No guarda las pausas ni lo que no pide nada. Si Niza confunde una conversación cercana con una orden, ese trozo sí queda y puedes borrarlo.</p>
        <label className="consent"><input type="checkbox" checked={agreed} onChange={e=>setAgreed(e.target.checked)}/>
          <span>Autorizo guardar mi voz y la de Niza por {libraryRetention/86400000} días, cifradas, y enviar de noche mis órdenes y, con autorización específica, respuestas y contexto de los recorridos a OpenAI para ensayarlas con costo de API. Puede incluir datos de pacientes que yo dicte. Si alguien más habla cerca, tengo su autorización.</span></label>
        <button disabled={!agreed||busy} onClick={()=>void change("enable","Grabación activada. Empieza en tu próxima conversación con Niza.")}>Grabar mis sesiones</button>
      </>}
      {message&&<p role="status">{message}</p>}
      <h3>Resultados de tus recorridos</h3>
      <h4>Grabaciones por módulo y dispositivo</h4>
      {integralReport(status.runs).map(x=><details key={x.label}>
        <summary>{x.label} · {x.ok} de {x.done} coincidencias · {x.regressions} posibles regresiones</summary>
        <p>{x.total-x.done} turnos sin evaluar. {x.verified} con verificación original. {x.compared} con campos comparables. {x.retries} reintentos. {x.review} para revisar.</p>
      </details>)}
      <p>La coincidencia de una acción no acredita el guardado. Las cifras corresponden al último ensayo de cada grabación.</p>
      <p>Cada noche a las 03:05 Niza vuelve a escuchar hasta 12 órdenes con la versión publicada y se anota qué acción elige. No ejecuta nada.</p>
      {r&&(r.simulated?<>
        <p><b>{r.ok} de {r.simulated}</b> con la acción correcta · {r.step} con una consulta previa · {r.other+r.none} con error</p>
        {!!r.regressions&&<p role="alert"><b>{r.regressions}</b> {r.regressions===1?"orden que antes entendía y ahora no":"órdenes que antes entendía y ahora no"}.</p>}
        {!!r.recovered&&<p>{r.recovered} {r.recovered===1?"orden corregida":"órdenes corregidas"} respecto de la simulación anterior.</p>}
        {r.confusions.map(c=><p key={c.expected+c.heard}>Debía «{name(c.expected)}» y eligió «{name(c.heard)}» · {c.count}</p>)}
      </>:<p>{r.examples?r.examples+" ejemplos listos. Aún no hay simulaciones.":"Aún no hay ejemplos. Las órdenes que terminan bien entran solas; las que fallan puedes marcarlas abajo."}</p>)}
      <div style={{display:"grid",gap:12,gridTemplateColumns:"repeat(auto-fit,minmax(min(100%, 220px),1fr))"}}>
        <label>Fecha en Chile <input style={{display:"block",minHeight:44,width:"100%",boxSizing:"border-box"}} type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label>Resultado <select aria-label="Resultado" value={result} onChange={e=>setResult(e.target.value)}>
          <option value="">Todos</option>
          {Object.entries(results).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
      </div>
      <h3>{entries.length} {entries.length===1?"grabación":"grabaciones"}</h3>
      <button disabled={busy} onClick={()=>{setMessage("");void load();}}>Actualizar</button>
      {!remote&&!!status.entries.length&&<button disabled={busy} onClick={()=>{if(window.confirm("¿Eliminar todas tus grabaciones? No se pueden recuperar."))void change("clear","Grabaciones eliminadas.");}}>Eliminar todas</button>}
      {entries.slice(0,shown).map(item=><Row remote={remote} key={item.id} item={item} run={runs.get(item.id)} goals={status.goals}
        onRun={run=>setStatus(s=>s&&{...s,runs:[...s.runs.filter(x=>x.id!==run.id),run]})}
        onDelete={()=>setStatus(s=>s&&{...s,entries:s.entries.filter(x=>x.id!==item.id),runs:s.runs.filter(x=>x.id!==item.id)})}/>)}
      {shown<entries.length&&<button onClick={()=>setShown(shown+20)}>Ver más</button>}
    </>}
  </section>;
}
