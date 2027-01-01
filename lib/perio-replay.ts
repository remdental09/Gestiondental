import {issues} from "./niza-operations.ts";
import {usable} from "./niza-integral.ts";
import {guideHear} from "./dictation/perio-guide.ts";
import {reviewOnly,type Recording,type Entry} from "./niza-audio-incident.ts";
import {isPerioSample,score,type Run} from "./niza-voice-library.ts";
import {validGuideTrace} from "./perio-trace.ts";

type Item=Entry&{meta?:Record<string,string>};
const mobile=(p?:string)=>p==="android"||p==="ios";
const periodontal=(tool:string)=>tool==="save_periodontal_exam"||tool==="manage_periodontal_reading";
export function planPerio(entries:Item[],runs:Run[],since:number,build:number,limit:number){
  const known=new Map(runs.map(r=>[r.id,r]));
  const queue:Run[]=[];
  for(const {id,at,meta:m} of entries){
    if(!m||at<since)continue;
    const p=m.platform;
    if(p!=="pc"&&!mobile(p))continue;
    if(p==="pc"?m.guide!=="1"||m.tool!=="audio_route_check":
      !mobile(p)||!periodontal(m.tool)||m.review==="1"||!["waiting","verified","executed","read"].includes(m.result))continue;
    const old=known.get(id);
    if(old&&(old.manual||old.at!==at||old.perio&&old.build===build&&old.outcome!=="error"))continue;
    queue.push({id,at,expected:m.tool,manual:false,perio:p,build:0,ranAt:0,...(old?.perio?old:{})});
  }
  // Repartir el cupo entre dispositivos sin repetir cada noche el mismo fallo.
  queue.sort((a,b)=>a.ranAt-b.ranAt||a.at-b.at);
  const batch:Run[]=[];
  while(queue.length&&batch.length<limit)for(const p of ["pc","android","ios"]){
    const i=queue.findIndex(r=>r.perio===p);
    if(i>=0&&batch.length<limit)batch.push(...queue.splice(i,1));
  }
  return batch.sort((a,b)=>a.at-b.at);
}

type Listen=(clip:Blob)=>Promise<string>;
type Choose=(clip:Blob,context:string)=>Promise<string|undefined>;
export function newJourney(){
  const turns=new Map<string,{turn:number;at:number;text:string}>();
  return async (r:Recording,run:Run,listen:Listen,choose:Choose):Promise<Partial<Run>>=>{
    const {info:i,clips:c}=r,e=i.event;
    const incomplete={outcome:"incomplete"} as const;
    if(e.id!==run.id||e.at!==run.at||e.platform!==(run.device??run.perio)||e.tool!==run.expected||i.state?.target==="different")return incomplete;
    if(e.platform==="pc"&&isPerioSample(e)){
      const g=i.guide;
      if(!isPerioSample(e)||!g||!validGuideTrace(g)||!c.order||c.reply||i.capture)return incomplete;
      const text=await listen(c.order);
      if(!text.trim())return {outcome:"none"};
      const out=guideHear(g.before,text,"",false,g.numbering);
      if(out.miss||out.wrongCount)return {outcome:"none"};
      if(!i.final||!i.live.trim())return incomplete;
      return {outcome:JSON.stringify([out.apply,out.records,out.markedAbsent,out.state])===g.expected?"ok":"other"};
    }
    const cap=i.capture,clip=c.reply??c.order;
    if(!cap||!clip||reviewOnly(i)||!usable(e.tool,e.result))return incomplete;
    const key=JSON.stringify([e.flow,cap.session,e.platform,e.build,i.state?.patientId??null]);
    const prior=turns.get(key);
    if(prior&&prior.turn>=cap.turn)return incomplete;
    if(c.reply&&!(i.question.trim()||i.offer.trim()))return incomplete;
    const previous=prior&&prior.turn+1===cap.turn&&e.at-prior.at<120000?prior.text:"";
    const context=JSON.stringify({previous,order:c.reply?i.origin:"",question:c.reply?i.question||i.offer:""});
    const heard=await choose(clip,context);
    // Conservar solo contexto consecutivo durante esta ejecución, sin persistir palabras.
    turns.set(key,{turn:cap.turn,at:e.at,text:(previous+" "+(i.final&&i.live.trim()?i.live:i.reference)).slice(-2000)});
    // Una ejecución fallida aporta evidencia, nunca una etiqueta positiva de aprendizaje.
    return {outcome:issues.includes(e.result)?"incomplete":score(run.expected,heard),heard};
  };
}
