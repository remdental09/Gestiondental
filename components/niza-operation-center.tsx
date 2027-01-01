"use client";

import { useEffect, useState } from "react";
import type { readLearning } from "@/app/niza-learning-db";
type LearningReport=Awaited<ReturnType<typeof readLearning>>;
import { areas, browsers, issues, modes, platforms, results, signals, tools, operationStages, type Operation } from "@/lib/niza-operations";
import { initial, periods, stats, type Report, type ReportFilter } from "@/lib/niza-operation-report";
import { extraStages, kinds } from "@/lib/niza-operation-voice";
import { traceCodeLabels } from "@/lib/live-diagnostic-trace";
import {EngineHealth} from "./niza-engine-health";
import { NizaImpact } from "./niza-impact";
import { SidebandPilot } from "./niza-sideband-pilot";
import { NizaVisualIncidents } from "./niza-visual-incidents";
import { FlowEvidence } from "./niza-voice-library";
import { NizaVoiceIncidents } from "./niza-voice-incidents";

import { incident } from "@/lib/niza-incident";
import { incidentLesson, lessonPlans } from "@/lib/niza-repair-plans";
import { causalFinding, causalLabels, causalReasons, causalInvestigations, dependencyLabels } from "@/lib/niza-causal-trace";
import { budgetDiagnosticText } from "@/lib/niza-budget-diagnostic";

const endpoint="/api/live/operations";
const stamp=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
const seconds=(ms:number|null)=>ms==null?"—":(ms/1000).toLocaleString("es-CL",{maximumFractionDigits:2})+" s";
const version=(build:number)=>build?stamp.format(build):"Local";
const percentage=(n:number,d:number)=>d?Math.round(100*n/d)+" %":"—";
type Flow={events:Operation[];hasMore:boolean};

