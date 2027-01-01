import {readQuickSave} from "./quick-evolution-proof.ts";

type Note={id:number;patientId?:number;status?:string;title:string;body:string;clinicalDate?:string};
type Input={patientId:number;requestId:string;clinicalDate:string;title:string;body:string;noteOnly?:boolean};

/** La clave queda en la revisión, no en la llamada de voz. Si se perdió la respuesta del
 * servidor, solo se permiten lecturas por esa clave, profesional, ficha y contenido. */
export async function writeReviewNote(input:Input,scope:string,write:(data:Record<string,unknown>)=>Promise<{note?:Note}>,get=fetch){
  if(!/^[a-f0-9]{64}$/.test(scope)||!input.requestId||!Number.isSafeInteger(input.patientId)||input.patientId<=0)
    throw new Error("Vuelve a identificar el espacio y la ficha antes de guardar.");
  if(input.title.trim().length>180||input.body.trim().length>30000)
    throw new Error("El texto supera el límite de la evolución. Revísalo antes de guardar.");
  const matches=(n:Note|undefined)=>!!n&&n.patientId===input.patientId&&n.status!=="anulada"&&Number.isSafeInteger(n.id)&&n.id>0&&n.clinicalDate===input.clinicalDate&&
    n.title===input.title.trim()&&n.body===input.body.trim();
  let failure:unknown;
  try{
    const {noteOnly,...fields}=input;
    const result=await write({...fields,action:"addNote",expectedBudgetScope:scope,...(noteOnly?{chartHandled:true}:{})});
    if(matches(result.note))return result;
  }catch(error){failure=error;}
  const read=await readQuickSave({...input,date:input.clinicalDate,scope,noteId:0,steps:[]},get);
  const note=read?.note;
  if(note&&note.status==="vigente"&&note.requestId===input.requestId&&note.patientId===input.patientId&&matches(note))
    return {note};
  throw failure??new Error("No se verificó la operación. Comprueba la ficha sin repetir el guardado.");
}
