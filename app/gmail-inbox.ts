import { env } from "cloudflare:workers";
import PostalMime from "postal-mime";
import { normalizeEmail } from "@/lib/email-login";
import { aiWithinLimit, trackAi } from "@/app/ai-guard";
import { readReportWithAi, type ReportAiEnv } from "@/app/report-ai";
import { checkUploadQuota, type QuotaDb } from "@/lib/space-quota";
import { INBOX_MAX_PENDING, pickInboxFiles, type InboxFile } from "@/lib/inbound-mail";
import { acceptedGmailReading, clinicalAttachmentCandidate, gmailClinicalQuery, gmailDecode, inboxDigest, inboxWindow, nextInboxWindow, GMAIL_IMPORT_PAGE, GMAIL_MAX_MESSAGE_BYTES } from "@/lib/gmail-inbox";
import type { ReportReading } from "@/lib/report-reading";

type ImportEnv = ReportAiEnv & {DB:D1Database; BUCKET:R2Bucket; GMAIL_INBOX_IMPORT_ENABLED?:string};
const bindings=()=>env as unknown as ImportEnv;
export const gmailInboxEnabled=()=>bindings().GMAIL_INBOX_IMPORT_ENABLED==="1";
type Connection={owner_id:string;google_sub:string;google_email:string;refresh_token_ciphertext:string;generation:string;activated_at:number;scan_from:number;scan_until:number;page_token:string;last_run_at:string;last_result:string;lease_id:string;lease_until:number};
type Lease=Connection & {lease_id:string};
const epoch=()=>Math.floor(Date.now()/1000);
const stamp=()=>new Date().toISOString();
const db=()=>bindings().DB;
const safeStatus = new Set(["Al día","Pendiente: más documentos por revisar","Sin espacio en la bandeja","Límite de lectura IA","No se pudo clasificar un documento; se reintentará","Vuelve a conectar Gmail","Falta permiso de lectura de Gmail","No se pudo conectar a Gmail","Gmail temporalmente no disponible","Importación pausada","No se pudo guardar un documento"]);
const knownStatus=(error:unknown)=>error instanceof Error&&safeStatus.has(error.message)?error.message:"Gmail temporalmente no disponible";

