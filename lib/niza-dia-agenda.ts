import {unlockStops,type UnlockStop} from "./niza-edit-signals.ts";
import {blockOccursOn,isIsoDay,type AgendaBlock} from "./agenda-box.ts";
import {spokenDate,relativeDay} from "./spoken-datetime.ts";
import {fold,mentionsUnlock,unlockVerb} from "./niza-agenda-words.ts";
import {declinesClinicalWrite,lateVoiceAffirmation,voiceWithdrawal} from "./live-voice-confirm.ts";
import {namedBlock,proposedUnlock} from "./niza-named-block.ts";

type Data=Record<string,unknown>;
type Listed=AgendaBlock&{revision:string;boxName:string};
/** `since`: turno de la orden vigente, si después solo se oyó cortesía o conversación que no la cambia. */
type Context={turn:number;since?:number;scope:number;patient?:number|null;
  /** `asked`: lo último que Niza escribió antes de este mensaje. `latest`: lo último oído, si la orden vigente es anterior. */
  asked?:string;latest?:string;
  /** Hay una frase asentada: si no se reconoce, se puede preguntar. */
  words?:boolean};
export function unlockStop(reason:UnlockStop){
  const next=reason==="unlock_ambiguous"?"Aclara solo cuál de los bloqueos quiere liberar.":
    reason==="unlock_unclear"?"Pregunta en una sola frase qué bloqueo quiere quitar y de qué día.":
    reason==="unlock_hours"?"Un bloqueo se quita completo: dilo y pregunta si lo quiere así.":
    reason==="unlock_date"?"Usa la fecha que pidió. Si no es segura, pregunta solo cuál es.":
    ["unlock_missing","unlock_revision","unlock_identity","unlock_page","unlock_expired","unlock_range","unlock_details"].includes(reason)?
      "Vuelve a consultar internamente solo el día solicitado. No repitas una escritura.":
    reason==="unlock_absent"?"No se modificó la agenda.":"No se ejecutó. Espera la orden vigente.";
  // Las dudas no son un bloqueo: devuelven la pregunta que falta.
  const asks=reason==="unlock_unclear"||reason==="unlock_ambiguous"||reason==="unlock_hours"||reason==="unlock_date";
  return {blocked:true as const,executed:false as const,reason,...(asks?{needsChoice:true as const}:{}),message:unlockStops[reason]+". "+next+" No pidas motivos, datos técnicos ni confirmación."};
}
const reasonBoundary=/\b(?:porque|ya que|por (?!la (?:manana|tarde|noche)|favor|hoy|manana|el dia|una hora|media hora)|debido a|pues|que ya|asi que|que (?:tengo|voy|viene|vienen|hay|necesito|quiero|me)|para (?:que|poder|poner|agendar\w*|atender|dar|recibir|trabajar|citar\w*)|que no (?:voy|viajo|tengo|salgo|puedo|hay|necesito)|es que|ahora puedo|ya no|ya puedo|ya se)\b/;
// Lo dicho antes del verbo no niega la orden, salvo que la niegue, la condicione, la cite, la pregunte o reduzca el horario.
// La puntuación y la tilde de «sí» distinguen «No, desbloquea el jueves» de «no desbloquees» y «sí» de «si puedo».
function introDenies(text:string){
  const loud=text.normalize("NFC").toLowerCase().replace(/(?<!\p{L})sí(?!\p{L})/gu,"afirmo").normalize("NFD").replace(/\p{M}/gu,"").replace(/\s+/g," ");
  const at=loud.search(unlockVerb);
  if(at<0)return true;
  const intro=loud.slice(0,at),near=intro.split(/[,.;:!¡]/).at(-1)!;
  if(/\b(?:no|nunca|jamas|ni|sin|tampoco)\b/.test(near))return true;
  if(/\b(?:recuerd\w*|record\w*|pregunt\w*|ejemplo|dice|dijo|dijeron|intent\w*|evit\w*|como|cuando|donde|cual|quien|hay que|box|tramo|solo|solamente|tarde|horas?|horario|mostrar|explica\w*)\b/.test(intro))return true;
  return /\bsi\b/.test(intro.replace(/^[\s¿¡]*(?:niza,? )?si(?=\s*[,.]|\s*$)/,"").replace(/\bsi (?:puedes|se puede)(?=\s*,)/,""));
}
const otherAction=/\b(?:bloque\w*|agend(?:a|ar|al[ao]|ame)|reserva\w*|muev\w*|mover|cambia\w*|cancel\w*|anul\w*|marca\w*|anota\w*|registra\w*|envia\w*|manda\w*|muestra\w*|dime|lee|revisa\w*|busca\w*|recuerd\w*|record\w*|consulta\w*)\b/;
/** Sin un verbo conocido («voy a atender el jueves»), vale si nombra la fecha exacta del bloqueo y no pide, pregunta ni niega otra cosa. */
function declaredDay(text:string,day:string,today:string){
  const said=fold(text);
  if(/[¿?]/.test(text)||otherAction.test(said)||/\b(?:no|nunca|jamas|ni|sin|si|tampoco|solo|solamente|serie|todos|cada|desde|hasta)\b/.test(said.replace(/^si /,"")))return false;
  if(/\b(?:tarde|noche|horas?|mediodia|a las?|de \d+ a \d+)\b/.test(said)||/\bla manana\b/.test(said))return false;
  return (relativeDay(said,today)??spokenDate(said,today))===day&&dateMatches(said,day,today);
}
const statedReason=/^(?:(?:niza|por favor|porfa|ahora|ya|ok|bueno|entonces) )*(?:por (?!favor\b)|debido|como |ya que|porque|se |no |cambio de)/;
/** Dónde se dice el día: la orden y lo que la precede, sin el motivo («por el viaje de mañana»). */
function targetText(text:string){
  const said=fold(text),at=said.search(unlockVerb);
  if(at<0)return said.split(reasonBoundary,1)[0];
  const before=said.slice(0,at);
  return ((statedReason.test(before)?"":before)+said.slice(at).split(reasonBoundary,1)[0]).trim();
}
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
  if(/[¿?]/.test(text)&&!/\b(?:puedes|podrias|podras|me|me lo)$|\b(?:puedes|podrias|podras)\b/.test(intro))return "";
  if(directIntro&&!direct.test(directIntro)&&!reason&&introDenies(text))return "";
  if(/\b(?:no|nunca|jamas|ni|sin|evita|detente)$/.test(intro)&&introDenies(text))return "";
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
     /\ba las [\d:]+$/.test(afterReason)||/^para\b.*\b(?:tarde|noche|la manana|mediodia|medio dia|media jornada)\b/.test(afterReason))return true;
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

