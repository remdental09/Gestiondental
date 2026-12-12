/** No patient data in the proof; the authenticated server renders and compares actual PDF bytes. */
export type BudgetDocumentProof = { issuedAt:string; digest:string };
export type BudgetSendConfirmation = BudgetDocumentProof & {to:string;from:string};
export async function budgetPdfDigest(bytes:Uint8Array):Promise<string> {
  const hash=await crypto.subtle.digest("SHA-256",new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export function readDocumentProof(value:unknown,now=Date.now()):BudgetDocumentProof|null {
  if(!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  if(typeof v.issuedAt!=="string"||typeof v.digest!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v.issuedAt)||! /^[a-f0-9]{64}$/.test(v.digest))return null;
  const t=Date.parse(v.issuedAt);
  if(!Number.isFinite(t)||new Date(t).toISOString()!==v.issuedAt||t>now+60000||t<now-86400000)return null;
  return {issuedAt:v.issuedAt,digest:v.digest};
}
export function readSendConfirmation(value:unknown,now=Date.now()):BudgetSendConfirmation|null {
  const proof=readDocumentProof(value,now);
  if(!proof)return null;
  const v=value as Record<string,unknown>;
  if(typeof v.to!=="string"||typeof v.from!=="string"||!v.to.trim()||!v.from.trim()||v.to.length>320||v.from.length>320)return null;
  return {...proof,to:v.to,from:v.from};
}
export async function verifyBudgetDocument(proof:BudgetDocumentProof,bytes:Uint8Array):Promise<boolean> {
  return proof.digest===await budgetPdfDigest(bytes);
}
export class BudgetDocumentChanged extends Error {
  constructor(){super("El documento o el destinatario cambió desde la revisión. Actualiza la vista previa y confirma nuevamente.");}
}
