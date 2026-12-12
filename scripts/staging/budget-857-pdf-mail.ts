import {POST as pdfPost} from "../../app/api/presupuesto/pdf/route";
import {GET as mailGet,POST as mailPost} from "../../app/api/presupuesto/enviar/route";
import {budgetPdfDigest} from "../../lib/budget-document-proof";
import {withStagingHeaders} from "./request-headers";
import {PDFDocument} from "pdf-lib";
const owner="synthetic-857-alpha",other="synthetic-857-beta",base="http://localhost";
const recipient="alfa@example.invalid",sender="dentista@example.invalid";
const fixtureSecret="only-fixture-not-a-real-secret";
type Result={name:string;pass:boolean;status?:number;detail?:string};
function headers(space:string|null){const h=new Headers();if(space){h.set("x-clinic-access-owner-id",space);h.set("x-clinic-personal-id",space);h.set("x-clinic-space-role","titular");h.set("x-clinic-access-email","dentista@example.invalid");}return h;}
const invoke=(handler:(r:Request)=>Promise<Response>,path:string,body?:unknown,space:string|null=owner,origin=base)=>withStagingHeaders(headers(space),()=>handler(new Request(base+path,body===undefined?{method:"GET"}:{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)})));
async function fixtureCipher(){
 const enc=new TextEncoder(),source=await crypto.subtle.importKey("raw",enc.encode(fixtureSecret),"HKDF",false,["deriveKey"]);
 const key=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:enc.encode("gestion-dental-google-drive-v1"),info:enc.encode(owner)},source,{name:"AES-GCM",length:256},false,["encrypt"]);
 const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,enc.encode("fixture-refresh-not-real")));
 const bytes=new Uint8Array(iv.length+cipher.length);bytes.set(iv);bytes.set(cipher,iv.length);
 return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