// Un tramo dentro del bloqueo: horas, medias jornadas o «de diez a doce».
const partOfDay=/\d:\d|\b(?:mediodia|medio dia|media (?:hora|jornada)|horas?|rato|tramo|mitad|parte|primeras|ultimas|temprano|(?:de|entre|desde) (?:las? )?\w+ (?:a|y|hasta) (?:las? )?(?:\d+|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)|a las? \w+)\b/;
/** Repetir el horario completo del bloqueo («de 08:00 a 20:00») no lo reduce. */
function withoutOwnHours(text:string,b:AgendaBlock){
  const hour=(time:string)=>{const [h,m]=time.split(":");return `0?${Number(h)}${m==="00"?"(?::00)?":":"+m}`;};
  return b.start&&b.end?text.replace(new RegExp(`(?<![\\p{L}\\d])(?:de|desde) (?:las? )?${hour(b.start)} (?:a|hasta) (?:las? )?${hour(b.end)}(?![:\\d])`,"giu")," "):text;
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
  // El día dicho por su nombre también debe ser el del bloqueo. Tras una corrección vale el último nombrado.
  const names=[...part.matchAll(/\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/g)].map(m=>m[0]);
  if(names.length){
    const own=["domingo","lunes","martes","miercoles","jueves","viernes","sabado"][new Date(day+"T12:00:00Z").getUTCDay()];
    return /\b(?:no|mejor|perdon|digo|corrijo|quise decir) (?:el )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(part)?names.at(-1)!==own:!names.includes(own);
  }
  const near=relativeDay(part.replace(/\b(?:por|de|en|a) la manana\b/g," "),today);
  if(near)return near!==day;
  return /\b(?:desbloqu\w*|quita el bloqueo)\b/.test(spoken);
}

