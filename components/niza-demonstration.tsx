"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {useNizaGuides} from "./use-niza-guides";
import {chooseGuide,type PendingGuide} from "@/lib/niza-guide-choice";
import {actors,action,append,compare,dialogs,lifetime,limit,readRuns,view,divergence,strategy,approved,guideKey,runKey,connectDemonstration,currentScope,linkScope,resetDemonstrations,latestReplay,type Actor,type Run,type Step} from "@/lib/niza-demonstration";

const key=runKey,pending=key+".start";
const center="/desarrollador/simulacion#demostracion";
const label=(r:Run)=>r.actor+" · "+new Date(r.at).toLocaleString("es-CL",{timeZone:"America/Santiago"})+" · "+r.steps.length+" pasos"+(r.partial?" · parcial":"");
const show=(s?:Step)=>s?s.code+" · "+(s.ms/1000).toFixed(1)+" s":"—";

export function Demonstrations({demoScope}:{demoScope:string}){
 const [runs,set]=useState<Run[]>([]),[actor,pick]=useState<Actor>("Profesional"),[error,warn]=useState("");
 const [left,a]=useState(0),[right,b]=useState(1),[all,toggle]=useState(false);
 const [notice,notify]=useState(""),[removing,remove]=useState("");
 const scope=useRef("");
 function load(list:Run[]){
  set(list);
  const ref=list.findIndex(r=>r.actor!=="Niza");
  const index=Math.max(0,ref);
  const niza=list.findIndex((r,i)=>i!==index&&r.actor==="Niza");
  a(index);b(niza>=0?niza:index===0?1:0);
 }
 useEffect(()=>{
  // Reutilizar el permiso de Simulación. No se consulta la API clínica.
  scope.current="";notify("");remove("");warn("");
  try{
   if(!linkScope(demoScope))throw Error();
   scope.current=demoScope;
   load(readRuns(sessionStorage.getItem(key)));
  }catch{set([]);warn("No se pudo verificar tu espacio o el almacenamiento de esta pestaña.");}
  const restore=(e:PageTransitionEvent)=>{if(e.persisted)location.reload();};
  window.addEventListener("pageshow",restore);
  return ()=>{scope.current="";window.removeEventListener("pageshow",restore);};
 },[demoScope]);
 const {guides,ready:loaded,busy,warning,refresh,change}=useNizaGuides(demoScope);
 function ready(){
  if(currentScope(scope.current))return true;
  warn("Espera la verificación del espacio o vuelve a abrir el comparador.");return false;
 }
 function start(){
  if(!ready())return;
  try{
   sessionStorage.setItem(pending,JSON.stringify({actor,at:Date.now()}));
   location.assign("/");
  }catch{warn("No se pudo preparar la demostración.");}
 }
 async function activate(run:Run){
  if(!ready())return;
  warn("");notify("");
  try{
   const source=approved(readRuns(sessionStorage.getItem(key)),String(run.at),Date.now());
   if(!source||JSON.stringify(strategy(source))!==JSON.stringify(strategy(run))){
    warn("La referencia cambió o está incompleta. Revisa la demostración.");return;
   }
   if(await change({op:"approve",steps:strategy(source)})){
    notify("Guía guardada en tu cuenta");
    sessionStorage.removeItem(guideKey);
   }
  }catch{warn("No se pudo cambiar la guía.");}
 }
 async function manage(id:string,op:"disable"|"enable"|"remove"){
  if(!ready())return;
  notify("");remove("");warn("");
  if(await change({op,id}))notify(op==="remove"?"Guía eliminada de tu cuenta":op==="enable"?"Guía reactivada":"Guía desactivada");
 }
 function erase(index:number){
  if(!ready())return;
  try{
   const next=runs.filter((_,i)=>i!==index);
   sessionStorage.setItem(key,JSON.stringify(next));load(next);
  }catch{warn("No se pudo eliminar el recorrido.");}
 }
 const ref=runs[left],attempt=runs[right];
 const rows=ref&&attempt&&left!==right?compare(ref,attempt,all):[];
 const diff=ref&&attempt&&left!==right?divergence(ref,attempt,all):null;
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
  <p>También puedes decir «Niza, inicia la demostración» y después «Detén y guarda la demostración» o «Descarta la demostración». Después de guardarla puedes decir «La última demostración funcionó, aprueba la guía».</p>
  <h3>Guías guardadas en tu cuenta</h3>
  <p>Por voz o chat puedes pedir «Muéstrame mis guías», «Desactiva la guía de demostración», «Reactiva la guía de demostración» o «Elimina la guía de demostración». Si hay varias, responde con su número, por ejemplo «La guía dos».</p>
  <p>Las guías aprobadas no caducan. Se conservan en este espacio aunque cierres la sesión o borres el recorrido de esta pestaña. Solo guardamos los pasos de navegación que revisaste. Niza comprueba la pantalla actual y respeta tus permisos.</p>
  {warning?<p role="alert">{warning} <button onClick={()=>void refresh()}>Recargar guías</button></p>:
   busy?<p role="status">Verificando el cambio en tu cuenta…</p>:!loaded?<p role="status">Consultando tus guías…</p>:<>
    {notice&&<p role="status">{notice}</p>}
    {!guides.length&&<small>Abre el detalle de un recorrido completo para revisar y aprobar sus pasos.</small>}
    {guides.some(g=>g.enabled)&&<p>Para cada guía activa se revisa el último recorrido completo de Niza de esta pestaña que comienza en la misma vista y con el mismo control. Solo se compara navegación. La revisión no pulsa botones ni comprueba valores o guardados.</p>}
    {guides.map(g=>{
     const check=latestReplay(g,runs);
     return <details key={g.id} className="savedGuide">
     <summary>{g.steps[0].from} → {g.steps[0].control} · {g.steps.length} {g.steps.length===1?"paso":"pasos"} · {g.enabled?"Activa":"Desactivada"}
      {g.enabled&&(!check?" · Sin intento comparable":check.expected?" · Revisar recorrido":" · Navegación coincidente")}
     </summary>
     {check&&<p>Intento de {new Date(check.at).toLocaleString("es-CL",{timeZone:"America/Santiago"})} · {check.matched} de {check.total} transiciones coincidentes.
      {check.expected&&<> En el paso {check.matched+1} se esperaba «{check.expected}». {check.observed?.code===check.expected?"El cambio tardó más de cinco segundos.":check.observed?"Se observó «"+show(check.observed)+"».":"Faltó el cambio de pantalla."}</>}
     </p>}
     <small>Aprobada el {new Date(g.approvedAt).toLocaleString("es-CL",{timeZone:"America/Santiago"})}</small>
     {g.steps.map((s,n)=><p key={n}>{s.from}{s.dialog?" · "+s.dialog:""} → {s.control} → {s.expect}</p>)}
     <button onClick={()=>void manage(g.id,g.enabled?"disable":"enable")}>{g.enabled?"Desactivar guía":"Reactivar guía"}</button>{" "}
     {removing===g.id?<><button onClick={()=>void manage(g.id,"remove")}>Eliminar definitivamente</button>{" "}<button onClick={()=>remove("")}>Cancelar</button></>:
      <button onClick={()=>remove(g.id)}>Eliminar guía</button>}
    </details>})}
   </>}
  {error&&<p role="alert">{error}</p>}
  <h3>Comparador de recorridos</h3>
  {runs.length<2&&<p>Falta registrar {runs.length?"un segundo recorrido":"dos recorridos"} en esta pestaña.</p>}
  {runs.length>1&&<>
   {select("Referencia",left,a)}{select("Intento",right,b)}
   <label className="consent"><input type="checkbox" checked={all} onChange={e=>toggle(e.target.checked)}/>Incluir puntero, clics, edición y desplazamientos</label>
   {left===right?<p>Elige dos recorridos distintos.</p>:<>
    {(ref.partial||attempt.partial)&&<p>Hay una captura parcial. Pueden faltar pasos.</p>}
    <p role="status">{!rows.length?"Sin cambios comparables.":!diff?"Coinciden los pasos observados.":"Primera diferencia en la fila "+diff.row+" · "+rows.filter(r=>!r.right).length+" solo en referencia · "+rows.filter(r=>!r.left).length+" solo en intento"}</p>
    {diff&&<p>Después de {diff.previous?show(diff.previous):"iniciar"}, la referencia muestra {diff.expected?show(diff.expected):"el fin del recorrido"} y el intento muestra {diff.observed?show(diff.observed):"el fin del recorrido"}. {diff.rejoins?"Vuelven a coincidir en "+diff.rejoins.code+".":"Sin otro paso común."}</p>}
    <small>«Señal de Niza» indica un nuevo marco del puntero, incluso si se cancela el clic. Los tiempos parten del inicio de cada captura. Una coincidencia no verifica valores ni guardados.</small>
    <div style={{maxHeight:400,overflowY:"auto"}}>
     <div className="demoRow"><b>Fila</b><b>Referencia</b><b>Intento</b></div>
     {rows.map(({left:l,right:r},i)=><div className="demoRow" key={i} style={{background:l&&r?"white":"#fff0cd"}}><span>{i+1}</span><span>{show(l)}</span><span>{show(r)}</span></div>)}
    </div>
   </>}
  </>}
  {runs.map((r,i)=><details key={r.at} className="record"><summary>{label(r)}</summary>
   {r.steps.map((s,n)=><p key={n}>{n+1}. {show(s)}</p>)}
   {r.actor!=="Niza"&&(strategy(r).length?<div>
    <strong>Transiciones observadas</strong>
    {strategy(r).map((s,n)=><p key={n}>{s.from}{s.dialog?" · "+s.dialog:""} → {s.control} → {s.expect}</p>)}
    {guides.some(g=>JSON.stringify(g.steps)===JSON.stringify(strategy(r)))?<p>Esta guía ya está en tu cuenta.</p>:
     <button disabled={!loaded||busy} onClick={()=>void activate(r)}>Confirmo que funcionó y apruebo esta guía</button>}
   </div>:<p>Sin transiciones de navegación seguras para aprender de esta captura.</p>)}
   <button onClick={()=>erase(i)}>Eliminar este recorrido local</button></details>)}
  <style>{".nsim .demoRow{display:grid;grid-template-columns:3em 1fr 1fr;gap:5px;padding:8px 4px;border-bottom:1px solid #ddd;font-size:14px}"}</style>
 </section>;
}

