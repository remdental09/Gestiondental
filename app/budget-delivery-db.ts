import {mailDb} from "@/app/appointment-mail-db";
import {BUDGET_DELIVERY_TABLE_SQL,BUDGET_DELIVERY_ACTIVE_SQL,BUDGET_DELIVERY_RESERVE_SQL} from "@/lib/budget-delivery-sql";
export class BudgetDeliveryPending extends Error {constructor(){super("Hay un envío de este presupuesto sin confirmar. Verifica la carpeta Enviados de Gmail antes de solicitar otro envío; no se realizó un nuevo envío.");}}
export class BudgetResendChanged extends Error {constructor(){super("La autorización de reenvío ya no corresponde a la última versión enviada. Revisa el documento y destinatario.");}}
async function need(){const db=mailDb();if(!db)throw new Error("La base de datos no está disponible.");await db.prepare(BUDGET_DELIVERY_TABLE_SQL).run();await db.prepare(BUDGET_DELIVERY_ACTIVE_SQL).run();return db;}
export async function pendingBudgetDelivery(owner:string,budgetId:number){const db=await need();return !!await db.prepare("SELECT receipt_id FROM budget_mail_deliveries WHERE owner_id=? AND budget_id=? AND state IN ('reserved','uncertain') LIMIT 1").bind(owner,budgetId).first();}
export async function reserveBudgetDelivery(owner:string,patientId:number,budgetId:number,documentKey:string,pdfDigest:string,resendOf?:string){
 const db=await need(),receipt=crypto.randomUUID(),previous=resendOf??"",now=new Date().toISOString();
 const row=await db.prepare(BUDGET_DELIVERY_RESERVE_SQL).bind(owner,patientId,budgetId,receipt,documentKey,pdfDigest,previous,now,now,owner,budgetId,previous,previous,owner,patientId,budgetId,documentKey).first<{receipt_id:string}>();
 if(row?.receipt_id===receipt)return {receiptId:receipt,replayed:false};
 if(await pendingBudgetDelivery(owner,budgetId))throw new BudgetDeliveryPending();
 const prior=await (previous?db.prepare("SELECT receipt_id,state FROM budget_mail_deliveries WHERE owner_id=? AND patient_id=? AND budget_id=? AND document_key=? AND previous_id=?").bind(owner,patientId,budgetId,documentKey,previous):db.prepare("SELECT receipt_id,state FROM budget_mail_deliveries WHERE owner_id=? AND patient_id=? AND budget_id=? AND document_key=? AND state='sent' ORDER BY seq DESC LIMIT 1").bind(owner,patientId,budgetId,documentKey)).first<{receipt_id:string;state:string}>();
 if(prior?.state==="sent")return {receiptId:prior.receipt_id,replayed:true};
 throw new BudgetResendChanged();
}
export async function settleBudgetDelivery(owner:string,receipt:string,state:"sent"|"uncertain",providerId:string|null){
 const db=await need();const row=await db.prepare("UPDATE budget_mail_deliveries SET state=?,provider_id=?,updated_at=? WHERE owner_id=? AND receipt_id=? AND state='reserved' RETURNING receipt_id").bind(state,providerId,new Date().toISOString(),owner,receipt).first<{receipt_id:string}>();
 if(row?.receipt_id!==receipt)throw new BudgetDeliveryPending();
}
