import {unlockStops,type UnlockStop} from "./niza-edit-signals.ts";
import {blockOccursOn,isIsoDay,type AgendaBlock} from "./agenda-box.ts";
import {spokenDate,relativeDay} from "./spoken-datetime.ts";
import {declinesClinicalWrite,voiceWithdrawal} from "./live-voice-confirm.ts";

type Data=Record<string,unknown>;
type Listed=AgendaBlock&{revision:string;boxName:string};
type Context={turn:number;scope:number;patient?:number|null};
export function unlockStop(reason:UnlockStop){
  const next=reason==="unlock_ambiguous"?"Aclara solo cuál de los bloqueos quiere liberar.":
    ["unlock_missing","unlock_revision","unlock_identity","unlock_page","unlock_expired","unlock_range","unlock_details"].includes(reason)?
      "Vuelve a consultar internamente solo el día solicitado. No repitas una escritura.":
    reason==="unlock_absent"?"No se modificó la agenda.":"No se ejecutó. Espera la orden vigente.";
  return {blocked:true as const,executed:false as const,reason,message:unlockStops[reason]+". "+next+" No pidas motivos, datos técnicos ni confirmación."};
}
const fold=(text:string)=>text.replace(/(\d)\.(?=\d)/g,"$1/").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}:/-]+/gu," ").trim();

const unlockVerb=/\b(?:desbloque(?:a|ar|es|alo|ala|ame|amelo|amela)|(?:quita|retira|elimina|levanta|saca|borra)(?:r|me|s)? (?:el |ese |este )?bloqueo|libera(?:r|me)? (?:el |la |mi |ese |esa |este |esta )?(?:dia|fecha|agenda|hora|horario|bloqueo)|libera(?:r|me)? el (?=\d{1,2} de ))\b/;
const reasonBoundary=/\b(?:porque|ya que|por (?!la (?:manana|tarde|noche)|favor|hoy|manana|el dia|una hora|media hora)|debido a|pues|que ya|que no (?:voy|viajo|tengo|salgo|puedo|hay|necesito)|es que|ahora puedo|ya no|ya puedo|ya se)\b/;
function commandPart(text:string){
  const said=fold(text);
  // Una razón puede anteceder a la orden. No extraer un imperativo de una
  // pregunta, un ejemplo o una explicación que mencione cómo desbloquear.
  const start=said.search(unlockVerb);
  if(start<0)return "";
  const intro=said.slice(0,start).trim();
  // No confundir una referencia indirecta («recuérdame desbloquear») con la
  // orden. No ignorar una restricción de fecha o alcance antes del verbo.
  const prefix=intro.replace(/^(?:(?:niza|por favor|porfa|ahora|ya|ok|bueno|entonces) )+/,"");
  // Eliminar marcadores de repetición solo de la introducción de una orden.
  // La retirada, las condiciones y los cambios de destino se comprueban sobre la frase entera.
  const directIntro=intro.replace(/(?:^| )(?:vuelve a|volver a|vuelvas a|de nuevo|otra vez|nuevamente)$/,"").trim();
  const direct=/^(?:(?:niza|por favor|porfa|ahora|ya|ok|bueno|entonces|te encargo|te pido|puedes|podrias|podras|quiero|necesito|vamos a|hazme el favor de|me|que)(?: |$))+$/;
  const reason=/^(?:por (?!favor\b)|debido a |como |ya que |porque |se cancelo |se suspendio |no (?:viajo|voy a viajar|tengo) |cambio de planes )/.test(prefix+" ")&&
    !/\b(?:si|no (?!viajo\b|voy a viajar\b|tengo\b)|nunca|ni|jamas|sin|evit\w*|record\w*|recuerd\w*|intent\w*|hay que|como se|como puedo|dice|dijo|pregunt\w*|ejemplo|para|mostrar|donde|box|tramo|solo|solamente|tarde|hora|horario)\b/.test(prefix)&&
    !/\b(?:como|de|para|al|sin|no)$/.test(prefix);
  if(/[¿?]/.test(text)&&!/\b(?:puedes|podrias|podras)\b/.test(intro))return "";
  if(directIntro&&!direct.test(directIntro)&&!reason)return "";
  if(/\b(?:no|nunca|jamas|ni|sin|evita|detente)$/.test(intro))return "";
  // Comprobar rectificaciones sobre la frase entera antes de separar el motivo.
  return said.slice(start).split(reasonBoundary,1)[0].trim();
}