type Props={scope:string;section:string;tab:string;items:readonly {amount:number}[];budget:boolean};
export function DemoControl(props:Props){
 const [actor,set]=useState<Actor>(),[running,record]=useState(false),[message,note]=useState("");
 const [host,mount]=useState<Element|null>(null);
 const run=useRef<Run|null>(null),start=useRef(0),previous=useRef<Props|null>(null);
 const lastView=useRef(""),latest=useRef<number|undefined>(undefined);
 useEffect(()=>{
  function exit(e:Event){
   if(!(e.target instanceof Element)||!e.target.closest('a[href="/auth/salir"]'))return;
   run.current=null;latest.current=undefined;
   try{resetDemonstrations();}catch{/* Closed storage. */}
  }
  const restore=(e:PageTransitionEvent)=>{if(e.persisted&&!currentScope(props.scope))discard();};
  try{
   if(!linkScope(props.scope))return;
   const p=JSON.parse(sessionStorage.getItem(pending)??"null");
   sessionStorage.removeItem(pending);
   if(p&&actors.includes(p.actor)&&Date.now()>=p.at&&Date.now()-p.at<120000)set(p.actor);
  }catch{/* No capture without a valid request. */}
  document.addEventListener("click",exit,true);window.addEventListener("pageshow",restore);
  return ()=>{document.removeEventListener("click",exit,true);window.removeEventListener("pageshow",restore);};
 },[props.scope]);
 const {guides,revision,ready:loaded,busy,change,warning,refresh}=useNizaGuides(props.scope);
 const choice=useRef<PendingGuide|undefined>(undefined);
 const request=useRef(0);
 useEffect(()=>()=>{request.current++;choice.current=undefined;},[props.scope]);
 function persist(input:Parameters<typeof change>[0]){
  if(busy)return;
  if(!loaded){
   note("No se han cargado las guías. Espera y repite la orden de aprobación o desactivación.");
   if(warning)void refresh();
   return;
  }
  const stamp=++request.current;
  note("Verificando el cambio en tu cuenta…");
  void change(input).then(ok=>{
   if(stamp!==request.current||!currentScope(props.scope)||run.current)return;
   note(!ok?"No pude confirmar el cambio. Revisa tus guías en Simulación.":
    input.op==="approve"?"Guía guardada en tu cuenta":input.op==="remove"?"Guía eliminada de tu cuenta":
    input.op==="enable"?"Guía reactivada":"Guía desactivada");
  });
 }
 function begin(who:Actor){
  if(run.current||busy||!currentScope(props.scope))return false;
  latest.current=undefined;
  previous.current=null;lastView.current="";note("");set(who);
  start.current=performance.now();run.current={actor:who,steps:[],at:Date.now(),partial:false};record(true);
  return true;
 }
 function discard(){request.current++;choice.current=undefined;latest.current=undefined;run.current=null;record(false);set(undefined);note("");}
 useEffect(()=>connectDemonstration({
  screen:()=>currentScope(props.scope)?view(props.section,props.tab):"",
  guides:()=>currentScope(props.scope)?guides:[],
  handle(order){
   if(!currentScope(props.scope))return false;
   if(typeof order==="string")choice.current=undefined;
   if(order==="approve"){
    try{
     const list=readRuns(sessionStorage.getItem(key));
     if(!latest.current||run.current||list[0]?.at!==latest.current||list[0].actor!=="Profesional"||
       !approved(list,String(latest.current),Date.now()))return false;
     persist({op:"approve",steps:strategy(list[0])});return true;
    }catch{return false;}
   }
   if(order==="teacher"||order==="attempt")return begin(order==="teacher"?"Profesional":"Niza");
   if(order==="finish"||order==="discard"){
    if(!run.current)return false;
    if(order==="finish")finish();else discard();
    return true;
   }
   if(run.current||busy)return false;
   if(!loaded){note("Aún no se han cargado las guías. Repite la orden cuando estén disponibles.");if(warning)void refresh();return true;}
   const next=chooseGuide(order,guides,revision,choice.current);
   choice.current=next.pending;
   if(next.change)persist(next.change);else note(next.message);
   return true;
  }
 }),[props.section,props.tab,props.scope,guides,revision,loaded,busy,warning]);
 function finish(partial=false){
  const r=run.current;if(!r)return;
  run.current=null;record(false);
  if(!currentScope(props.scope)){note("El espacio cambió. Se descartó la captura.");return;}
  try{
   const list=readRuns(sessionStorage.getItem(key));
   sessionStorage.setItem(key,JSON.stringify([{...r,partial},...list].slice(0,10)));
   latest.current=partial?undefined:r.at;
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
   if(button){
    const name=button.getAttribute("aria-label")||button.textContent||"";
    const periodontal=name==="Cerrar ventana periodontal"&&button.closest('[role="dialog"][aria-labelledby="perio-tooth-title"]');
    add(periodontal?"Cerrar":action(name));
   }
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
 if(!actor&&message)return createPortal(<div data-demo-control="" role="status" style={{position:"fixed",inset:"auto 8px 8px",zIndex:2147483646,background:"#103847",color:"white",padding:12,borderRadius:12,whiteSpace:"pre-line",maxHeight:"50vh",overflowY:"auto"}}>
  {message} <a style={{color:"white",textDecoration:"underline"}} href={center}>Ver guías</a>{" "}
  <button onClick={discard}>Cerrar</button>
 </div>,document.body);
 if(!actor||!host)return null;
 return createPortal(<div data-demo-control="" style={{position:"fixed",bottom:8,left:8,zIndex:2147483646,background:"#103847",color:"white",padding:10,borderRadius:12,maxWidth:"calc(100% - 16px)",fontSize:14,display:"flex",alignItems:"center",flexWrap:"wrap",gap:10}}>
  <span role="status" style={{whiteSpace:"pre-line",maxHeight:"45vh",overflowY:"auto"}}>{message||(running?"● Registrando · ":"Demostración · ")+actor}</span>
  {message?<a style={{color:"white",textDecoration:"underline"}} href={center}>Volver al comparador</a>:running?
   <button onClick={()=>finish()} style={{padding:10}}>Detener y guardar</button>:
   <button style={{padding:10}} onClick={()=>{
    begin(actor);
   }}>Iniciar</button>}
  <button style={{padding:10}} onClick={discard}>{message?"Cerrar":"Descartar"}</button>
 </div>,host);
}
