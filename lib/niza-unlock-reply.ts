import {declinesClinicalWrite,lateVoiceAffirmation} from "./live-voice-confirm.ts";
import {fold,unlockVerb} from "./niza-agenda-words.ts";
import {digitsFromWords} from "./live-document.ts";
import {relativeDay} from "./spoken-datetime.ts";

/** 30-dic-2026, 9:55 (iPhone): el segundo desbloqueo se rechazó tres veces con la pregunta bien hecha. Se comparaba la respuesta con
 * una lista de frases, sin mirar qué se había ofrecido. Aquí se coteja con la pregunta: repetir su día, sus horas, su box o su motivo
 * es la misma propuesta. Lo que nombra algo distinto no autoriza; se vuelve a preguntar.
 */
const months="enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre";
const weekdays="lunes|martes|miercoles|jueves|viernes|sabado|domingo";
const chileToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santiago"}).format(new Date());
const plain=(text:string)=>digitsFromWords(text).replace(/[^\p{L}\p{N}:]+/gu," ").replace(/\s+/g," ").trim();
export const plainUnlock=plain;
const literal=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");

/** La pregunta ya trae fecha, horas, box y motivo exactos: se lee de ahí, sin otra copia de los datos. */
function offered(question:string){
  const q=fold(question);
  const date=new RegExp(`(${weekdays}) (\\d{1,2}) de (${months})`).exec(q),hours=/ de (\d\d):(\d\d) a (\d\d):(\d\d)/.exec(q);
  const reason=/, motivo (.+?)(?:, hasta [\d-]+)?\. (?:¿|Los otros)/.exec(question)?.[1]??"";
  const box=/ bloqueo de (.*?) (?:el|la) (?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/.exec(question)?.[1]??
    / a \d\d:\d\d en (.+?)(?:, motivo |\. )/.exec(question)?.[1]??"";
  return {date,hours,reason:plain(reason),box:plain(box)};
}
const verb="(?:desbloquea|libera|habilita|abre|quita|retira|elimina|levanta|saca|borra)";
const wish="(?:desbloquees|liberes|quites|retires|elimines|levantes|saques|borres)";
const infinitive="(?:desbloquear|liberar|quitar|retirar|eliminar|levantar|sacar|borrar)";
const orders=new RegExp(`^(?:${verb}(?:lo|la|me|melo|mela)?|${wish}|${infinitive}(?:lo|la|me|melo|mela)?)$`);
const yes=/^(?:si|dale|ok|okey|okay|confirmo|confirmado|afirmativo|hazlo|procede|adelante|claro|correcto|exacto)$/;
/** Acompañan a la respuesta sin cambiar qué se quita. */
const around=new Set(("ya po pues bueno niza por favor porfa gracias muchas perfecto esta bien eso ahora mismo altiro "+
  "el la lo los me se ese esa este esta dia fecha bloqueo agenda horario hora completo completa entero entera todo te dije pedi que quiero necesito").split(" "));

/** Quita del texto lo que repite la propuesta. Lo que quede sin reconocer es otra cosa. */
export function withoutOffer(said:string,question:string,today=chileToday()){
  const o=offered(question);
  let text=" "+said+" ";
  const drop=(pattern:string)=>{text=text.replace(new RegExp(" "+pattern+"(?= )","g")," ");};
  if(o.hours){
    const at=(h:string,m:string)=>{const n=Number(h),names=n>12?[n,n-12]:[n];
      return "(?:"+names.flatMap(x=>[String(x),String(x).padStart(2,"0")]).map(x=>x+(m==="00"?"(?::00)?":":"+m)).join("|")+")";};
    const from=at(o.hours[1],o.hours[2]),to=at(o.hours[3],o.hours[4]);
    drop(`(?:de|desde) (?:las? )?${from} (?:a|hasta) (?:las? )?${to}`);drop(`(?:el|la|lo) de las? ${from}`);
  }
  if(o.box)drop(`(?:de|del|en|en el) ${literal(o.box)}`);
  if(o.reason)drop(`(?:de|del|por|motivo)(?: el| la| los| las)? ${literal(o.reason)}`);
  if(o.date){
    const [,week,day,month]=o.date,number="0?"+Number(day);
    // La pregunta no lee el año, pero su día de la semana lo delata: el 31 de diciembre de 2026 es jueves y el de 2027, viernes.
    const year=/ (?:de|del) (\d{4}) /.exec(text)?.[1];
    const sameYear=!!year&&weekdays.split("|")[(new Date(Date.UTC(Number(year),months.split("|").indexOf(month),Number(day))).getUTCDay()+6)%7]===week;
    drop(`(?:(?:el|del|de) )?(?:dia )?(?:${week} )?(?:dia )?${number} de ${month}${sameYear?`(?: (?:de|del) ${year})?`:""}`);
    drop(`(?:(?:el|del|de) )?(?:dia )?${week}(?: ${number})?`);drop(`(?:el|del) (?:dia )?${number}`);
    for(const word of ["pasado manana","manana","hoy"]){
      const iso=relativeDay(word,today)?.split("-");
      if(iso&&Number(iso[2])===Number(day)&&months.split("|")[Number(iso[1])-1]===month)drop(`(?:(?:el|la|de) )?${word}`);
    }
  }
  return text.trim();
}
// El motivo no cambia la respuesta («sí, porque no viajo»), salvo que traiga una negativa, una condición u otra orden.
const because=/\b(?:porque|ya que|debido a|es que|que ya no|que no (?=(?:voy|viajo|tengo|salgo|hay)\b))\b/;
const changesReason=/\b(?:quier\w*|pero|mejor|solo|solamente|tambien|otr[ao]s?|espera\w*|cuando|si|bloque\w*|desbloque\w*|dej[ae]\w*|cancel\w*)\b/;

/** «Sí» a la pregunta de desbloqueo, dicho de cualquier forma que no nombre otro día, otra hora, otro bloqueo ni una condición. */
export function confirmsUnlock(text:string,question="",today=chileToday()):boolean {
  if(!/[¿?]/.test(text)&&lateVoiceAffirmation("remove_agenda_block",text))return true;
  if(declinesClinicalWrite(text))return false;
  const said=plain(text),at=said.search(because);
  if(at===0||at>0&&(changesReason.test(said.slice(at).replace(because,""))||unlockVerb.test(said.slice(at))))return false;
  const asks=/[¿?]/.test(text);
  let main=at<0?said:said.slice(0,at).trim();
  if(asks){
    // «¿Me desbloqueas el jueves?» pide lo mismo; «¿sí?» o «¿lo desbloqueo?» no autorizan.
    if(!new RegExp(`\\b(?:(?:me|melo|nos) (?:lo |la )?(?:desbloqueas|liberas|quitas|borras|eliminas|sacas|levantas)|(?:puedes|podrias|podras) ${infinitive}(?:lo|la|me|melo|mela)?)\\b`).test(main))return false;
    main=main.replace(/\b(?:puedes|podrias|podras|nos)\b/g,"").replace(/\b(desbloquea|libera|quita|borra|elimina|saca|levanta)s\b/g,"$1").replace(/\s+/g," ").trim();
  }
  const words=withoutOffer(main,question,today).split(" ").filter(Boolean);
  if(!words.every(word=>around.has(word)||yes.test(word)||orders.test(word)))return false;
  // «Que lo quites» pide; «quites» suelto puede ser el resto de una negativa.
  if(words.some(word=>new RegExp(`^${wish}$`).test(word))&&!/\bque\b/.test(main))return false;
  if(words.some(word=>new RegExp(`^${infinitive}`).test(word))&&!asks&&!/\b(?:quiero|necesito)\b/.test(main))return false;
  return words.some(word=>yes.test(word)||orders.test(word))||/^ya(?: po| pues)?$/.test(main);
}

const names=new RegExp(`\\d|\\b(?:${weekdays}|${months}|hoy|manana|tarde|noche|solo|solamente|serie|todos|tambien|box|otr[ao]s?|dej[ae]\\w*|manten\\w*|bloque\\w*|desbloque\\w*|liber\\w*|quit\\w*|cambi\\w*|cancel\\w*|elimin\\w*|borr\\w*|retir\\w*|levant\\w*|sac(?:a|ar|al[oa])|abr(?:e|ir)|si (?:puedes|se puede)|despues|luego|cuando|antes|primero|(?:mas|todavia|aun) (?:tarde|rato)|otro momento)\\b|^(?:(?:si|ya|bueno|ah|digo|es|era) )*(?:el|la|los|las|ese|esa|lo) (?:de|del|que)\\b`);
/** Otra frase, ya dada la respuesta, que nombra algo que podría cambiarla. Una conversación o un «gracias» no. */
export function reopensUnlock(text:string,question="",today=chileToday()):boolean {
  if(confirmsUnlock(text,question,today))return false;
  const rest=withoutOffer(plain(text),question,today),other=rest.split(" ").filter(word=>word&&!around.has(word)&&!yes.test(word));
  // Una respuesta breve que no es cortesía («vacaciones») puede estar nombrando otro bloqueo: se pregunta.
  return names.test(rest)||!!other.length&&rest.split(" ").length<=3;
}