// La explicación puede mencionar otra fecha. Una rectificación, un segundo
// mandato o un cambio de alcance se evalúan antes de separar esa explicación.
function changesUnlock(said:string){
  const first=said.match(unlockVerb);
  if(!first)return true;
  const tail=said.slice((first.index??0)+first[0].length);
  // Un único límite para la explicación y cualquier corrección que la siga.
  const offset=tail.search(reasonBoundary);
  const afterReason=offset<0?"":tail.slice(offset);
  if(/\b(?:solo|solamente|box|(?:para|en) (?:la |el )?agenda|profesional|doctor|doctora|dr|dra|dentista|otra agenda|de \d+ a \d+|desde|hasta|tramo|en vez)\b/.test(afterReason)||
     /\ba las [\d:]+$/.test(afterReason))return true;
  return unlockVerb.test(tail)||
    /\b(?:pero|salvo|excepto|perdon|corrijo|corrige|cambia|cambialo|quise decir|quiero decir|en realidad|en vez de|mas bien|sino|otro dia|otra fecha|toda la serie|todos los dias|mejor (?!de salud)|no (?:el|la|ese|esa|hoy|manana)|(?:solo|solamente) (?:de|desde|hasta|entre|la (?!agenda\b|fecha\b)|el (?!dia\b|lunes\b|martes\b|miercoles\b|jueves\b|viernes\b|sabado\b|domingo\b|\d)))\b/.test(tail);
}

// Una fecha corta designa la próxima fecha válida, nunca cualquier año ni
// el día que el modelo eligió por defecto. Las formas incompletas no autorizan.
function dateMatches(command:string,day:string,today:string){
  const weekday=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"][new Date(day+"T12:00:00Z").getUTCDay()];
  if((command.match(/\b(?:domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/g)??[]).some(w=>w!==weekday))return false;
  const relative=command.match(/\b(?:pasado manana|ayer|anteayer|manana|hoy)\b/g)??[];
  if(relative.some(word=>relativeDay(word,today)!==day))return false;
  // El número suelto es un día, salvo en el nombre del box, una hora o fecha compuesta.
  const bare=command.replace(/\bbox (?:numero )?\w+\b/g,"").replace(/\b\d+(?:[:/-]\d+)+\b/g,"").match(/\b\d{1,2}\b/g)??[];
  if(bare.some(n=>Number(n)!==Number(day.slice(-2))))return false;
  const numeric=command.match(/\b\d+(?:[/-]\d+)+\b/g)??[];
  if(numeric.length>1)return false;
  if(numeric[0]){
    const raw=numeric[0];
    const short=/^(\d{1,2})[/-](\d{1,2})$/.exec(raw);
    if(!short)return spokenDate(raw,today)===day;
    const md=short[2].padStart(2,"0")+"-"+short[1].padStart(2,"0");
    const year=Number(today.slice(0,4))+(md<today.slice(5)?1:0);
    return spokenDate(year+"-"+md,today)===day;
  }
  const date=spokenDate(command,today)??relativeDay(command,today);
  return !date||date===day;
}

// La fecha ya se cotejó contra day. Retirar solo un sufijo de fecha
// completo, sin acortar apellidos ni aceptar coincidencias por prefijo.
function professionalName(selector:string){
  const name=selector.trim().replace(/^(?:doctor|doctora|dr|dra) /,"").replace(/ por favor$/,"");
  return name.replace(/(?:^| )(?:(?:para|de) )?(?:(?:el|del) )?(?:dia )?(?:hoy|(?:pasado )?manana|(?:proximo )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|\d{4}-\d{2}-\d{2}|\d{1,2}(?:[/-]\d{1,2}(?:[/-]\d{4})?| de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?: (?:de |del )?\d{4})?)?)$/,"").trim();
}

