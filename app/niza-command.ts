import {recoverAction,type RecoveryCall} from "../lib/niza-recovery.ts";
import {verifiedWriteNames,verifyWrite} from "../lib/live-write-verify.ts";
import {checkedUnlock,optionalAgendaReason,directDayOrder,ListedDayUnlock,unlockStop} from "../lib/niza-dia-agenda.ts";

// Se ejecuta dentro del mismo contexto autenticado que la ruta de la acción.
// Las consultas de verificación no heredan la autorización de escritura.
export async function runCommand(name:string,args:Record<string,unknown>,run:RecoveryCall,order?:{words:string;today:string}){
  if(order){
    if(name!=="remove_agenda_block"||!directDayOrder(args,order.words,order.today))return {status:409,body:unlockStop("unlock_order")};
    const query={from:args.day,to:args.day};
    const listed=new ListedDayUnlock(),ctx={scope:0,turn:1,words:true};
    const rows=await run("list_agenda_blocks",query);
    if(rows.status!==200)return {status:rows.status,body:unlockStop("unlock_read_failed")};
    listed.listed(query,rows.body,ctx);
    const chosen=listed.take(args,order.words,ctx,order.today);
    if("blocked" in chosen)return {status:200,body:chosen};
    args=chosen.args;
  }
  let dispatched=false;
  const once:RecoveryCall=async(tool,input)=>{
    if(tool===name){
      if(dispatched)throw new Error("No se repite una escritura");
      dispatched=true;
    }
    return run(tool,input);
  };
  const result=await recoverAction(name,args,once,()=>true);
  if(result.status!==200)return result;
  let body=name==="remove_agenda_block"?checkedUnlock(args,result.body):result.body;
  if(verifiedWriteNames.has(name)){
    const output=await verifyWrite(name,args,JSON.stringify(body),async(tool,params)=>{
      const read=await once(tool,params);
      return read.status===200?read.body:null;
    });
    body=JSON.parse(output);
  }
  return {status:result.status,body:optionalAgendaReason(name,body)};
}
