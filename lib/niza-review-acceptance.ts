import {universalConsent} from "./niza-consent.ts";
import {discardReply} from "./live-dialog-state.ts";
import {aboutAction,declinesClinicalWrite,lateVoiceAffirmation} from "./live-voice-confirm.ts";
import {confirmsUnlock,reopensUnlock} from "./niza-unlock-reply.ts";
import {changesOffer,declaresAnswer,refusesOffer} from "./niza-declared-answer.ts";

/** Guardado de evoluciones bloqueado tras un «sí» válido (26-dic-2026, Luis: «tengo este serio problema con las evoluciones»).
 * El recorrido real mostró dos trabas: la voz casi nunca entrega el cierre de la frase, y la orden ya aceptada se anulaba
 * con cualquier ruido mientras se releía la ficha (unos 6 segundos).
 */
const words=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

/** Colas que no cambian nada de un documento o presupuesto ya preparado: a quién pertenece y para qué es.
 * Cualquier otra palabra («al paciente Pedro», «a otro correo») deja de ser una cola. */
const tailPart=/(?:^| )(?:(?:a|al|para|de|del) (?:(?:el|la|mismo|misma) )*paciente|(?:a|por|al|en) (?:(?:el|su|mismo) )*(?:correo|mail|email)(?: electronico)?|para (?:que )?(?:(?:me|se|nos) )?(?:(?:lo|la|los|las) )?(?:pueda )?(?:firme|firmen|firmar(?:l[ao]s?)?|vea|vean|ver(?:l[ao]s?)?|revise|revisen|revisar(?:l[ao]s?)?|tenga|reciba|lea)|para (?:la|su) firma|por favor|porfa|gracias)$/;
const dropTail=(said:string)=>{let text=said;while(tailPart.test(text))text=text.replace(tailPart,"");return text;};
export const neutralTail=(said:string)=>!!said&&!dropTail(said);

const saveDraftReply=/^(?:(?:si|ya|dale|niza|por favor) )*(?:guardalo|guarda (?:el |este )?borrador|guarda el documento)(?: por favor| porfa| gracias)?$/;
/** Lo que se dijo después de aceptar retira o cambia la propuesta. Ruido, «gracias» u otra conversación no lo hacen. */
export function withdrawsReviewSave(heard:string):boolean {
  if(universalConsent(heard)==="deny")return true;
  const text=aboutAction("save_clinical_review",heard);
  const said=words(text);
  if(!said)return false;
  // Solo exceptuar una orden inequívoca. «Otro borrador» sigue retirando la propuesta.
  if(!/[¿?]/.test(text)&&saveDraftReply.test(said))return false;
  // «Guárdala, no»: el «no» final también retira. «Cómo no» acepta.
  return declinesClinicalWrite(text)||/^no\b/.test(said)||/(?<!\bcomo )\bno(?: gracias| por favor)?$/.test(said)||
    /\b(?:pero|espera\w*|corrig\w*|corrij\w*|cambi\w*|agreg\w*|anad\w*|falt\w*|quit\w*|borr\w*|modific\w*|equivo\w*|error|incorrect\w*|descart\w*|cancel\w*|detente|otr[ao] (?:pieza|paciente|ficha))\b/.test(said);
}

/** `withdrawals` cuenta las negativas y correcciones oídas en la sesión, no solo la última frase. */
export type ReviewAnswer={turn:number;text:string;withdrawals:number};

/** La orden se aceptó con estas palabras y en este turno. La anula cualquier negativa o corrección posterior,
 * aunque después se diga otra cosa («no la guardes»… «gracias»). */
export function reviewSaveStands(accepted:ReviewAnswer,now:ReviewAnswer):boolean {
  if(now.turn===accepted.turn&&now.text!==accepted.text&&universalConsent(now.text)==="ambiguous")return false;
  return now.withdrawals===accepted.withdrawals&&
    (now.turn===accepted.turn&&now.text===accepted.text||!withdrawsReviewSave(now.text));
}

