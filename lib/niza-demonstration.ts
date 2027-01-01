import {refFor} from "./live-refs.ts";
import {guideOrder,type GuideOrder} from "./niza-guide-choice.ts";
export const actors=["Profesional","Skydive","Niza"] as const;
export type Actor=typeof actors[number];
export const limit=200, lifetime=15*60*1000;
const sections=["Inicio","Pacientes","Agenda","Presupuestos","Pagos","Caja","Imagenología recibida","Exámenes y pases","Configuración","Aranceles","Documentación","Resumen"];
const tabs=["evoluciones","presupuestos","imagenes","periodontograma","odontograma","implantologia","endodoncia","ortodoncia","aranceles","productos","cadcam"];
export function view(section:string,tab:string){
 if(section==="Ficha clínica")return tabs.includes(tab)?"Ficha · "+tab:"Ficha clínica";
 return sections.includes(section)?section:"Otra sección";
}
export const dialogs=[
 ["[data-niza-budget-editor]","Ventana de presupuesto"],
 ['[aria-labelledby="perio-tooth-title"]',"Ventana periodontal"],
 ['[data-testid="appt-dialog"]',"Cita"],
 ['[data-testid="appointment-mail-dialog"]',"Correo de cita"],
 ['[data-testid="clinical-review"]',"Revisión"],
] as const;
const windows=["Ventana",...dialogs.map(d=>d[1])];
const navigation=[...sections,...tabs.map(t=>t.charAt(0).toUpperCase()+t.slice(1)),"Mostrar borrador","Nuevo presupuesto","Cerrar","Volver"];
const actions=[...navigation.map(l=>"Control · "+l),"Clic","Cerrar","Guardar","Agregar","Cancelar","Volver","Buscar","Editar","Nuevo presupuesto","Mostrar borrador","Desplazamiento","Campo editado","Selección","Señal de Niza"];
export function action(label:string){
 const name=normal(label);
 return actions.find(a=>normal(a)===name)??actions.find(a=>a.startsWith("Control · ")&&normal(a.slice(10))===name)??"Clic";
}
const milestones=[...sections,...tabs.map(t=>"Ficha · "+t),"Ficha clínica","Otra sección",
 ...windows.flatMap(w=>[w+" abierta",w+" cerrada"]),"Borrador en pausa","Borrador fuera de pausa","Fila añadida","Fila retirada","Valor modificado"];
export type Step={code:string,ms:number};
export type Run={actor:Actor,at:number,steps:Step[],partial:boolean};
export function append(run:Run,code:string,ms:number){
 if(![...milestones,...actions].includes(code)||run.steps.length>=limit)return;
 const prev=run.steps.at(-1);
 if(prev?.code===code&&["Desplazamiento","Campo editado","Valor modificado"].includes(code)&&ms-prev.ms<1200)return;
 run.steps.push({code,ms});
}
export function readRuns(raw:string|null):Run[]{
 try{
  if(!raw||raw.length>250000)return [];
  const data=JSON.parse(raw);
  if(!Array.isArray(data))return [];
  return data.slice(0,10).flatMap((r:Run)=>{
   if(!r||!actors.includes(r.actor)||!Number.isSafeInteger(r.at)||r.at<=0||r.at>8640000000000000||
     typeof r.partial!=="boolean"||!Array.isArray(r.steps)||!r.steps.length||r.steps.length>limit)return [];
   let last=0;
   const steps:Step[]=[];
   for(const s of r.steps){
    if(!s||![...actions,...milestones].includes(s.code)||!Number.isSafeInteger(s.ms)||s.ms<last||s.ms>lifetime)return [];
    last=s.ms;steps.push({code:s.code,ms:s.ms});
   }
   return [{actor:r.actor,at:r.at,partial:r.partial,steps}];
  });
 }catch{return [];}
}
// Align repeated steps without shifting every subsequent row after a single omission.
export function compare(a:Run,b:Run,all=false){
 const filter=(s:Step)=>all||milestones.includes(s.code);
 const x=a.steps.filter(filter),y=b.steps.filter(filter);
 const lengths=Array.from({length:x.length+1},()=>new Uint16Array(y.length+1));
 for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)
  lengths[i][j]=x[i].code===y[j].code?1+lengths[i+1][j+1]:Math.max(lengths[i+1][j],lengths[i][j+1]);
 let i=0,j=0;
 const rows:{left?:Step;right?:Step}[]=[];
 while(i<x.length||j<y.length){
  if(x[i]&&y[j]&&x[i].code===y[j].code)rows.push({left:x[i++],right:y[j++]});
  else if(i<x.length&&(j===y.length||lengths[i+1][j]>=lengths[i][j+1]))rows.push({left:x[i++]});
  else rows.push({right:y[j++]});
 }
 return rows;
}

