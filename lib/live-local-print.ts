// Local bridge is paired by the human, never by Niza. Only a fixed loopback URL and exact PDF endpoint.
const BASE="http://127.0.0.1:18763";
const KEY="gd-print-session-key";
export type LocalPrinter={name:string;default:boolean};
const validKey=(value:string)=>/^[a-f0-9]{64}$/.test(value);
export function localPrintKey():string{try{return sessionStorage.getItem(KEY)||"";}catch{return "";}}
export function clearLocalPrint(){try{sessionStorage.removeItem(KEY);}catch{}}
async function localRequest(path:string,key:string,init:RequestInit={},request:typeof fetch=fetch){
 if(!validKey(key))throw Error("Empareja SpeakDent Print en Configuración.");
 const response=await request(BASE+path,{...init,headers:{...init.headers,Authorization:"Bearer "+key},cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(55000),targetAddressSpace:"loopback"} as RequestInit);
 const data=await response.json() as Record<string,unknown>;
 if(!response.ok&&data.state!=="rejected")throw Error(typeof data.message==="string"?data.message:"SpeakDent Print no está disponible.");
 return data;
}
export async function listLocalPrinters(key=localPrintKey(),request:typeof fetch=fetch):Promise<LocalPrinter[]>{
 const r=await localRequest("/printers",key,{},request);
 if(r.ok!==true||!Array.isArray(r.printers))throw Error("No se pudieron consultar las impresoras.");
 return r.printers.filter(p=>p&&typeof p.name==="string"&&p.name.length<=200).map(p=>({name:p.name,default:p.default===true}));
}
export async function pairLocalPrint(key:string){const token=key.trim();const printers=await listLocalPrinters(token);sessionStorage.setItem(KEY,token);return printers;}
const used=new WeakMap<object,Set<string>>();
const validId=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
type Deps={conversation:object;active:()=>boolean;request?:typeof fetch;key?:string};
export async function printLocalDocument(args:Record<string,unknown>,deps:Deps):Promise<Record<string,unknown>>{
 const {patientId,documentId,printerName}=args,copies=args.copies??1;
 if(!validId(patientId)||!validId(documentId)||typeof printerName!=="string"||!printerName.trim()||typeof copies!=="number"||!Number.isInteger(copies)||copies<1||copies>5)return {ok:false,message:"Indica paciente, folio, impresora exacta y de una a cinco copias."};
 const key=deps.key??localPrintKey(),request=deps.request??fetch;
 let submitted=false;
 try{
  const printers=await listLocalPrinters(key,request);
  const printer=printers.find(p=>p.name===printerName);
  if(!printer)return {ok:false,printers,message:"No encontré esa impresora exacta. Pregunta cuál quiere entre las disponibles."};
  const docResponse=await request("/api/documentos?patientId="+patientId+"&id="+documentId,{cache:"no-store",credentials:"same-origin"});
  const body=await docResponse.json() as {documents?:Array<{id:number;patientId:number;status:string;verifyToken?:string}>};
  const doc=body.documents?.find(d=>d.id===documentId&&d.patientId===patientId);
  if(!docResponse.ok||!doc||doc.status!=="emitido"||!doc.verifyToken)return {ok:false,message:"El documento no está emitido o no corresponde a la ficha exacta. No se imprimió."};
  const response=await request("/api/documentos/pdf?id="+documentId,{cache:"no-store",credentials:"same-origin"});
  if(!response.ok||!/^application\/pdf(?:;|$)/i.test(response.headers.get("content-type")||""))throw Error("No se pudo generar el PDF oficial.");
  const blob=await response.blob();
  if(blob.size>15*1024*1024||await blob.slice(0,5).text()!=="%PDF-")throw Error("PDF inválido o demasiado grande.");
  if(!deps.active())return {ok:false,message:"Cambió la sesión o ficha. No se solicitó impresión."};
  const marker=JSON.stringify([patientId,documentId,printerName,copies]);
  const jobs=used.get(deps.conversation)??new Set<string>();used.set(deps.conversation,jobs);
  if(jobs.has(marker))return {ok:false,message:"Ya se solicitó esta impresión en la conversación. Revisa la cola; no se repitió."};
  jobs.add(marker);submitted=true;const jobId=crypto.randomUUID();
  const result=await localRequest("/print",key,{method:"POST",headers:{"Content-Type":"application/pdf","X-Print-Job":jobId,"X-Printer":encodeURIComponent(printer.name),"X-Copies":String(copies)},body:blob},request);
  if(result.state==="rejected"){jobs.delete(marker);return {ok:false,message:result.message??"Trabajo rechazado. No se imprimió."};}
  return {ok:result.ok===true,printRequested:result.state==="submitted",uncertain:result.state!=="submitted",jobId,message:result.message??"Revisa la cola de impresión de Windows."};
 }catch(e){return {ok:false,uncertain:submitted,message:submitted?"Resultado incierto. Revisa la cola de Windows; no repitas el envío.":(e instanceof Error?e.message:"No se pudo conectar a SpeakDent Print.")};}
}
// Printer choice belongs to this browser tab and must still be authorized by the local service.
const PRINTER_KEY="gd-budget-local-printer";
export function budgetPrinterChoice():string{try{return sessionStorage.getItem(PRINTER_KEY)||"";}catch{return "";}}
export function setBudgetPrinterChoice(name:string){try{if(name)sessionStorage.setItem(PRINTER_KEY,name);else sessionStorage.removeItem(PRINTER_KEY);}catch{}}
export async function printBudgetLocally(blob:Blob,marker:string,deps:Deps):Promise<Record<string,unknown>>{
 const key=deps.key??localPrintKey(),request=deps.request??fetch;
 let submitted=false;
 try{
  if(!validKey(key))return {ok:false,unavailable:true};
  const printers=await listLocalPrinters(key,request);
  const choice=budgetPrinterChoice();
  const printer=choice?printers.find(p=>p.name===choice):printers.find(p=>p.default);
  if(!printer)return {ok:false,unavailable:true,message:"La impresora configurada no está disponible."};
  if(blob.size>15*1024*1024||await blob.slice(0,5).text()!=="%PDF-")return {ok:false,message:"PDF inválido."};
  if(!deps.active())return {ok:false,message:"Cambió la vista. No se solicitó impresión."};
  const jobs=used.get(deps.conversation)??new Set<string>();used.set(deps.conversation,jobs);
  const id=JSON.stringify(["budget",marker]);
  if(jobs.has(id))return {ok:false,uncertain:true,message:"Ya se solicitó esta impresión. Revisa la cola antes de repetir."};
  const jobId=crypto.randomUUID();jobs.add(id);submitted=true;
  const result=await localRequest("/print",key,{method:"POST",headers:{"Content-Type":"application/pdf","X-Print-Job":jobId,"X-Printer":encodeURIComponent(printer.name),"X-Copies":"1"},body:blob},request);
  if(result.state==="rejected"){jobs.delete(id);return {ok:false,message:result.message??"Impresión rechazada."};}
  return {ok:result.state==="submitted",printRequested:result.state==="submitted",uncertain:result.state!=="submitted",printer:printer.name,message:result.message??"Trabajo enviado a la cola de impresión."};
 }catch(e){return submitted?{ok:false,uncertain:true,message:"Resultado incierto. Revisa la cola de Windows; no se repetirá la impresión."}:{ok:false,unavailable:true,message:e instanceof Error?e.message:"SpeakDent Print no disponible."};}
}
export const localPrintNames=new Set(["list_local_printers","print_local_document"]);
export const localPrintFunctions=[
 {type:"function" as const,name:"list_local_printers",strict:false,description:"Consulta impresoras físicas disponibles del PC Windows emparejado. Si no hay conexión, pide abrir SpeakDent Print y emparejar en Configuración. No imprime.",parameters:{type:"object",properties:{},additionalProperties:false}},
 {type:"function" as const,name:"print_local_document",strict:false,description:"Solo por orden expresa: imprime el PDF de documento clínico emitido en impresora local exacta elegida por el dentista. Usa list_local_printers para resolver nombre o predeterminada; nunca adivines. Si borrador, primero emite con QR usando fill_clinical_document, luego usa este ID. No repitas trabajos exitosos o inciertos, no afirmes papel impreso. PDF digital se descarga por el flujo habitual.",parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},documentId:{type:"integer",minimum:1},printerName:{type:"string"},copies:{type:"integer",minimum:1,maximum:5}},required:["patientId","documentId","printerName"],additionalProperties:false}}
];