export async function saveGmailInboxConnection(ownerId:string,sub:string,email:string,ciphertext:string){
  if(!gmailInboxEnabled())throw new Error("Importación pausada");
  const address=normalizeEmail(email);
  if(!address || !sub || !ciphertext)throw new Error("Cuenta Gmail inválida");
  const now=epoch();
  // Reconnect the same account without backfilling; switching accounts starts a new scan.
  await db().prepare("INSERT INTO gmail_inbox_connections(owner_id,google_sub,google_email,refresh_token_ciphertext,generation,activated_at,scan_from) VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET google_sub=excluded.google_sub,google_email=excluded.google_email,refresh_token_ciphertext=excluded.refresh_token_ciphertext,generation=excluded.generation,activated_at=CASE WHEN google_sub=excluded.google_sub THEN activated_at ELSE excluded.activated_at END,scan_from=CASE WHEN google_sub=excluded.google_sub THEN scan_from ELSE excluded.scan_from END,scan_until=0,page_token='',lease_id='',lease_until=0,last_result='',last_run_at=''").bind(ownerId,sub,address,ciphertext,crypto.randomUUID(),now,now).run();
}
export async function gmailInboxStatus(ownerId:string){
  const enabled=gmailInboxEnabled();
  const row=await db().prepare("SELECT google_email,activated_at,last_run_at,last_result FROM gmail_inbox_connections WHERE owner_id=?").bind(ownerId).first<{google_email:string;activated_at:number;last_run_at:string;last_result:string}>();
  return {available:enabled,connected:!!row,email:row?.google_email??null,activatedAt:row?.activated_at??null,lastRun:row?.last_run_at??"",lastResult:row?.last_result??""};
}
export async function disconnectGmailInbox(ownerId:string){
  // Do not revoke the whole Google grant: it may include the separately connected sending account.
  // Delete the import credential immediately, invalidate all in-flight leases and leave imported clinical files untouched.
  await db().prepare("DELETE FROM gmail_inbox_connections WHERE owner_id=?").bind(ownerId).run();
}
async function current(row:Lease){
  return gmailInboxEnabled() && !!await db().prepare("SELECT 1 AS ok FROM gmail_inbox_connections WHERE owner_id=? AND generation=? AND lease_id=? AND lease_until>?").bind(row.owner_id,row.generation,row.lease_id,epoch()).first();
}
async function mustBeCurrent(row:Lease){if(!await current(row))throw new Error("Importación pausada");}
async function acquire(ownerId:string):Promise<Lease|null>{
  const lease=crypto.randomUUID(), now=epoch();
  const won=await db().prepare("UPDATE gmail_inbox_connections SET lease_id=?,lease_until=?,last_run_at=? WHERE owner_id=? AND lease_until<=?").bind(lease,now+600,stamp(),ownerId,now).run();
  if(won.meta.changes!==1)return null;
  return db().prepare("SELECT * FROM gmail_inbox_connections WHERE owner_id=? AND lease_id=?").bind(ownerId,lease).first<Lease>();
}
async function api<T>(token:string,path:string,params:Record<string,string>={}):Promise<T>{
  const url=new URL("https://gmail.googleapis.com/gmail/v1/users/me/"+path);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  const res=await fetch(url,{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(15000)});
  if(res.status===401||res.status===403)throw new Error("Vuelve a conectar Gmail");
  if(res.status===404)throw new Error("Mensaje no disponible");
  if(!res.ok)throw new Error("Gmail temporalmente no disponible");
  return res.json() as Promise<T>;
}
type Msg={id?:string;internalDate?:string;labelIds?:string[];sizeEstimate?:number;raw?:string};
const validId=(value:unknown):value is string=>typeof value==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
const blockedLabels=new Set(["SPAM","TRASH","SENT","DRAFT"]);
async function seen(row:Lease,key:string){
  return !!await db().prepare("SELECT 1 AS ok FROM gmail_inbox_seen WHERE owner_id=? AND message_key=?").bind(row.owner_id,key).first();
}
async function markSeen(row:Lease,key:string){
  await db().prepare("INSERT OR IGNORE INTO gmail_inbox_seen(owner_id,message_key,processed_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM gmail_inbox_connections WHERE owner_id=? AND generation=? AND lease_id=? AND lease_until>?)").bind(row.owner_id,key,stamp(),row.owner_id,row.generation,row.lease_id,epoch()).run();
}
async function saveFile(row:Lease,messageKey:string,digest:string,file:InboxFile,reading:ReportReading,sender:string,subject:string,date:string){
  await mustBeCurrent(row);
  const b=bindings(), owner=row.owner_id, objectKey="inbox/"+owner+"/"+crypto.randomUUID();
  if(await b.DB.prepare("SELECT 1 AS ok FROM gmail_inbox_files WHERE owner_id=? AND digest=?").bind(owner,digest).first())return false;
  const pending=await b.DB.prepare("SELECT COUNT(*) AS n FROM report_inbox WHERE owner_id=?").bind(owner).first<{n:number}>();
  if((pending?.n??0)>=INBOX_MAX_PENDING || await checkUploadQuota(b.DB as unknown as QuotaDb,owner,file.bytes.length))throw new Error("Sin espacio en la bandeja");
  await b.BUCKET.put(objectKey,file.bytes,{httpMetadata:{contentType:file.contentType}});
  try{
    // Both records commit atomically; the generation and lease prevent stale jobs writing after disconnect/reconnect.
    const result=await b.DB.batch([
      b.DB.prepare("INSERT INTO report_inbox(owner_id,message_id,from_email,subject,object_key,name,content_type,size,received_at,read_status,doc_kind,patient_name,center,radiologist,report_date,exam_date,exam,patient_rut,summary,mail_body,mail_date) SELECT ?,?,?,?,?,?,?,?,?,'leido',?,?,?,?,?,?,?,?,?,'',? WHERE EXISTS(SELECT 1 FROM gmail_inbox_connections WHERE owner_id=? AND generation=? AND lease_id=? AND lease_until>?) AND NOT EXISTS(SELECT 1 FROM gmail_inbox_files WHERE owner_id=? AND digest=?) AND (SELECT COUNT(*) FROM report_inbox WHERE owner_id=?)<?")
        .bind(owner,messageKey,sender,subject,objectKey,file.name,file.contentType,file.bytes.length,stamp(),reading.tipoDocumento,reading.paciente,reading.centro,reading.radiologo,reading.fechaInforme,reading.fechaExamen,reading.examen,reading.rut,reading.resumen,date,owner,row.generation,row.lease_id,epoch(),owner,digest,owner,INBOX_MAX_PENDING),
      b.DB.prepare("INSERT INTO gmail_inbox_files(owner_id,digest,object_key,imported_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM report_inbox WHERE owner_id=? AND object_key=?)").bind(owner,digest,objectKey,stamp(),owner,objectKey)
    ]);
    if(result[0].meta.changes===1)return true;
  }catch{
    // Ambiguous network result: don't delete a referenced object or repeat the write.
    const exists=await b.DB.prepare("SELECT 1 AS ok FROM report_inbox WHERE owner_id=? AND object_key=?").bind(owner,objectKey).first().catch(()=>null);
    if(exists)return true;
    // Leave object on uncertain commit (orphan cleanup can reconcile); no false success.
    throw new Error("No se pudo guardar un documento");
  }
  await b.BUCKET.delete(objectKey);
  await mustBeCurrent(row);
  if(await b.DB.prepare("SELECT 1 AS ok FROM gmail_inbox_files WHERE owner_id=? AND digest=?").bind(owner,digest).first())return false;
  throw new Error("Sin espacio en la bandeja");
}
async function processMessage(row:Lease,token:string,id:string,from:number,until:number,deadline:number){
  const key=await inboxDigest(row.google_sub+":"+id);
  if(await seen(row,key))return 0;
  await mustBeCurrent(row);
  let meta:Msg;
  try{meta=await api<Msg>(token,"messages/"+encodeURIComponent(id),{format:"metadata",fields:"id,internalDate,labelIds,sizeEstimate"});}
  catch(e){if(e instanceof Error&&e.message==="Mensaje no disponible"){await markSeen(row,key);return 0;}throw e;}
  const dateSeconds=Math.floor(Number(meta.internalDate)/1000);
  if(!Number.isSafeInteger(dateSeconds)||dateSeconds<row.activated_at||dateSeconds<from||dateSeconds>=until||meta.labelIds?.some(l=>blockedLabels.has(l)))return 0;
  if(!meta.sizeEstimate || meta.sizeEstimate>GMAIL_MAX_MESSAGE_BYTES){await markSeen(row,key);return 0;}
  const message=await api<Msg>(token,"messages/"+encodeURIComponent(id),{format:"raw",fields:"raw"});
  if(!message.raw||message.raw.length>Math.ceil(GMAIL_MAX_MESSAGE_BYTES*4/3)+8){await markSeen(row,key);return 0;}
  const raw=gmailDecode(message.raw);
  if(raw.length>GMAIL_MAX_MESSAGE_BYTES){await markSeen(row,key);return 0;}
  const parsed=await PostalMime.parse(raw);
  const sender=normalizeEmail(parsed.from?.address)??"";
  const subject=(parsed.subject??"").replace(/\s+/g," ").trim().slice(0,200);
  // The message body is used transiently for local filtering only; it is never sent to AI or saved.
  const body=(parsed.text??"").slice(0,3000);
  const files=pickInboxFiles(parsed.attachments,{skipSignatureImages:true});
  let imported=0;
  for(const file of files){
    if(!clinicalAttachmentCandidate(file.name,subject,body))continue;
    const digest=await inboxDigest(file.bytes);
    if(await db().prepare("SELECT 1 AS ok FROM gmail_inbox_files WHERE owner_id=? AND digest=?").bind(row.owner_id,digest).first())continue;
    if(Date.now()>deadline)throw new Error("Pendiente: más documentos por revisar");
    await mustBeCurrent(row);
    if(!await aiWithinLimit(row.owner_id,"text",row.google_email))throw new Error("Límite de lectura IA");
    await trackAi(row.owner_id,{calls:1});
    // Only candidate attachment and filename are sent for classification, never the inbox or full email.
    const result=await readReportWithAi(bindings(),file.bytes,file.contentType,AbortSignal.timeout(30000),{subject:"",fileName:file.name,body:"",date:""},true);
    await trackAi(row.owner_id,{calls:0,inputTokens:result.inputTokens,outputTokens:result.outputTokens});
    if(!result.reading)throw new Error("No se pudo clasificar un documento; se reintentará");
    if(!acceptedGmailReading(result.reading,file.contentType))continue;
    const saved=await saveFile(row,key,digest,file,result.reading,sender,subject,new Date(dateSeconds*1000).toISOString().slice(0,10));
    if(saved)imported++;
  }
  await markSeen(row,key);
  return imported;
}
export async function importGmailForOwner(ownerId:string){
  if(!gmailInboxEnabled())return {ok:false,detail:"Importación pausada",imported:0};
  const row=await acquire(ownerId);
  if(!row)return {ok:false,detail:"Sin conexión o importación en curso",imported:0};
  let imported=0,detail="Al día",ok=true;
  try{
    const now=epoch(),window=inboxWindow(row.scan_from,row.activated_at,row.scan_until,now);
    if(window){
      const {gmailInboxAccessToken}=await import("@/app/drive-oauth");
      const token=await gmailInboxAccessToken(ownerId,row.refresh_token_ciphertext);
      await mustBeCurrent(row);
      const {from,until}=window;
      // Stable scan bounds persist across pages; restart a page safely after interruption.
      await db().prepare("UPDATE gmail_inbox_connections SET scan_until=? WHERE owner_id=? AND generation=? AND lease_id=?").bind(until,ownerId,row.generation,row.lease_id).run();
      const params={q:gmailClinicalQuery(from,until),maxResults:String(GMAIL_IMPORT_PAGE),fields:"messages(id),nextPageToken",...(row.page_token?{pageToken:row.page_token}:{})};
      const page=await api<{messages?:{id?:string}[];nextPageToken?:string}>(token,"messages",params);
      const deadline=Date.now()+90000;
      for(const msg of page.messages??[])if(validId(msg.id))imported+=await processMessage(row,token,msg.id,from,until,deadline);
      const next=page.nextPageToken??"";
      await mustBeCurrent(row);
      if(next){
        await db().prepare("UPDATE gmail_inbox_connections SET page_token=? WHERE owner_id=? AND generation=? AND lease_id=?").bind(next,ownerId,row.generation,row.lease_id).run();
        detail="Pendiente: más documentos por revisar";
      }else{
        await db().prepare("UPDATE gmail_inbox_connections SET scan_from=?,scan_until=0,page_token='' WHERE owner_id=? AND generation=? AND lease_id=?").bind(nextInboxWindow(from,until,row.activated_at,now),ownerId,row.generation,row.lease_id).run();
      }
    }
  }catch(e){detail=knownStatus(e);ok=false;}
  finally{
    await db().prepare("UPDATE gmail_inbox_connections SET last_result=?,last_run_at=?,lease_id='',lease_until=0 WHERE owner_id=? AND generation=? AND lease_id=?").bind(detail,stamp(),ownerId,row.generation,row.lease_id).run();
  }
  return {ok,detail,imported};
}
/** Fair, bounded batch; jobs continue when the browser is closed. */
export async function runGmailInboxImport(){
  if(!gmailInboxEnabled())return [];
  const rows=await db().prepare("SELECT owner_id FROM gmail_inbox_connections WHERE lease_until<=? ORDER BY last_run_at ASC,owner_id ASC LIMIT 3").bind(epoch()).all<{owner_id:string}>();
  return Promise.all(rows.results.map(row=>importGmailForOwner(row.owner_id).catch(()=>({ok:false,detail:"Gmail temporalmente no disponible",imported:0}))));
}
