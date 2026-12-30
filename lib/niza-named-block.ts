import {fold} from "./niza-agenda-words.ts";

/** «Quita el de año nuevo y deja el de feliz año nuevo» (29-dic-2026, 22:01, chat escrito): el bloqueo se identifica por su
 * motivo entre los que SpeakDent acaba de listar, sin exigir la palabra «bloqueo» ni repetir la fecha.
 * Ante cualquier duda no devuelve nada y sigue la comprobación de siempre. */
type Named={id:number;reason?:unknown};
const removes=/^(?:quit|saqu|sac(?:a|ar|o)|elimin|borr(?:a|e|o|ar)|retir|levant|liber(?:a|e|o|ar)|desbloqu)[a-z]*$/;
const keeps=/^(?:dej|manten|mantien|conserv)[a-z]*$/;
const negated=/^(?:no|nunca|jamas|ni|sin|tampoco)$/;
// Lo que cambia, condiciona o cita la orden, o la reduce a una parte del horario.
const unclear=/\b(?:pero|sino|perdon|mejor|corrijo|corrige|digo|quise decir|en realidad|en vez|si|cuando|como|cual|donde|quien|recuerd\w*|record\w*|pregunt\w*|ejemplo|dijo|dice que|intent\w*|evit\w*|hay que|espera|detente|serie|todos|ambos|los dos|cada|desde|hasta|mitad|a las?|solo de|horas?|tarde|noche|la manana|box|bloquea\w*|agend(?:a|ar|al[ao])|mueve|mover|cambia\w*|cancel\w*|anul\w*)\b/;
const filler=/^(?:el|la|los|las|lo|de|del|ese|esa|este|esta|que|dice|llama|se|llamado|llamada|con|motivo|nombre|bloqueo|dia|niza|por|favor|porfa|gracias|y|solo|solamente|ya|ok|bueno|me|te|quiero|puedes|podrias|quieres|si)$/;

export function namedBlock(text:string,blocks:readonly Named[],answers=false):number|undefined{
  const reasons=new Map<string,number[]>();
  for(const b of blocks){
    const key=typeof b.reason==="string"?fold(b.reason):"";
    // Un motivo que también es una palabra de la orden no sirve de nombre.
    if(key.length<3||key.split(" ").every(word=>filler.test(word)||removes.test(word)||keeps.test(word)))continue;
    reasons.set(key,[...(reasons.get(key)??[]),b.id]);
  }
  let said=" "+fold(text)+" ";
  const marks:number[][]=[];
  // Primero el más largo: «feliz año nuevo» contiene «año nuevo».
  for(const [key,ids] of [...reasons].sort((a,b)=>b[0].length-a[0].length)){
    const at=marks.push(ids)-1;
    said=said.split(" "+key+" ").join(` #${at} `);
  }
  if(/[¿?]/.test(text)&&!/\b(?:puedes|podrias)\b/.test(said))return;
  if(unclear.test(said.replace(/^ si /," ").replace(/#\d+/g," ")))return;
  let mode:"remove"|"keep"|undefined=answers?"remove":undefined,verb=false;
  const removed=new Set<number>(),kept=new Set<number>(),words=said.trim().split(/\s+/);
  for(let i=0;i<words.length;i++){
    const word=words[i];
    if(word[0]==="#"){
      if(!mode)return;
      (mode==="remove"?removed:kept).add(Number(word.slice(1)));
    }else if(negated.test(word)){
      // «No quites el de…» conserva. Un «no» suelto puede ser una corrección: se pregunta.
      const next=words.slice(i+1).findIndex(w=>!/^(?:me|lo|la|quiero|que)$/.test(w));
      if(next<0||!removes.test(words[i+1+next]))return;
      mode="keep";i+=1+next;
    }else if(removes.test(word)){mode="remove";verb=true;}
    else if(keeps.test(word)){
      mode=/^(?:libre|disponible)$/.test(words[i+1]??"")?"remove":"keep";
      if(mode==="remove"){verb=true;i++;}
    }else if(!verb&&answers&&!filler.test(word))return;
  }
  if(!verb&&!answers||removed.size!==1)return;
  const target=[...removed][0];
  if(kept.has(target)||marks[target].length!==1)return;
  return marks[target][0];
}

/** Lo que Niza acaba de proponer por escrito, como orden, cuando el profesional contesta solo «sí». */
export function proposedUnlock(asked:string){
  const question=asked.match(/[^.!?¿\n]*\?\s*$/)?.[0]??"";
  const said=question.replace(/\?\s*$/,"").trim()
    .replace(/^(?:entonces,? )?(?:quieres|deseas|confirmas|te parece) (?:bien )?(?:que )?/i,"")
    .replace(/(?<!\p{L})(quit|retir|elimin|levant|liber|dej)e(?!\p{L})/giu,"$1a").replace(/(?<!\p{L})desbloquee(?!\p{L})/giu,"desbloquea")
    .replace(/(?<!\p{L})saque(?!\p{L})/giu,"saca").replace(/(?<!\p{L})borre(?!\p{L})/giu,"borra");
  return /(?<!\p{L})(?:quit|retir|elimin|levant|liber|desbloque|sac|borr)a[r]?(?!\p{L})/iu.test(said)?said:undefined;
}