function normal(label:string){
 return label.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ");
}
export function divergence(a:Run,b:Run,all=false){
 const rows=compare(a,b,all),i=rows.findIndex(r=>!r.left||!r.right);
 if(i<0)return null;
 const rest=rows.slice(i);
 return {row:i+1,previous:rows[i-1]?.left,expected:rest.find(r=>r.left)?.left,
  observed:rest.find(r=>r.right)?.right,rejoins:rest.find(r=>r.left&&r.right)?.left};
}

// Solo asociaciones observadas entre una vista, un control de navegación y
// un cambio de interfaz. Ningún paso confiere permiso ni produce eventos.
export type Transition={from:string,dialog:string,control:string,expect:string};
const pages=[...sections,...tabs.map(t=>"Ficha · "+t),"Ficha clínica"];
const knownDialogs=dialogs.map(d=>String(d[1]));
export type Guide={id:string,enabled:boolean,approvedAt:number,steps:Transition[]};

// La misma lista cerrada rige para la observación, la escritura y la lectura.
// Nunca aceptar identificadores del DOM, contenido del formulario ni selectores libres.
function validTransition({from,dialog,control,expect}:Transition){
 if(!pages.includes(from)||!navigation.includes(control))return false;
 if(dialog==="Ventana periodontal"&&from!=="Ficha · periodontograma")return false;
 if(dialog!=="")return knownDialogs.includes(dialog)&&control==="Cerrar"&&expect===dialog+" cerrada";
 if(control==="Mostrar borrador"||control==="Nuevo presupuesto")return expect==="Ventana de presupuesto abierta";
 return pages.includes(expect)&&from!==expect&&(control==="Volver"||normal(control)===normal(expect.replace(/^Ficha · /,"")));
}
export function cleanSteps(value:unknown):Transition[]|undefined{
 if(!Array.isArray(value)||!value.length||value.length>limit/2)return;
 const steps:Transition[]=[],seen=new Set<string>();
 for(const row of value){
  if(!row||typeof row!=="object"||Object.keys(row).length!==4)return;
  const {from,dialog,control,expect}=row;
  const step={from,dialog,control,expect};
  if(!Object.values(step).every(v=>typeof v==="string")||!validTransition(step))return;
  const key=JSON.stringify(step);
  if(seen.has(key))return;
  seen.add(key);steps.push(step);
 }
 return steps;
}
export function cleanGuides(value:unknown):Guide[]|undefined{
 if(!Array.isArray(value))return;
 const ids=new Set<string>(),guides:Guide[]=[];
 for(const row of value){
  if(!row||typeof row!=="object"||Object.keys(row).length!==4)return;
  const {id,enabled,approvedAt}=row,steps=cleanSteps(row.steps);
  if(!steps||typeof id!=="string"||!/^[a-f0-9]{64}$/.test(id)||ids.has(id)||typeof enabled!=="boolean"||
     !Number.isSafeInteger(approvedAt)||approvedAt<=0||approvedAt>8640000000000000)return;
  ids.add(id);guides.push({id,enabled,approvedAt,steps});
 }
 return guides;
}
export function strategy(run:Run):Transition[]{
 if(run.partial||run.actor==="Niza")return [];
 const steps:Transition[]=[];
 let from="",dialog="",pending:Step|undefined;
 for(const s of run.steps){
  const code=s.code;
  if(code==="Desplazamiento"||code==="Señal de Niza")continue;
  const control=code.replace(/^Control · /,"");
  if(actions.includes(code)){
   pending=navigation.includes(control)?{...s,code:control}:undefined;
   continue;
  }
  const next=pages.includes(code);
  const open=knownDialogs.find(d=>code===d+" abierta");
  const close=!!dialog&&code===dialog+" cerrada";
  if(pending&&from&&s.ms>=pending.ms&&s.ms-pending.ms<=5000){
   const step={from,dialog,control:pending.code,expect:code};
   if(validTransition(step)){
    if(!steps.some(x=>x.from===from&&x.dialog===dialog&&x.control===step.control&&x.expect===code))steps.push(step);
   }
  }
  pending=undefined;
  if(next){from=code;continue;}
  if(code==="Otra sección"){from="";continue;}
  if(open){if(dialog)break;dialog=open;}
  else if(close)dialog="";
  else if(code==="Ventana abierta"||code==="Ventana cerrada")break;
 }
 return steps;
}

