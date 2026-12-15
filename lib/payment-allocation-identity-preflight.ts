/** Phase 7 preflight only. Does not modify a plan, a payment, a cartola or a database.
 * Classify legacy explicit allocations conservatively, before any item-id migration.
 * A label alone is not proof of historic identity after reordering. Do not guess.
 */
export type IdentityPlan = Readonly<{ownerId:string;patientId:number;budgetId:number;items:readonly Readonly<{label:string;itemId?:string}>[]}>;
export type LegacyAllocation = Readonly<{id:number;ownerId:string;budgetId:number;paymentId:number;itemIndex:number;itemLabel:string;amount:number;itemId?:string|null}>;
export type IdentityPayment = Readonly<{id:number;ownerId:string;patientId:number;budgetId:number|null;amount:number}>;
export type AllocationDecision =
 | {allocationId:number;kind:"verified";itemId:string;amount:number}
 | {allocationId:number;kind:"eligible";itemId:string;amount:number}
 | {allocationId:number;kind:"needs-item-id"|"ambiguous"|"unresolved"|"foreign"|"invalid";amount:number;reason:string};
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(id);
const money=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
const positiveId=(n:unknown)=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
/** Report only ids, reasons and amounts; callers must not log clinical labels or patient names. */
export function simulateAllocationIdentity(plan:IdentityPlan,allocations:readonly LegacyAllocation[],payments:readonly IdentityPayment[]):AllocationDecision[]{
 const results:AllocationDecision[]=[];
 const idCounts=new Map<string,number>();
 for(const item of plan.items)if(validId(item.itemId))idCounts.set(item.itemId,(idCounts.get(item.itemId)??0)+1);
 const counts=new Map<number,number>(), paymentCounts=new Map<number,number>(), sums=new Map<number,number>();
 for(const a of allocations){counts.set(a.id,(counts.get(a.id)??0)+1);if(a.ownerId===plan.ownerId&&a.budgetId===plan.budgetId&&money(a.amount))sums.set(a.paymentId,(sums.get(a.paymentId)??0)+a.amount);}
 for(const p of payments)paymentCounts.set(p.id,(paymentCounts.get(p.id)??0)+1);
 for(const a of allocations){
  const base={allocationId:a.id,amount:a.amount};
  const deny=(kind:"needs-item-id"|"ambiguous"|"unresolved"|"foreign"|"invalid",reason:string)=>results.push({...base,kind,reason});
  if(a.ownerId!==plan.ownerId||a.budgetId!==plan.budgetId){deny("foreign","allocation-scope");continue;}
  const p=payments.find(p=>p.id===a.paymentId);
  if(!p||p.ownerId!==plan.ownerId||p.patientId!==plan.patientId||p.budgetId!==plan.budgetId){deny("foreign","payment-scope-or-missing");continue;}
  if(!positiveId(a.id)||!positiveId(a.paymentId)||counts.get(a.id)!==1||paymentCounts.get(p.id)!==1||!money(a.amount)||!money(p.amount)||!Number.isSafeInteger(sums.get(p.id))||(sums.get(p.id)??0)>p.amount){deny("invalid","payment-or-allocation-amount");continue;}
  if(a.itemId!==undefined&&a.itemId!==null){
   if(!validId(a.itemId)){deny("invalid","malformed-item-id");continue;}
   const count=idCounts.get(a.itemId)??0;
   if(count!==1){deny(count>1?"ambiguous":"unresolved",count>1?"duplicate-item-id":"missing-item-id");continue;}
   results.push({...base,kind:"verified",itemId:a.itemId});continue;
  }
  if(!Number.isSafeInteger(a.itemIndex)||a.itemIndex<0||typeof a.itemLabel!=="string"||!a.itemLabel.trim()){deny("invalid","legacy-index-or-label");continue;}
  const matching=plan.items.map((item,index)=>({item,index})).filter(({item})=>item.label===a.itemLabel);
  if(matching.length>1){deny("ambiguous","homonymous-legacy-items");continue;}
  if(matching.length!==1){deny("unresolved","legacy-item-not-found");continue;}
  const {item,index}=matching[0];
  if(index!==a.itemIndex){deny("unresolved","legacy-index-mismatch");continue;}
  if(item.itemId===undefined||item.itemId===null){deny("needs-item-id","stable-id-not-yet-assigned");continue;}
  if(!validId(item.itemId)){deny("invalid","malformed-target-item-id");continue;}
  if(idCounts.get(item.itemId)!==1){deny("ambiguous","duplicate-target-item-id");continue;}
  results.push({...base,kind:"eligible",itemId:item.itemId});
 }
 return results;
}
