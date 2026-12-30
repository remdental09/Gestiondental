import {expectedTools} from "./niza-intent.ts";
import {traceCodeLabels} from "./live-diagnostic-trace.ts";
import {isTool,issues,operationStages,signals,tools,type Operation,type Signal,type Tool} from "./niza-operations.ts";

// Diagnóstico derivado de códigos cerrados. Sin inferir una causa por el orden de llegada
// de los eventos ni guardar texto, argumentos o identificadores de las llamadas.
const groups:Partial<Record<Signal,string>>={
  permission:"Permisos",record_access:"Permisos",agenda_permission:"Permisos",intake_role:"Permisos",
  conflict:"Versión del registro",expired:"Sesión",offline:"Conexión",connection:"Conexión de voz",
  audio:"Audio",model:"Modelo de voz",server:"Respuesta del servidor",invalid_response:"Respuesta del servidor",
  queue:"Cola de ejecución",timeout:"Tiempo de espera",motor:"Motor de dictado",
  readback:"Comprobación del resultado",receipt:"Comprobante de envío",validation:"Validación de entrada",
  context:"Contexto de la acción",exit:"Cierre de la página",closed:"Cierre de sesión",
  human_stop:"Intervención del profesional",record_stop:"Intervención del profesional",
};
function location(signal:Signal){
  if(groups[signal])return groups[signal];
  if(signal.startsWith("ui_"))return "Interfaz de SpeakDent";
  if(signal.startsWith("intent_")||["none","unknown","exception","task_gate"].includes(signal))return;
  return "Ejecución en SpeakDent";
}
export function incident(row:Operation,now=Date.now()){
  const {points,tool,signal}=row;
  const result=row.result==="running"&&now-row.at>=180000?"stalled":row.result;
  const order=tool==="intent_review";
  const has=(stage:string)=>points.some(p=>p.stage===stage);
  const gaps:string[]=[];
  if(order&&row.mode!=="text"&&result!=="voice_connected"){
    if(has("voice_missing"))gaps.push("Falta la transcripción de voz.");
    else if(has("voice_partial"))gaps.push("El diagnóstico consolidó fragmentos de voz; no consta un final asociado al turno.");
    else if(!has("voice_final"))gaps.push("No consta si llegó la frase completa.");
  }
  if(has("multiple_attempts"))gaps.push("Hubo varios intentos. Revisa cada resultado en el recorrido antes de atribuir una causa.");
  if(has("voice_overflow"))gaps.push("La lista de acciones está incompleta.");
  if(result==="intent_unclear")gaps.push("No se pudo identificar la orden.");
  if(tool==="unknown_tool")gaps.push("La herramienta no figura en el catálogo.");
  const problem=issues.includes(result)||result==="correction";
  if(!problem&&!gaps.length)return null;
  const goals=points.filter(p=>p.stage.startsWith("want_"));
  const expected=new Set<Tool>(goals.flatMap(p=>expectedTools(p.stage)));
  const calls=new Map<Tool,number>();
  let origin=signal;
  for(const {stage} of points){
    if(!order)break;
    if(stage.startsWith("origin_")&&Object.hasOwn(signals,stage.slice(7)))origin=stage.slice(7) as Signal;
    const name=stage.slice(stage.indexOf("_")+1);
    if(!isTool(name))continue;
    if(stage.startsWith("expected_"))expected.add(name);
    if(stage.startsWith("link_")||stage.startsWith("assist_"))calls.set(name,(calls.get(name)??0)+1);
  }
  const repetitions=problem&&goals.length===1&&goals[0].code!=="ok"&&!has("multiple_goals")&&
    !["interrupted","repeat_question"].includes(result)?[...calls].filter(([,n])=>n>=3):[];
  const detail=points.find(p=>p.budgetDiagnostic)?.budgetDiagnostic;
  const knownBudget=detail&&detail.kind!=="unclassified"&&detail.kind!=="http";
  const failed=points.filter(p=>!p.budgetDiagnostic&&!p.stage.startsWith("origin_")&&
    !p.stage.startsWith("want_")&&!p.stage.startsWith("assist_")&&!p.stage.startsWith("link_")&&
    !["result","said_done","order_once","order_followup","order_disruption","multiple_attempts","voice_missing","voice_overflow"].includes(p.stage)&&
    !["ok","waiting"].includes(p.code));
  const step=failed.find(p=>p.code.startsWith("http_")||p.code==="network_or_exception")??failed.at(-1);
  let area=location(origin);
  let evidence=area?signals[origin] as string:"";
  if(origin==="content"&&!knownBudget&&tools[tool][0]==="budgets")area=undefined;
  if(origin==="content"&&order&&[...calls.keys()].some(name=>has("link_"+name)&&tools[name][0]==="budgets")){
    area="Presupuestos de SpeakDent";
    evidence="Revisar el motivo registrado en la acción de presupuesto.";
  }
  if(knownBudget&&!["permission","conflict"].includes(origin)){
    area="Presupuestos de SpeakDent";
    evidence="El motor registró el motivo del rechazo.";
  }else if(result==="intent_unclear"){
    area="Interpretación de la orden";
    evidence="No hay una acción esperada con la que comparar.";
  }else if(result==="stalled"){
    area="Cierre de la operación";
    evidence="Pasaron tres minutos sin recibir un resultado final.";
    gaps.push("Se desconoce si la acción terminó.");
  }else if(!area&&result==="different_action"){
    area="Selección de acciones de Niza";
    evidence="Se observó una acción distinta de la solicitada.";
  }else if(!area&&order&&goals.some(g=>g.code==="failed")&&
    ["omitted","unkept","unsupported_claim","partial","abandoned"].includes(result)){
    area="Selección de acciones de Niza";
    evidence="Falta una llamada asociada a la orden. No consta un rechazo de esa acción.";
  }else if(!area&&["unverified","mismatch","mail_unknown","unsupported_claim"].includes(result)){
    area="Comprobación del resultado";
    evidence=result==="mismatch"?"La relectura contradice el resultado.":"Falta comprobar el efecto de la acción.";
    gaps.push("Revisar el resultado antes de repetir una escritura o envío.");
  }else if(!area&&step?.code.startsWith("http_")){
    area="Respuesta del servidor";
    evidence=traceCodeLabels[step.code];
  }else if(!area){
    area=problem?"Origen sin determinar":"Cobertura del registro";
    evidence=problem?"No hay una causa técnica concluyente.":"";
    if(problem)gaps.push("Falta el motivo específico de la interrupción o del fallo.");
  }
  if(origin==="context"||origin==="task_gate")gaps.push("Falta precisar qué condición detuvo la acción.");
  if(result==="unsupported_claim")gaps.push("Niza anunció un éxito sin comprobante suficiente.");
  if(origin==="server"||origin==="timeout"||origin==="exception"||detail?.kind==="unclassified")
    gaps.push("No consta la causa de fondo.");
  return {area,evidence,step:step?traceCodeLabels[step.code]+(operationStages[step.stage]===evidence?"":" en "+operationStages[step.stage]):null,
    expected:[...expected],calls:[...calls],repetitions,gaps,problem,origin,goal:goals[0]?.stage,reason:detail?.kind};
}