export async function runPdfMail(db:D1Database,budgetId:number):Promise<Result[]>{
 const result:Result[]=[];
 const assert=(name:string,pass:boolean,status?:number)=>result.push({name,pass,...(status===undefined?{}:{status})});
 const pdf=(mode:string,space:string|null=owner)=>invoke(pdfPost,"/api/presupuesto/pdf",{budgetId,mode},space);
 const preview=(space:string|null=owner)=>invoke(mailGet,"/api/presupuesto/enviar?budgetId="+budgetId,undefined,space);
 const send=(body:Record<string,unknown>,space:string|null=owner,origin=base)=>invoke(mailPost,"/api/presupuesto/enviar",{budgetId,...body},space,origin);
 await db.prepare("UPDATE patients SET email=? WHERE id=77 AND owner_id=?").bind(recipient,owner).run();
 await db.prepare("INSERT INTO mail_senders(owner_id,google_sub,google_email,refresh_token_ciphertext,base_url,enabled,send_hour,connected_at) VALUES(?,?,?,?,?,0,9,?)").bind(owner,"fixture-sub",sender,await fixtureCipher(),base,new Date().toISOString()).run();
 // No real Google or other external calls are permitted, even if the route attempts them.
 const originalFetch=globalThis.fetch;let calls=0,tokenCalls=0,fail=false,rawSeen="";
 globalThis.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
   const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
   if(url==="https://oauth2.googleapis.com/token"){
     tokenCalls++;const body=String(init?.body??"");
     if(!body.includes("fixture-refresh-not-real"))throw Error("Nonfixture token blocked");
     return Response.json({access_token:"fixture-access-not-real"});
   }
   if(url==="https://gmail.googleapis.com/gmail/v1/users/me/messages/send"){
     if(new Headers(init?.headers).get("Authorization")!=="Bearer fixture-access-not-real")throw Error("Nonfixture sender blocked");
     calls++;rawSeen=JSON.parse(String(init?.body)).raw;
     if(fail)return Response.json({error:{message:"Fallo ficticio"}},{status:503});
     return Response.json({id:"synthetic-provider-"+calls});
   }
   throw Error("External network denied by isolated test");
 };
 try{
   const unauthorized=await pdf("detailed",null),foreign=await pdf("detailed",other);
   assert("PDF sin sesión",unauthorized.status===401,unauthorized.status);assert("PDF otro espacio",foreign.status===409,foreign.status);
   const proofs:Record<string,{issuedAt:string;digest:string;to:string;from:string}>={},pdfBytes:Record<string,Uint8Array>={};
   for(const mode of ["detailed","total","no-prices"]){
     const r=await pdf(mode),bytes=new Uint8Array(await r.arrayBuffer());
     const valid=r.status===200&&r.headers.get("Content-Type")==="application/pdf"&&new TextDecoder().decode(bytes.slice(0,5))==="%PDF-";
     const document=valid?await PDFDocument.load(bytes):null;
     const issuedAt=r.headers.get("X-Budget-Issued-At")??"",digest=r.headers.get("X-Budget-Digest")??"";
     proofs[mode]={issuedAt,digest,to:recipient,from:sender};pdfBytes[mode]=bytes;
     assert("PDF real "+mode,valid&&!!document&&document.getPageCount()>0&&digest===await budgetPdfDigest(bytes)&&!!issuedAt,r.status);
   }
   assert("tres vistas distintas",new Set(Object.values(proofs).map(x=>x.digest)).size===3);
   const target=await preview(),t=await target.json() as any;
   assert("destinatario de ficha real",target.status===200&&t.preview?.to===recipient&&t.preview?.from===sender,target.status);
   const rejected=await send({mode:"detailed",confirmation:{...proofs.detailed,to:"beta@example.invalid"}});
   assert("destinatario cambiado rechazado",rejected.status===409&&calls===0,rejected.status);
   const stale=await send({mode:"detailed",confirmation:{...proofs.detailed,digest:"0".repeat(64)}});
   assert("digest cambiado rechazado",stale.status===409&&calls===0,stale.status);
   const invalidOrigin=await send({mode:"detailed",confirmation:proofs.detailed},owner,"https://example.invalid");
   assert("correo origen externo rechazado",invalidOrigin.status===403&&calls===0,invalidOrigin.status);
   const approved=await send({mode:"detailed",confirmation:proofs.detailed}),a=await approved.json() as any;
   const raw=atob(rawSeen.replace(/-/g,"+").replace(/_/g,"/"));
   const attachment=btoa(Array.from(pdfBytes.detailed,b=>String.fromCharCode(b)).join(""));
   assert("correo simulado aceptado con adjunto PDF idéntico",approved.status===200&&a.ok===true&&calls===1&&raw.replace(/\r?\n/g,"").includes(attachment),approved.status);
   const repeat=await send({mode:"detailed",confirmation:proofs.detailed}),rp=await repeat.json() as any;
   assert("reintento sin segundo envío",repeat.status===200&&rp.replayed===true&&rp.receiptId===a.receiptId&&calls===1,repeat.status);
   fail=true;
   const uncertain=await send({mode:"total",confirmation:proofs.total}),u=await uncertain.json() as any;
   assert("fallo del proveedor conserva reserva",uncertain.status===409&&u.uncertain===true&&!!u.pending?.receiptId&&calls===2,uncertain.status);
   const retry=await send({mode:"total",confirmation:proofs.total}),rr=await retry.json() as any;
   assert("incertidumbre no reenvía",retry.status===409&&rr.uncertain===true&&calls===2,retry.status);
   const check=await preview(),c=await check.json() as any;
   assert("reserva visible al reabrir",check.status===409&&c.pending?.receiptId===u.pending?.receiptId,check.status);
   const resolve=await send({resolveReceipt:u.pending?.receiptId,resolution:"not_sent",verifiedManually:true}),res=await resolve.json() as any;
   assert("reconciliación humana no envía",resolve.status===200&&res.resolved===true&&calls===2,resolve.status);
   const noAuto=await send({mode:"total",confirmation:proofs.total}),na=await noAuto.json() as any;
   assert("reenvío requiere autorización deliberada",noAuto.status===409&&na.resendRequired===u.pending?.receiptId&&calls===2,noAuto.status);
   fail=false;
   const resend=await send({mode:"total",confirmation:proofs.total,resendOf:u.pending?.receiptId}),rs=await resend.json() as any;
   assert("reenvío explícito autorizado",resend.status===200&&rs.receiptId!==u.pending?.receiptId&&calls===3,resend.status);
   const ledger=await db.prepare("SELECT state,provider_id FROM budget_mail_deliveries WHERE owner_id=? AND budget_id=? ORDER BY seq").bind(owner,budgetId).all<{state:string;provider_id:string|null}>();
   assert("registro persistente íntegro",ledger.results.map(x=>x.state).join(",")==="sent,verified_not_sent,sent"&&tokenCalls===3);
 }finally{globalThis.fetch=originalFetch;}
 return result;
}
