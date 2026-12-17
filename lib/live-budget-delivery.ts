/** The visible PDF dialog is the only source of a voice email confirmation. */
export const liveBudgetDeliveryNames=new Set(["preview_budget_pdf","prepare_budget_email","send_budget_email","close_budget_preview","output_budget_pdf"]);
export type BudgetVoiceDeliveryHandler={patientId:number;budgetId:number;run:(name:string,args:Record<string,unknown>,approved:boolean)=>Promise<Record<string,unknown>>};
let current:BudgetVoiceDeliveryHandler|null=null;
export function registerBudgetDelivery(handler:BudgetVoiceDeliveryHandler){current=handler;return ()=>{if(current===handler)current=null;};}
export async function waitBudgetDelivery(patientId:number,budgetId:number,active:()=>boolean,timeoutMs=6000){
 const end=Date.now()+timeoutMs;
 while(active()&&Date.now()<end){
  if(current?.patientId===patientId&&current.budgetId===budgetId)return current;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 return null;
}
export type BudgetVoiceMailReview={id:string;mode:string;digest:string;issuedAt:string;to:string;from:string;expires:number;requestToken:number};
export function matchesBudgetMailReview(review:BudgetVoiceMailReview|null,expected:{id:unknown;mode:string;digest:string;issuedAt:string;to:string;from:string;requestToken:number},now=Date.now()){
 return !!review&&review.expires>now&&review.id===expected.id&&review.mode===expected.mode&&review.digest===expected.digest&&review.issuedAt===expected.issuedAt&&review.to===expected.to&&review.from===expected.from&&review.requestToken===expected.requestToken;
}
