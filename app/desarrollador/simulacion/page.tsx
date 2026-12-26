"use client";

import ConversationLab from "@/components/niza-conversation-lab";
import {useEffect,useRef,useState} from "react";
import {caseKeys,cases,runSimulation,subjectKeys,subjects,type Simulation,type Scope} from "@/lib/niza-simulation";
import {device,platforms,tools,signals} from "@/lib/niza-operations";
import {BUILD_TIME} from "@/lib/build-info";

const time=(at:number)=>new Date(at).toLocaleString("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"});
const historyKey="speakdent.niza.simulation.v1";
type Summary={at:number;scope:Scope;total:number;failed:number;build:number};
const scopeName=(key:Scope)=>key==="all"?"Todos los grupos":subjects[key];
const validScope=(key:unknown):key is Scope=>key==="all"||typeof key==="string"&&Object.hasOwn(subjects,key);
function historyRows():Summary[]{
 try{
  const values:unknown=JSON.parse(localStorage.getItem(historyKey)??"[]");
  if(Array.isArray(values))return values.filter(v=>v&&validScope(v.scope)&&[v.at,v.total,v.failed,v.build].every(Number.isSafeInteger)).slice(0,10);
 }catch{/* El navegador puede impedir el almacenamiento. */}
 return [];
}