/** «Desbloquea el jueves, desbloquéalo» o «…, pero ahora» repiten o apuran la misma orden: no la corrigen.
 * Vale si no nombra otra fecha, otro alcance ni una rectificación. */
function sameUnlock(text:string,said:string,day:string,today:string){
  const first=said.match(unlockVerb);
  if(!first)return false;
  const rest=said.slice((first.index??0)+first[0].length).trim();
  // «Pero» por sí solo no da permiso. Solo admitir la urgencia o una
  // repetición afirmativa, comprobando de nuevo lo que sigue al verbo.
  const repeat=rest.match(unlockVerb);
  if(/\bpero\b/.test(rest)&&!/\bpero (?:ahora|ya|ahora mismo)(?: por favor)?$/.test(rest))return false;
  if(repeat){
    const tail=rest.slice((repeat.index??0)+repeat[0].length).trim();
    if(tail&&!/^(?:ahora|ya|por favor|porfa|ese dia|la agenda|(?:el )?(?:dia )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2}(?: de [a-z]+(?: de \d{4})?)?))(?: por favor)?$/.test(tail))return false;
  }else if(!/\bpero (?:ahora|ya|ahora mismo)(?: por favor)?$/.test(rest))return false;
  return !!commandPart(text)&&!/[¿?]/.test(text)&&dateMatches(said,day,today)&&!partOfDay.test(said)&&
    !/\b(?:no|nunca|jamas|ni|sin|si|solo|solamente|tarde|noche|la manana|serie|tod[ao]s?|cada|semana|ambos|mejor|perdon|digo|corrijo|corrige|cambia\w*|quise|quiero decir|en realidad|en vez|mas bien|sino|otr[ao]s?|salvo|excepto|box|agenda del?|profesional|doctor|doctora|dr|dra|dentista|desde|hasta|cuando|despues|luego|todavia|espera\w*|recuerd\w*|record\w*|pregunt\w*|como|bloque(?:a|ar|ame|alo|ala|es))\b/.test(said.replace(/^si /,"").replace(/\bsi (?=(?:desbloqu|libera|quita)\w*)/g,""));
}