// La recurrencia exige recorridos distintos. Una repetición dentro del turno es solo un indicio.
export function incidentSummary(rows:Operation[],now:number){
  const patterns=new Map<string,{tool:Tool;platform:Operation["platform"];mode:Operation["mode"];area:string;goal?:string;origin:Signal;result:Operation["result"];flows:Set<string>;count:number}>();
  let gaps=0,loops=0;
  for(const row of rows){
    const info=incident(row,now);
    if(!info)continue;
    if(info.gaps.length)gaps++;
    if(info.repetitions.length)loops++;
    if(!info.problem)continue;
    const {tool,mode,platform,build}=row;
    const result=row.result==="running"?"stalled":row.result;
    const {area,origin,goal,reason,expected,repetitions}=info;
    const key=JSON.stringify([tool,mode,platform,build,result,area,origin,goal,reason,expected,repetitions.map(([name])=>name)]);
    const pattern=patterns.get(key)??{tool,platform,mode,result,area,goal:goal&&operationStages[goal],origin,count:0,flows:new Set<string>()};
    pattern.flows.add(row.flow);pattern.count++;patterns.set(key,pattern);
  }
  const recurring=[...patterns.values()].filter(p=>p.flows.size>=2).map(({flows,...p})=>({...p,flows:flows.size}))
    .sort((a,b)=>b.flows-a.flows||b.count-a.count);
  return {gaps,loops,recurring:recurring.slice(0,20),omitted:Math.max(0,recurring.length-20)};
}

