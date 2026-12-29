import {blockOccursOn,isIsoDay,type AgendaBlock} from "./agenda-box.ts";
import {spokenDate,relativeDay} from "./spoken-datetime.ts";
import {declinesClinicalWrite,voiceWithdrawal} from "./live-voice-confirm.ts";

type Data=Record<string,unknown>;
type Listed=AgendaBlock&{revision:string;boxName:string};
type Context={turn:number;scope:number;patient?:number|null};
const stop=(message:string)=>({blocked:true as const,executed:false as const,message});
const readAgain=()=>stop("Consulta internamente list_agenda_blocks solo para el día pedido y usa el bloqueo vigente. No pidas motivo, códigos ni confirmación.");
const choose=()=>stop("No liberé ningún horario. Aclara solo qué día, horario o agenda quiere liberar, sin pedir motivos.");
const fold=(text:string)=>text.replace(/(\d)\.(?=\d)/g,"$1/").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}:/-]+/gu," ").trim();

const unlockVerb=/\b(?:desbloque(?:a|ar|es|alo|ala|ame|amelo|amela)|(?:quita|retira|elimina|levanta|saca|borra)(?:r|me|s)? (?:el |ese |este )?bloqueo|libera(?:r|me)? (?:el |la |mi |ese |esa |este |esta )?(?:dia|fecha|agenda|hora|horario|bloqueo))\b/;
function commandPart(text:string){
  const said=fold(text);
  // Una razón puede anteceder a la orden. No extraer un imperativo de una
  // pregunta, un ejemplo o una explicación que mencione cómo desbloquear.
  const start=said.search(unlockVerb);
  if(start<0)return "";
  const intro=said.slice(0,start).trim();
  if(/[¿?]/.test(text)&&!/(?:puedes|podrias)\b/.test(intro))return "";
  if(/\b(?:no|nunca|jamas)$/.test(intro))return "";
  if(intro&&!/^(?:(?:niza|por favor|porfa|ahora|ya|ok|bueno|entonces|te encargo|me puedes|necesito que|quiero que|te pido que|puedes|podrias|quiero|necesito|vamos a)(?: |$))+$/.test(intro)&&
     !(/^(?:niza )?(?:por |debido a |como |ya que |porque |se cancelo |se suspendio |ya no tengo |cambio de planes )/.test(intro)&&!/\b(?:si|no quiero|no debes|no hay que|como se|como puedo|dice|dijo|ejemplo|para)\b/.test(intro)&&!/[¿?]/.test(text)))return "";
  return said.slice(start).split(/\b(?:porque|ya que|por (?!la (?:manana|tarde|noche)|favor|hoy|manana|el dia|una hora|media hora)|debido a|pues|que ya|es que|ahora puedo|ya no|ya puedo|ya se)\b/)[0].trim();
}

// La explicación puede mencionar otra fecha. Una rectificación, un segundo
// mandato o un cambio de alcance se evalúan antes de separar esa explicación.
function changesUnlock(said:string){
  const first=said.match(unlockVerb);
  if(!first)return true;
  const tail=said.slice((first.index??0)+first[0].length);
  return unlockVerb.test(tail)||
    /\b(?:pero|salvo|excepto|perdon|corrijo|corrige|cambia|cambialo|quise decir|quiero decir|en realidad|en vez de|mas bien|sino|otro dia|otra fecha|toda la serie|todos los dias|mejor (?!de salud)|no (?:el|la|ese|esa|hoy|manana)|solo (?:de|la|el|desde|hasta|entre)|solamente (?:de|la|el|desde|hasta|entre))\b/.test(tail);
}

// Una fecha corta designa la próxima fecha válida, nunca cualquier año ni
// el día que el modelo eligió por defecto. Las formas incompletas no autorizan.
function dateMatches(command:string,day:string,today:string){
  const numeric=command.match(/\b\d+(?:[/-]\d+)+\b/g)??[];
  if(numeric.length>1)return false;
  if(numeric.length){
    const raw=numeric[0];
    const short=/^(\d{1,2})[/-](\d{1,2})$/.exec(raw);
    if(!short)return spokenDate(raw,today)===day;
    const md=short[2].padStart(2,"0")+"-"+short[1].padStart(2,"0");
    const year=Number(today.slice(0,4))+(md<today.slice(5)?1:0);
    return spokenDate(year+"-"+md,today)===day;
  }
  const date=spokenDate(command,today)??relativeDay(command,today);
  if(date&&date!==day)return false;
  const number=command.match(/\b(?:dia|el|del) (\d{1,2})\b(?![:/-])/);
  return !number||Number(number[1])===Number(day.slice(-2));
}

