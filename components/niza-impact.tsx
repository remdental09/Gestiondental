"use client";

import { useEffect, useState } from "react";
import { platforms } from "@/lib/niza-operations";
import type { ReportFilter } from "@/lib/niza-operation-report";
import { positiveSeconds, timeSavings, usdPerSuccess, type Impact } from "@/lib/niza-impact";

const baselineKey="speakdent.niza.manual-seconds.v1";
const fmt=(n:number,digits=1)=>n.toLocaleString("es-CL",{maximumFractionDigits:digits});
const percent=(n:number,d:number)=>d?fmt(n/d*100)+" %":"Sin datos";
const units=(n:number,one:string,many:string)=>n+" "+(n===1?one:many);
const usd=(n:number|null)=>n===null?"Sin datos":n>0&&n<0.0001?"< US$0,0001":"US$"+fmt(n,4);
function amount(value:string){
  const n=Number(value.replace(",","."));
  return /^\d{1,9}([.,]\d{1,6})?$/.test(value)&&Number.isFinite(n)?n:null;
}

function ManualTime({data,references,save}:{data:Impact;references:Record<string,number>;save:(key:string,n:number|null)=>void}){
  const [selected,select]=useState(data.comparisons[0]?.key);
  const [seconds,setSeconds]=useState("");
  const [start,setStart]=useState<number|null>(null);
  const task=data.comparisons.find(r=>r.key===selected);
  const n=amount(seconds);
  if(!task)return <p>Falta una orden individual con tiempo hasta el resultado comprobado.</p>;
  return <>
    <label>Tarea y dispositivo
      <select aria-label="Tarea y dispositivo" value={selected} disabled={start!==null} onChange={e=>{select(e.target.value);setSeconds("");}}>
        {data.comparisons.map(c=><option value={c.key} key={c.key}>{platforms[c.platform]} · {c.label} ({c.timed})</option>)}
      </select>
    </label>
    <p>Niza tardó en promedio <b>{fmt(task.elapsed/task.timed/1000,2)} s</b> en {units(task.timed,"orden","órdenes")}.
      {references[selected]?" Referencia manual guardada de "+fmt(references[selected],2)+" s.":" Falta el tiempo manual."}</p>
    <div className="ni-controls">
      <label>Segundos manuales
        <input inputMode="decimal" placeholder="Sin medir" disabled={start!==null} value={seconds}
          onChange={e=>setSeconds(e.target.value)} aria-invalid={!!seconds&&!positiveSeconds(n)}/>
      </label>
      <button type="button" onClick={()=>{
        if(start===null){setStart(performance.now());setSeconds("");}
        else{setSeconds(((performance.now()-start)/1000).toFixed(2));setStart(null);}
      }}>{start===null?"Cronometrar":"Detener cronómetro"}</button>
      <button type="button" disabled={!positiveSeconds(n)||start!==null} onClick={()=>{save(selected,n);setSeconds("");}}>Guardar referencia</button>
      {references[selected]>0&&<button type="button" disabled={start!==null} onClick={()=>save(selected,null)}>Quitar referencia</button>}
    </div>
    {seconds&&!positiveSeconds(n)&&<p role="alert">Ingresa un tiempo mayor que cero y de hasta 24 horas, en segundos.</p>}
    <p className="nd-meta">Cronometra la tarea manual en otra pestaña o ingresa el promedio medido. Se guarda solo el tiempo por tarea y plataforma en este navegador. El tiempo de Niza va desde el inicio del turno hasta la comprobación. Se excluyen turnos con varias tareas, confirmaciones posteriores y duraciones superiores a cinco minutos.</p>
  </>;
}