function OperationRow({row,now}:{row:Operation;now:number}){
  const info=incident(row,now);
  const causal=causalFinding(row);
  const stalled=row.result==="running"&&now-row.at>=180000;
  const badge=row.result==="mismatch"?"red":issues.includes(row.result)||stalled?"amber":row.result==="verified"?"green":"blue";
  const order=row.tool==="intent_review";
  const path=row.points.map(p=>p.stage);
  const device=row.platform==="pc"?"PC":"Teléfono";
  const route=path.includes("route_sideband")?"Servidor · respuesta por Sideband":
    path.includes("route_pending")?"Entrega sin comprobar":
    path.includes("route_server")?"Servidor · respuesta al dispositivo":
    path.includes("route_device")?"Coordinación en "+device:null;
  const side=row.points.find(point=>point.stage.startsWith("side_"));
  const kind=row.points.find(p=>Object.hasOwn(kinds,p.stage));

  return <article className="nd-row">
    <div className="nd-line"><strong>{side?operationStages[side.stage]:tools[row.tool][1]}{kind?" · "+operationStages[kind.stage]:""}</strong><span className={"nd-tag "+badge}>{stalled?"Sin cierre recibido":order&&row.result==="unverified"?"Resultado sin verificar":results[row.result]}</span></div>
    <div className="nd-meta">{stamp.format(row.at)} · {seconds(row.ms)}{row.ms>=10000?" · Lenta":""} · {platforms[row.platform]} · {browsers[row.browser]} · {modes[row.mode]}</div>
    {route&&<div className="nd-meta"><strong>{route}</strong></div>}
    {order&&<div className="nd-note">{row.points.filter(p=>p.stage.startsWith("want_")).map(p=>
      <div key={p.stage}>{operationStages[p.stage]} · {p.code==="ok"?"Con evidencia":p.code==="uncertain"?"Intento sin comprobar":"Sin acción asociada"}</div>)}
      {row.points.filter(p=>p.stage==="first_call").map(p=><div key={p.stage}>Hasta la primera acción · {seconds(p.ms)}</div>)}</div>}
    {info&&<section className="nd-cause" aria-label="Diagnóstico de la operación">
      <strong>{info.area}</strong>
      {(issues.includes(row.result)||stalled)&&<a href={"/desarrollador/simulacion?evento="+row.id} style={{display:"block",color:"#075e64",textDecoration:"underline"}}>Revisar incidente real ↗</a>}
      {info.evidence&&<div>{info.evidence}</div>}
      {info.step&&<div>Etapa · {info.step}</div>}
      {info.expected.length>0&&<div>Acciones posibles para la orden · {info.expected.map(name=>tools[name][1]).join(" / ")}</div>}
      {info.calls.length>0&&<div>En el turno · {info.calls.map(([name,n])=>tools[name][1]+(n>1?" × "+n:"")).join(" · ")}</div>}
      {info.repetitions.map(([name,n])=><div key={name}><b>Posible ciclo</b> · {tools[name][1]} se repitió {n} veces sin comprobar la orden.</div>)}
      {info.gaps.map(gap=><div key={gap} className="nd-gap">{gap}</div>)}
      {info.problem&&<div className="nd-meta">Prueba sugerida · {lessonPlans[incidentLesson({
        signal:row.signal,mode:row.mode,result:stalled?"stalled":row.result,stages:row.points.map(p=>p.stage+"."+p.code),
      })].check}</div>}
    </section>}
    {causal.timeline&&<section className="nd-cause" aria-label="Reconstrucción causal">
      <strong>{issues.includes(row.result)?"Reconstrucción causal · "+(causal.certainty==="observed"?"Condición observada":causal.certainty==="hypothesis"?"Hipótesis":"Evidencia insuficiente"):"Cronología técnica"}</strong>
      {issues.includes(row.result)&&<><div>{causalReasons[causal.reason]}</div>
        <div>Componente · {causalInvestigations[causal.reason].component}</div>
        {causal.stage&&<div>Condición · {operationStages[causal.stage as keyof typeof operationStages]??causal.stage}</div>}
        <div className="nd-meta">{causalInvestigations[causal.reason].next}</div>
      </>}
      {causal.dependencies.map(d=><div key={d} className="nd-note">{dependencyLabels[d]}</div>)}
      <details><summary>Cronología del canal y coordinador</summary>
        <p className="nd-meta">Motor: {causal.timeline.model??"Sin identificar"} · 0 s = recepción de la llamada. Los eventos del canal pueden pertenecer a otra voz; no prueban quién habló.
          {causal.timeline.dropped>0&&" Cronología parcial: se descartaron eventos intermedios."}</p>
        <ol>{causal.timeline.events.map(([stage,ms],i)=><li key={i}><span>{causalLabels[stage]}</span><b>{seconds(ms)}</b></li>)}</ol>
      </details>
    </section>}
    {row.signal!=="none"&&info?.evidence!==signals[row.signal]&&<div className="nd-note">{signals[row.signal]}</div>}
    {row.points.filter(p=>p.budgetDiagnostic).map((p,i)=><div key={i} className="nd-note">{budgetDiagnosticText(p.budgetDiagnostic!)}</div>)}
    {tools[row.tool][0]==="stalls"&&row.result!=="running"&&<div>{row.points.some(p=>p.stage==="video_frames"&&p.code==="ok")?"Fotogramas enviados desde el PC":
      row.points.some(p=>p.stage==="video_frames"&&p.code==="failed")?"Sin fotogramas enviados en la comprobación":
      row.points.some(p=>p.stage==="video_on")?"Video activado · Envío sin comprobar":"Sin activación de video"}</div>}
    {row.points.some(p=>p.stage==="issued_check"&&p.code==="ok")&&<div>Documento emitido y releído</div>}
    {row.points.some(p=>p.stage==="mail_ack"&&p.code==="ok")&&<div>Envío aceptado · Recepción sin comprobar</div>}
    {row.result==="mail_unknown"&&<div className="nd-note">Comprobar en Enviados antes de repetir.</div>}
    {row.requested>0&&<div>Marcas en esta llamada · {row.requested} solicitadas · {row.confirmed} confirmadas · {row.checked??"—"} verificadas</div>}
    <details><summary>Etapas y versión</summary>
      <p className="nd-meta">Compilación del {version(row.build)} · Operación {row.id.slice(0,8)}</p>
      {row.points.length?<ol>{row.points.filter(p=>!p.stage.startsWith("want_")&&p.stage!=="first_call").map((point,i)=><li key={i}>
        <span>{operationStages[point.stage]}{point.recordingFor&&" · Operación "+point.recordingFor.slice(0,8)}{point.recordingId&&" · Grabación "+point.recordingId.slice(0,8)}{!order&&" · "+traceCodeLabels[point.code]}</span>{!order&&<b>{point.stage.startsWith("audio_measure_")?point.ms.toLocaleString("es-CL"):seconds(point.ms)}</b>}
      </li>)}</ol>:<p>Sin etapas adicionales recibidas.</p>}
      {row.result==="mismatch"&&<p className="nd-note">Alta prioridad. La relectura contradice el resultado. Revisar antes de repetir.</p>}
    </details>
  </article>;
}