function compatiblePartial(partial:string,full:string){
  if(/[¿?]/.test(partial))return false;
  const consent=universalConsent(partial);
  if(consent!=="ambiguous")return consent!=="deny";
  // «Autoriz…» solo se completa si el audio inequívoco contiene ese mismo prefijo literal.
  return universalConsent(full)==="accept"&&full.trim().normalize("NFC").toLowerCase().startsWith(partial.trim().normalize("NFC").toLowerCase());
}

/** El respaldo oyó completa la respuesta a esta pregunta, pero el canal la entregó cortada o con otra terminación
 * («guard» / «guárdala»). Vale solo si el audio completo es un «sí» inequívoco y lo parcial no lo contradice. */
export function sameReviewAnswer(partial:string,full:string,name="save_clinical_review",question=""):boolean {
  if(!compatiblePartial(partial,full)||universalConsent(full)==="ambiguous")return false;
  const a=words(partial),b=words(full);
  // Es el mismo audio, oído completo: vale aunque el parcial empiece distinto, salvo que el parcial negara, preguntara o cambiara algo.
  if(name==="remove_agenda_block")return !!a&&!/[¿?]/.test(partial)&&confirmsUnlock(full,question)&&
    (b.startsWith(a)||!hesitates(partial)&&!reopensUnlock(a.replace(/\b(?:desbloq|liber|quit)\w*/g," "),question));
  return !!a&&lateVoiceAffirmation(name,full)&&!withdrawsReviewSave(partial)&&
    (b.startsWith(a)||lateVoiceAffirmation(name,partial));
}

const hesitates=(text:string)=>declinesClinicalWrite(text)||/\b(?:no|pero|espera\w*|detente|todavia|mejor|equivo\w*|incorrect\w*)\b/.test(words(text));

/** Guardados en la ficha: agregan o corrigen un registro que se relee. Basta cualquier respuesta que no niegue ni corrija.
 * Todo lo demás que pide un «sí» (anular, eliminar, cobrar, firmar, enviar…) exige oír un «sí» claro. */
const recordSaves=new Set(["save_clinical_review","mark_teeth","set_tooth_status","set_tooth_surface","save_periodontal_exam",
  "save_reviewed_evolution","revise_existing_evolution"]);
export const savesToRecord=(name:string)=>recordSaves.has(name);
/** `complete_task` sirve para todo: registrar una prestación termina en «¿La guardo?» y se contesta como cualquier guardado en la
 * ficha (26-dic-2026, 15:17: tres respuestas bloqueadas). Sus demás preguntas («Falta «Eliminar». ¿Lo hago?») siguen exigiendo un «sí». */
const answersAs=(name:string,question:string)=>name==="complete_task"&&/¿la guardo\?\s*$/i.test(question)?"save_reviewed_evolution":name;
/** «Falta «Guardar» en «Nota». ¿Lo hago?»: el botón nombrado se puede repetir como orden («guárdala»). */
const buttonVerb=(question:string)=>/¿lo hago\?\s*$/i.test(question)?/^([a-z]{4,}[aei]r)\b/.exec(words(/«([^»]+)»/.exec(question)?.[1]??""))?.[1]??"":"";
const yesWords=/\b(?:si|dale|ok|okey|okay|confirmo|confirmado|adelante|procede|hazlo|de acuerdo|afirmativo)\b/;
const courtesy=new Set("si dale ok okey okay confirmo confirmado adelante procede hazlo de acuerdo afirmativo niza por favor porfa muchas gracias ya claro correcto exacto perfecto esta bien eso que".split(" "));

/** Envíos por correo: la pregunta ya leyó el destinatario (26-dic-2026, Luis: «Revisa el centro de diagnóstico»; «sí, mándalo»
 * quedaba bloqueado porque la pregunta decía «¿Envío…?»). Basta un «sí» o una orden de envío al comenzar, dicho como sea. */
