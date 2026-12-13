import {POST as clinicalPost,GET as clinicalGet} from "../../app/api/clinical/route";
import {POST as receiptPost,GET as receiptGet} from "../../app/api/payment-receipts/route";
import {withStagingHeaders} from "./request-headers";
import {budgetPdfDigest} from "../../lib/budget-document-proof";
import {decodeBudgetData,budgetTotals} from "../../lib/budget-plans";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
const origin="http://localhost";
const owner="lab-voucher-smoke-fiction";
type TestEnv={DB:D1Database;BUCKET:R2Bucket;STAGING_RECEIPT_ONLY?:string;OPENAI_API_KEY?:string};
function assert(ok:unknown,label:string):asserts ok{if(!ok)throw Error(label);}
function invoke(handler:(request:Request)=>Promise<Response>,path:string,body?:unknown,space:string|null=owner,role="titular"){
 const h=new Headers();
 if(space){h.set("x-clinic-access-owner-id",space);h.set("x-clinic-personal-id",space);h.set("x-clinic-access-email","voucher-smoke@example.invalid");h.set("x-clinic-access-name","Profesional%20ficticio");h.set("x-clinic-space-role",role);}
 const headers=new Headers({origin});
 let data:BodyInit|undefined;
 if(body instanceof FormData)data=body;else if(body!==undefined){headers.set("content-type","application/json");data=JSON.stringify(body);}
 return withStagingHeaders(h,()=>handler(new Request(origin+path,{method:body===undefined?"GET":"POST",headers,body:data})));
}
async function json(response:Response,label:string,status:number){
 const value=await response.json() as Record<string,any>;
 assert(response.status===status,label+": HTTP "+response.status+" "+String(value.error??"").slice(0,180));
 return value;
}
async function fixture(){
 const pdf=await PDFDocument.create();const p=pdf.addPage([360,400]);const font=await pdf.embedFont(StandardFonts.Helvetica);const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const lines=[["COMPROBANTE DE PAGO",bold,18],["TRANSBANK - TERMINAL DE PRUEBA",font,11],["SIMULACION / SIN VALOR COMERCIAL",font,10],["Fecha: 01/01/2026",font,15],["Operacion: LABTEST001234",font,15],["Medio: TARJETA DE DEBITO",font,15],["PAGO APROBADO",bold,20],["TOTAL PAGADO: $50.000 CLP",bold,19],["Documento ficticio para pruebas de software",font,9]] as const;
 let y=360;for(const [line,f,size] of lines){p.drawText(line,{x:22,y,size,font:f,color:rgb(0,0,0)});y-=37;}return pdf.save();
}
async function run(env:TestEnv){
 const results:string[]=[];
 const check=async(label:string,ok:unknown)=>{assert(ok,label);results.push(label);console.log("PASS: "+label);};
 const empty=await env.DB.prepare("SELECT count(*) AS n FROM patients").first<number>("n");
 assert(empty===0,"La base temporal debe estar vacía");
 assert(env.OPENAI_API_KEY?.trim(),"Falta clave exclusiva de IA");
 const patient=(await json(await invoke(clinicalPost,"/api/clinical",{action:"createPatient",name:"LAB Persona Ficticia",email:"fixture@example.invalid"}),"Crear paciente",201)).patient;
 const patientId=Number(patient?.id);assert(patientId>0,"Paciente sin identificador");
 const scope=await budgetPdfDigest(new TextEncoder().encode(JSON.stringify([owner,owner])));
 const budget=(await json(await invoke(clinicalPost,"/api/clinical",{action:"addBudget",patientId,title:"LAB Presupuesto ficticio",items:[{label:"Prestación ficticia",amount:200000}],creationRequestId:crypto.randomUUID(),expectedBudgetScope:scope}),"Crear presupuesto",201)).budget;
 const budgetId=Number(budget?.id);assert(budgetId>0,"Presupuesto sin identificador");
 const bytes=await fixture();
 function form(pid=patientId,bid=budgetId){const f=new FormData();f.set("patientId",String(pid));f.set("budgetId",String(bid));f.set("file",new File([new Uint8Array(bytes)],"lab-comprobante-ficticio.pdf",{type:"application/pdf"}));return f;}
 const scan=(pid=patientId,bid=budgetId,space:string|null=owner,role="titular")=>invoke(receiptPost,"/api/payment-receipts",form(pid,bid),space,role);
 const paymentCount=()=>env.DB.prepare("SELECT count(*) AS n FROM payments WHERE owner_id=?").bind(owner).first<number>("n");
 await check("Sin sesión: 401",(await scan(patientId,budgetId,null)).status===401);
 await check("Rol asistente: 403",(await scan(patientId,budgetId,owner,"asistente")).status===403);
 await check("Espacio ajeno: 404",(await scan(patientId,budgetId,"lab-other-fiction")).status===404);
 const reading=await json(await scan(),"Lectura PDF OpenAI real",200);
 await check("Monto exacto CLP 50000",reading.amount===50000);
 await check("Medio débito y fecha exacta",reading.method==="debito"&&reading.date==="2026-01-01");
 await check("Lectura no registra un pago",await paymentCount()===0);
 const request={action:"addPayment",patientId,budgetId,amount:reading.amount,method:reading.method,paidOn:reading.date,concept:"LAB prueba ficticia",requestId:reading.requestId,receiptDraftId:reading.draftId,expectedBudgetScope:scope,expectedPaid:0,expectedPaymentCount:0};
 const wrong=await invoke(clinicalPost,"/api/clinical",{...request,amount:50001});
 await check("Monto alterado: 409 y sin pago",wrong.status===409&&await paymentCount()===0);
 const saved=await json(await invoke(clinicalPost,"/api/clinical",request),"Confirmar abono",201);
 const paymentId=Number(saved.payment?.id);assert(paymentId>0,"Pago sin identificador");
 await check("Pago único confirmado",await paymentCount()===1);
 const repeat=await json(await invoke(clinicalPost,"/api/clinical",request),"Reintento mismo abono",200);
 await check("Reintento conserva ID y no duplica",Number(repeat.payment?.id)===paymentId&&await paymentCount()===1);
 // Diagnostic data is exclusively synthetic; never log the API key or document contents.
 const hash="voucher-"+Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(bytes))),n=>n.toString(16).padStart(2,"0")).join("");
 const row=await env.DB.prepare("SELECT kind,note FROM clinical_images WHERE owner_id=? AND id=?").bind(owner,reading.draftId).first<{kind:string;note:string}>();
 const sqlMatch=await env.DB.prepare("SELECT count(*) AS n FROM clinical_images WHERE owner_id=? AND kind='Comprobante de pago' AND substr(note,-78)=?").bind(owner,";hash:"+hash).first<number>("n");
 const duplicateResponse=await scan();
 const duplicateBody=await duplicateResponse.json() as Record<string,unknown>;
 console.log(JSON.stringify({stage:"duplicate-scan",status:duplicateResponse.status,error:duplicateBody.error??null,kind:row?.kind??null,exactFinalNote:row?.note==="payment:"+paymentId+";hash:"+hash,sqlMatches:sqlMatch,paymentCount:await paymentCount(),sameRequestId:duplicateBody.requestId===reading.requestId}));
 await check("Mismo PDF rechazado antes de IA: HTTP "+duplicateResponse.status+" / SQL matches "+sqlMatch+" / final "+(row?.note==="payment:"+paymentId+";hash:"+hash),duplicateResponse.status===409&&await paymentCount()===1);
 const attachment=await invoke(receiptGet,"/api/payment-receipts?paymentId="+paymentId);
 const downloaded=new Uint8Array(await attachment.arrayBuffer());
 await check("Comprobante vinculado e íntegro",attachment.status===200&&downloaded.length===bytes.length&&downloaded.every((x,i)=>x===bytes[i]));
 await check("Comprobante ajeno no accesible",(await invoke(receiptGet,"/api/payment-receipts?paymentId="+paymentId,undefined,"lab-other-fiction")).status===404);
 const raw=await env.DB.prepare("SELECT items FROM budgets WHERE owner_id=? AND id=?").bind(owner,budgetId).first<string>("items");
 const paid=await env.DB.prepare("SELECT COALESCE(sum(amount),0) AS n FROM payments WHERE owner_id=? AND budget_id=?").bind(owner,budgetId).first<number>("n");
 assert(raw,"No se pudo releer presupuesto");
 const total=budgetTotals(decodeBudgetData(raw).items).total;
 await check("Saldo real 150000",total===200000&&paid===50000&&total-paid===150000);
 const loaded=await invoke(()=>clinicalGet(),"/api/clinical");
 await check("Relectura de ficha HTTP 200",loaded.status===200);
 // Real OCR of a synthetic transfer with no calendar date: must preserve the receipt, not invent the date.
 const transfer=await PDFDocument.create();const tp=transfer.addPage([380,300]);const tf=await transfer.embedFont(StandardFonts.Helvetica);
 let y=260;for(const line of ["BANCO FICTICIO - SIMULACION CLP","COMPROBANTE DE TRANSFERENCIA","Transferencia realizada exitosamente","Monto transferido: $25.000 CLP","Operacion: LABTRF999888","Documento ficticio, sin valor comercial"]){tp.drawText(line,{x:18,y,size:14,font:tf});y-=36;}
 const transferBytes=await transfer.save();const tfm=new FormData();tfm.set("patientId",String(patientId));tfm.set("budgetId",String(budgetId));tfm.set("file",new File([new Uint8Array(transferBytes)],"transferencia-sin-fecha.pdf",{type:"application/pdf"}));
 const tr=await json(await invoke(receiptPost,"/api/payment-receipts",tfm),"Lectura transferencia real",200);
 await check("Transferencia parcial: monto y medio, sin inventar fecha",tr.amount===25000&&tr.method==="transferencia"&&tr.date===null&&tr.reviewRequired===true);
 const tx={action:"addPayment",patientId,budgetId,amount:25000,method:"transferencia",paidOn:"2026-01-02",concept:"LAB transferencia ficticia",requestId:tr.requestId,receiptDraftId:tr.draftId};
 await check("Sin confirmacion humana: no registra",(await invoke(clinicalPost,"/api/clinical",tx)).status===409&&await paymentCount()===1);
 await check("No permite alterar monto leido",(await invoke(clinicalPost,"/api/clinical",{...tx,amount:25001,receiptReviewAcknowledged:true,receiptDuplicateAcknowledged:true})).status===409&&await paymentCount()===1);
 const trSaved=await json(await invoke(clinicalPost,"/api/clinical",{...tx,receiptReviewAcknowledged:true,receiptDuplicateAcknowledged:true}),"Confirmar transferencia",201);
 await check("Fecha faltante completada con confirmacion",trSaved.payment?.amount===25000&&await paymentCount()===2);
 const trAttachment=await invoke(receiptGet,"/api/payment-receipts?paymentId="+trSaved.payment.id);
 await check("Adjunto parcial conservado",trAttachment.status===200&&new Uint8Array(await trAttachment.arrayBuffer()).every((x,i)=>x===transferBytes[i]));
 return {passed:true,results,total,paid:75000,balance:total-75000};
}
export default {async fetch(request:Request,env:TestEnv){
 const url=new URL(request.url);
 if(env.STAGING_RECEIPT_ONLY!=="1"||!["localhost","127.0.0.1"].includes(url.hostname)||request.method!=="POST"||url.pathname!=="/run")return new Response("Not found",{status:404});
 try{return Response.json(await run(env));}catch(e){return Response.json({passed:false,error:e instanceof Error?e.message:"Falló prueba"}, {status:500});}
}};
