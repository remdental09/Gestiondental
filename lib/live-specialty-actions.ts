import { specialtyDraft, cadcamDraft, productDraft } from "./live-specialty-write.ts";
import { normalizeEndo } from "./endodontics.ts";
import { normalizeOrtho } from "./orthodontics.ts";
import { CADCAM_KINDS, type CadcamKind } from "./cadcam.ts";
import { normalizePaymentProviderUrl, paymentProviderLabel, type PaymentProvider } from "./payment-link.ts";
import { buildPaymentInstallments, PAYMENT_SCHEDULE_FREQUENCIES, type PaymentScheduleFrequency } from "./payment-schedule.ts";
import { parseDetails, santiagoToday } from "./biomedical-products.ts";

type Data=Record<string,unknown>;
type Requester=typeof fetch;
type Review={patientId:number;name:string;request:Data;before:unknown;payload:Data;summary:string;lines:string[];expires:number;uncertain?:boolean};
const obj=(v:unknown):Data=>v&&typeof v==="object"&&!Array.isArray(v)?v as Data:{};
const rows=(v:unknown):Data[]=>Array.isArray(v)?v.map(obj):[];
const str=(v:unknown)=>typeof v==="string"?v.trim():"";
const id=(v:unknown)=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):0;
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function fail(message:string):never {throw new Error(message)}
/** El mismo motivo dicho con otra puntuación, tildes o mayúsculas no es otra anulación. */
const sameWords=(a:unknown,b:unknown)=>{const words=(v:unknown)=>str(v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();return words(a)===words(b)};
const linesOf=(v:Data)=>Object.entries(v).map(([key,value])=>key+": "+(typeof value==="string"?value:JSON.stringify(value))).slice(0,16);
async function request(fetcher:Requester,path:string,method="GET",body?:unknown):Promise<Data>{
  const response=await fetcher(path,{method,credentials:"same-origin",cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
  const result=obj(await response.json().catch(()=>null));
  if(!response.ok)fail(str(result.error)||"SpeakDent no pudo completar la operación.");
  return result;
}
export const specialtyManageTool={
  type:"function" as const,name:"manage_specialty_record",strict:false,
  description:"Consulta o prepara cambios de endodoncia, ortodoncia, CAD/CAM y productos biomédicos de la ficha abierta. Primero list para identificar IDs. prepare guarda con la orden lo que agrega o corrige; eliminar, finalizar o reabrir devuelve reviewId: usa apply con él y haz su única pregunta. No inventes datos. Endodoncia permite create, update, add_session, add_control, update_session, delete_session, update_control, delete_control y delete. Para sesiones o controles de endodoncia indica recordId del caso y childId del registro. Ortodoncia update_plan, update_diagnosis, add_control, update_control, delete_control, create_template, update_template, delete_template, finish, reopen. CAD/CAM update, delete, create_link o create_folder (name, kind, url de carpeta para enlace). Productos create, update o delete. Los archivos 3D y fotos deben adjuntarse en la interfaz.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","action","specialty"],properties:{
    patientId:{type:"integer",minimum:1},action:{type:"string",enum:["list","prepare","apply"]},
    specialty:{type:"string",enum:["endodoncia","ortodoncia","cadcam","productos"]},
    operation:{type:"string",enum:["create","update","add_session","add_control","update_plan","update_diagnosis","update_control","delete_control","update_session","delete_session","create_template","update_template","delete_template","finish","reopen","delete","create_link","create_folder"]},
    recordId:{type:"string",description:"ID exacto del caso, control, archivo o producto obtenido en list."},
    childId:{type:"string",description:"ID exacto de sesión o control dentro del caso."},
    tooth:{type:"string",description:"Pieza literal, sin convertir; un número suelto sigue la nomenclatura configurada."},numbering:{type:"string",enum:["chile","fdi"]},
    changes:{type:"object",additionalProperties:true,description:"Solo campos dictados. Endo caso: type, openedOn, complaint, pain, tests, pulpal, periapical, difficulty, diagnosisNotes, canals, obturation, rx, nextControlDate, closedReason. Sesión: date, steps, irrigants, medication, temporary, notes. Control: date, pai, symptoms, outcome, notes. Ortodoncia plan: startDate, estimatedMonths, plannedControls, xrayType, appliances, otherAppliance, cementationUpper, cementationLower, nextControlDate, objective. Diagnóstico por clave facial, oclusal, dentoalveolar, articulador, periodontal, atm, viaAerea, cefalometrico, claseEsqueletica con value y notes. Control: date, upperArch, lowerArch, aligner, elastics, hygiene, notes. CAD/CAM: name, arch, source, job, software, teeth, status, takenOn, note. Producto: category, brand, reference, lot, serial, expiry, manufacturer, tooth, note, placedOn y demás datos de etiqueta. Para tooth indica numbering=fdi si es FDI explícito, por defecto se interpreta como Chile. Para crear producto se puede indicar imageId de una foto de etiqueta ya cargada."},
    reviewId:{type:"string"}
  }}
};
export const financeManageTool={
  type:"function" as const,name:"manage_patient_finance",strict:false,
  description:"Consulta pagos y cuotas, corrige un pago con motivo, planifica cuotas o guarda/comparte un enlace personal de cobro. Usa list para identificar folios y pagos. prepare solo muestra revisión, apply requiere confirmación del profesional. Para anular un registro usa void_payment con paymentId exacto y motivo. No devuelve dinero. Tras prepare llama apply con reviewId para pedir una sola confirmación. Nunca registra un cobro como recibido por enviar un enlace.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","action"],properties:{
    patientId:{type:"integer",minimum:1},action:{type:"string",enum:["list","prepare","apply"]},
    operation:{type:"string",enum:["edit_payment","void_payment","plan_installments","save_link","send_link"]},
    paymentId:{type:"integer",minimum:1},budgetId:{type:"integer",minimum:1},reason:{type:"string"},
    changes:{type:"object",additionalProperties:true,description:"Pago amount, method, paidOn, concept y allocations [{index,amount}] si cambia monto asignado. Cuotas installmentCount, frequency weekly/biweekly/monthly, firstDueOn. Enlace provider mercadopago/transbank, paymentUrl para guardar, amount opcional para enviar."},
    reviewId:{type:"string"},offset:{type:"integer",minimum:0}
  }}
};

