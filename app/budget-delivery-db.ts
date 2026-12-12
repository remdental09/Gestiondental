import {mailDb} from "@/app/appointment-mail-db";
import {BUDGET_DELIVERY_TABLE_SQL,BUDGET_DELIVERY_ACTIVE_SQL,BUDGET_DELIVERY_RESERVE_SQL} from "@/lib/budget-delivery-sql";
export type PendingBudgetDelivery={receiptId:string;state:"reserved"|"uncertain";createdAt:string;canReconcile:boolean};
export class BudgetDeliveryPending extends Error {constructor(public readonly pending?:PendingBudgetDelivery){super("Hay un envío de este presupuesto sin confirmar. Verifica la carpeta Enviados de Gmail antes de solicitar otro envío; no se realizó un nuevo envío.");}}
export class BudgetResendChanged extends Error {constructor(){super("La autorización de reenvío ya no corresponde a la última versión enviada. Revisa el documento y destinatario.");}}
export class BudgetResendRequired extends Error {constructor(public readonly receiptId:string){super("El profesional verificó que el envío anterior no se realizó. Confirma manualmente un nuevo envío del documento revisado.");}}
async function need(){const db=mailDb();if(!db)throw new Error("La base de datos no está disponible.");await db.prepare(BUDGET_DELIVERY_TABLE_SQL).run();await db.prepare(BUDGET_DELIVERY_ACTIVE_SQL).run();return db;}
const staleCutoff=()=>new Date(Date.now()-10*60000).toISOString();
export async function pendingBudgetDelivery(owner:string,budgetId:number):Promise<PendingBudgetDelivery|null>{const db=await need();const row=await db.prepare("SELECT receipt_id,state,created_at,updated_at FROM budget_mail_deliveries WHERE owner_id=? AND budget_id=? AND state IN ('reserved','uncertain') LIMIT 1").bind(owner,budgetId).first<{receipt_id:string;state:"reserved"|"uncertain";created_at:string;updated_at:string}>();return row?{receiptId:row.receipt_id,state:row.state,createdAt:row.created_at,canReconcile:row.state==="uncertain"||row.updated_at<=staleCutoff()}:null;}
export async function reserveBudgetDelivery(owner:string,patientId:number,budgetId:number,documentKey:string,pdfDigest:string,resendOf?:string){
 const db=await need(),receipt=crypto.randomUUID(),previous=resendOf??"",now=new Date().toISOString();
 const row=await db.prepare(BUDGET_DELIVERY_RESERVE_SQL).bind(owner,patientId,budgetId,receipt,documentKey,pdfDigest,previous,now,now,owner,budgetId,previous,previous,owner,patientId,budgetId,documentKey).first<{receipt_id:string}>();
 if(row?.receipt_id===receipt)return {receiptId:receipt,replayed:false,manualVerified:false};
 const pending=await pendingBudgetDelivery(owner,budgetId);if(pending)throw new BudgetDeliveryPending(pending);
 const prior=await (previous?db.prepare("SELECT receipt_id,state FROM budget_mail_deliveries WHERE owner_id=? AND patient_id=? AND budget_id=? AND document_key=? AND previous_id=?").bind(owner,patientId,budgetId,documentKey,previous):db.prepare("SELECT receipt_id,state FROM budget_mail_deliveries WHERE owner_id=? AND patient_id=? AND budget_id=? AND document_key=? AND state IN ('sent','verified_sent','verified_not_sent') ORDER BY seq DESC LIMIT 1").bind(owner,patientId,budgetId,documentKey)).first<{receipt_id:string;state:string}>();
 if(prior?.state==="sent"||prior?.state==="verified_sent")return {receiptId:prior.receipt_id,replayed:true,manualVerified:prior.state==="verified_sent"};
 if(prior?.state==="verified_not_sent")throw new BudgetResendRequired(prior.receipt_id);
 throw new BudgetResendChanged();
}
export async function settleBudgetDelivery(owner:string,receipt:string,state:"sent"|"uncertain",providerId:string|null){
 const db=await need();const row=await db.prepare("UPDATE budget_mail_deliveries SET state=?,provider_id=?,updated_at=? WHERE owner_id=? AND receipt_id=? AND state='reserved' RETURNING receipt_id").bind(state,providerId,new Date().toISOString(),owner,receipt).first<{receipt_id:string}>();
 if(row?.receipt_id!==receipt)throw new BudgetDeliveryPending();
}
/** A deliberate human reconciliation is not a provider receipt, and cannot release a fresh in-flight send. */
export async function reconcileBudgetDelivery(owner:string,patientId:number,budgetId:number,receipt:string,actor:string,resolution:"sent"|"not_sent"){
 const db=await need(),now=new Date().toISOString(),state=resolution==="sent"?"verified_sent":"verified_not_sent";
 const row=await db.prepare("UPDATE budget_mail_deliveries SET state=?,reconciled_by=?,reconciled_at=?,updated_at=? WHERE owner_id=? AND patient_id=? AND budget_id=? AND receipt_id=? AND (state='uncertain' OR (state='reserved' AND updated_at<=?)) RETURNING receipt_id").bind(state,actor,now,now,owner,patientId,budgetId,receipt,staleCutoff()).first<{receipt_id:string}>();
 if(row?.receipt_id!==receipt)throw new BudgetResendChanged();
 return {resolved:true,state,receiptId:receipt};
}
