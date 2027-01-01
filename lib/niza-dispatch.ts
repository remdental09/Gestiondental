import {operationProof} from "./niza-action-proof.ts";
import {persistent} from "./niza-verification.ts";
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

// El catálogo actual ofrece una sola entrada. Una llamada de una sesión
// anterior converge ANTES de clasificar, autorizar, deduplicar y diagnosticar.
// Ni una confirmación antigua ni un texto parcial se vuelven permiso de guardar.
export function routeEvolutionCall<T extends {name:string;arguments?:string}>(item:T):T {
  if(item.name!=="append_clinical_evolution")return item;
  const input=decodeOrder(item.arguments);
  const args:Args={};
  if(input){
    for(const key of ["patientId","fullName","identityRut","identityBirthDate","clinicalDate","clinicalTime","lastVisit","evolutionId"]){
      if(Object.hasOwn(input,key))args[key]=input[key];
    }
    const text=input.transcript??input.body;
    if(typeof text==="string"&&(input.body===undefined||input.body===text))args.transcript=text;
  }
  return {...item,name:"structure_clinical_evolution",arguments:JSON.stringify(args)};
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

// El catálogo admite un ID opcional incluso al consultar. En chat el modelo puede
// copiar uno de otra orden. Descartarlo antes de interpretar el turno, nunca usarlo
// como permiso. Una vista que realmente espera respuesta conserva su cotejo.
export function chatOrder(name:string,args:Args,hasQuestion:boolean):Args{
  if(hasQuestion||args.confirmationId===undefined||args.answer!==undefined)return args;
  const {kind}=executionPolicy(name,args);
  if(kind!=="read"&&kind!=="navigation")return args;
  const clean={...args};
  delete clean.confirmationId;
  return clean;
}

// El registro de duplicados y la respuesta al modelo reciben el mismo comprobante.
export function closeDispatch(output:string,expected:unknown,reservation?:{finish:(result:string)=>void},order?:{name:string;args:Args}){
  const scoped=checkReceipt(output,expected);
  const policy=order&&executionPolicy(order.name,order.args);
  const checked=order&&policy&&policy.kind!=="read"&&policy.kind!=="observation"
    ?operationProof(order.name,order.args,scoped,policy.kind==="effect"&&persistent.has(policy.tool)):scoped;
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