// Una explicación del profesional nunca sustituye el motivo del bloqueo ni cambia
// la fecha. Las negativas y rectificaciones se comprueban sobre la orden completa.
export function ordersDayUnlock(text:string,day:string,today:string){
  if(!isIsoDay(day)||day<today||declinesClinicalWrite(text)||voiceWithdrawal("remove_agenda_block","effect",text))return false;
  const said=fold(text);
  if(/\b(?:mejor no|no lo hagas|detente|espera|dejalo bloqueado|manten(?:lo)? bloqueado|no desbloquees|no lo desbloquees|no hagas nada)\b/.test(said))return false;
  if(/\b(?:no|cancelalo|cancela eso|cancela el desbloqueo|dejalo asi)$/.test(said))return false;
  if(changesUnlock(said))return false;
  const command=commandPart(text);
  if(!command||/\b(?:no|nunca|si|mejor|serie|todos los|cada semana|toda la semana|solo la mitad|hasta|desde|telefono|celular|cuenta|pantalla|usuario|clave|paciente|cita|ficha|correo)\b/.test(command))return false;
  if(/\bla (?:manana|tarde|noche)\b|\b(?:a las?|entre las|solo de|solo las|de las|media jornada|medio dia|mediodia|una hora|media hora|un rato|un tramo)\b|\bde \w+ a \w+/.test(command))return false;
  if(/\b(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2}) (?:y|o) (?:el |pasado )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2})\b/.test(command))return false;
  return dateMatches(command,day,today);
}

/** Lectura del propio canal, nunca de una ficha ni del texto que proponga Live.
 * El servidor vuelve a comprobar dueño, revisión y ocurrencia antes de escribir. */
export class ListedDayUnlock {
  private last?:Context&{from:string;to:string;at:number;blocks:Listed[];complete:boolean};
  clear(){this.last=undefined;}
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
    const prior=this.last;
    this.clear();
    const occurrence=args.removeScope==="occurrence";
    const day=occurrence?args.occurrenceDay:args.day;
    if(!isIsoDay(day)||(!occurrence&&(args.removeScope!=="single"||args.occurrenceDay!==undefined))||
      args.confirmationId!==undefined||args.answer!==undefined||!ordersDayUnlock(text,day,today))
      return stop("No liberé el horario. Sigue solo la orden vigente de desbloquear una fecha concreta. No solicites motivo ni repitas la acción.");
    if(!prior||prior.scope!==ctx.scope||prior.patient!==ctx.patient||prior.turn!==ctx.turn||
       now-prior.at>60000||day<prior.from||day>prior.to||!prior.complete)return readAgain();
    const blocks=prior.blocks.filter(b=>b&&isIsoDay(b.day)&&blockOccursOn(b,day));
    if(!blocks.length)return stop("No se encontró un bloqueo activo para ese día. No se cambió la agenda.");
    const command=commandPart(text);
    const box=command.match(/\bbox (?:numero )?(\w+)/)?.[1];
    const candidates=box?blocks.filter(b=>fold(b.boxName)==="box "+box):blocks;
    if(candidates.length!==1)return choose();
    const b=candidates[0];
    const hours=command.match(/\b\d{1,2}:\d{2}\b/g);
    if(hours&&(hours.length!==2||hours[0]!==b.start||hours[1]!==b.end))return choose();
    if(!Number.isSafeInteger(b.id)||b.id<=0||!b.revision||args.blockId!==b.id||args.revision!==b.revision||
       occurrence!==(b.repeat!=="none")||typeof b.reason!=="string"||!b.start||!b.end||!b.boxName||
       (["day","start","end","repeat","until","boxName"] as const).some(k=>args[k]!==undefined&&args[k]!==b[k]))return readAgain();
    // Solo los campos originales del registro. Un motivo nuevo no se guarda ni se exige.
    const exact:Data={blockId:b.id,revision:b.revision,removeScope:args.removeScope,day:b.day,start:b.start,end:b.end,
      reason:b.reason,repeat:b.repeat,boxName:b.boxName,...(b.until?{until:b.until}:{}),...(occurrence?{occurrenceDay:day}:{})};
    return {args:exact};
  }
}