// Una explicación del profesional nunca sustituye el motivo del bloqueo ni cambia
// la fecha. Las negativas y rectificaciones se comprueban sobre la orden completa.
function orderProblem(text:string,day:string,today:string):UnlockStop|undefined{
  if(!isIsoDay(day)||day<today||declinesClinicalWrite(text)||voiceWithdrawal("remove_agenda_block","effect",text))return "unlock_order";
  const said=fold(text);
  if(/\b(?:me retracto|olvidalo|ya no quiero|mejor no|no lo hagas|detente|espera|dejalo bloqueado|manten(?:lo)? bloqueado|no desbloquees|no lo desbloquees|no hagas nada)\b/.test(said))return "unlock_order";
  if(/\b(?:no|cancelalo|cancela eso|cancela el desbloqueo|dejalo asi)$/.test(said))return "unlock_order";
  if(!unlockVerb.test(said))return declaredDay(text,day,today)?undefined:"unlock_order";
  if(changesUnlock(said))return sameUnlock(text,said,day,today)?undefined:"unlock_corrected";
  const command=commandPart(text);
  if(!command||/\b(?:no|nunca|si|mejor|serie|todos los|cada semana|toda la semana|solo la mitad|hasta|desde|telefono|celular|cuenta|pantalla|usuario|clave|paciente|cita|ficha|correo)\b/.test(command))return "unlock_order";
  if(/\bla (?:manana|tarde|noche)\b|\b(?:a las?|entre las|solo de|solo las|de las|media jornada|medio dia|mediodia|una hora|media hora|un rato|un tramo)\b|\bde \w+ a \w+/.test(command))return "unlock_hours";
  if(/\b(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2}) (?:y|o) (?:el |pasado )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2})\b/.test(command))return "unlock_order";
  // Sin «día» ni «agenda», exigir una fecha completa y válida, sin otro destino.
  if(/^libera(?:r|me)? el \d/.test(command)&&
    (!/^libera(?:r|me)? el \d{1,2} de [a-z]+(?: (?:de|del) \d{4})?(?: por favor)?$/.test(command)||
      spokenDate(command,today)!==day))return "unlock_date";
  if(!dateMatches(command,day,today))return "unlock_date";
  // «El 30 atiendo, desbloquéalo»: si la fecha quedó antes del verbo, también debe ser la del bloqueo.
  const before=said.slice(0,said.search(unlockVerb));
  if(!spokenDate(command,today)&&!relativeDay(command,today)&&!/\d/.test(command)&&
    !statedReason.test(before)&&
    !dateMatches(before.replace(/\ben la (?:manana|tarde|noche)\b/g," "),day,today))return "unlock_date";
  return undefined;
}

// «Ya no viajo», «no tengo clases»: explican por qué se libera el día, no niegan la orden.
const freesDay=/\b(?:ya )?no (?:viajo|salgo|tengo|viene|vienen|hay|voy a (?:viajar|salir))\b/g;
/** Niza pidió quitar un bloqueo y la frase no se reconoce, pero tampoco lo contradice: se pregunta con el bloqueo real.
 * Un «no», otra fecha, una parte del horario, bloquear o consultar no son una duda. */
function doubtProblem(text:string,day:string,today:string):UnlockStop|undefined{
  const problem=orderProblem(text,day,today);
  if(problem!=="unlock_order"&&problem!=="unlock_corrected"||!isIsoDay(day)||day<today)return problem;
  const said=fold(text);
  // Una orden que se rectificó («el jueves, no, el viernes») no se rechaza: se pregunta. Solo la detiene retirarla.
  if(problem==="unlock_corrected"){
    if(/\b(?:espera\w*|detente|olvid\w*|cancela(?:lo|la)?|me retracto|dejalo|manten\w*|cuando|despues|luego|todavia)\b/.test(said)||
      /\b(?:dime|muestra\w*|cual(?:es)?|recuerd\w*|record\w*|como)\b/.test(said))return problem;
    if(partOfDay.test(said)||/\b(?:solo|solamente) (?:(?:en|por|de) )?(?:la )?(?:manana|tarde|noche)\b/.test(said))return "unlock_hours";
    return dateMatches(said,day,today)&&!/\b(?:no|mejor|serie|tod[ao]s|cada|semana|ambos|los dos)\b/.test(said.replace(freesDay," "))?undefined:"unlock_unclear";
  }
  // Niza llamó y todavía no llega lo que se dijo: se pregunta.
  if(!said)return undefined;
  if(declinesClinicalWrite(text)||voiceWithdrawal("remove_agenda_block","effect",text)||
    /\b(?:no|nunca|jamas|ni|sin|tampoco|espera\w*|detente|olvid\w*|cancela(?:lo|la)?|me retracto|dejalo|manten\w*|mejor|cuando|despues|luego|todavia|si (?!por favor|porfa|dale|hazlo)\w+ \w+)\b/.test(said.replace(freesDay," ").replace(/^si /,""))||
    /\bbloque(?:a|ar|ame|alo|ala|es)\b/.test(said)||/\b(?:dime|muestra\w*|lee(?:me)?|cual(?:es)?|cuant\w+|que (?:bloqueos?|tengo|hay|dias?)|quien|consult\w*|revis\w*|busc\w*|recuerd\w*|record\w*|como)\b/.test(said)||
    /[¿?]/.test(text)&&!/\b(?:puedes|podrias|podras|me (?:haces|ayudas))\b/.test(said))return problem;
  if(partOfDay.test(said))return "unlock_hours";
  return dateMatches(said,day,today)&&!/\b(?:serie|todos|todas|cada|semana|ambos|los dos)\b/.test(said)?undefined:"unlock_unclear";
}