const sends=new Set(["send_budget_email","send_appointment_email","document_email","digest_send"]);
export const isDelivery=(name:string)=>sends.has(name);
const sendOrder=/^(?:envi|mand|remit|despach)(?:a|e|al[ao]s?|ale|ales|asel[ao]s?|emosl[ao]s?|arl[ao]s?|ar)$/;
// Live puede perder el acento en «sí, mándaselo». La orden de envío debe
// sostenerse sola, sin convertir un «si» condicional en una autorización.
function confirmsSameBudget(said:string,text:string){
  const bare=dropTail(said).replace(/^(?:(?:ya|bueno|niza|gracias) )*si (?:por favor )?/,"");
  if(bare===dropTail(said))return false;
  const [verb,...target]=bare.split(" ");
  if(!/^(?:envia|manda)(?:lo|la|selo|sela)$/.test(verb)&&
     !/\bsi\s*[,!]|\bsi por favor\b/i.test(text))return false;
  return sendOrder.test(verb)&&(!target.length||/^(?:el |este )?presupuesto$/.test(target.join(" ")));
}
const sendYes=/^(?:claro|dale|ok|okey|okay|confirmo|confirmado|adelante|procede|hazlo|correcto|exacto|perfecto|afirmativo|de acuerdo|por supuesto)\b/;
const sendLater=/\b(?:otr[ao]s?|copia|tambien|ademas|despues|luego|manana|cuando|antes|primero|solo|solamente|si no)\b/;
/** Otro canal u otro documento: no es lo que se preguntó. */
const otherSend=/^(?:whats?app|wh?atsap|wasap|guasap|guatsap|wsp|presupuestos?|recetas?|certificados?|boletas?|informes?|radiografias?|consentimientos?|evolucion)$/;
const spokenNumber=/^(?:\d+|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w+|veint\w+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|\w+cientos|quinientos|mil)$/;
const toward=/^(?:a|al|para|de|del|correo|mail|email|direccion|casilla)$/;
const sameTarget=new Set("a al para de del el la su ese este esa esta mismo misma por en paciente correo mail email direccion ella tiene registrado registrada".split(" "));
/** Nombra un destinatario, número o momento que no estaba en la pregunta: ya no es la propuesta que se leyó.
 * Desde que se nombra un destino, todo lo que sigue debe ser parte de la pregunta («al correo de Juan», «al correo personal»). */
function changesSend(said:string,question:string):boolean {
  const known=new Set(question.split(" ")),list=said.split(" ");
  if(sendLater.test(said)||list.some(word=>!known.has(word)&&(word==="arroba"||otherSend.test(word)||spokenNumber.test(word))))return true;
  const from=list.findIndex(word=>toward.test(word));
  return from>=0&&(list[from-1]==="mi"||list.slice(from).some(word=>!known.has(word)&&!sameTarget.has(word)&&!courtesy.has(word)&&!sendOrder.test(word)));
}

const plainSend="(?:re)?(?:envia|manda)(?:l[ao]s?|les?|sel[ao]s?)?";
const askedSend=/^(?:(?:ya|si|niza|por favor|te (?:dije|pedi)|quiero|necesito) )*que (?:(?:me|se|le|l[ao]s?) )*(?:re)?(?:envies|mandes)\b/;
const negatedSend=/\b(?:no|nunca|jamas|ni|sin) (?:(?:quiero|que|vayas|a|hay|debes|puedes|por|favor|me|se|les?|l[ao]s?) )*(?:re)?(?:envies|enviar\w*|mandes|mandar\w*|remitas|notifiques|avises)\b/;
/** 29-dic-2026, recorrido 25c61228: la frase trae una orden de enviar y también un «no» o un «pero» que no la niega
 * («No, envíala», «envíalo, no lo has enviado»). No autoriza el envío ni lo retira: corresponde preguntar. */