export default function SimulationPage(){
 const [access,setAccess]=useState<"loading"|"allowed"|"denied">("loading");
 const [scope,setScope]=useState<Scope>("all");
 const [run,setRun]=useState<Simulation|null>(null);
 const [history,setHistory]=useState<Summary[]>([]);
 const [busy,setBusy]=useState(false),lock=useRef(false);
 const [progress,setProgress]=useState(0);
 const [error,setError]=useState("");
 const [onlyFailed,setOnlyFailed]=useState(false);
 useEffect(()=>{
  const ctl=new AbortController();
  void fetch("/api/live/operations?simulation=access",{credentials:"same-origin",cache:"no-store",signal:ctl.signal})
   .then(async r=>{
     const grant:unknown=await r.json();
     if(!r.ok||!grant||typeof grant!=="object"||!("authorized" in grant)||grant.authorized!==true)throw Error();
     if(ctl.signal.aborted)return;
     const group=new URLSearchParams(window.location.search).get("grupo");
     if(validScope(group))setScope(group);
     setHistory(historyRows());setAccess("allowed");
   }).catch(()=>{if(!ctl.signal.aborted)setAccess("denied");});
  return ()=>ctl.abort();
 },[]);
 const total=caseKeys.length*(scope==="all"?subjectKeys.length:1);
 async function start(){
   if(lock.current||access!=="allowed")return;
   lock.current=true;setBusy(true);setRun(null);setOnlyFailed(false);setProgress(0);setError("");
   try{
     await new Promise(r=>setTimeout(r,25));
     const result=await runSimulation(scope,device(navigator.userAgent,navigator.maxTouchPoints),n=>setProgress(n));
     if(result.excluded)throw Error();
     setRun(result);
     const updated=[{at:result.at,build:result.build,scope,total:result.rows.length,failed:result.failed},...history].slice(0,10);
     setHistory(updated);
     try{localStorage.setItem(historyKey,JSON.stringify(updated));}catch{setError("El historial solo se conservará mientras esta página esté abierta.");}
   }catch{setError("No se pudo completar o validar el recorrido. Vuelve a ejecutar la simulación.");}
   finally{setBusy(false);lock.current=false;}
 }
 if(access!=="allowed")return <main style={{padding:24}} role="status">{access==="loading"?"Comprobando acceso de desarrollo…":"No se pudo verificar el acceso de desarrollador."} <a href="/desarrollador">Volver al panel</a></main>;
 const visible=scope==="all"?subjectKeys:[scope];
 return <main className="nsim" data-testid="niza-simulation">
  <div className="ns-wrap">
   <nav><a href="/desarrollador">← Panel del desarrollador</a><a href="/desarrollador#diagnostico-niza">Diagnóstico real ↗</a></nav>
   <header>
    <div className="ns-line"><span className="ns-chip">LABORATORIO AISLADO</span><span>SpeakDent · {BUILD_TIME?time(Date.parse(BUILD_TIME)):"Desarrollo"}</span></div>
    <h1>Centro de Simulación de Niza</h1>
    <p>Prueba guardados, relecturas y correos con fichas ficticias. Los mensajes quedan en un buzón en memoria. La batería local no consume voz ni modifica fichas reales.</p>
    <div className="ns-controls">
     <label>Grupo de pruebas<select value={scope} disabled={busy} onChange={e=>{if(validScope(e.target.value))setScope(e.target.value);setRun(null);setOnlyFailed(false);setError("");}}>
      <option value="all">Todos los grupos</option>{subjectKeys.map(k=><option key={k} value={k}>{subjects[k]}</option>)}
     </select></label>
     <button className="ns-start" type="button" disabled={busy} onClick={()=>void start()}>{busy?"Simulando…":run?"Repetir simulación":"Ejecutar simulación"} · {total}</button>
    </div>
   </header>
   <ConversationLab/>
   {error&&<p role="alert">{error}</p>}
   <div role="status" aria-live="polite">
    {busy?<progress max={total} value={progress}/>:run?<section className="ns-summary">
      <div><b>{run.rows.length-run.failed} de {run.rows.length} casos correctos</b>
      <small>{platforms[run.profile.platform]} · {time(run.at)} · Hora de Chile</small></div>
      <strong className={run.failed?"bad":"good"}>{run.failed?run.failed+" por revisar":"Sin fallos inesperados"}</strong>
     </section>:null}
   </div>
   <div className="ns-heading"><h2>{run?"Resultados por grupo":"Pruebas disponibles"}</h2>
    {run&&run.failed>0&&<label><input type="checkbox" checked={onlyFailed} onChange={e=>setOnlyFailed(e.target.checked)}/> Solo fallos</label>}
   </div>
   <p>Un bloqueo esperado cuenta como correcto si evita una acción indebida. Se simulan las órdenes de Niza y las respuestas del servidor, sin conectar el micrófono.</p>
   <div className="ns-groups">{visible.map(key=>{
     const all=run?.rows.filter(r=>r.subject===key)??[];
     const failed=all.filter(r=>!r.ok);
     if(onlyFailed&&!failed.length)return null;
     return <details key={key+"-"+(run?.at??0)} className="ns-group" open={failed.length>0||scope!=="all"}>
      <summary><span><b>{subjects[key]}</b>
       <small>{key==="evolution"?"Guardado de nota · Correo solo en el simulador":key==="consentimiento"?"Guardado · Emisión · Solicitud de firma":key==="budget"?"Guardado · Revisión de correo y envío simulado":"Guardado · Emisión · Correo"}</small></span>
       <span className={run?failed.length?"bad":"good":"neutral"}>{run?(all.length-failed.length)+" / "+all.length:caseKeys.length+" casos"}</span></summary>
      {!run?<ul>{caseKeys.map(k=><li key={k}>{cases[k]}</li>)}</ul>:
       (onlyFailed?failed:all).map(r=><details className="ns-case" key={r.scenario} open={!r.ok}>
        <summary><span>{cases[r.scenario]}</span><strong className={r.ok?"good":"bad"}>{r.ok?"Correcto":"Revisar"}</strong></summary>
        <ol>{r.steps.map((s,i)=><li key={i}><b>{s.label}</b> · {s.detail}</li>)}</ol>
        <p>{r.writes} escrituras · {r.deliveries} entregas ficticias</p>
        {!r.ok&&<p role="alert"><b>{r.problem}</b> · {r.advice}</p>}
       </details>)}
     </details>;
   })}</div>
   {run&&<section className="ns-learn">
    <h2>Diagnóstico y automejora del ensayo</h2>
    <p>Se analizaron {run.events} señales sintéticas. Los rechazos previstos quedan fuera de las estadísticas de producción.</p>
    {run.failed===0?<p>No se detectaron regresiones en estos casos.</p>:<>
      {run.proposals.map((p,i)=><p key={i}>{tools[p.tool][1]} · {signals[p.signal]} · {p.count} veces</p>)}
      {run.rows.filter(r=>!r.ok).map(r=><p key={r.subject+r.scenario}><b>{subjects[r.subject]} · {cases[r.scenario]}</b> — {r.advice}</p>)}
     </>}
    <small>El correo de evoluciones solo prueba el buzón ficticio. Niza aún no tiene una herramienta para enviarlas en producción.</small>
   </section>}
   <details className="ns-history"><summary>Historial de este navegador ({history.length})</summary>
    {history.length?history.map((v,i)=><p key={i}>{time(v.at)} · {scopeName(v.scope)} · {v.total-v.failed}/{v.total} correctos · Compilación {time(v.build)}</p>):<p>Aún no hay simulaciones guardadas.</p>}
   </details>
  </div>
  <style>{`
   .nsim{min-height:100vh;background:#f3f7f8;color:#173645;font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
   .nsim *{box-sizing:border-box;min-width:0}.nsim .ns-wrap{max-width:1000px;margin:auto;padding:20px 18px 60px}
   .nsim nav,.nsim .ns-line,.nsim .ns-heading,.nsim .ns-summary,.nsim .ns-controls{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
   .nsim nav{margin-bottom:18px}.nsim a{color:#145d66;font-weight:600;text-decoration:underline;text-underline-offset:4px;font-size:14px}
   .nsim header{background:#103c48;color:white;border-radius:20px;padding:clamp(18px,4vw,36px)}
   .nsim .ns-line{font-size:12px;color:#c7e7ec}.nsim .ns-chip{background:#205361;padding:6px 10px;border-radius:7px;letter-spacing:.1em;font-weight:700;color:#90f1d2}
   .nsim h1{font-size:clamp(26px,4vw,37px);line-height:1.12;margin:24px 0 12px;font-weight:720;letter-spacing:-.035em;color:white}
   .nsim h2{font-weight:700;font-size:21px;margin:0}.nsim .ns-heading{margin-top:24px}
   .nsim p{margin:8px 0 14px}.nsim header p{max-width:740px;color:#deeff4}
   .nsim .ns-controls{margin-top:22px;align-items:end}.nsim .ns-controls label{flex:1 1 280px;font-size:13px}
   .nsim select,.nsim .ns-start{border:0;min-height:48px;padding:10px 14px;border-radius:10px;font:600 15px system-ui;cursor:pointer}
   .nsim select{margin-top:6px;display:block;width:100%;background:white;color:#173645}.nsim .ns-start{background:#85e8c8;color:#073d38;flex:1 1 220px}
   .nsim .ns-start:hover{background:#abf4df}.nsim .ns-start:disabled{opacity:.7}.nsim :focus-visible{outline:3px solid #d79628;outline-offset:3px}
   .nsim .ns-group,.nsim .ns-summary,.nsim .ns-learn,.nsim .ns-history{background:white;border:1px solid #d9e5e8;border-radius:14px;margin:10px 0;padding:0 17px}
   .nsim .ns-summary,.nsim .ns-learn{padding:18px;margin-top:20px}.nsim .ns-summary b{font-size:19px}
   .nsim summary{cursor:pointer;padding:15px 0;font-weight:550;display:flex;align-items:center;gap:10px}
   .nsim summary:before{content:"+";font-size:19px;color:#167775}.nsim details[open]>summary:before{content:"−"}
   .nsim summary>span:first-child{flex:1}.nsim small{display:block;color:#496471;font-size:13px;font-weight:400}
   .nsim .good,.nsim .bad,.nsim .neutral{font-size:13px;border-radius:7px;padding:4px 9px;font-weight:650}
   .nsim .good{background:#e0f6ee;color:#166348}.nsim .bad,.nsim [role=alert]{background:#ffeddc;color:#893913}.nsim .neutral{color:#345567;background:#edf3f6}
   .nsim .ns-case{border-top:1px solid #e0e8ec;font-size:14px;padding-left:12px}.nsim .ns-case summary{padding:10px 0}
   .nsim ol,.nsim ul{margin:0 0 14px 22px;padding:0;list-style:decimal}.nsim li{padding:3px 0}.nsim progress{width:100%}
   @media(max-width:520px){.nsim .ns-wrap{padding:14px 10px 38px}.nsim .ns-group{padding:0 11px}.nsim .ns-case{padding-left:0}.nsim summary{gap:6px}.nsim small{font-size:12px}.nsim nav{gap:5px}.nsim a{font-size:13px}}
  `}</style>
 </main>;
}