export function ordersDayUnlock(text:string,day:string,today:string){
  return !orderProblem(text,day,today);
}

/** Lectura del propio canal, nunca de una ficha ni del texto que proponga Live.
 * El servidor vuelve a comprobar dueño, revisión y ocurrencia antes de escribir. */
// Solo el caso autónomo y sin referencias a un formulario o a una lectura
// anterior viaja como orden de día. Una corrección, serie o elección usa su
// contexto habitual. Esta comprobación también se repite en el servidor.
export function directDayOrder(args:Data,words:string,today:string){
  if(args.removeScope!=="single"||!isIsoDay(args.day)||Object.keys(args).some(k=>k!=="day"&&k!=="removeScope"))return false;
  if(!/^(?:niza )?(?:por favor )?(?:desbloquea(?:me)?|libera(?:me)?|quita el bloqueo(?: del)?|vuelve a desbloquear) (?:el )?(?:dia )?(?:hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|\d{1,2} de [a-z]+(?: de \d{4})?)(?: por favor)?$/.test(fold(words)))return false;
  const q=new ListedDayUnlock().lookup(args,words,{scope:0,turn:1,words:true},today);
  return !!q&&!("guessed" in q)&&ordersDayUnlock(words,args.day,today);
}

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
  // La orden que se juzga. Un «sí» escrito a «¿Quieres que quite el de…?» acepta exactamente esa propuesta.
  private order(text:string,ctx:Context){
    return ctx.asked&&lateVoiceAffirmation("remove_agenda_block",text)?proposedUnlock(ctx.asked)??text:text;
  }
  // El bloqueo que se nombró por su motivo, entre los listados de ese día.
  private named(text:string,day:string,ctx:Context,today:string,now:number){
    const p=this.last;
    if(!p||!p.complete||p.scope!==ctx.scope||p.patient!==ctx.patient||day<today||day<p.from||day>p.to||now<p.at||now-p.at>600000)return;
    const blocks=p.blocks.filter(b=>b&&isIsoDay(b.day)&&blockOccursOn(b,day));
    // «El de año nuevo», sin verbo, solo vale si contesta a una pregunta o completa la orden de desbloquear.
    const answer=ctx.latest??(ctx.asked&&/\?\s*$/.test(ctx.asked)&&proposedUnlock(ctx.asked)?text:undefined);
    const found=blocks.filter(b=>{
      const reason=fold(b.reason??"");
      if(!reason)return false;
      const full=(said:string)=>withoutOwnHours(said,b);
      const id=(said:string,answers:boolean)=>declinesClinicalWrite(said)||voiceWithdrawal("remove_agenda_block","effect",said)?undefined:namedBlock(full(said),blocks,answers);
      // Nombrar el bloqueo no autoriza a retirarlo entero si se pidió solo una parte u otra fecha.
      const fits=[text,...(ctx.latest===undefined?[]:[ctx.latest])].every(said=>{
        const rest=blocks.reduce((left,x)=>fold(x.reason??"")?left.split(fold(x.reason)).join(" "):left,fold(full(said)));
        return dateMatches(rest,day,today)&&!partOfDay.test(rest);
      });
      return fits&&((answer!==undefined?id(answer,true):undefined)??id(text,false))===b.id;
    });
    return found.length===1?found[0]:undefined;
  }
  // 7f9aaf01. Live puede pedir retirar antes de listar. Solo se adelanta
  // una lectura. Para «ese día» hace falta la creación comprobada del canal.
  lookup(args:Data,text:string,ctx:Context,today:string,now=Date.now()){
    if(this.sentTurn!==undefined&&this.sentTurn>=(ctx.since??ctx.turn))return;
    const day=args.removeScope==="occurrence"?args.occurrenceDay:args.day;
    if(!isIsoDay(day))return;
    text=this.order(text,ctx);
    if(this.named(text,day,ctx,today,now))return {query:{from:day,to:day},expected:undefined};
    if(!ordersDayUnlock(text,day,today)){
      // En la duda se consulta el día para poder preguntar con el bloqueo real. Es solo una lectura.
      return ctx.words&&!doubtProblem(text,day,today)?{query:{from:day,to:day},expected:undefined}:undefined;
    }
    const created=this.createdBlock;
    const linked=created&&created.day===day&&created.scope===ctx.scope&&created.patient===ctx.patient&&
      ctx.turn>=created.turn&&ctx.turn<=created.turn+1&&now>=created.at&&now-created.at<=60000;
    const command=commandPart(text)||fold(text);
    const explicit=relativeDay(targetText(text),today)===day||spokenDate(targetText(text),today)===day||
      relativeDay(command,today)===day||spokenDate(command,today)===day||
      /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b/.test(command);
    // «Desbloquéalo» tras consultar ese mismo día: la lectura anterior ya identificó el único bloqueo.
    const p=this.last;
    const seen=p&&p.scope===ctx.scope&&p.patient===ctx.patient&&p.complete&&p.from===day&&p.to===day&&ctx.turn>=p.turn&&
      now>=p.at&&now-p.at<=60000&&p.blocks.filter(b=>b&&isIsoDay(b.day)&&blockOccursOn(b,day)).length===1;
    // Sin fecha en la frase, la que entendió Niza se consulta y se pregunta antes de quitar nada.
    if(!linked&&!explicit&&!seen)return ctx.words?{query:{from:day,to:day},expected:undefined,guessed:true}:undefined;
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
    if(p.ask)return unlockStop("unlock_unclear");
    return p.commit()?{args:p.args}:unlockStop("unlock_missing");
  }
  plan(args:Data,text:string,ctx:Context,today:string,now=Date.now()){
    const prior=this.last;
    const occurrence=args.removeScope==="occurrence";
    const day=occurrence?args.occurrenceDay:args.day;
    if(!isIsoDay(day)||(!occurrence&&(args.removeScope!=="single"||args.occurrenceDay!==undefined))||
       args.confirmationId!==undefined||args.answer!==undefined||args.confirmed===false)return unlockStop("unlock_scope");
    text=this.order(text,ctx);
    const chosen=this.named(text,day,ctx,today,now);
    const known=chosen?undefined:orderProblem(text,day,today);
    const problem=known&&ctx.words?doubtProblem(text,day,today):known;
    if(problem)return unlockStop(problem);
    const doubt=!!known;
    if(!prior)return unlockStop("unlock_missing");
    if(prior.scope!==ctx.scope)return unlockStop("unlock_context");
    if(prior.patient!==ctx.patient)return unlockStop("unlock_patient");
    if(prior.turn>ctx.turn||prior.turn<(ctx.since??ctx.turn))return unlockStop("unlock_turn");
    if(now-prior.at>60000||now<prior.at)return unlockStop("unlock_expired");
    if(day<prior.from||day>prior.to)return unlockStop("unlock_range");
    if(!prior.complete)return unlockStop("unlock_page");
    const blocks=prior.blocks.filter(b=>b&&isIsoDay(b.day)&&blockOccursOn(b,day));
    if(!blocks.length)return unlockStop("unlock_absent");
    // Nombrado por su motivo, la orden ya identifica un solo bloqueo y no trae box, horas ni otra agenda.
    const command=chosen||doubt?"":commandPart(text);
    const box=command.match(/\bbox (?:numero )?(\w+)/)?.[1];
    const professional=command.match(/\b(?:profesional|doctor|doctora|dentista|dr|dra)\b(.*)$/);
    if(box&&professional)return unlockStop("unlock_ambiguous");
    const named=professional&&professionalName(professional[1]);
    if(professional&&!named)return unlockStop("unlock_ambiguous");
    const candidates=chosen?blocks.filter(b=>b.id===chosen.id):doubt&&args.blockId!==undefined?blocks.filter(b=>b.id===args.blockId):box?blocks.filter(b=>fold(b.boxName)==="box "+box):
      named?blocks.filter(b=>b.professionalId!=null&&fold(b.boxName).replace(/^profesional: ?(?:(?:dr|dra|doctor|doctora) )?/,"")===named):blocks;
    if(candidates.length!==1)return {...unlockStop("unlock_ambiguous"),options:candidates.slice(0,6).map(b=>({blockId:b.id,day,start:b.start,end:b.end,reason:b.reason,boxName:b.boxName}))};
    const b=candidates[0];
    // En la duda, el box que se nombró también tiene que ser el del bloqueo.
    const otherBox=doubt&&fold(text).match(/\bbox (?:numero )?(\w+)/)?.[1];
    if(otherBox&&fold(b.boxName)!=="box "+otherBox)return unlockStop("unlock_ambiguous");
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
    // En la duda no hay orden que gastar: quien llama hace la pregunta con estos datos y espera el «sí».
    return {args:exact,ask:doubt,commit:()=>{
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

/** Bloquear y desbloquear una fecha comparten la misma comprobación: la orden de Niza vale y solo la detiene lo que la contradice. */
export function agendaOrderProblem(name:string,args:Data,text:string,today:string):UnlockStop|undefined{
  const day=args.removeScope==="occurrence"?args.occurrenceDay:args.day;
  if(name==="remove_agenda_block")return isIsoDay(day)?orderProblem(text,day,today):"unlock_scope";
  if(voiceWithdrawal(name,"effect",text))return "unlock_corrected";
  return blockDateConflict(text,day,today)?"unlock_date":undefined;
}
const anyAgendaOrder=(text:string)=>mentionsUnlock(text)||/\b(?:bloque(?:a|ar|ame|alo|ala|es)|cierra|cerrar)\b/.test(fold(text));
/** La orden vigente entre lo último que se oyó. Se salta lo que no la cambia; una negativa o una corrección se devuelve tal cual. */
export function standingAgendaOrder(heard:{turn:number;text:string}[],now:{turn:number;text:string},changes:(text:string)=>boolean){
  const list=[...heard.filter(entry=>entry.turn<now.turn),now].filter(entry=>entry.text.trim()).slice(-3).reverse();
  for(const entry of list){
    if(anyAgendaOrder(entry.text)||changes(entry.text))return entry;
  }
  return now;
}

/** La operación ya terminó. Si responde con un motivo, se guarda en ese mismo bloqueo, sin otra confirmación. */
export const reasonHint=" Si da un motivo, guárdalo con set_agenda_block_reason.";
export function optionalAgendaReason(name:string,raw:unknown){
  const r=raw as Data;
  if(!r || r.verified!==true || r.saved!==true || r.error || r.verificationFailed) return raw;
  if(name==="create_agenda_block"){
    const block=r.block as Data|undefined;
    if(r.edited===true || !block?.id || (block.reason && block.reason!=="Bloqueado")) return raw;
  }else if(name!=="remove_agenda_block" || r.removed!==true) return raw;
  return {...r,optionalReasonQuestion:"¿Quiere agregar un motivo?"};
}
