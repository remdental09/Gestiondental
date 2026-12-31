"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {actors,action,append,compare,dialogs,lifetime,limit,readRuns,view,type Actor,type Run,type Step} from "@/lib/niza-demonstration";

const key="niza.demo.v1",pending=key+".start";
const center="/desarrollador/simulacion#demostracion";
const label=(r:Run)=>r.actor+" · "+new Date(r.at).toLocaleString("es-CL",{timeZone:"America/Santiago"})+" · "+r.steps.length+" pasos"+(r.partial?" · parcial":"");
const show=(s?:Step)=>s?s.code+" · "+(s.ms/1000).toFixed(1)+" s":"—";

export function Demonstrations(){
 const [runs,set]=useState<Run[]>([]),[actor,pick]=useState<Actor>("Skydive"),[error,warn]=useState("");
 const [left,a]=useState(0),[right,b]=useState(1),[all,toggle]=useState(false);
 function load(list:Run[]){
  set(list);
  const ref=list.findIndex(r=>r.actor!=="Niza");
  const index=Math.max(0,ref);
  const niza=list.findIndex((r,i)=>i!==index&&r.actor==="Niza");
  a(index);b(niza>=0?niza:index===0?1:0);
 }
 useEffect(()=>{try{load(readRuns(sessionStorage.getItem(key)));}catch{warn("Almacenamiento de pestaña bloqueado.");}},[]);
 function start(){
  try{
   sessionStorage.setItem(pending,JSON.stringify({actor,at:Date.now()}));
   location.assign("/");
  }catch{warn("No se pudo preparar la demostración.");}
 }
 function erase(index:number){
  try{
   const next=runs.filter((_,i)=>i!==index);
   sessionStorage.setItem(key,JSON.stringify(next));load(next);
  }catch{warn("No se pudo eliminar el recorrido.");}
 }
 const ref=runs[left],attempt=runs[right];
 const rows=ref&&attempt&&left!==right?compare(ref,attempt,all):[];
 const first=rows.findIndex(row=>!row.left||!row.right);
 const select=(title:string,index:number,choose:(i:number)=>void)=><label>{title}
  <select value={index} onChange={e=>choose(Number(e.target.value))}>{runs.map((r,i)=><option key={i} value={i}>{label(r)}</option>)}</select>
 </label>;
 return <section id="demostracion">
  <h2>Enseñar a Niza mediante demostración</h2>
  <p>Prepara la misma tarea dos veces, primero con el profesional o Skydive y luego con Niza. Selecciona quién operará y pulsa Iniciar en la pantalla de trabajo.</p>
  <p><strong>Las acciones en SpeakDent son reales.</strong> Usa un entorno de prueba sin pacientes identificables. Skydive se activa por separado en tu PC.</p>
  <small>Solo se registran tipos de acciones, cambios de pantalla y tiempos. Sin texto escrito, montos, imágenes ni audio. Se conservan los últimos 10 recorridos en esta pestaña. La comparación no ejecuta acciones ni modifica el modelo.</small>
  <label>Quién hará el recorrido<select value={actor} onChange={e=>pick(e.target.value as Actor)}>{actors.map(x=><option key={x}>{x}</option>)}</select></label>
  <button onClick={start}>Preparar demostración</button>
  {error&&<p role="alert">{error}</p>}
  <h3>Comparador de recorridos</h3>
  {runs.length<2&&<p>Falta registrar {runs.length?"un segundo recorrido":"dos recorridos"} en esta pestaña.</p>}
  {runs.length>1&&<>
   {select("Referencia",left,a)}{select("Intento",right,b)}
   <label className="consent"><input type="checkbox" checked={all} onChange={e=>toggle(e.target.checked)}/>Incluir puntero, clics, edición y desplazamientos</label>
   {left===right?<p>Elige dos recorridos distintos.</p>:<>
    {(ref.partial||attempt.partial)&&<p>Hay una captura parcial. Pueden faltar pasos.</p>}
    <p role="status">{!rows.length?"Sin cambios comparables.":first<0?"Coinciden los pasos observados.":"Primera diferencia en la fila "+(first+1)+" · "+rows.filter(r=>!r.right).length+" solo en referencia · "+rows.filter(r=>!r.left).length+" solo en intento"}</p>
    <small>«Señal de Niza» indica un nuevo marco del puntero, incluso si se cancela el clic. Los tiempos parten del inicio de cada captura. Una coincidencia no verifica valores ni guardados.</small>
    <div style={{maxHeight:400,overflowY:"auto"}}>
     <div className="demoRow"><b>Fila</b><b>Referencia</b><b>Intento</b></div>
     {rows.map(({left:l,right:r},i)=><div className="demoRow" key={i} style={{background:l&&r?"white":"#fff0cd"}}><span>{i+1}</span><span>{show(l)}</span><span>{show(r)}</span></div>)}
    </div>
   </>}
  </>}
  {runs.map((r,i)=><details key={r.at} className="record"><summary>{label(r)}</summary>
   {r.steps.map((s,n)=><p key={n}>{n+1}. {show(s)}</p>)}<button onClick={()=>erase(i)}>Eliminar este recorrido</button></details>)}
  <style>{".nsim .demoRow{display:grid;grid-template-columns:3em 1fr 1fr;gap:5px;padding:8px 4px;border-bottom:1px solid #ddd;font-size:14px}"}</style>
 </section>;
}