export function insistsOnSend(text:string):boolean {
  const said=words(text);
  return (new RegExp("\\b"+plainSend+"\\b").test(said)||askedSend.test(said)||/\bque (?:(?:me|se|le|l[ao]s?) )*(?:re)?(?:envies|mandes)\b/.test(said))&&
    !negatedSend.test(said)&&!/\bno$/.test(said)&&
    !/\b(?:espera\w*|detente|alto|cancel\w*|olvid\w*|todavia|aun no|mejor no|nunca|jamas|despues|luego|cuando|dej[ae]\w*)\b/.test(said);
}

/** «No hay problema» acepta; su «no» no niega nada. */
const noObjection=/(?<!\p{L})no (?:(?:hay|tengo) (?:ning[uú]n )?(?:problemas?|drama|inconveniente)|te preocupes|importa)(?!\p{L})/giu;
const withoutIdiom=(text:string)=>{const rest=text.replace(noObjection," ");return words(rest)?rest:text;};
/** Lo único que puede acompañar a la orden repetida para que un «no» o un «pero» no la retire.
 * Cualquier otra palabra (otra pieza, otra hora, «falta», «mejor») sigue siendo una negativa o una corrección. */
const asides=new Set("no pero ahora ahorita mismo altiro al tiro ya te dije pedi que la lo las los me se le preguntes mas nada".split(" "));
const orderVerbs:[RegExp,string[]][]=[[/^(?:save_|revise_)/,["guar","regi"]],[/^(?:mark_teeth|set_tooth_)/,["marc","apli","regi"]],
  [/^create_appointment$/,["agen","rese"]],[/^remove_agenda_block$/,["desb","libe"]],[/^create_agenda_block$/,["bloq"]],
  [/^discard_/,["desc"]],[/^remove_existing_evolution$/,["anul","elim"]],[/^cancel_/,["anul"]],[/^register_/,["regi"]]];

/** Guardar una evolución como un presupuesto (26-dic-2026, Luis: «dale los dos cambios»).
 *
 * Tras «¿la guardo?», la llamada de Niza basta: no se exige el cierre de la frase ni una fórmula exacta. SpeakDent solo comprueba
 * que alguien contestó después de la pregunta y que no fue un «no», una corrección ni otra pregunta. La propuesta, la ficha y la
 * revisión exactas las sigue comprobando VoiceConfirmationTurns.
 *
 * El odontograma quedó trabado igual ese mismo día: la regla vale para toda pregunta que espera un «sí» por voz.
 */
