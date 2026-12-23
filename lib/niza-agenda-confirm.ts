import { VOICE_CONFIRM_TTL_MS } from "./live-voice-confirm.ts";

type Args = Record<string, unknown>;
const explicitYes = (text:string) => /^(?:si(?: (?:envia|enviala|envialo|mandala|mandalo|hazlo|dale|confirmo))?|confirmo|dale|hazlo|enviala|envialo|mandala|mandalo)(?: por favor)?$/.test(
  text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[.,!¡]+/g," ").replace(/\s+/g," ").trim()
);
function destination(args:Args) {
  const f=args.fields ?? {};
  if (typeof f!=="object" || Array.isArray(f) || Object.keys(f).some(k=>!["recipient","toEmail"].includes(k))) return null;
  const {recipient="",toEmail=""}=f as Args;
  return typeof recipient==="string" && typeof toEmail==="string" ? JSON.stringify([recipient.trim(),toEmail.trim()]) : null;
}

// Conserva la oferta solo en esta sesión. La validación normal consume el identificador una vez.
export class AgendaConfirmation {
  private pending?: {reviewId:string; confirmationId:string; target:string; turn:number; expires:number};
  clear(){this.pending=undefined;}
  offer(args:Args,reviewId:string,confirmationId:string,turn:number){
    const target=destination(args);
    this.pending=target && args.action==="prepare" && args.operation==="digest_send"
      ? {reviewId,confirmationId,target,turn,expires:Date.now()+VOICE_CONFIRM_TTL_MS} : undefined;
  }
  resume(args:Args,turn:number,words:string):Args {
    const p=this.pending;
    this.clear();
    if(!p || p.expires<=Date.now() || turn!==p.turn+1 || !explicitYes(words))return args;
    if(Object.keys(args).some(k=>!["action","operation","reviewId","confirmationId","fields"].includes(k)))return args;
    if(args.reviewId!==undefined && args.reviewId!==p.reviewId || args.confirmationId!==undefined && args.confirmationId!==p.confirmationId)return args;
    const samePrepare=args.action==="prepare" && args.operation==="digest_send";
    const sameApply=args.action==="apply" && args.reviewId===p.reviewId && (args.operation===undefined || args.operation==="digest_send");
    if(!samePrepare && !sameApply)return args;
    const target=destination(args);
    if(target!==p.target && target!==JSON.stringify(["",""]))return args;
    return {action:"apply",reviewId:p.reviewId,confirmationId:p.confirmationId};
  }
}