export function NizaOperationCenter(){
  const [filter,setFilter]=useState<ReportFilter>(initial);
  const [report,setReport]=useState<Report|null>(null);
  const [flow,setFlow]=useState("");
  const [history,setHistory]=useState<Flow|null>(null);
  const [error,setError]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError(false);setHistory(null);
    if(!flow)setReport(null);
    const query=flow?new URLSearchParams({flow}):new URLSearchParams(filter);
    void fetch(endpoint+"?"+query,{credentials:"same-origin",cache:"no-store",signal:controller.signal})
      .then(async res=>{
        if(!res.ok)throw Error();
        const data=await res.json();
        if(controller.signal.aborted)return;
        if(flow)setHistory(data as Flow);else setReport(data as Report);
      }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[filter,flow,refresh]);
  const change=(key:keyof ReportFilter,value:string)=>{
    setFlow("");
    setFilter(f=>({...f,[key]:value,...(key==="period"?{day:""}:{}),...(key==="area"?{action:"",step:""}:{})}));
  };
  const shortcut=(area:"documents"|"intake"|"agenda"|"budgets",status="")=>{
    setFlow("");
    setFilter(f=>({...initial,area,status,mode:area==="budgets"?"":"voice",platform:f.platform,period:f.period,day:f.day}));
  };
  const select=(label:string,key:keyof ReportFilter,options:Record<string,string>,all="Todos")=>
    <label>{label}<select aria-label={label} value={filter[key]} onChange={e=>change(key,e.target.value)}>
      {all&&<option value="">{all}</option>}
      {Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>;
  const total=stats(report?.totals??[]);
  const rows=flow?history?.events:report?.recent;
  return <section className="nd" aria-label="Centro de Diagnóstico de Niza" data-testid="niza-operation-center" id="diagnostico-niza">
    <div className="nd-line">
      <div><div className="nd-overline">SpeakDent · Desarrollo</div><h3>Centro de Diagnóstico de Niza</h3></div>
      <button type="button" onClick={()=>setRefresh(n=>n+1)}>Actualizar</button>
    </div>
    <p className="nd-meta">Actividad técnica de los últimos 30 días · Hora de Chile{report?" · Actualizado "+stamp.format(report.now):""}</p>
    <SidebandPilot inspect={step=>{setFlow("");setFilter({...initial,step,area:"audio_health",platform:filter.platform,period:filter.period});}}/>
    <NizaVisualIncidents onFlow={setFlow}/>
    <EngineHealth key={refresh}/>
    <NizaVoiceIncidents onFlow={setFlow}/>
    <Learning key={refresh}/>
    <div className="nd-line nd-shortcuts">
      <button type="button" onClick={()=>{setFlow("");setFilter({...initial,area:"intentions"});}}>Órdenes y ejecución</button>
      <button type="button" onClick={()=>{setFlow("");setFilter({...initial,area:"intentions",status:"issues"});}}>Órdenes por revisar</button>
      <button type="button" onClick={()=>{setFlow("");setFilter({...initial,area:"intentions",status:"intent_unclear"});}}>Órdenes sin identificar</button>
      <button type="button" onClick={()=>shortcut("budgets")}>Presupuestos</button>
      <button type="button" onClick={()=>shortcut("budgets","issues")}>Presupuestos por revisar</button>
      <button type="button" onClick={()=>shortcut("intake")}>Ingreso por voz</button>
      <button type="button" onClick={()=>shortcut("agenda")}>Correo de agenda</button>
      <button type="button" onClick={()=>shortcut("documents")}>Documentos por voz</button>
      <button type="button" onClick={()=>shortcut("documents","issues")}>Documentos por revisar</button>
    </div>
    <div className="nd-filters">
      {select("Período","period",periods,"")}
      <label>Fecha específica<input type="date" value={filter.day} onChange={e=>change("day",e.target.value)}/></label>
      {select("Plataforma","platform",platforms,"Todas")}
      {select("Navegador","browser",browsers)}
      {select("Modo","mode",{voice:"Todos los modos de voz",...modes})}
      {select("Área","area",areas,"Todas")}
      {select("Acción","action",Object.fromEntries(Object.entries(tools).filter(([,v])=>!filter.area||v[0]===filter.area).map(([key,v])=>[key,v[1]])),"Todas")}
      {select("Tipo o etapa","step",extraStages,"Todos")}
      {select("Resultado","status",{issues:"Requiere revisión",...results})}
      {select("Versión","build",Object.fromEntries([...new Set([...(report?.builds??[]),...(filter.build?[Number(filter.build)]:[])])].map(n=>[String(n),version(n)])),"Todas")}
    </div>
    <div className="nd-line">
      <small>{filter.day?"La fecha específica sustituye al período.":"Las órdenes y las llamadas se registran por separado."}</small>
      <button type="button" onClick={()=>{setFlow("");setFilter({...initial});}}>Limpiar filtros</button>
    </div>
    {error&&<p role="alert">No se pudo consultar el diagnóstico. Vuelve a actualizar.</p>}
    {!error&&!report&&<p role="status">Consultando registros…</p>}
    {report&&<>
      <NizaImpact key={JSON.stringify([filter,refresh])} filter={filter}/>
      {total.mismatch>0&&<div className="nd-line nd-note"><strong>Alta prioridad · {total.mismatch} con discrepancias al releer</strong>
        <button type="button" onClick={()=>change("status","mismatch")}>Ver discrepancias</button></div>}
      {filter.area==="intentions"&&<p className="nd-meta">Señales orientativas para órdenes reconocidas. Una aclaración o una confirmación pendiente no es una omisión. Revisa el recorrido antes de repetir una acción.</p>}
      <div className="nd-cards">
        {([[total.n,filter.area==="intentions"?"Órdenes":filter.area?"Operaciones":"Registros"],[total.errors,"Por revisar"],[total.interrupted,"Interrumpidas"],
          [percentage(total.verified,total.writes),"Guardados verificados"],[seconds(total.ms),"Tiempo medio"],[total.slow,"De 10 s o más"]] as const)
          .map(([n,label])=><div key={label}><strong>{n}</strong>{label}</div>)}
      </div>
      <p className="nd-meta">{total.verified} de {total.writes} intentos con relectura confirmada. Este porcentaje solo incluye guardados de ingreso, documentos, presupuestos, evoluciones y odontograma con seguimiento de escritura. Excluye consultas y preguntas.</p>
      {!total.n?<p className="nd-none">Sin operaciones recibidas para estos filtros. Aún no hay datos para evaluar esta selección.</p>:<>
        <div className="nd-compare">
          {Object.entries(platforms).filter(([k])=>!filter.platform||k===filter.platform).map(([key,name])=>{
            const p=stats(report.totals.filter(r=>r.platform===key));
            return <section key={key} aria-label={name}>
              <div className="nd-line"><h4>{name}</h4><b>{p.n} llamadas</b></div>
              {p.n?<><p className="nd-meta">{p.errors} por revisar · {p.interrupted} interrupciones</p>
                <div className="nd-bar" aria-hidden="true"><div style={{width:(100*p.errors/p.n)+"%"}}/></div>
                {Object.entries(areas).map(([k,v])=><div className="nd-line" key={k}><span>{v} por revisar</span><b>{p.byArea[k as keyof typeof areas]}</b></div>)}
                <div className="nd-line"><span>Tiempo medio</span><b>{seconds(p.ms)}</b></div>
                <div className="nd-line"><span>Verificados</span><b>{p.verified} / {p.writes}</b></div>
              </>:<p>Sin actividad recibida</p>}
            </section>;
          })}
        </div>
        {(!filter.area||filter.area==="intake"||filter.area==="documents"||filter.area==="agenda")&&<div className="nd-compare">
          {filter.area!=="documents"&&filter.area!=="agenda"&&<section>
            <h4>Ingreso de pacientes</h4>
            <div className="nd-line"><span>Fichas creadas según la aplicación</span><b>{total.created}</b></div>
            <div className="nd-line"><span>Cierres con identidad releída</span><b>{total.intakeVerified}</b></div>
            <div className="nd-line"><span>Coincidencias con fichas existentes</span><b>{total.existing}</b></div>
            <div className="nd-line"><span>Datos por corregir</span><b>{total.corrections}</b></div>
            <p className="nd-meta">El ingreso puede continuar después de crear la ficha. Al cerrar se cotejan el identificador y el nombre.</p>
          </section>}
          {filter.area!=="intake"&&<section>
            <h4>{filter.area==="agenda"?"Correo de agenda":"Documentación y correo"}</h4>
            {filter.area!=="agenda"&&<div className="nd-line"><span>Relecturas de documentos emitidos</span><b>{total.issued}</b></div>}
            <div className="nd-line"><span>Envíos aceptados</span><b>{total.accepted}</b></div>
            <div className="nd-line"><span>Solicitudes de envío fallidas</span><b>{total.sendFailed}</b></div>
            <div className="nd-line"><span>Envíos sin confirmar</span><b>{total.sendUnknown}</b></div>
            <p className="nd-meta">La aceptación del correo no acredita recepción ni firma. Si el resultado es incierto, revisar Enviados antes de repetir.</p>
          </section>}
        </div>}
        {(!filter.area||filter.area==="search")&&<div className="nd-meta">Búsqueda · {total.empty} sin coincidencias · {total.ambiguous} con varias · {total.selected} aperturas verificadas</div>}
        {(!filter.area||filter.area==="chart"||filter.area==="evolution")&&<div className="nd-meta">Odontograma · {total.requested} marcas solicitadas en llamadas · {total.confirmed} confirmadas · {total.checked} con verificación positiva, incluidas las de evoluciones</div>}
        {total.top.length>0&&<div className="nd-patterns"><h4>Incidencias frecuentes</h4>
          {total.top.map(({tool,result,signal,count})=><div key={tool+result+signal} className="nd-line">
            <span>{tools[tool][1]} · {results[result]} · {signals[signal]}</span><b>{count}</b></div>)}</div>}
        <div className="nd-line"><h4>{flow?"Recorrido "+flow.slice(0,8):"Últimas operaciones"}</h4>
          {flow&&<button type="button" onClick={()=>setFlow("")}>Volver a resultados</button>}</div>
        {flow&&<p className="nd-meta">Todas las etapas de este recorrido, incluso fuera del filtro actual. El identificador cambia al iniciar otra búsqueda.</p>}
        {flow&&history&&<FlowEvidence key={flow+":"+refresh} flow={flow}/>}
        {flow&&!history&&!error&&<p role="status">Cargando recorrido…</p>}
        {rows&&<div className="nd-list">{rows.map(row=><div key={row.id}>
          <OperationRow row={row} now={report.now}/>
          {!flow&&<button type="button" onClick={()=>{setHistory(null);setFlow(row.flow);}}>Ver recorrido · {row.flow.slice(0,8)}</button>}
        </div>)}</div>}
        {(flow?history?.hasMore:report.hasMore)&&<small>{flow?"Se muestran las primeras 100 operaciones del recorrido.":"Se muestran las 60 más recientes. El resumen cubre todo el período filtrado."}</small>}
      </>}
    </>}
    <p className="nd-meta">Las señales orientan la revisión. Una consulta sin coincidencias o una aclaración no implica un fallo. Un inicio sin cierre puede deberse a una desconexión o al cierre del navegador. Los tiempos de etapas pueden superponerse.</p>
    <style>{`
      .nd{min-width:0;padding:clamp(12px,2vw,24px);border:1px solid #dfd9d2;border-radius:16px;background:white;color:#292740;font-size:14px;line-height:1.5;overflow-wrap:anywhere}
      .nd *{box-sizing:border-box;min-width:0}
      .nd h3,.nd h4,.nd p,.nd ol{margin:0}
      .nd h3{font-size:clamp(18px,2.2vw,24px);font-weight:700;letter-spacing:-.025em}
      .nd h4{font-size:16px;font-weight:650}
      .nd .nd-overline{font-size:11px;text-transform:uppercase;letter-spacing:.1em;color:#5c4faf;font-weight:700}
      .nd .nd-meta,.nd small{font-size:12px;color:#625f76;margin:5px 0}
      .nd .nd-line,.nd li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px}
      .nd button,.nd input,.nd select{appearance:auto;font:inherit;font-size:13px;color:#343247;border:1px solid #dad8e5;border-radius:9px;background:white;padding:8px;min-height:40px;max-width:100%}
      .nd button{cursor:pointer;color:#443594;font-weight:600;background:#f6f4ff;padding:8px 13px}
      .nd button:hover{background:#eae6ff}
      .nd .nd-filters,.nd .nd-cards,.nd .nd-compare{display:grid;gap:10px;margin:16px 0}
      .nd .nd-shortcuts{justify-content:flex-start;margin-top:14px}
      .nd .nd-filters{grid-template-columns:repeat(5,minmax(0,1fr))}
      @media(max-width:1050px){.nd .nd-filters{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @media(max-width:370px){.nd .nd-filters{grid-template-columns:1fr}}
      .nd label{font-size:12px;color:#57536b;font-weight:600}
      .nd select,.nd input{display:block;width:100%;margin-top:4px;font-weight:400}
      .nd .nd-cards{grid-template-columns:repeat(auto-fit,minmax(min(124px,100%),1fr))}
      .nd .nd-cards>div{padding:12px;border-radius:10px;background:#f4f3fa;font-size:12px}
      .nd .nd-cards strong{display:block;font-size:22px;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
      .nd .nd-compare{grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr))}
      .nd .nd-compare section,.nd .nd-patterns{border:1px solid #e5e3ee;padding:14px;border-radius:12px;font-size:13px;line-height:1.85}
      .nd .nd-bar{height:7px;border-radius:5px;background:#dbd6fa;overflow:hidden;margin:10px 0}
      .nd .nd-bar>div{height:100%;background:#cb6026}
      .nd .nd-patterns,.nd .nd-none{margin:18px 0;padding:14px;background:#fff8ef}
      .nd .nd-cause{margin:8px 0;padding:10px 12px;border-left:3px solid #7562b9;background:#f5f3fc;border-radius:4px;overflow-wrap:anywhere}
      .nd .nd-gap{color:#804008;margin-top:4px}
      .nd .nd-list{max-height:34rem;overflow-y:auto;margin-top:12px}
      .nd .nd-list>div{border-top:1px solid #e5e3ee;padding:14px 2px}
      .nd .nd-row{font-size:13px}
      .nd .nd-tag{padding:3px 8px;border-radius:7px;font-size:12px;font-weight:600}
      .nd .red,.nd .nd-note,.nd [role=alert]{color:#952e29;background:#fff1ed}
      .nd .nd-note{padding:6px 10px;border-radius:7px}
      .nd .amber{color:#884213;background:#fff0d5}
      .nd .green{color:#075c46;background:#e1f6ee}
      .nd .blue{color:#3b4b94;background:#ecf0ff}
      .nd summary{cursor:pointer;font-weight:600;color:#47416d;padding:8px 0}
      .nd ol{padding:6px 10px;background:#f8f8fa;border-radius:8px}
      .nd li{padding:5px 0}
    `}</style>
  </section>;
}


function verdictLabel(code:string){
  return code==="candidate"?"Mejora por verificar":code==="regression"?"Revisar retroceso":
    code==="unchanged"?"Sin mejora":"Evidencia insuficiente";
}
function Learning(){
  const [data,setData]=useState<LearningReport>();
  const [status,setStatus]=useState("");
  async function read(){
    setStatus("Consultando…");
    try{
      const res=await fetch(endpoint+"?learning=1",{cache:"no-store"});
      if(!res.ok)throw Error();
      setData(await res.json());setStatus("");
    }catch{setStatus("No se pudo leer el informe.");}
  }
  return <details onToggle={e=>{if(e.currentTarget.open&&!data)void read();}}>
    <summary>Aprendizaje técnico y comparación de versiones</summary>
    <p role="status">{status}</p>
    {data&&<>
      <p>Últimos 30 días, independiente de los filtros. Hasta 2.000 eventos. {data.truncated&&"Muestra parcial."} {data.blind} señales negativas sin causa precisa en la última versión. {data.active} en curso. {data.excluded} descartados.</p>
      <p>Antes · {data.beforeBuild?version(data.beforeBuild):"Sin referencia"} / Después · {data.afterBuild?version(data.afterBuild):"Sin datos"}</p>
      {data.incidents&&<details>
        <summary>Reincidencias y puntos ciegos · versión actual</summary>
        <p>{data.incidents.loops} órdenes con posible ciclo · {data.incidents.gaps} registros con evidencia incompleta.</p>
        <p className="nd-meta">Un posible ciclo requiere tres llamadas a la misma herramienta dentro de una orden sin resolver. Una reincidencia requiere al menos dos recorridos distintos del mismo modo y plataforma en la muestra.</p>
        {data.incidents.recurring.map((r,i)=><p key={i}><b>{r.goal??tools[r.tool][1]}</b> · {platforms[r.platform]} · {modes[r.mode]} · {r.area} · {results[r.result]} · {r.count} registros en {r.flows} recorridos</p>)}
        {!data.incidents.recurring.length&&<p>Sin reincidencias en la muestra.</p>}
        {data.incidents.omitted>0&&<p>{data.incidents.omitted} patrones adicionales.</p>}
      </details>}
      {data.deviceActivity&&<details>
        <summary>Actividad por dispositivo · últimas 24 horas · versiones registradas</summary>
        <p>Solo eventos recibidos. Las versiones anteriores no registraban la conexión por separado. {data.deviceActivity.truncated&&"Lista parcial."}</p>
        {data.deviceActivity.rows.map((r,i)=><p key={i}>{platforms[r.platform]} · {modes[r.mode]} · {r.build?version(r.build):"Sin versión"} · {r.connections} conexiones · {r.reviews} evaluaciones · {r.operations} operaciones · última hora con actividad {stamp.format(r.lastHour)}</p>)}
      </details>}
      {data.voiceOrders?.length>0&&<details>
        <summary>Órdenes de voz por resultado · versión actual</summary>
        {data.voiceOrders.map((r,i)=><p key={i}>{platforms[r.platform]} · {modes[r.mode]} · {operationStages[r.goal]} · {results[r.result]} × {r.count}
          {r.input&&<><br/>{operationStages[r.input]}</>}
          {r.links?.map((stage,n)=><span key={n}><br/>{operationStages[stage]}</span>)}</p>)}
      </details>}
      {data.releases?.length>0&&<details>
        <summary>Historial de versiones · {verdictLabel(data.verdict)}</summary>
        {data.releases.map(r=><p key={r.build}>{version(r.build)} · {r.sha.slice(0,8)} · {verdictLabel(r.verdict)} · {r.evaluated} evaluaciones · {r.adverse} negativas · {seconds(r.mean_ms)} · {r.measured?"Medido "+stamp.format(r.measured):"Medición pendiente"}</p>)}
      </details>}
      <p>El porcentaje y el tiempo medio consideran solo verificaciones y señales negativas. En órdenes se compara el cumplimiento con evidencia, separado del guardado. Una tendencia requiere 10 recorridos por versión y pruebas antes de publicar.</p>
      {data.failures.length>0&&<strong>Prioridades por recorridos distintos</strong>}
      {data.failures.map((p,i)=><p key={i}>{tools[p.tool][1]} · {results[p.result]} · {signals[p.signal]}{p.causal&&" · "+causalReasons[p.causal.reason]}{p.reason&&" · "+p.reason} · {p.flows} recorridos · {p.count} eventos · {modes[p.mode]} · {platforms[p.platform]}
        {p.lesson&&<><br/>Prueba sugerida · {lessonPlans[p.lesson.id].check}
          {p.lesson.previousFlows!==null&&<><br/>Misma secuencia en la versión anterior · {p.lesson.previousFlows} recorridos en la muestra.</>}
        </>}
      </p>)}
      {data.verified.length>0&&<details>
        <summary>Procedimientos con verificación</summary>
        {data.verified.map((p,i)=><p key={i}>{tools[p.tool][1]} · {modes[p.mode]} · {platforms[p.platform]} · {p.flows} recorridos · {p.count} eventos<br/>
          {p.stages.map(s=>operationStages[s.split(".")[0] as keyof typeof operationStages]).join(" → ")}</p>)}
      </details>}
      {data.channelComparisons?.length>0&&<details>
        <summary>Voz y chat · misma operación, plataforma y versión</summary>
        <p>Comparación descriptiva: no son necesariamente las mismas órdenes ni los mismos pacientes.</p>
        {data.channelComparisons.map(r=><p key={[r.tool,r.platform,r.mode].join("/")}>{tools[r.tool][1]} · {platforms[r.platform]} · {modes[r.mode]} frente a chat<br/>
          Voz: {r.voice.flows} recorridos · {r.voice.success??"—"} % · {seconds(r.voice.meanMs)}<br/>
          Chat: {r.chat.flows} recorridos · {r.chat.success??"—"} % · {seconds(r.chat.meanMs)}<br/>
          {!r.sufficient&&"Muestra insuficiente para comparar."}</p>)}
      </details>}
      {data.comparisons.map(({tool,mode,platform,before,after,trend,outcomes})=><details key={[tool,mode,platform].join("/")}>
        <summary>{tools[tool][1]} · {modes[mode]} · {platforms[platform]} · {({insufficient:"Evidencia insuficiente",regression:"Posible retroceso",candidate:"Mejora por verificar",unchanged:"Sin mejora comprobada"})[trend]}</summary>
        {outcomes&&<p>Versión actual · {outcomes.after.confirmed} con evidencia · {outcomes.after.failed} fallidas · {outcomes.after.unchecked} sin verificar · {outcomes.after.pending} pendientes · {outcomes.after.cancelled} canceladas</p>}
        {[before,after].map((m,i)=><p key={i}>{i?"Después":"Antes"} · {m.flows} recorridos evaluables · {tool==="intent_review"?m.met+" cumplidas":m.verified+" verificadas"} · {m.negative} negativas · {m.neutral} neutras · {percentage(m.verified+m.met,m.verified+m.met+m.negative)} · {seconds(m.meanMs)}</p>)}
      </details>)}
    </>}
  </details>;
}