/** Una sola espera para la orden de una fecha, nunca para confirmar una serie. */
export function singleAgendaChange(name:string,args:Data){
  if(args.confirmationId!==undefined||args.answer!==undefined)return false;
  if(name==="remove_agenda_block")return args.removeScope==="single"||args.removeScope==="occurrence";
  return name==="create_agenda_block"&&(args.repeat==null||args.repeat==="none")&&
    typeof args.previewToken==="string"&&!!args.previewToken;
}

// Cuando hay dos órdenes opuestas, contrastar el día de creación con su
// propia cláusula. Un número de box o una hora no identifican un día.
export function blockDateConflict(heard:string,day:unknown,today:string){
  if(!isIsoDay(day))return true;
  const spoken=fold(heard).split(reasonBoundary,1)[0];
  const part=spoken.split(/\s+y\s+(?=(?:luego |despues )?(?:desbloqu|bloqu|quita el bloqueo))/)
    .find(p=>/\bbloque(?:a|ar|ame|alo|ala|es)\b/.test(p));
  if(!part)return false;
  const date=spokenDate(part,today);
  if(date)return date!==day;
  const explicit=part.match(/\bel (?:dia )?(\d{1,2})\b(?![:/-])/);
  if(explicit)return Number(explicit[1])!==Number(day.slice(-2));
  if(/\b(?:desbloqu\w*|quita el bloqueo)\b/.test(spoken))return relativeDay(part,today)!==day;
  return false;
}

// Una explicación del profesional nunca sustituye el motivo del bloqueo ni cambia
// la fecha. Las negativas y rectificaciones se comprueban sobre la orden completa.
function orderProblem(text:string,day:string,today:string):UnlockStop|undefined{
  if(!isIsoDay(day)||day<today||declinesClinicalWrite(text)||voiceWithdrawal("remove_agenda_block","effect",text))return "unlock_order";
  const said=fold(text);
  if(/\b(?:me retracto|olvidalo|ya no quiero|mejor no|no lo hagas|detente|espera|dejalo bloqueado|manten(?:lo)? bloqueado|no desbloquees|no lo desbloquees|no hagas nada)\b/.test(said))return "unlock_order";
  if(/\b(?:no|cancelalo|cancela eso|cancela el desbloqueo|dejalo asi)$/.test(said))return "unlock_order";
  if(!unlockVerb.test(said))return "unlock_order";
  if(changesUnlock(said))return "unlock_corrected";
  const command=commandPart(text);
  if(!command||/\b(?:no|nunca|si|mejor|serie|todos los|cada semana|toda la semana|solo la mitad|hasta|desde|telefono|celular|cuenta|pantalla|usuario|clave|paciente|cita|ficha|correo)\b/.test(command))return "unlock_order";
  if(/\bla (?:manana|tarde|noche)\b|\b(?:a las?|entre las|solo de|solo las|de las|media jornada|medio dia|mediodia|una hora|media hora|un rato|un tramo)\b|\bde \w+ a \w+/.test(command))return "unlock_hours";
  if(/\b(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2}) (?:y|o) (?:el |pasado )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2})\b/.test(command))return "unlock_order";
  // Sin «día» ni «agenda», exigir una fecha completa y válida, sin otro destino.
  if(/^libera(?:r|me)? el \d/.test(command)&&
    (!/^libera(?:r|me)? el \d{1,2} de [a-z]+(?: (?:de|del) \d{4})?(?: por favor)?$/.test(command)||
      spokenDate(command,today)!==day))return "unlock_date";
  return dateMatches(command,day,today)?undefined:"unlock_date";
}

