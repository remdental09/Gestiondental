"use client";
import {useEffect,useRef,useState} from "react";
import {audioRetention,type Entry} from "@/lib/niza-audio-incident";
import {visualRequest,validMark,type SnapshotPair,type Annotation,type Lesson} from "@/lib/niza-visual-evidence";
import {attempts,reasons,forgetAttempt} from "@/lib/niza-visual-attempts";
import {results,signals,tools,type Tool} from "@/lib/niza-operations";

const time=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
type RecordView={pair:SnapshotPair;lesson:Lesson|null};
type List={scope:string;entries:Entry[]};

export function NizaVisualIncidents({onFlow}:{onFlow:(flow:string)=>void}){
  const [localScope,setLocalScope]=useState("");
  const [index,setIndex]=useState<List>();
  const [view,setView]=useState<RecordView>();
  const [mark,setMark]=useState<Annotation>();
  const [teaching,setTeaching]=useState(false);
  const [alias,setAlias]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const abort=useRef<AbortController|null>(null);
  const panel=useRef<HTMLDetailsElement>(null);
  const pair=view?.pair,event=pair?.event;
  const lesson=view?.lesson;
  function clear(){
    abort.current?.abort();setView(undefined);setMark(undefined);setTeaching(false);setAlias("");setBusy(false);setMessage("");
  }
  useEffect(()=>()=>abort.current?.abort(),[]);
  useEffect(()=>{
    if(!event)return;
    const timer=setTimeout(()=>{clear();setMessage("Venció el plazo de siete días.");},Math.max(0,event.at+audioRetention-Date.now()));
    return ()=>clearTimeout(timer);
  },[event]);
  async function run(action:"list"|"open"|"teach"|"delete"|"forget",entry?:Entry){
    if(busy)return;
    const controller=new AbortController();abort.current=controller;
    const {signal}=controller;
    setBusy(true);setMessage("");
    try{
      const body={scope:index?.scope,id:entry?.id??event?.id,at:entry?.at??event?.at};
      if(action==="list"||action==="delete"){
        if(action==="delete"){
          await visualRequest("delete",body,undefined,signal);
          if(index&&body.id)forgetAttempt(index.scope,body.id);
        }
        if(signal.aborted)return;
        setView(undefined);setIndex(undefined);setLocalScope("");setTeaching(false);setMark(undefined);
        const data=await visualRequest<List>("list",{},undefined,signal);
        if(!signal.aborted)setIndex(data);
      }else if(action==="open"){
        const data=await visualRequest<RecordView>("open",body,undefined,signal);
        if(signal.aborted)return;
        setView(data);setTeaching(false);setMark(undefined);setAlias(data.pair.query);
      }else if(action==="teach"&&view){
        const data=await visualRequest<{lesson:Lesson}>("teach",{...body,mark,alias},undefined,signal);
        if(signal.aborted)return;
        setView({...view,lesson:data.lesson});setTeaching(false);setMark(undefined);
        setMessage("Corrección guardada en Automejora. Se comprobará la etiqueta al volver a buscar en esta vista.");
      }else if(action==="forget"&&view){
        await visualRequest("forget",body,undefined,signal);
        if(!signal.aborted){setView({...view,lesson:null});setMessage("Corrección retirada.");}
      }
    }catch(error){
      if(signal.aborted)return;
      if(action==="list"&&error instanceof Error&&error.message==="503"){
        try{
          const {scope}=await visualRequest<{scope:string}>("scope",{},undefined,signal);
          if(!signal.aborted)setLocalScope(scope);
        }catch{/* No mostrar intentos de una cuenta sin verificar. */}
      }
      if(!signal.aborted)setMessage("No se pudo completar la operación. Actualiza la lista y verifica tu acceso.");
    }
    finally{if(!signal.aborted)setBusy(false);}
  }
  const point=lesson||mark;
  const recent=index||localScope?attempts(index?.scope??localScope):[];
  return <details ref={panel} className="my-3 rounded-xl border border-[#dcd9ed] bg-white px-4 py-2 print:hidden" data-testid="niza-visual-history"
    onToggle={e=>{if(e.currentTarget.open)void run("list");else{clear();setIndex(undefined);setLocalScope("");}}}>
    <summary>Rescates visuales de Niza</summary>
    <p className="nd-meta">El rescate web funciona sin video. Solo para respaldar imágenes en PC, activa «Compartir video con respaldo» y elige esta pestaña. El permiso dura hasta medianoche de Chile o hasta que salgas o recargues. Solo tú puedes revisar tus capturas cifradas. Las imágenes y correcciones vencen a los 7 días.</p>
    {message&&<p role="status" className="my-2 font-semibold">{message}</p>}
    {busy&&<p role="status">Procesando…</p>}
    {!view&&<div className="space-y-2 py-2">
      <button type="button" disabled={busy} onClick={()=>void run("list")}>Actualizar rescates</button>
      {recent.length>0&&<div className="nd-meta">
        <strong>Intentos recientes en este navegador · últimos 7 días</strong>
        {recent.map(a=><p key={a.id}>{time.format(a.at)} · {a.id.slice(0,8)} · {a.video==="failed"?"Falló el envío de video":a.video==="ok"?"Video enviado":"Video sin verificar"} · {index?.entries.some(e=>e.id===a.id)?
          (a.reason==="initial"?reasons.initial:"Captura disponible"):
          a.reason==="initial"||a.reason==="pair"?"Captura fuera de la lista":a.reason==="pending"&&Date.now()-a.at>60000?"Guardado sin confirmar":reasons[a.reason]}</p>)}
      </div>}
      {index?.entries.length===0&&<p>Aún no tienes capturas de rescates.</p>}
      {index?.entries.map(e=><div key={e.id} className="nd-line border-t py-2">
        <span>{time.format(e.at)} · {e.id.slice(0,8)}</span>
        <button type="button" disabled={busy} onClick={ev=>{if(ev.isTrusted)void run("open",e);}}>Revisar capturas</button>
      </div>)}
    </div>}
    {pair&&event&&<div className="space-y-3 py-3 break-words">
      <div className="nd-line"><button type="button" onClick={clear}>Volver a la lista</button>
        <button type="button" onClick={()=>{onFlow(event.flow);if(panel.current)panel.current.open=false;}}>Ver recorrido · {event.flow.slice(0,8)}</button>
      </div>
      <h4>{time.format(event.at)} · {[pair.section,pair.tab].filter(Boolean).join(" / ")}</h4>
      <p><b>Buscaba </b>{pair.query||"un control sin etiqueta registrada"} {pair.context&&" · "+pair.context}</p>
      <p><b>Atasco </b>{tools[event.tool][1]} · {signals[event.signal]}</p>
      <p><b>Después </b>{pair.next?tools[pair.next as Tool][1]+(pair.nextLabel?" · "+pair.nextLabel:"")+(pair.effect?" · Paso ejecutado":" · Paso sin verificar"):"Sin acción posterior registrada"}</p>
      <p><b>Resultado del rescate </b>{results[event.result]} · {event.points.some(p=>p.stage==="video_frames"&&p.code==="ok")?"Fotogramas enviados":"Envío sin comprobar"}</p>
      {teaching&&<p>Señala el control en la imagen disponible y escribe su etiqueta tal como se ve en pantalla.</p>}
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        {(["before","after"] as const).map(side=><div key={side} className="min-w-0">
          <strong>{side==="before"?"Al iniciar el rescate":pair.next?"Después del intento":"Al finalizar la observación"}</strong>
          {pair[side]?<button type="button" style={{position:"relative",display:"block",padding:0,width:"100%",border:0,cursor:teaching?"crosshair":"default",overflow:"hidden"}}
            aria-label={side==="before"?"Imagen inicial":"Imagen posterior"} disabled={!teaching||busy}
            onClick={e=>{
              const box=e.currentTarget.getBoundingClientRect();
              setMark({frame:side,x:e.detail?(e.clientX-box.left)/box.width:0.5,y:e.detail?(e.clientY-box.top)/box.height:0.5,label:mark?.label??""});
            }}>
            <img src={pair[side]} alt={side==="before"?"Vista al iniciar el rescate":"Vista tras la acción"} className="block w-full" draggable={false}/>
            {point?.frame===side&&<span aria-label="Destino señalado" style={{position:"absolute",left:point.x*100+"%",top:point.y*100+"%",width:24,height:24,borderRadius:24,transform:"translate(-50%,-50%)",border:"3px solid white",background:"#df204ac0",boxShadow:"0 0 0 2px #a31138"}}/>}
          </button>:<p className="nd-meta">No hubo una segunda imagen disponible.</p>}
        </div>)}
      </div>
      {lesson?<div><p><b>Automejora · </b>«{lesson.query}» → «{lesson.label}» · Solo para esta vista y tipo de búsqueda.</p>
        <button type="button" disabled={busy} onClick={e=>{if(e.isTrusted)void run("forget");}}>Retirar enseñanza</button></div>:
        teaching?<div className="space-y-2 rounded-xl bg-[#f6f5fc] p-3">
          <p>Usa solo nombres de controles, sin datos personales. La marca sirve de referencia visual. Niza buscará el nombre y comprobará que exista un único destino.</p>
          <label>Expresión que usas<input maxLength={80} value={alias} onChange={e=>setAlias(e.target.value)}/></label>
          <label>Etiqueta exacta del control<input maxLength={80} disabled={!mark} value={mark?.label??""} placeholder={mark?"Nombre del botón o campo":"Señala primero el control"} onChange={e=>mark&&setMark({...mark,label:e.target.value})}/></label>
          <div className="nd-line"><button type="button" disabled={busy||!mark||!validMark(mark)||!validMark({...mark,label:alias})} onClick={e=>{if(e.isTrusted)void run("teach");}}>Guardar enseñanza</button>
          <button type="button" disabled={busy} onClick={()=>{setTeaching(false);setMark(undefined);}}>Cancelar</button></div>
        </div>:<button type="button" disabled={busy} onClick={e=>{if(e.isTrusted)setTeaching(true);}}>Enseñar a Niza</button>}
      <div className="nd-line"><small>Se elimina el {time.format(event.at+audioRetention)}</small>
        <button type="button" disabled={busy} onClick={e=>{if(e.isTrusted&&window.confirm("¿Eliminar las capturas y la enseñanza asociada?"))void run("delete");}}>Eliminar rescate</button></div>
    </div>}
  </details>;
}