// Reproducir en memoria únicamente las transiciones tipificadas. A diferencia
// de strategy, no deduplicar ni saltar un control fallido antes de otro intento.
type Replay={at:number;matched:number;total:number;expected?:string;observed?:Step};
export function replayGuide(guide:Guide,attempt:Run):Replay|undefined{
 if(!guide.enabled||attempt.actor!=="Niza"||attempt.partial)return;
 const steps=cleanSteps(guide.steps);
 if(!steps||!attempt.steps.length||attempt.steps.length>=limit)return;
 const events=attempt.steps.filter(s=>s.code!=="Desplazamiento"&&s.code!=="Señal de Niza");
 let i=0,from=events[i++]?.code,dialog="";
 const first=steps[0];
 if(from!==first.from)return;
 if(events[i]?.code==="Borrador en pausa")i++;
 if(first.dialog){
  if(events[i++]?.code!==first.dialog+" abierta")return;
  dialog=first.dialog;
 }
 const control=(s?:Step)=>s?.code.replace(/^Control · /,"");
 // No atribuir a esta guía otra operación que parte de la misma pantalla.
 if(control(events[i])!==first.control)return;
 const report=(matched:number,expected?:string,observed?:Step):Replay=>
  ({at:attempt.at,matched,total:steps.length,expected,observed});
 for(const [n,step] of steps.entries()){
  if(n>0){
   // Cambios del formulario entre dos transiciones no verifican sus valores.
   while(["Campo editado","Selección","Valor modificado","Fila añadida","Fila retirada","Borrador fuera de pausa"].includes(events[i]?.code))i++;
  }
  if(step.from!==from||step.dialog!==dialog)return report(n,step.dialog||step.from,events[i]);
  const click=events[i++],effect=events[i++];
  if(control(click)!==step.control)return report(n,step.control,click);
  if(effect?.code!==step.expect||effect.ms<click.ms||effect.ms-click.ms>5000)
   return report(n,step.expect,effect);
  if(dialog)dialog="";
  else if(pages.includes(effect.code))from=effect.code;
  else dialog=effect.code.replace(/ abierta$/,"");
 }
 if(steps.at(-1)?.expect==="Ventana de presupuesto cerrada"&&events[i]?.code==="Borrador en pausa")i++;
 if(events[i])return report(steps.length,"fin de la guía",events[i]);
 return report(steps.length);
}

// Los intentos se leen ya saneados de esta pestaña. No se guarda, envía,
// habilita ni ejecuta nada al comprobar una guía de la cuenta.
export function latestReplay(guide:Guide,runs:Run[]){
 for(const attempt of runs){
  const result=replayGuide(guide,attempt);
  if(result)return result;
 }
}
export const guideKey="niza.demo.approved.v1",runKey="niza.demo.v1";
export function approved(runs:Run[],raw:string|null,now:number){
 const at=Number(raw);
 if(!Number.isSafeInteger(at)||at<=0||at>now)return;
 const candidates=runs.filter(r=>r.at===at);
 if(candidates.length===1&&strategy(candidates[0]).length)return candidates[0];
}
const scopeKey=runKey+".scope";
export function resetDemonstrations(){
 for(const key of [scopeKey,guideKey,runKey,runKey+".start"])sessionStorage.removeItem(key);
}
export function linkScope(scope:string){
 if(!scope)return false;
 if(sessionStorage.getItem(scopeKey)!==scope){
  resetDemonstrations();
  sessionStorage.setItem(scopeKey,scope);
 }
 return true;
}
export function currentScope(scope:string){
 try{return !!scope&&scope===sessionStorage.getItem(scopeKey);}catch{return false;}
}
type Order="teacher"|"attempt"|"finish"|"discard"|"approve"|GuideOrder;
export function demoOrder(text:string):Order|undefined{
 if(text.length>150||/[¿?]/.test(text))return;
 const exact=normal(text).replace(/^niza[, ]+/, "").replace(/[.!]+$/, "");
 if(/^(?:inicia|iniciar|empieza) (?:la )?demostracion$/.test(exact)||/^observa como hago (?:este presupuesto|esta operacion|esta tarea) y aprende$/.test(exact))return "teacher";
 if(/^(?:inicia|iniciar) (?:la )?demostracion de niza$/.test(exact))return "attempt";
 if(/^(?:detener y guardar|deten y guarda) (?:la )?demostracion$/.test(exact))return "finish";
 if(/^(?:descartar|descarta|cancelar|cancela) (?:la )?demostracion$/.test(exact))return "discard";
 if(/^la ultima demostracion funciono,? aprueba la guia$/.test(exact))return "approve";
 return guideOrder(exact);
}
type LiveDemo={handle:(order:Order)=>boolean,screen:()=>string,guides:()=>Guide[]};
let bridge:LiveDemo|undefined;
export function connectDemonstration(active:LiveDemo){
 bridge=active;
 return ()=>{if(bridge===active)bridge=undefined;};
}
export function ordenDemostracion(text:string,developer:boolean){
 if(!developer||!bridge||typeof document==="undefined"||document.hidden)return false;
 const order=demoOrder(text);
 return order?bridge.handle(order):false;
}