type Props={section:string;tab:string;items:readonly {amount:number}[];budget:boolean};
export function DemoControl(props:Props){
 const [actor,set]=useState<Actor>(),[running,record]=useState(false),[message,note]=useState("");
 const [host,mount]=useState<Element|null>(null);
 const run=useRef<Run|null>(null),start=useRef(0),previous=useRef<Props|null>(null);
 const lastView=useRef("");
 useEffect(()=>{
  try{
   const p=JSON.parse(sessionStorage.getItem(pending)??"null");
   sessionStorage.removeItem(pending);
   if(p&&actors.includes(p.actor)&&Date.now()>=p.at&&Date.now()-p.at<120000)set(p.actor);
  }catch{/* No capture without a valid request. */}
 },[]);
 function finish(partial=false){
  const r=run.current;if(!r)return;
  run.current=null;record(false);
  try{
   const list=readRuns(sessionStorage.getItem(key));
   sessionStorage.setItem(key,JSON.stringify([{...r,partial},...list].slice(0,10)));
   note(partial?"Captura parcial":"Recorrido guardado");
  }catch{note("No se pudo guardar");}
 }
 function add(code:string){
  const r=run.current;if(!r)return;
  const ms=Math.round(performance.now()-start.current);
  if(ms>=lifetime)return finish(true);
  append(r,code,ms);
  if(r.steps.length>=limit)finish(true);
 }
 useEffect(()=>{
  if(!running)return;
  const screen=view(props.section,props.tab);
  if(screen!==lastView.current)add(screen);
  lastView.current=screen;
  const prev=previous.current;
  if(prev?.budget&&props.budget&&prev.items!==props.items){
   if(prev.items.length!==props.items.length)add(prev.items.length<props.items.length?"Fila añadida":"Fila retirada");
   else if(props.items.some((item,i)=>item.amount!==prev.items[i].amount))add("Valor modificado");
  }
  previous.current=props;
 },[running,props.section,props.tab,props.items,props.budget]);
 useEffect(()=>{
  if(!actor)return;
  let open=new Map<Element,string>(),paused=false;
  function scan(){
   const current=new Map<Element,string>();
   document.querySelectorAll('[role="dialog"]:not([data-state="closed"]),[role="alertdialog"]:not([data-state="closed"])').forEach(el=>{
    current.set(el,dialogs.find(([selector])=>el.matches(selector))?.[1]??"Ventana");
   });
   mount([...current.keys()].at(-1)??document.body);
   if(!running)return;
   open.forEach((name,el)=>{if(!current.has(el))add(name+" cerrada");});
   current.forEach((name,el)=>{if(!open.has(el))add(name+" abierta");});
   open=current;
   const parked=!!document.querySelector('[data-testid="parked-budget-draft"]');
   if(parked!==paused)add(parked?"Borrador en pausa":"Borrador fuera de pausa");
   paused=parked;
  }
  scan();
  const timer=setInterval(scan,180);
  if(!running)return ()=>clearInterval(timer);
  function event(e:Event){
   const el=e.target instanceof Element?e.target:null;
   if(el?.closest("[data-demo-control]"))return;
   if(e.type==="scroll")return add("Desplazamiento");
   if(!el||el.matches('input[type="password"]'))return;
   if(e.type==="input"||e.type==="change"){
    if(el.matches("select,input[type=checkbox],input[type=radio]")){
     if(e.type==="change")add("Selección");
    }else if(e.type==="input")add("Campo editado");
    return;
   }
   const button=el.closest('button,a,[role="button"],[role="tab"]');
   if(button)add(action(button.getAttribute("aria-label")||button.textContent||""));
  }
  // A new ring marks a target. The click can still be cancelled before arrival.
  const marks=new MutationObserver(records=>{
   for(const record of records)for(const node of record.addedNodes){
    if(node instanceof Element&&node.matches('[data-testid="gpt-live-showcase"] > .niza-ring'))add("Señal de Niza");
   }
  });
  marks.observe(document.body,{childList:true,subtree:true});
  const events=["click","input","change","scroll"];
  events.forEach(type=>document.addEventListener(type,event,true));
  const timeout=setTimeout(()=>finish(true),lifetime);
  const leave=()=>finish(true);
  window.addEventListener("pagehide",leave);
  return ()=>{
   marks.disconnect();clearInterval(timer);clearTimeout(timeout);
   events.forEach(type=>document.removeEventListener(type,event,true));
   window.removeEventListener("pagehide",leave);
  };
 },[actor,running]);
 if(!actor||!host)return null;
 return createPortal(<div data-demo-control="" style={{position:"fixed",bottom:8,left:8,zIndex:2147483646,background:"#103847",color:"white",padding:10,borderRadius:12,maxWidth:"calc(100% - 16px)",fontSize:14,display:"flex",alignItems:"center",flexWrap:"wrap",gap:10}}>
  <span role="status">{message||(running?"● Registrando · ":"Demostración · ")+actor}</span>
  {message?<a style={{color:"white",textDecoration:"underline"}} href={center}>Volver al comparador</a>:running?
   <button onClick={()=>finish()} style={{padding:10}}>Detener y guardar</button>:
   <button style={{padding:10}} onClick={()=>{
    start.current=performance.now();run.current={actor,steps:[],at:Date.now(),partial:false};record(true);
   }}>Iniciar</button>}
  <button style={{padding:10}} onClick={()=>{run.current=null;record(false);set(undefined);}}>{message?"Cerrar":"Descartar"}</button>
 </div>,host);
}