export class NizaSpecialtyActions {
  private review:Review|null=null;
  private busy=false;
  private preparing=false;
  private uncertain=new Set<string>();
  private fetcher:Requester;
  private newId:()=>string;
  constructor(fetcher:Requester=fetch,newId:()=>string=()=>crypto.randomUUID()){this.fetcher=fetcher;this.newId=newId;}
  async run(name:string,args:Data,current:()=>boolean,approved=false):Promise<Data>{
    const patientId=id(args.patientId);
    if(!patientId||!current())return {error:"Abre y verifica la ficha exacta."};
    if(this.busy||this.preparing)return {error:"Hay una operación en curso."};
    const get=(p:string)=>request(this.fetcher,p);
    const read=async()=>{
      if(name==="manage_patient_finance"){
        const result=await get("/api/niza/payment-adjustments?patientId="+patientId);
        const selected=obj(result.patient).id;
        if(selected!==undefined&&selected!==patientId||result.patientId!==undefined&&result.patientId!==patientId)
          fail("La respuesta financiera no corresponde a la ficha solicitada.");
        return result;
      }
      const area=str(args.specialty);
      const paths:Record<string,string>={endodoncia:"endodontics",ortodoncia:"orthodontics",cadcam:"cadcam",productos:"productos"};
      if(!paths[area])fail("Especialidad inválida.");
      const result=await get("/api/"+paths[area]+"?patientId="+patientId);
      if(result.patientId!==undefined&&result.patientId!==patientId)fail("La ficha cambió.");
      return result;
    };
    const action=str(args.action);
    if(action==="prepare")this.preparing=true;
    try{
      if(action==="list"){
        const data=await read();
        if(!current())fail("La ficha cambió.");
        if(name==="manage_patient_finance"){
          const offset=Math.max(0,Number(args.offset)||0), payments=rows(data.payments),budgets=rows(data.budgets);
          return {patientId,patient:obj(data.patient).name,payments:payments.slice(offset,offset+25),budgets:budgets.slice(offset,offset+25),nextOffset:offset+25<Math.max(payments.length,budgets.length)?offset+25:null};
        }
        if(args.specialty==="endodoncia"){
          const cases=rows(obj(data.data).cases);
          return args.recordId?{patientId,case:cases.find(c=>c.id===args.recordId)??null}:{patientId,cases:cases.map(c=>({id:c.id,tooth:c.tooth,type:c.type,openedOn:c.openedOn,sessions:rows(c.sessions).map(x=>({id:x.id,date:x.date})),followUps:rows(c.followUps).map(x=>({id:x.id,date:x.date}))}))};
        }
        if(args.specialty==="ortodoncia")return {patientId,data:data.data,finished:data.finished};
        return {patientId,items:args.specialty==="cadcam"?data.items:data.products};
      }
      if(action==="apply"){
        const r=this.review;
        if(!r||r.patientId!==patientId||r.name!==name||r.expires<Date.now()||r.request.reviewId!==args.reviewId)return {error:"Prepara una revisión nueva."};
        if(r.request.operation==="void_payment"&&(
          ["operation","paymentId","budgetId"].some(k=>args[k]!==undefined&&!equal(args[k],r.request[k]))||
          args.reason!==undefined&&!sameWords(args.reason,r.request.reason)||Object.keys(obj(args.changes)).length>0)){
          this.review=null;
          return {error:"Cambió la anulación. Prepara otra revisión."};
        }
        // apply acepta los datos repetidos de la misma versión, jamás una edición implícita.
        if(["operation","specialty","recordId","childId","paymentId","budgetId","tooth","numbering"].some(k=>args[k]!==undefined&&!equal(args[k],r.request[k]))||
          args.reason!==undefined&&!sameWords(args.reason,r.request.reason)||
          args.changes!==undefined&&(!args.changes||typeof args.changes!=="object"||Array.isArray(args.changes)||
          Object.entries(obj(args.changes)).some(([k,v])=>!Object.hasOwn(obj(r.request.changes),k)||!equal(obj(r.request.changes)[k],v)))){
          this.review=null;
          return {error:"Cambió la propuesta. Prepara otra revisión antes de aplicar."};
        }
        if(!approved)return {question:r.summary,reviewId:args.reviewId};
        if(!current())fail("La ficha cambió.");
        const key=JSON.stringify([patientId,r.name,r.request.operation,r.request.recordId,r.request.childId,r.request.paymentId,r.request.budgetId,r.request.specialty,r.request.changes]);
        if(this.uncertain.has(key))return {uncertain:true,error:"Hay una escritura sin verificar. Revisa el registro antes de repetir."};
        this.busy=true;
        this.uncertain.add(key);
        try{
          const p=r.payload; let result:Data;
          if(p.kind==="document"){
            const area=str(r.request.specialty),path=area==="endodoncia"?"endodontics":"orthodontics";
            result=await request(this.fetcher,"/api/"+path,"PUT",{patientId,data:p.data,finished:p.finished,expectedSnapshot:r.before});
            const verified=await get("/api/"+path+"?patientId="+patientId);
            const norm=area==="endodoncia"?normalizeEndo:normalizeOrtho;
            if(!equal(norm(verified.data),norm(p.data))||Boolean(verified.finished)!==Boolean(p.finished))fail("No se pudo verificar el registro.");
          }else if(p.kind==="cadcam"||p.kind==="productos"){
            const fresh=await read();
            const collection=rows(p.kind==="cadcam"?fresh.items:fresh.products);
            const op=str(r.request.operation);
            const target=id(r.request.recordId);
            if(op!=="create"&&op!=="create_link"&&op!=="create_folder"&&!equal(collection.find(x=>id(x.id)===target),r.before))fail("El registro cambió. Prepara otra revisión.");
            const path=p.kind==="cadcam"?"/api/cadcam/"+target:"/api/productos";
            const createFolder=op==="create_link"||op==="create_folder";
            const targetPath=createFolder?"/api/cadcam/"+(op==="create_link"?"enlace":"carpeta"):op==="delete"&&p.kind==="productos"?path+"?id="+target:path;
            result=await request(this.fetcher,targetPath,op==="delete"?"DELETE":op==="create"||createFolder?"POST":"PATCH",op==="delete"?{expectedSnapshot:r.before}:op==="update"?{...obj(p.body),expectedSnapshot:r.before}:p.body);
            const after=await read(),all=rows(p.kind==="cadcam"?after.items:after.products);
            const savedId=op==="create"?id(obj(result.product).id):createFolder?id(obj(result.item).id):target;
            const exists=all.some(x=>id(x.id)===savedId);
            if(!savedId||(op==="delete"?exists:!exists))fail("No se pudo verificar el registro.");
            if(op!=="delete"&&!createFolder){
              const actual=all.find(x=>id(x.id)===savedId)!;
              const body=obj(p.body);
              const keys=p.kind==="cadcam"?["name","arch","source","job","software","teeth","status","takenOn","note"]:["category","brand","reference","lot","serial","expiry","manufacturer","tooth","note","placedOn","model","diameter","length","registration","manufactured","gtin","code","kind","imageId"];
              if(keys.some(k=>body[k]!==undefined&&actual[k]!==body[k])||p.kind==="productos"&&body.details!==undefined&&!equal(parseDetails(actual.details),parseDetails(body.details)))fail("Los campos guardados no coinciden con la revisión.");
            }
          }else if(p.kind==="adjust"){
            const voiding=obj(p.body).action==="void";
            result=await request(this.fetcher,"/api/niza/payment-adjustments","POST",{...obj(p.body),commit:true,...(voiding?{confirmed:true}:{})});
            if(voiding){
              if(!result.saved||!result.verified||result.action!=="void"||result.paymentId!==r.request.paymentId||!str(result.adjustmentId))fail("No se pudo verificar la anulación.");
              const fresh=await read();
              if(!current()||obj(fresh.patient).id!==patientId||!Array.isArray(fresh.payments)||rows(fresh.payments).some(x=>x.id===result.paymentId))fail("La cartola no confirmó la anulación.");
            }
            if(result.verified!==true)fail("No se pudo verificar la corrección.");
          }else if(p.kind==="schedule"){
            result=await request(this.fetcher,"/api/clinical","POST",p.body);
            const fresh=await read(),b=rows(fresh.budgets).find(x=>x.id===p.bodyBudgetId);
            const savedId=str(obj(result.paymentSchedule).id);
            if(!savedId||!b||obj(b.schedule).id!==savedId)fail("No se pudo verificar el plan de cuotas.");
          }else if(p.kind==="link_save"){
            result=await request(this.fetcher,"/api/payment-link","PUT",p.body);
            const links=await get("/api/payment-link");
            const field=(p.body as Data).provider==="transbank"?"transbankUrl":"mercadoPagoUrl";
            if(!str(result[field])||links[field]!==result[field]||result[field]!==obj(p.body).paymentUrl)fail("No se pudo verificar el enlace.");
          }else if(p.kind==="link_send"){
            result=await request(this.fetcher,"/api/payment-link","POST",p.body);
            if(result.ok!==true||result.to!==obj(p.body).expectedRecipient)fail("No se pudo verificar el envío.");
          }else fail("Operación desconocida.");
          if(!current())fail("La ficha cambió durante la comprobación.");
          this.uncertain.delete(key);this.review=null;
          return {saved:p.kind!=="link_send",sent:p.kind==="link_send",verified:true,message:r.request.operation==="void_payment"?"Pago anulado y verificado en la cartola. No se realizó una devolución bancaria.":r.summary};
        }catch(e){
          this.review=null;
          return {verified:false,uncertain:true,error:(e instanceof Error?e.message:"No se pudo verificar.")+" Revisa el registro antes de repetir."};
        }finally{this.busy=false}
      }
      if(action!=="prepare")fail("Elige list, prepare o apply.");
      if(args.reviewId!==undefined){
        const prior=this.review;
        if(!prior||prior.patientId!==patientId||prior.name!==name||prior.expires<=Date.now()||
          prior.request.reviewId!==args.reviewId)return {error:"Esa propuesta ya no está vigente."};
        this.review=null;
        const base=prior.request;
        if(["operation","specialty","recordId","childId","paymentId","budgetId","tooth","numbering"].some(k=>args[k]!==undefined&&!equal(args[k],base[k]))||
          args.changes!==undefined&&(!args.changes||typeof args.changes!=="object"||Array.isArray(args.changes))||
          args.reason===undefined&&Object.keys(obj(args.changes)).length===0)
          return {error:"La corrección requiere el mismo destino y campos explícitos."};
        args={...base,...args,changes:{...obj(base.changes),...obj(args.changes)}};
      }
      // Invalida el permiso anterior también si falla la preparación de la nueva versión.
      this.review=null;
      let before=await read();
      if(!current())fail("La ficha cambió.");
      const changes=obj(args.changes),operation=str(args.operation),area=str(args.specialty);
      let payload:Data={},summary="",lines:string[]=[];
      if(name==="manage_specialty_record"){
        if(area==="endodoncia"||area==="ortodoncia"){
          const snapshot={data:before.data,finished:before.finished===true};
          const draft=specialtyDraft(area,before.data,snapshot.finished,args,santiagoToday(),this.newId);
          before=snapshot;
          payload={kind:"document",data:draft.data,finished:draft.finished};
          summary=draft.summary;lines=linesOf(changes);
        }else if(area==="cadcam"||area==="productos"){
          const target=id(args.recordId), collection=rows(area==="cadcam"?before.items:before.products);
          const selected=collection.find(x=>id(x.id)===target);
          if(!["create","create_link","create_folder"].includes(operation)&&!selected)fail("Selecciona un registro exacto de esta ficha.");
          if(area==="cadcam"){
            if(operation==="create_link"||operation==="create_folder"){
              const kind=str(changes.kind) as CadcamKind,nameValue=str(changes.name);
              if(!CADCAM_KINDS.includes(kind)||!nameValue||operation==="create_link"&&!/^https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]{10,}/.test(str(changes.url)))fail("Indica nombre, tipo y enlace válido de carpeta si corresponde.");
              payload={kind:"cadcam",body:{...changes,patientId}};summary=(operation==="create_link"?"Vincular":"Crear en Drive")+" carpeta CAD/CAM "+nameValue+".";
            }else{
            if(!selected||!["update","delete"].includes(operation)||!CADCAM_KINDS.includes(selected.kind as CadcamKind))fail("Selecciona un archivo CAD/CAM válido.");
            const body=operation==="update"?cadcamDraft(selected.kind as CadcamKind,selected,changes):{};
            payload={kind:"cadcam",body};summary=(operation==="delete"?"Quitar":"Corregir")+" CAD/CAM "+str(selected.name)+(operation==="delete"&&selected.storage==="app"?" y borrar su archivo almacenado":"")+".";
            }
          }else{
            if(!["create","update","delete"].includes(operation))fail("Operación de producto inválida.");
            const imageId=changes.imageId;
            if(imageId!==undefined&&(operation!=="create"||!id(imageId)))fail("Selecciona una foto de etiqueta válida para crear el producto.");
            const {imageId:_image,...productChanges}=changes;
            const body=operation==="delete"?{}:productDraft(selected??{},productChanges,santiagoToday(),args.numbering);
            if(imageId!==undefined)Object.assign(body,{imageId:id(imageId)});
            payload={kind:"productos",body:{...body,...(operation==="create"?{patientId}:{id:target})}};
            summary=(operation==="create"?"Crear":operation==="delete"?"Eliminar":"Corregir")+" producto"+(selected?" "+(str(selected.brand)||str(selected.category)):"")+(operation==="delete"?" y su foto asociada si existe":"")+".";
          }
          const detail=linesOf(changes);
          if(detail.length&&operation!=="delete")summary+=" "+detail.join(", ").slice(0,300)+".";
          const r:Review={patientId,name,request:{...args,reviewId:""},before:selected,payload,summary,lines:detail,expires:Date.now()+120000};
          const reviewId=this.newId();r.request.reviewId=reviewId;this.review=r;
          return {reviewId,summary,lines:r.lines,needsConfirmation:true};
        }else fail("Especialidad inválida.");
      }else if(name==="manage_patient_finance"){
        const budget=rows(before.budgets).find(b=>b.id===args.budgetId),pay=rows(before.payments).find(p=>p.id===args.paymentId);
        if(operation==="edit_payment"||operation==="void_payment"){
          const voiding=operation==="void_payment";
          if(!pay||args.budgetId!==undefined&&pay.budgetId!==args.budgetId)fail("Pago no encontrado en esta ficha y presupuesto.");
          if(voiding&&(obj(before.patient).id!==patientId||!str(obj(before.patient).name)||!str(args.reason)||str(args.reason).length>500||Object.keys(changes).length))fail("Verifica la ficha e indica solo el pago y motivo de anulación.");
          const body={patientId,paymentId:pay.id,action:voiding?"void":"edit",reason:args.reason,...(voiding?{}:{changes})};
          const preview=await request(this.fetcher,"/api/niza/payment-adjustments","POST",body);
          const review=obj(preview.summary),prior=obj(review.before);
          if(!str(preview.revision)||voiding&&(review.action!=="void"||review.paymentId!==pay.id||review.after!==null||review.reason!==str(args.reason)||
            ["budgetId","amount","method","paidOn","concept"].some(k=>prior[k]!==pay[k])))fail("El pago cambió. Consulta nuevamente la cartola.");
          payload={kind:"adjust",body:{...body,revision:preview.revision}};
          summary=voiding
            ?"Anular pago "+pay.id+" de "+str(obj(before.patient).name)+(pay.budgetId?" en presupuesto "+pay.budgetId:"")+" por $"+pay.amount+", "+pay.method+", "+pay.paidOn+". Motivo: "+review.reason+". Sin devolución bancaria."
            :"Corregir pago "+args.paymentId+" de $"+pay.amount+". "+Object.entries(changes).map(([k,v])=>k+": "+(typeof v==="string"?v:JSON.stringify(v))).join(", ").slice(0,180)+". Motivo: "+str(args.reason).slice(0,80)+".";
          lines=linesOf(review);
        }else if(operation==="plan_installments"){
          if(!budget||budget.isAlternative||Number(budget.balance)<=0)fail("Selecciona un presupuesto vigente con saldo.");
          const count=Number(changes.installmentCount),frequency=str(changes.frequency) as PaymentScheduleFrequency,firstDueOn=str(changes.firstDueOn);
          const planned=buildPaymentInstallments(Number(budget.balance),count,firstDueOn,frequency);
          if(!PAYMENT_SCHEDULE_FREQUENCIES.includes(frequency)||!planned.length||firstDueOn<santiagoToday())fail("Revisa cantidad, frecuencia y primera fecha.");
          payload={kind:"schedule",bodyBudgetId:budget.id,body:{action:"savePaymentSchedule",patientId,budgetId:budget.id,installmentCount:count,frequency,firstDueOn,expectedBalance:budget.balance,expectedActiveScheduleId:obj(budget.schedule).id??null}};
          summary="Planificar "+count+" cuotas para presupuesto "+budget.id+" por $"+budget.balance+" desde "+firstDueOn+".";
          lines=planned.map(x=>"Cuota "+x.number+" · "+x.dueOn+" · $"+x.amount);
        }else if(operation==="save_link"||operation==="send_link"){
          const provider=str(changes.provider) as PaymentProvider;
          if(provider!=="mercadopago"&&provider!=="transbank")fail("Indica Mercado Pago o Transbank.");
          if(operation==="save_link"){
            const url=normalizePaymentProviderUrl(changes.paymentUrl,provider);
            if(!url)fail("Indica un enlace HTTPS oficial del proveedor.");
            payload={kind:"link_save",body:{provider,paymentUrl:url}};
            summary="Guardar enlace personal de "+paymentProviderLabel(provider)+" ("+url+").";
          }else{
            const links=await get("/api/payment-link"),url=normalizePaymentProviderUrl(provider==="transbank"?links.transbankUrl:links.mercadoPagoUrl,provider);
            const recipient=str(obj(before.patient).email),amount=changes.amount===undefined?null:Number(changes.amount);
            if(!url||!/^\S+@\S+\.\S+$/.test(recipient)||amount!==null&&(!Number.isSafeInteger(amount)||amount<1||amount>1_000_000_000))fail("Falta enlace, correo válido o monto válido.");
            if(args.budgetId!==undefined&&!budget)fail("Presupuesto no encontrado.");
            payload={kind:"link_send",body:{patientId,provider,amount,...(budget?{budgetId:budget.id}:{}),expectedPaymentUrl:url,expectedRecipient:recipient}};
            summary="Enviar enlace de "+paymentProviderLabel(provider)+" a "+recipient+(amount?" por $"+amount:"")+".";
          }
        }else fail("Operación financiera inválida.");
      }else fail("Herramienta inválida.");
      if(!current())fail("La ficha cambió.");

      if(lines.length&&name==="manage_specialty_record"&&Object.keys(changes).length)summary+=" "+lines.join("; ").slice(0,250)+".";
      const reviewId=this.newId();this.review={patientId,name,request:{...args,reviewId},before,payload,summary,lines,expires:Date.now()+120000};
      return {reviewId,summary,lines,needsConfirmation:true};
    }catch(e){return {error:e instanceof Error?e.message:"No se pudo preparar la operación."}}
    finally{if(action==="prepare")this.preparing=false;}
  }
}