// No se asume el objetivo por el nombre de la página. Se necesita la consulta
// inequívoca del propio motor o una operación específica para ese control.
export function hint(steps:Transition[],from:string,dialog:string,tool:string,query:string){
 const target=tool==="show_budget_draft"?"Mostrar borrador":tool==="close_window"?"Cerrar":
  ["look_at_screen","list_buttons","find_ui_element","press_button","scroll_to_element"].includes(tool)?query:"";
 if(!target)return;
 const choices=steps.filter(s=>s.from===from&&s.dialog===dialog&&normal(s.control)===normal(target));
 // Varias guías pueden compartir el mismo paso, pero nunca se adivina entre resultados distintos.
 if(choices.length&&choices.every(s=>s.expect===choices[0].expect))return choices[0];
}
export function conDemostracion(tool:string,output:string,developer:boolean,args?:Record<string,unknown>){
 if(!developer||!bridge||typeof document==="undefined"||document.hidden)return output;
 try{
  if(args?.context||args?.expect||args?.confirmationId||args?.ref||args?.all||args?.minimize)return output;
  const query=args?.query??args?.label;
  if(!query&&!["show_budget_draft","close_window"].includes(tool))return output;
  const steps=bridge.guides().flatMap(guide=>guide.enabled?guide.steps:[]);
  if(!steps.length)return output;
  const result=JSON.parse(output);
  if(!result||typeof result!=="object"||Array.isArray(result))return output;
  const empty=!!query&&(
   (tool==="list_buttons"&&[result.buttons,result.fields,result.selects].every(v=>Array.isArray(v)&&v.length===0))||
   (["look_at_screen","find_ui_element"].includes(tool)&&result.total===0&&Array.isArray(result.matches)&&!result.matches.length)
  );
  const missing=["ui_missing","ui_stale","ui_covered"].includes(result.uiIssue);
  if((!empty&&!missing)||(result.uiIssue&&!missing)||(result.done&&!empty&&!(tool==="look_at_screen"&&missing))||result.pressed||result.shown||result.closed||result.cancelled||result.inProgress||
    (result.blocked&&(!missing||!["find_ui_element","list_buttons","look_at_screen"].includes(tool)))||result.partial||result.needsVoiceConfirmation||result.needsConfirmation||
    result.needsClarification||result.question||result.confirmationId||result.error||result.uncertain||
    result.saved||result.sent||result.written?.length||result.verified!==undefined||result.visualVerified!==undefined||
    result.verificationFailed||result.appNotice||result.nextQuestion||result.askTarget||result.alreadyRegistered||
    Number(result.httpStatus??result.status)>=400||result.denied||result.permissionDenied||result.reason||result.confirmationRequired)return output;
  const visible=(el:Element)=>!!el.getClientRects().length&&!el.closest('[hidden],[inert],[aria-hidden="true"]')&&getComputedStyle(el).visibility==="visible";
  const open=Array.from(document.querySelectorAll('[role="dialog"]:not([data-state="closed"]),[role="alertdialog"]:not([data-state="closed"])')).filter(visible);
  const dialog=open.length?dialogs.find(([s])=>open[0].matches(s))?.[1]:"";
  if(open.length>1||dialog===undefined)return output;
  const step=hint(steps,bridge.screen(),dialog,tool,typeof query==="string"?query:"");
  if(!step)return output;
  const controls=Array.from((open[0]??document).querySelectorAll('button,a,[role="tab"],[role="button"]')).filter(el=>
   visible(el)&&!el.closest('[data-demo-control],[data-testid^="gpt-live"]')&&
   !el.matches(':disabled,[aria-disabled="true"]')&&normal(el.getAttribute("aria-label")||el.textContent||"")===
    normal(dialog==="Ventana periodontal"?"Cerrar ventana periodontal":step.control));
  if(controls.length>1)return output;
  const box=controls[0]?.getBoundingClientRect();
  const hit=box&&document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
  const inFront=!!hit&&controls[0].contains(hit);
  if(result.blocked&&!inFront)return output;
  // La referencia pertenece a la instancia visible de esta pantalla. Nunca se
  // guarda en la guía ni se recupera una referencia de la grabación.
  const ref=inFront&&!result.blocked?refFor(controls[0]):undefined;
  return JSON.stringify({...result,demonstration:{...step,visible:inFront,ref,
   instruction:"Referencia aprobada. Inspecciona el control y comprueba la transición para la orden vigente. No autoriza clics, escrituras, reintentos ni confirma resultados."}});
 }catch{return output;}
}