function ImpactPanel({data}:{data:Impact}){
  const [references,setReferences]=useState<Record<string,number>>({});
  const [temporary,setTemporary]=useState(false);
  const [ai,setAi]=useState("");
  const [infra,setInfra]=useState("");
  useEffect(()=>{
    try{
      const raw=JSON.parse(localStorage.getItem(baselineKey)??"{}");
      setReferences(Object.fromEntries(Object.entries(raw).filter(([k,v])=>/^(android|pc|ios)\/want_[a-z_]+\/[a-z_]+$/.test(k)&&positiveSeconds(v))) as Record<string,number>);
    }catch{setTemporary(true);}
  },[]);
  function save(key:string,n:number|null){
    const next={...references};
    if(n===null)delete next[key];else next[key]=n;
    setReferences(next);
    try{localStorage.setItem(baselineKey,JSON.stringify(next));setTemporary(false);}catch{setTemporary(true);}
  }
  const time=timeSavings(data.comparisons,references);
  const cost=usdPerSuccess(data.succeeded,amount(ai),amount(infra));
  const live=data.spend&&data.voiceSuccess&&data.spend.pending===0?data.spend.micros/1e6/data.voiceSuccess:null;
  const cards=[
    ["Al primer intento",percent(data.first,data.evaluated),data.first+" de "+units(data.evaluated,"orden","órdenes")],
    ["Confiabilidad",percent(data.verified,data.attempts),data.verified+" de "+units(data.attempts,"escritura","escrituras")+" sin alertas"],
    ["Recuperación",percent(data.resumed,data.interruptions),data.resumed+" de "+units(data.interruptions,"interrupción","interrupciones")],
    [time.minutes!==null&&time.minutes<0?"Tiempo adicional":"Ahorro estimado",time.minutes===null?"Sin referencia":fmt(Math.abs(time.minutes),2)+" min",
      time.count?fmt(Math.abs(time.perOrder!),2)+" s "+(time.perOrder!<0?"más":"menos")+" por orden · "+units(time.count,"comparable","comparables"):"Mide la misma tarea manual"],
    [cost!==null?"Costo por éxito":live!==null?"Voz por éxito de voz":"Costo por éxito",usd(cost??live),
      cost!==null?"IA e infraestructura · "+units(data.succeeded,"éxito","éxitos"):live!==null?"Solo GPT-Live · "+units(data.voiceSuccess,"éxito","éxitos"):"Falta gasto o éxito comprobado"]
  ];
  return <>
    <div className="nd-line">
      <h4>Resultados de Niza</h4>
      <span className="nd-meta">{units(data.succeeded,"orden comprobada","órdenes comprobadas")} de {units(data.evaluated,"evaluable","evaluables")} · {units(data.excluded,"registro excluido","registros excluidos")}</span>
    </div>
    <div className="ni-grid">
      {cards.map(([label,value,note])=><div key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}
    </div>
    {(data.conflicts+data.identity+data.duplicates>0)&&<p className="nd-note">
      {[data.conflicts&&units(data.conflicts,"discrepancia al releer","discrepancias al releer"),
        data.identity&&units(data.identity,"alerta de identidad","alertas de identidad"),
        data.duplicates&&units(data.duplicates,"señal de repetición o comprobante previo","señales de repetición o comprobante previo")].filter(Boolean).join(" · ")}. Una alerta puede corresponder a una acción bloqueada.
    </p>}
    <details><summary>Medir el ahorro y el costo por orden</summary>
      <div className="ni-inputs">
        <section><b>Comparar con el trabajo manual</b>
          <ManualTime data={data} references={references} save={save}/>
          {temporary&&<p role="status">No hay almacenamiento local disponible. Las referencias durarán hasta cambiar de vista.</p>}
        </section>
        <section><b>Gasto de la selección en dólares</b>
          {data.spend?<p>GPT-Live estima {usd(data.spend.micros/1e6)} en {units(data.spend.sessions,"sesión de voz iniciada","sesiones de voz iniciadas")} en el período. {data.spend.pending>0?data.spend.pending+" sin cierre. Se omite el costo unitario de voz.":"Incluye espera y fallos. Excluye video, otros modelos e infraestructura."}</p>:
            <p>Sin gasto de voz atribuible a esta selección. El consumo global solo se muestra para todo el período sin desgloses, con todos los modos o toda la voz.</p>}
          <div className="ni-controls">
            <label>IA total (incluida voz)<input inputMode="decimal" placeholder="US$" value={ai} onChange={e=>setAi(e.target.value)} aria-invalid={!!ai&&amount(ai)===null}/></label>
            <label>Infraestructura<input inputMode="decimal" placeholder="US$" value={infra} onChange={e=>setInfra(e.target.value)} aria-invalid={!!infra&&amount(infra)===null}/></label>
          </div>
          {((ai&&amount(ai)===null)||(infra&&amount(infra)===null))&&<p role="alert">Usa importes positivos o cero, sin separador de miles y con hasta seis decimales.</p>}
          <p className="nd-meta">Usa el gasto total de esta selección, incluidos los intentos fallidos. Se divide por todas sus órdenes comprobadas. Los importes reemplazan la estimación de voz y se borran al filtrar o actualizar.</p>
        </section>
      </div>
    </details>
    <details><summary>Cómo se calculan los indicadores</summary>
      <p>Se cuentan órdenes identificadas de voz y chat con medición de intentos. Las llamadas auxiliares no suman órdenes. Se excluyen registros antiguos sin medición, esperas, cancelaciones, frases sin identificar y solicitudes de chat con varios objetivos.</p>
      <p>El primer intento exige una acción comprobada en el turno sin repetición ni confirmación posterior. La recuperación exige evidencia de la misma orden tras una interrupción técnica. Una petición en otro turno puede ser otra orden.</p>
      <p>La confiabilidad se calcula sobre intentos de escritura con seguimiento. Se exige verificación, evidencia del efecto o relectura y ausencia de alertas de repetición o de identidad. No constituye una auditoría independiente de las fichas.</p>
      <p>El gasto automático divide el estimado de las sesiones de voz iniciadas en el período por las órdenes de voz comprobadas en ese intervalo. Es una referencia global. Los registros excluidos pueden afectar la estimación.</p>
    </details>
  </>;
}

export function NizaImpact({filter}:{filter:ReportFilter}){
  const [data,setData]=useState<Impact|null>(null);
  const [error,setError]=useState(false);
  const query=new URLSearchParams({...filter,impact:"1"}).toString();
  useEffect(()=>{
    const controller=new AbortController();
    void fetch("/api/live/operations?"+query,{cache:"no-store",credentials:"same-origin",signal:controller.signal})
      .then(async res=>{
        if(!res.ok)throw Error();
        const body=await res.json() as Impact;
        if(!Array.isArray(body.comparisons))throw Error();
        if(!controller.signal.aborted)setData(body);
      }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[query]);
  return <section className="ni" aria-label="Indicadores operativos" data-testid="niza-impact">
    {error?<p role="status">Indicadores no disponibles. Puedes consultar los registros y volver a actualizar.</p>:
      data?<ImpactPanel data={data}/>:<p role="status">Calculando indicadores…</p>}
    {(filter.status||filter.step)&&<p className="nd-meta">Los indicadores incluyen todos los resultados y etapas para conservar la base de comparación. Los filtros de resultado y etapa se aplican al detalle.</p>}
    <style>{`
      .nd .ni{margin:14px 0 18px;padding:16px;border:1px solid #d9d7ee;border-radius:14px;background:#fbfaff;font-size:13px}
      .nd .ni-grid,.nd .ni-inputs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(148px,100%),1fr));gap:9px;margin:10px 0}
      .nd .ni-grid>div{padding:12px;border-radius:10px;border:1px solid #e6e4f2;background:white;display:flex;flex-direction:column}
      .nd .ni-grid span{font-size:12px;color:#514778;font-weight:600}
      .nd .ni-grid strong{font-size:20px;font-variant-numeric:tabular-nums;color:#27214a;margin:3px 0;line-height:1.3}
      .nd .ni-grid small{margin:0}
      .nd .ni-inputs{grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));gap:16px}
      .nd .ni-inputs section>b,.nd .ni-inputs section>label{display:block}
      .nd .ni section>*+*,.nd .ni details p{margin-top:8px}
      .nd .ni summary{cursor:pointer;font-weight:600;color:#493a86;padding:6px 0}
      .nd .ni-controls{display:flex;flex-wrap:wrap;align-items:end;gap:8px}
      .nd .ni-controls label{flex:1 1 130px}
      .nd .ni button:disabled{opacity:.52;cursor:default}
      @media(max-width:600px){
        .nd .ni{padding:10px}
        .nd .ni-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
        .nd .ni-grid>div{padding:9px}
        .nd .ni-grid>div:last-child{grid-column:1/-1}
        .nd .ni-grid strong{font-size:17px}
      }
      .nd .ni input[aria-invalid=true]{border-color:#ac4224}
    `}</style>
  </section>;
}
