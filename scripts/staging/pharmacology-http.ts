import {POST as previewRoute} from "../../app/api/documentos/revision-emision/route";
import {POST as issueRoute} from "../../app/api/documentos/emitir/route";
import {GET as verifyRoute} from "../../app/api/verificar/route";
import {withStagingHeaders} from "./request-headers";
const base="http://localhost";
const author={space:"fiction-space",actor:"fiction-clinician",role:"dentista"};
type Identity=typeof author;
type State={status?:string;receipts?:number};
type Result={label:string;pass:boolean;http?:number};
async function invoke(handler:(r:Request)=>Promise<Response>,path:string,body:unknown,identity:Identity|null=author,origin=base){
 const h=new Headers();
 if(identity){
  h.set("x-clinic-access-owner-id",identity.space);
  h.set("x-clinic-access-email","fiction@example.invalid");
  h.set("x-clinic-personal-id",identity.actor);
  h.set("x-clinic-space-role",identity.role);
 }
 const request=new Request(base+path,{method:"POST",headers:{"Content-Type":"application/json",origin},body:JSON.stringify(body)});
 return withStagingHeaders(h,()=>handler(request));
}
const preview=(identity:Identity|null=author,body:unknown={id:1,patientId:1},origin=base)=>invoke(previewRoute,"/api/documentos/revision-emision",body,identity,origin);
const emit=(body:unknown,identity:Identity|null=author,origin=base)=>invoke(issueRoute,"/api/documentos/emitir",body,identity,origin);
export async function runRouteCases(db:D1Database,reset:()=>Promise<void>,state:()=>Promise<State>):Promise<Result[]>{
 const out:Result[]=[];
 const reject=async(label:string,fn:()=>Promise<Response>,expected:number)=>{
  await reset();const response=await fn();const s=await state();
  out.push({label,http:response.status,pass:response.status===expected&&s.status==="borrador"&&s.receipts===0});
 };
 await reject("HTTP revisión sin sesión",()=>preview(null),403);
 await reject("HTTP emisión sin sesión",()=>emit({id:1},null),401);
 for(const role of ["recepcion","asistente"]){
  await reject("HTTP revisión rol "+role,()=>preview({...author,role}),403);
  await reject("HTTP emisión rol "+role,()=>emit({id:1},{...author,role}),403);
 }
 await reject("HTTP origen externo revisión",()=>preview(author,{id:1,patientId:1},"https://example.invalid"),403);
 await reject("HTTP origen externo emisión",()=>emit({id:1},author,"https://example.invalid"),403);
 await reject("HTTP revisión paciente ajeno",()=>preview(author,{id:1,patientId:2}),404);
 await reject("HTTP emisión espacio ajeno",()=>emit({id:1},{...author,space:"fiction-other-space"}),404);
 await reject("HTTP emisión autor distinto",()=>emit({id:1},{...author,actor:"fiction-other-author"}),403);
 await reject("HTTP profesional no habilitado",async()=>{await db.prepare("UPDATE professional_registrations SET status='pendiente'").run();return emit({id:1});},403);
 // La receta se emite sin cribado farmacológico ni fundamento: el criterio clínico es del profesional.
 await reset();
 const shown=await preview(),before=await state();
 out.push({label:"HTTP vista previa no emite",http:shown.status,pass:shown.status===200&&before.status==="borrador"&&before.receipts===0});
 await reset();
 await db.prepare("UPDATE patients SET allergies='Alergia a penicilina' WHERE id=1").run();
 await db.prepare("UPDATE patient_documents SET content=? WHERE id=1").bind(JSON.stringify({medicamentos:JSON.stringify([{nombre:"Amoxicilina",dosis:"Pauta ficticia",via:"oral",cantidad:"Cantidad ficticia"}])})).run();
 const major=await emit({id:1});
 out.push({label:"HTTP alerta mayor no frena la emisión",http:major.status,pass:major.status===200&&(await state()).status==="emitido"});
 await reset();
 const res=await emit({id:1});
 const payload=await res.json() as {document?:{id:number;status:string;verifyToken:string;contentHash:string}};
 const doc=payload.document,after=await state();
 out.push({label:"HTTP emisión directa sin revisión ni fundamento",http:res.status,pass:res.status===200&&doc?.id===1&&doc.status==="emitido"&&/^[A-Za-z0-9_-]{32}$/.test(doc.verifyToken)&&/^[a-f0-9]{64}$/.test(doc.contentHash)&&after.status==="emitido"});
 const duplicate=await emit({id:1});
 out.push({label:"HTTP reintento idempotente",http:duplicate.status,pass:duplicate.status===200&&(await state()).status==="emitido"});
 if(doc?.verifyToken){
  const check=await verifyRoute(new Request(base+"/api/verificar?t="+doc.verifyToken));
  const html=await check.text();
  out.push({label:"HTTP QR vigente sin datos clínicos",http:check.status,pass:check.status===200&&html.includes("Documento auténtico y vigente")&&!html.includes("Contenido ficticio")&&!html.includes("Fundamento ficticio")});
 }else out.push({label:"HTTP QR vigente sin datos clínicos",pass:false});
 return out;
}