export class ReviewReply {
  private id="";
  private name="save_clinical_review";
  private affirmed=false;
  /** La pregunta tal como se debe leer. */
  asks="";
  private turn=0;
  private yesTurn=0;
  private question="";
  private button="";
  private spoke=false;
  private heardWords=false;
  private withdrawn=false;
  // Trajo un «no» y también la orden preguntada: ni autoriza ni retira. Hay que volver a preguntar.
  private unclear=false;
  private last="";
  // Envío que ya pasó sus controles: el ruido o una conversación no lo cortan; una negativa u otro destinatario, sí.
  private granted=false;
  private lateText="";
  // Niza informó que la respuesta acepta esta pregunta: se comprueba lo oído, no la forma de decir «sí».
  private trusted=false;
  private heard=new Map<number,string>();
  private setQuestion(name:string,question:string){
    this.name=answersAs(name,question);this.button=buttonVerb(question);this.asks=question;this.question=words(question);
  }
  /** La misma frase completa en chat y en el respaldo de audio. Se juzga solo
   * esa frase, sin heredar parciales, turnos ni la interpretación del modelo. */
  static confirmsProposal(name:string,text:string,question:string){
    if(!text.trim()||text.length>=600||/[¿?]/.test(text)||declinesClinicalWrite(text))return false;
    const consent=universalConsent(text);
    if(consent)return consent==="accept";
    if(name==="remove_agenda_block")return confirmsUnlock(text,question);
    if(lateVoiceAffirmation(name,text))return true;
    // No separar una orden compuesta ("sí, pero no envíes") ni interpretar
    // un importe o un destino dictado de nuevo como una ratificación.
    const said=words(text);
    if(!question||savesToRecord(name)||/\b(?:no|ni|nunca|jamas|pero|sin|despues|luego|mejor|todavia)\b|\d/.test(said))return false;
    const reply=new ReviewReply();
    reply.setQuestion(name,question);
    return !reply.echo(said)&&reply.onlyAsked(said)&&reply.replaced(text);
  }
  /** Una pregunta nueva empieza de cero; releer la misma no borra lo ya contestado. */
  offered(id:string,turn:number,question:string,name="save_clinical_review"){
    if(this.id===id)return;
    this.yesTurn=0;this.id=id;this.setQuestion(name,question);this.turn=turn;
    this.affirmed=this.spoke=this.heardWords=this.withdrawn=this.unclear=this.granted=this.trusted=false;this.last=this.lateText="";this.heard.clear();
  }
  /** El parlante puede devolver la propia pregunta de Niza: no es una respuesta. */
  private echo(said:string){
    return said===this.question.split(" ")[0]||said.includes(" ")&&(" "+this.question+" ").includes(" "+said+" ");
  }
  private withdraws(text:string){
    return savesToRecord(this.name)?withdrawsReviewSave(text):
      // «Sí, porque no viajo»: ese «no» es del motivo.
      !(this.name==="remove_agenda_block"&&this.affirms(text))&&hesitates(text);
  }
  private orders(word:string,subjunctive=false){
    const shape=subjunctive?/^[a-z]{3,}[ae]s$/:/^[a-z]{3,}[ae](?:l[ao]s?)?$/;
    return shape.test(word)&&(this.asked(word)||orderVerbs.some(([tool,verbs])=>tool.test(this.name)&&verbs.includes(word.slice(0,4)))||
      subjunctive&&this.asked(word.replace(/[ae]s$/,"a")));
  }
  /** 29-dic-2026: la misma regla para toda pregunta («No, agéndala», «sí, pero guárdala ahora»), no solo para los correos.
   * El resultado es siempre volver a preguntar, nunca ejecutar. */
  private insists(text:string){
    if(sends.has(this.name))return insistsOnSend(text);
    const known=new Set(this.question.split(" ")),list=words(text).split(" ");
    if(!words(text.replace(noObjection," ")))return true;
    if(/\bno(?: gracias| por favor)?$/.test(list.join(" "))||/[¿?]/.test(text))return false;
    const asksThat=(word:string,i:number)=>this.orders(word,true)&&/\bque(?: (?:la|lo|las|los|me|se|le))*$/.test(list.slice(0,i).join(" "));
    for(let i=0;i<list.length;i++){
      if(!["no","ni","nunca"].includes(list[i]))continue;
      let next=i+1;while(/^(?:la|lo|las|los|me|se|le|que)$/.test(list[next]??""))next++;
      if(this.orders(list[next]??"",true)||next>i+1&&this.orders(list[next]??""))return false;
    }
    return list.every((word,i)=>asides.has(word)||courtesy.has(word)||known.has(word)||this.orders(word)||asksThat(word,i))&&
      list.some((word,i)=>this.orders(word)||asksThat(word,i));
  }
  /** «Anúlala» contesta «¿Confirmas anular…?», y «envía», «¿Envío…?»: repite el verbo de la pregunta. */
  private asked(word:string){
    // «¿Creo ...?» → «créala». En un verbo corto comparar la raíz completa
    // y su terminación, sin aceptar otras palabras que empiecen igual.
    const short=/^(?:confirmas )?([a-z]{3})(?:o|ar)\b/.exec(this.question);
    if(short&&/al[ao]s?$/.test(word)&&word.replace(/l[ao]s?$/,"")===short[1]+"a")return true;
    const verbs=[/^(?:confirmas )?([a-z]{4,}[or])\b/.exec(this.question)?.[1],this.button];
    return verbs.some(verb=>!!verb&&/^[a-z]{4,}[ae](?:l[ao]s?)?$|^[a-z]{4,}l[ao]s?$/.test(word)&&word.slice(0,4)===verb.slice(0,4))||
      this.name.startsWith("save_")&&/^(?:guard|registr)[a-z]*$/.test(word);
  }
  /** Fuera de la ficha, un «sí» que trae algo que no estaba en la pregunta («sí, cambia el importe a 20000») no confirma nada. */
  private onlyAsked(said:string){
    const known=new Set(this.question.split(" "));
    return said.split(" ").every(word=>courtesy.has(word)||known.has(word)||this.asked(word));
  }
  private priceOnly(){
    return (this.name==="make_budget"||this.name==="edit_budget_draft")&&this.question==="aplico el valor que interprete al borrador";
  }
  scopedAgreement(id:string|undefined){
    return (this.name==="close_window"||this.priceOnly())&&this.agreed(id);
  }
  private affirms(text:string){
    const consent=universalConsent(text);
    if(consent)return consent==="accept";
    if(this.priceOnly()&&!/[¿?]/.test(text)&&lateVoiceAffirmation(this.name,text))return true;
    if(this.priceOnly())return !/[¿?]/.test(text)&&/^(?:(?:si|dale|ya|correcto|confirmo)(?: |$))?(?:(?:aplica|asigna|pon|deja)(?:lo| (?:ese|el) (?:valor|precio|monto))(?: al borrador)?)?(?: por favor)?$/.test(words(text))&&!!words(text);
    const said=words(text);
    if(this.name==="close_window")return discardReply(text)||(!/[¿?]/.test(text)&&lateVoiceAffirmation(this.name,text));
    if(this.name==="remove_agenda_block")return confirmsUnlock(text,this.asks);
    if(savesToRecord(this.name))return lateVoiceAffirmation(this.name,text);
    // Una instrucción de guardado solo contesta al control de borrador que acaba de nombrarse.
    if((this.name==="click"||this.name==="press_button")&&/^voy a pulsar guardar (?:cambios del )?borrador lo hago$/.test(this.question)){
      if(/[¿?]/.test(text)||withdrawsReviewSave(text))return false;
      return lateVoiceAffirmation(this.name,text)||
        saveDraftReply.test(said);
    }
    if(sends.has(this.name)){
      // «Sí» con tilde: «si mañana viene…» no es una respuesta.
      const first=said.replace(/^(?:(?:ya|po|bueno|niza|gracias) )+/,"");
      const yes=/^(?:(?:ya|bueno|niza|gracias)[\s,.]+)*[¡!]*sí(?![\p{L}\p{N}])/iu.test(text.trim().normalize("NFC"))||
        said==="ya"||said==="si"||sendYes.test(first)||sendOrder.test(first.split(" ")[0])||askedSend.test(said)||
        this.name==="send_budget_email"&&confirmsSameBudget(said,text);
      if(yes)return !withdrawsReviewSave(text)&&!changesSend(dropTail(said),this.question);
    }
    return lateVoiceAffirmation(this.name,text)&&!withdrawsReviewSave(text)||
      this.onlyAsked(said)&&(yesWords.test(said)||said.split(" ").some(word=>this.asked(word)));
  }
  // No aceptar un "sí" parcial cuando el audio completo lo rectifica.
  // Esta comparación permite completar una palabra truncada, nunca inventarla.
  completesDelivery(id:string,partial:string,full:string){
    const prefix=words(partial);
    return this.awaits(id)&&sends.has(this.name)&&!!prefix&&words(full).startsWith(prefix)&&
      compatiblePartial(partial,full)&&!this.withdraws(partial)&&!this.withdraws(full)&&!/[¿?]/.test(full)&&this.affirms(full);
  }
  private scopedText(heard:string){
    return universalConsent(heard)?heard:withoutIdiom(this.name==="remove_agenda_block"?heard:aboutAction(this.name,heard));
  }
  hear(turn:number,heard:string){
    const text=this.scopedText(heard);
    const said=words(text);
    if(!this.id||turn<=this.turn||!said||this.echo(said))return;
    if(declaresAnswer(this.name)){this.heard.set(turn,text);if(this.granted)return;}
    // El final del mismo turno puede cambiar el sentido del parcial.
    if(turn===this.yesTurn&&this.affirmed&&(!this.granted||this.name==="send_budget_email")&&
       (!this.affirms(text)||this.name==="send_budget_email"&&/[¿?]/.test(text))){
      this.affirmed=false;
      if(this.granted){this.withdrawn=true;return;}
    }
    if(this.granted){
      if(this.withdraws(text)||universalConsent(text)==="ambiguous"||this.redirects(said)||this.reschedules(said)){this.withdrawn=true;this.affirmed=false;}
      else if(this.withdrawn&&this.affirms(text)){this.withdrawn=this.granted=false;this.affirmed=true;}
      return;
    }
    this.spoke=this.heardWords=true;this.last=text;
    if(this.withdraws(text)){this.unclear=this.insists(text);this.withdrawn||=!this.unclear;this.affirmed=false;}
    else if(universalConsent(text)==="ambiguous"){this.affirmed=false;this.unclear=true;}
    else if(this.name==="remove_agenda_block"){
      // Ya contestó que sí: otra frase en otro turno solo lo anula si nombra algo que cambie la propuesta.
      if(this.affirmed&&turn>this.yesTurn&&!reopensUnlock(text,this.asks))return;
      this.affirmed=!this.withdrawn&&this.affirms(text);
      if(this.affirmed){this.unclear=false;this.yesTurn=turn;}
    }
    else if(this.name==="close_window"||this.priceOnly()){this.affirmed=!this.withdrawn&&this.affirms(text);if(this.affirmed){this.unclear=false;this.yesTurn=turn;}}
    else if(sends.has(this.name)&&/[¿?]/.test(text))this.affirmed=false;
    else if(this.affirms(text)){this.withdrawn=this.unclear=false;this.affirmed=true;this.yesTurn=turn;}
    else if(sends.has(this.name)?withdrawsReviewSave(text)||changesSend(dropTail(said),this.question):!savesToRecord(this.name)&&!this.onlyAsked(said))this.affirmed=false;
  }
  private redirects(said:string){
    return /\barroba\b|\b(?:otr[ao]|nuev[ao]) (?:correo|mail|email|direccion|casilla|destinatario|persona|paciente)\b|\b(?:correo|mail|email|direccion|casilla) (?:de|del|personal)\b/.test(said)||
      /^(?:a|al|para)(?! ver\b) \w/.test(said)&&!neutralTail(said)&&changesSend(said,this.question);
  }
  /** Ya aceptado, otra orden de enviar con otro momento, canal, documento o destino reemplaza a la primera.
   * Una conversación que solo menciona «mañana» no. */
  private reschedules(said:string){
    return /\b(?:re)?(?:envi|mand|remit)\w*\b/.test(said)&&changesSend(dropTail(said),this.question)||
      /^(?:(?:pero|por|via|mejor) )*(?:whats?app|wh?atsap|wasap|guasap|guatsap|wsp)$/.test(said)||
      /^(?:manana|despues|luego|mas tarde|mas rato|otro dia)$/.test(dropTail(said));
  }
  /** El envío pasó sus controles con esta respuesta. */
  grant(id:string){if(this.awaits(id)&&(sends.has(this.name)||this.trusted)&&!this.problem(id))this.granted=true;}
  /** La interpretación de Niza vale para esta pregunta y solo en esta llamada. */
  trust(id:unknown,accepts:boolean){if(this.awaits(id))this.trusted=accepts&&declaresAnswer(this.name);}
  stands(id:string|undefined){return this.trusted?!!id&&this.granted&&!this.problem(id):!!id&&this.awaits(id)&&this.granted&&!this.withdrawn;}
  /** Trozos que contradicen la frase recuperada y que el canal descarta: se juntan para no perder un «no». */
  late(text:string,final=false):boolean {
    if(!this.granted||declaresAnswer(this.name))return false;
    // El final trae la frase completa: reemplaza los trozos. Una mayúscula pegada a otra palabra empieza otra frase.
    this.lateText=final?text:(this.lateText+(/\p{Ll}$/u.test(this.lateText)&&/^\p{Lu}/u.test(text)?" ":"")+text).slice(-600);
    this.hear(this.turn+1,this.lateText);
    return !this.withdrawn;
  }
  /** Alguien contestó después de la pregunta; si autoriza o no lo decide `problem`. */
  answered(id:string){return this.awaits(id)&&this.spoke;}
  /** Se oyó una voz después de la pregunta, aunque el canal todavía no entregue palabras. */
  voice(){if(this.id)this.spoke=true;}
  /** Lo que oyó el respaldo de audio. Sin palabras del canal, solo un «sí» claro cuenta como respuesta. */
  recovered(heard:string){
    const text=this.scopedText(heard);
    if(declaresAnswer(this.name)&&words(text))this.heard.set(-1,text);
    if(this.withdraws(text)){this.unclear=this.insists(text);this.withdrawn||=!this.unclear;this.affirmed=false;return;}
    if(universalConsent(text)==="ambiguous"){this.affirmed=false;this.unclear=true;if(this.granted)this.withdrawn=true;return;}
    const yes=this.affirms(text);
    if(!savesToRecord(this.name)&&!yes)this.affirmed=false;
    if(!this.heardWords&&!yes)this.spoke=false;
  }
  /** Una frase posterior que sí autoriza la misma pregunta. */
  replaced(later:string){return !!words(later)&&!this.withdraws(later)&&this.affirms(later);}
  /** Contestó, pero todavía no hay palabras que revisar. */
  get wordless(){return this.spoke&&!this.heardWords;}
  /** Ya hay una respuesta con palabras que permite guardar esta propuesta. */
  accepted(id:string){return this.heardWords&&!this.problem(id);}
  /** Se oyó un «sí» claro a esta pregunta, con palabras y después de hacerla. */
  agreed(id:string|undefined){return this.heardWords&&this.affirmed&&!this.problem(id);}
  /** Una cortesía en un turno válido no rescata un asentimiento anterior a la pregunta. */
  budgetMailAt(id:string,turn:number){
    return this.name==="send_budget_email"&&this.yesTurn===turn&&this.agreed(id);
  }
  /** Contestó con palabras una pregunta que pide un texto, sin negarse. */
  dictated(id:string){return this.awaits(id)&&this.heardWords&&!declinesClinicalWrite(this.last);}
  /** La pregunta vigente guarda en la ficha: basta una respuesta que no niegue ni corrija. */
  savesRecord(id:unknown){return this.awaits(id)&&savesToRecord(this.name);}
  awaits(id:unknown){return !!this.id&&id===this.id;}
  problem(id:string|undefined):"review_reply_not_affirmative"|"review_order_binding"|"review_turn_same"|"review_declined"|"review_reply_question"|undefined {
    if(!id||id!==this.id)return "review_order_binding";
    if(this.trusted){
      const said=[...this.heard.values()];
      if(!said.length)return "review_turn_same";
      if(said.some(text=>refusesOffer(this.name,text)))return "review_declined";
      return said.some(text=>changesOffer(text,this.asks))?"review_reply_not_affirmative":undefined;
    }
    if(this.withdrawn)return "review_declined";
    if(!this.spoke)return "review_turn_same";
    if(/[¿?]/.test(this.last)&&universalConsent(this.last)==="ambiguous")return "review_reply_question";
    if(/[¿?]/.test(this.last)&&!(this.name==="remove_agenda_block"&&this.affirmed)&&!/\b(?:si|guard\w*|registr\w*)\b/.test(words(this.last)))return "review_reply_question";
    if(this.unclear||!savesToRecord(this.name)&&!this.affirmed)return "review_reply_not_affirmative";
  }
}

