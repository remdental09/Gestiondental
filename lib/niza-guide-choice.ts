import type {Guide} from "./niza-demonstration.ts";

type Verb="enable"|"disable"|"remove";
type Reply={kind:"choose"|"confirm";number:number};
export type GuideOrder=Verb|"list"|"cancelGuide"|Reply;
export type PendingGuide={revision:string;until:number;op:Verb;confirm?:string};
type Decision={message:string;pending?:PendingGuide;change?:{op:Verb;id:string}};
const ordinals=["","primera","segunda","tercera","cuarta","quinta","sexta","septima","octava","novena","decima"];
const numbers=["","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce","trece","catorce","quince","dieciseis","diecisiete","dieciocho","diecinueve","veinte"];

// Estas respuestas siempre nombran una guía. Un "sí", una cifra dictada o un
// número de pieza nunca se interpretan como la elección de una enseñanza.
export function guideOrder(exact:string):GuideOrder|undefined{
 if(/^(?:desactivar|desactiva) (?:la )?guia(?: de demostracion)?$/.test(exact))return "disable";
 if(/^(?:reactivar|reactiva) (?:la )?guia(?: de demostracion)?$/.test(exact))return "enable";
 if(/^(?:eliminar|elimina) (?:la )?guia(?: de demostracion)?$/.test(exact))return "remove";
 if(/^(?:muestrame|lista|ver) (?:mis|las) guias(?: de demostracion)?$/.test(exact))return "list";
 if(exact==="cancela el cambio de guia")return "cancelGuide";
 const m=/^(confirmo eliminar )?(?:la )?(?:guia (?:numero )?([a-z]+|[1-9]\d{0,4})|([a-z]+) guia)$/.exec(exact);
 if(!m)return;
 const number=m[3]?ordinals.indexOf(m[3]):m[2]==="una"?1:/^\d+$/.test(m[2])?Number(m[2]):numbers.indexOf(m[2]);
 if(number>0)return {kind:m[1]?"confirm":"choose",number};
}

export function chooseGuide(order:GuideOrder,guides:Guide[],revision:string,previous?:PendingGuide,now=Date.now()):Decision{
 if(order==="cancelGuide")return {message:"Cambio de guía cancelado."};
 const labels=guides.map((g,i)=>{
  const s=g.steps[0];
  return (i+1)+". "+s.from+" → "+s.control+" · "+g.steps.length+" pasos · "+(g.enabled?"activa":"desactivada");
 });
 if(order==="list")return {message:labels.join("\n")||"No hay guías guardadas."};
 const verbs={enable:"reactivar",disable:"desactivar",remove:"eliminar"};
 const eligible=(g:Guide,op:Verb)=>op==="remove"||g.enabled===(op==="disable");
 function pick(op:Verb,index:number):Decision{
  const selected=guides[index];
  if(op==="remove")return {
   message:labels[index]+"\nPara borrar esta guía de tu cuenta di o escribe «Confirmo eliminar la guía "+(index+1)+"». También puedes decir «Cancela el cambio de guía».",
   pending:{op,revision,until:now+60000,confirm:selected.id}
  };
  return {message:"",change:{op,id:selected.id}};
 }
 if(typeof order==="string"){
  const options=guides.map((g,i)=>eligible(g,order)?i:-1).filter(i=>i!==-1);
  if(!options.length)return {message:"No hay guías para "+verbs[order]+"."};
  if(options.length===1)return pick(order,options[0]);
  return {message:"¿Qué guía quieres "+verbs[order]+"? Di o escribe «La guía» y su número.\n"+options.map(i=>labels[i]).join("\n"),
   pending:{op:order,revision,until:now+60000}};
 }
 if(!previous||previous.until<now||previous.revision!==revision)
  return {message:"Solicita de nuevo el cambio para revisar las guías vigentes."};
 const index=order.number-1,guide=guides[index];
 if(!guide||!eligible(guide,previous.op))return {message:"Elige uno de los números de guía indicados.",pending:previous};
 if(order.kind==="confirm"){
  if(previous.op==="remove"&&previous.confirm===guide.id)return {message:"",change:{op:"remove",id:guide.id}};
  return {message:"No coincide con la guía pendiente. No se eliminó ninguna guía."};
 }
 return pick(previous.op,index);
}
