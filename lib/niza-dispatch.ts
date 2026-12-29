import {accountRead,coordinationScope} from "./niza-coordination.ts";
import {executionPolicy,checkReceipt} from "./niza-execution.ts";
import {independentCatalog} from "./niza-background.ts";

type Args=Record<string,unknown>;
export function decodeOrder(raw?:string):Args|undefined {
  try {
    const value=JSON.parse(raw||"{}");
    if(value && typeof value==="object" && !Array.isArray(value))return value;
  } catch { /* El ejecutor informa la entrada inválida. */ }
}

// La decisión al encolar nunca concede permisos. Una redirección o una acción
// compuesta debe evaluarse con sus argumentos definitivos antes de ejecutar.
export function dispatchPlan(name:string,input:Args|undefined){
  const args=input??{};
  const policy=executionPolicy(name,args);
  const explicitPatient=typeof args.patientId==="number"&&Number.isSafeInteger(args.patientId)&&args.patientId>0?args.patientId:undefined;
  const scope=coordinationScope({name,args,explicitPatient,finalOrder:false});
  const read=!!input&&policy.kind==="read";
  const detached=read&&(accountRead(name,args)||scope==="identified-read"||independentCatalog(name));
  // Un estado de presupuesto puede convertirse en guardado al cerrar la frase.
  const convertible=name==="get_budget_operation_status"||name==="list_patient_budgets"||name==="fill_clinical_document";
  const queueRead=read&&!convertible;
  const resumeNeedsOrder=!input||convertible||policy.kind==="draft"||policy.kind==="effect";
  return {policy,resumeNeedsOrder,explicitPatient,detached,queueRead,requiresRecords:!detached&&name!=="stop_ui_actions"&&name!=="select_engine",
    awaitBackup:!!input&&(policy.kind==="effect"||policy.kind==="draft"||policy.kind==="navigation"||typeof args.identityRut==="string"),
    restoreOrder:!!input&&(policy.kind==="effect"||policy.kind==="draft")&&args.confirmationId===undefined};
}

// El registro de duplicados y la respuesta al modelo reciben el mismo comprobante.
export function closeDispatch(output:string,expected:unknown,reservation?:{finish:(result:string)=>void}){
  const checked=checkReceipt(output,expected);
  reservation?.finish(checked);
  return checked;
}

// Una señal por sesión. La voz puede asentarse por silencio sin emitir otro evento.
// Solo en ese caso hace falta volver a comprobar la condición periódicamente.
export class DispatchSignal {
  private listeners=new Set<()=>void>();
  notify(){ for(const wake of [...this.listeners])wake(); }
  wait(whilePending:()=>boolean,limitMs:number,clockDependent=true):Promise<void>{
    const until=performance.now()+limitMs;
    return new Promise((resolve,reject)=>{
      let timer:ReturnType<typeof setTimeout>|undefined;
      const wake=()=>{
        clearTimeout(timer);
        const left=until-performance.now();
        try{
          if(left>0&&whilePending()){
            timer=setTimeout(wake,clockDependent?Math.min(left,50):left);
            return;
          }
        }catch(e){ reject(e); }
        this.listeners.delete(wake);
        resolve();
      };
      this.listeners.add(wake);
      wake();
    });
  }
}
