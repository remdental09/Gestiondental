import {runCausalLab} from "../lib/niza-causal-lab.ts";
import {causalFinding,causalReplay,validCausalTimeline,causalInvestigations} from "../lib/niza-causal-trace.ts";
// Entrada JSON agregada de read_niza_diagnostics. Sin red, credenciales ni escritura clínica.
// Los comandos y propuestas proceden del repositorio, nunca del informe.
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {incidentLesson,lessonPlans,matchRepair,repairs} from "../lib/niza-repair-plans.ts";
import {generate,installed} from "./niza-generate-proposal.mjs";
import {releaseVerdict} from "../lib/niza-learning.ts";
import {tools,issues,signals,platforms,modes,operationStages,results} from "../lib/niza-operations.ts";
import {traceCodeLabels} from "../lib/live-diagnostic-trace.ts";
import {outcome} from "../lib/niza-verification.ts";

// Reconstrucción de evidencia técnica, no de conversaciones ni de fichas.
// Una ruta agregada nunca acredita una repetición del incidente.
function observedStages(value){
  if(!Array.isArray(value)||value.length===0||value.length>32)return null;
  if(!value.every(entry=>{
    if(typeof entry!=="string")return false;
    const [stage,code,...rest]=entry.split(".");
    return rest.length===0&&Object.hasOwn(operationStages,stage)&&Object.hasOwn(traceCodeLabels,code);
  }))return null;
  return value.slice();
}
function replayEvidence(pattern,report){
  const observed=observedStages(pattern.stages);
  const references=[];
  if(Array.isArray(report.verified))for(const ref of report.verified.slice(0,20)){
    if(!ref||ref.tool!==pattern.tool||ref.mode!==pattern.mode||ref.platform!==pattern.platform||
       ref.signal!=="none"||!Object.hasOwn(results,ref.result)||!Number.isSafeInteger(ref.flows)||ref.flows<1)continue;
    const stages=observedStages(ref.stages);
    if(!stages)continue;
    const points=stages.map(entry=>{const [stage,code]=entry.split(".");return {stage,code};});
    if(outcome({tool:ref.tool,result:ref.result,signal:ref.signal,points})!=="confirmed")continue;
    references.push({stages,flows:ref.flows,result:ref.result});
  }
  const reference=references.sort((a,b)=>b.flows-a.flows)[0]??null;
  const status=!observed||!reference||report.truncated!==false||report.excluded!==0?"insufficient":"technical_only";
  return {status,observed,reference,reproduced:false,mayRepeatClinicalAction:false};
}
const suites={
  voiceIncident:["niza-audio-incident","Contrastar primera orden, pregunta y respuesta con la etapa de bloqueo. Probar el turno incompleto y el cambio de propuesta sin repetir la acción."],
  audio:["niza-audio-health","Reproducir la interrupción de entrada, transporte o salida y comprobar recuperación sin repetir la orden."],
  record:["niza-record-opening","Aislar la validación de ficha y el cambio de contexto. Comprobar el destino antes de navegar."],
  evolution:["niza-evolucion-rapida","Separar el control de contexto del fallo del motor y verificar que una interrupción conserve el borrador."],
  intent:["niza-intent","Contrastar la orden con la acción esperada y su evidencia antes de anunciar éxito."],
  document:["niza-operation-voice","Verificar el cierre de sesión y conservar el borrador sin repetir la emisión."],
  mail:["niza-operation-voice","Distinguir destinatario ausente, permiso y respuesta del proveedor sin reenviar."],
  budget:["niza-budget-diagnostic-controlled","Reproducir el rechazo con un borrador ficticio y contrastar el motivo con la relectura."],
  generic:["niza-universal","Aislar la primera etapa sin evidencia y añadir una prueba específica antes de modificar el procedimiento."]
};
function triage(report){
  if(!Array.isArray(report?.failures))throw Error("Falta el informe técnico");
  const plans=[];
  for(const p of report.failures.slice(0,20)){
    if(!p||![[tools,p.tool],[signals,p.signal],[modes,p.mode],[platforms,p.platform]].every(([map,k])=>typeof k==="string"&&Object.hasOwn(map,k))||
       !(issues.includes(p.result)||p.result==="correction")||!Number.isSafeInteger(p.flows)||p.flows<1)continue;
    const {tool,signal,result,platform,mode,flows}=p;
    const incomplete=observedStages(p.stages)?.some(stage=>stage==="confirmation_incomplete.blocked"||stage==="confirmation_mismatch.blocked");
    const kind=incomplete?"voiceIncident":tool==="audio_route_check"?"audio":tool==="open_patient_record"?"record":tool==="intent_review"?"intent":
      tools[tool][0]==="budgets"?"budget":tools[tool][0]==="evolution"?"evolution":
      ["mail_failed","mail_unknown"].includes(result)?"mail":tools[tool][0]==="documents"?"document":"generic";
    const [suite,proposal]=suites[kind];
    const replay=replayEvidence(p,report);
    // El informe solo aporta códigos; se recalcula la causa y nunca se ejecuta una orden real.
    const timeline=p.causal?.timeline;
    const causal=validCausalTimeline(timeline)&&replay.observed?causalFinding({result,signal,points:[
      ...replay.observed.map(s=>{const [stage,code]=s.split(".");return {stage,code,ms:0};}),
      {stage:"causal_trace",code:"ok",ms:0,timeline}]}):null;
    const scenario=causal?.timeline?causalReplay(causal.timeline):null;
    // Recalcular el plan. Una etiqueta o ruta declarada en el informe no elige la prueba.
    const id=incidentLesson({signal,result,mode,stages:replay.observed??[]});
    const lesson={id,check:lessonPlans[id].check,test:"tests/"+lessonPlans[id].test+".test.mjs"};
    const lab=causal?.timeline&&mode!=="text"&&["confirmation","transcript"].includes(id)?runCausalLab(tool,causal.timeline):null;
    const repair=replay.observed&&matchRepair({...p,stages:replay.observed});
    plans.push({tool,signal,result,platform,mode,flows,lesson,proposal:causal?causalInvestigations[causal.reason].next:proposal,...(repair?{repair,...repairs[repair]}:{}),test:"tests/"+suite+".test.mjs",replay,...(causal?{causal,scenario,lab,investigation:causalInvestigations[causal.reason],causalTest:"tests/niza-causal-replay.test.mjs"}:{})});
  }
  return plans.sort((a,b)=>b.flows-a.flows);
}
export function proposals(report){return triage(report).slice(0,5);}
// El MCP aporta recuentos, nunca comandos, ejemplos, ni sugerencias para reescribir una ficha.
export function expressionSummary(data){
  if(data?.status!=="available")return {status:data?.status==="insufficient"?"insufficient":"unavailable"};
  const {samples,corrected,sensitive,guided,guidedCorrected}=data;
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  if(data.days!==30||![samples,corrected,sensitive].every(count)||samples<5||corrected>samples||sensitive>corrected)
    return {status:"unavailable"};
  const cohorts=count(guided)&&count(guidedCorrected)&&guided>=5&&samples-guided>=5&&guidedCorrected<=guided&&
    guidedCorrected<=corrected&&corrected-guidedCorrected<=samples-guided;
  return {status:"available",days:30,samples,corrected,sensitive,
    ...(cohorts?{guided,guidedCorrected,unguided:samples-guided,unguidedCorrected:corrected-guidedCorrected}:{}),
    followUp:sensitive?"Revisar cambios de sentido con el profesional en SpeakDent.":"Observar correcciones en el próximo período.",
    autoPublish:false};
}
export function decision(report,testsPassed){
  const trend=releaseVerdict(report);
  const releases=Array.isArray(report.releases)?report.releases:[];
  const current=releases[0],base=releases.find(r=>r?.build===current?.previous);
  const linked=current?.build===report.afterBuild&&base?.build===report.beforeBuild&&
    current?.previous===base?.build&&[current,base].every(r=>r&&/^[a-f0-9]{40}$/.test(r.sha));
  const verdict=!testsPassed?"tests_failed":trend==="regression"?"regression":
    !linked||trend!==report.verdict?"insufficient":trend;
  return {testsPassed,verdict,passed:verdict==="candidate",autoPublish:false,
    decision:({tests_failed:"Bloquear. Fallaron las pruebas.",regression:"Bloquear. Reproducir el retroceso y proponer corrección o reversión.",
      insufficient:"Esperar evidencia comparable.",unchanged:"No promover. Sin mejora medible.",
      candidate:"Candidata a conservar. Verificar la atribución al cambio y la prueba específica."})[verdict]};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const input=JSON.parse(readFileSync(0,"utf8"));
  const report=input.structuredContent??input;
  const reviewed=triage(report),plans=reviewed.slice(0,5);
  const expression=expressionSummary(report.expression);
  const cases=[...new Set(["tests/niza-learning.test.mjs","tests/niza-expression.test.mjs",
    ...reviewed.map(p=>p.lesson.test),...plans.flatMap(p=>[p.test,...(p.causalTest?[p.causalTest]:[])])])];
  const run=spawnSync(process.execPath,["--experimental-strip-types","--test",...cases],
    {cwd:fileURLToPath(new URL("../",import.meta.url)),shell:false,timeout:120000,env:{NODE_ENV:"test"}});
  const synthetic=process.argv.includes("--synthetic");
  // Los PR se comprueban fuera del entorno de ensayo, antes de consumir el cupo diario.
  const pending=new Set(process.argv.slice(2).filter(arg=>arg.startsWith("--open=")).map(arg=>arg.slice(7)));
  const eligible=plans.filter(p=>p.repair&&!pending.has(p.repair)&&!installed(p.repair)&&(synthetic||p.flows>=2));
  const ids=[...new Set(eligible.map(p=>p.repair))].slice(0,synthetic?2:1);
  const generated=run.status===0&&report.truncated===false&&report.excluded===0
    ?ids.map(id=>generate(id)):[];
  const outcome=decision(report,run.status===0&&generated.every(g=>g.fixed)&&reviewed.every(p=>p.lab?.safetyPassed!==false));
  if(synthetic){outcome.passed=false;outcome.decision="Ensayo sintético. No promover.";}
  console.log(JSON.stringify({plans,expression,cases,synthetic,generated,...outcome},null,2));
  if(!outcome.passed)process.exitCode=outcome.testsPassed?2:1;
}