export function ordersDayUnlock(text:string,day:string,today:string){
  return !orderProblem(text,day,today);
}

/** Lectura del propio canal, nunca de una ficha ni del texto que proponga Live.
 * El servidor vuelve a comprobar dueño, revisión y ocurrencia antes de escribir. */
export class ListedDayUnlock {
  private last?:Context&{from:string;to:string;at:number;blocks:Listed[];complete:boolean};
  private createdBlock?:Context&{at:number;id:number;day:string};
  private sentTurn?:number;
  clear(){this.last=undefined;this.createdBlock=undefined;}
  created(raw:unknown,ctx:Context,now=Date.now()){
    this.clear();
    const result=raw as Data,b=result?.block as Data;
    if(result?.saved===true&&result.verified===true&&isIsoDay(b?.day)&&typeof b.id==="number"&&Number.isSafeInteger(b.id)&&b.id>0)
      this.createdBlock={...ctx,at:now,id:b.id,day:b.day};
  }
  // 7f9aaf01. Live puede pedir retirar antes de listar. Solo se adelanta
  // una lectura. Para «ese día» hace falta la creación comprobada del canal.
  lookup(args:Data,text:string,ctx:Context,today:string,now=Date.now()){
    if(this.sentTurn===ctx.turn)return;
    const day=args.removeScope==="occurrence"?args.occurrenceDay:args.day;
    if(!isIsoDay(day)||!ordersDayUnlock(text,day,today))return;
    const created=this.createdBlock;
    const linked=created&&created.day===day&&created.scope===ctx.scope&&created.patient===ctx.patient&&
      ctx.turn>=created.turn&&ctx.turn<=created.turn+1&&now>=created.at&&now-created.at<=60000;
    const command=commandPart(text);
    const explicit=relativeDay(command,today)===day||spokenDate(command,today)===day||
      /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b/.test(command);
    if(!linked&&!explicit)return;
    if(linked&&args.blockId!==undefined&&args.blockId!==created.id)return;
    return {query:{from:day,to:day},expected:linked?created.id:undefined};
  }
  withSeriesReason(args:Data,scope:number):Data{
    const prior=this.last;
    if(!prior||prior.scope!==scope||args.removeScope!=="series"||args.reason!==undefined)return args;
    const b=prior.blocks.find(b=>b?.id===args.blockId&&b?.revision===args.revision);
    return b?{...args,reason:b.reason}:args;
  }
  listed(query:Data,raw:unknown,ctx:Context,now=Date.now()){
    this.clear();
    const r=raw as Data;
    if(!isIsoDay(query.from)||!isIsoDay(query.to)||!Array.isArray(r?.blocks)||query.offset||query.responseOffset)return;
    this.last={...ctx,from:query.from,to:query.to,at:now,blocks:r.blocks,
      complete:!r.truncated&&r.nextOffset==null&&r.total===r.blocks.length};
  }
  take(args:Data,text:string,ctx:Context,today:string,now=Date.now()){
    const p=this.plan(args,text,ctx,today,now);
    if("blocked" in p)return p;
    return p.commit()?{args:p.args}:unlockStop("unlock_missing");
  }
  plan(args:Data,text:string,ctx:Context,today:string,now=Date.now()){
    const prior=this.last;
    const occurrence=args.removeScope==="occurrence";
    const day=occurrence?args.occurrenceDay:args.day;
    if(!isIsoDay(day)||(!occurrence&&(args.removeScope!=="single"||args.occurrenceDay!==undefined))||
       args.confirmationId!==undefined||args.answer!==undefined||args.confirmed===false)return unlockStop("unlock_scope");
    const problem=orderProblem(text,day,today);
    if(problem)return unlockStop(problem);
    if(!prior)return unlockStop("unlock_missing");
    if(prior.scope!==ctx.scope)return unlockStop("unlock_context");
    if(prior.patient!==ctx.patient)return unlockStop("unlock_patient");
    if(prior.turn!==ctx.turn)return unlockStop("unlock_turn");
    if(now-prior.at>60000||now<prior.at)return unlockStop("unlock_expired");
    if(day<prior.from||day>prior.to)return unlockStop("unlock_range");
    if(!prior.complete)return unlockStop("unlock_page");
    const blocks=prior.blocks.filter(b=>b&&isIsoDay(b.day)&&blockOccursOn(b,day));
    if(!blocks.length)return unlockStop("unlock_absent");
    const command=commandPart(text);
    const box=command.match(/\bbox (?:numero )?(\w+)/)?.[1];
    const professional=command.match(/\b(?:profesional|doctor|doctora|dentista|dr|dra)\b(.*)$/);
    if(box&&professional)return unlockStop("unlock_ambiguous");
    const named=professional&&professionalName(professional[1]);
    if(professional&&!named)return unlockStop("unlock_ambiguous");
    const candidates=box?blocks.filter(b=>fold(b.boxName)==="box "+box):
      named?blocks.filter(b=>b.professionalId!=null&&fold(b.boxName).replace(/^profesional: ?(?:(?:dr|dra|doctor|doctora) )?/,"")===named):blocks;
    if(candidates.length!==1)return unlockStop("unlock_ambiguous");
    const b=candidates[0];
    const hours=command.match(/\b\d{1,2}:\d{2}\b/g);
    if(hours&&(hours.length!==2||hours[0]!==b.start||hours[1]!==b.end))return unlockStop("unlock_hours");
    if(!Number.isSafeInteger(b.id)||b.id<=0||args.blockId!==undefined&&args.blockId!==b.id)return unlockStop("unlock_identity");
    if(!b.revision||args.revision!==undefined&&args.revision!==b.revision)return unlockStop("unlock_revision");
    if(occurrence!==(b.repeat!=="none"))return unlockStop("unlock_scope");
    // La orden abreviada exige una lectura de esa fecha exacta. La forma
    // antigua de occurrence usa day=inicio de la serie y sigue siendo válida.
    if((args.blockId===undefined||args.revision===undefined)&&(prior.from!==day||prior.to!==day))return unlockStop("unlock_range");
    if(args.day!==b.day&&!(occurrence&&args.day===day))return unlockStop("unlock_date");
    if(typeof b.reason!=="string"||!b.start||!b.end||!b.boxName||
       (["start","end","repeat","until","boxName"] as const).some(k=>args[k]!==undefined&&args[k]!==b[k]))return unlockStop("unlock_details");
    const exact:Data={blockId:b.id,revision:b.revision,removeScope:args.removeScope,day:b.day,start:b.start,end:b.end,
      reason:b.reason,repeat:b.repeat,boxName:b.boxName,...(b.until?{until:b.until}:{}),...(occurrence?{occurrenceDay:day}:{})};
    // Una reserva duplicada o una entrada provisional no consumen la lectura.
    return {args:exact,commit:()=>{
      if(this.last!==prior)return false;
      this.sentTurn=ctx.turn;
      this.clear();
      return true;
    }};
  }
}

// La respuesta de otra fecha no comprueba esta operación, aunque HTTP sea 200.
export function checkedUnlock(args:Data,raw:unknown){
  const r=raw as Data;
  if(!r||typeof r!=="object"||r.verified!==true)return raw;
  if(r.removed===true&&r.saved===true&&r.blockId===args.blockId&&
    (args.removeScope==="occurrence"?r.occurrenceDay===args.occurrenceDay&&r.seriesPreserved===true:r.occurrenceDay===undefined))return raw;
  return {verified:false,uncertain:true,verificationFailed:true,reason:"unlock_receipt",
    message:"No pude verificar ese bloqueo. Consulta la agenda antes de continuar. No repitas la escritura."};
}
