/** Read-only reconciliation. Alternatives are never added together. */
export type AdminPlan = { id:number; title:string; status:string; alternative:boolean; total:number|null };
export type AdminPaymentGroup = { budgetId:number|null; count:number; amount:number };
export function validAdminDay(value:unknown): value is string {
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+"T12:00:00Z");
 return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function reconcileAdminPlans(plans:AdminPlan[], groups:AdminPaymentGroup[]|null, truncated=false) {
 const byId=new Map<number,AdminPaymentGroup>();
 if(groups)for(const group of groups)if(group.budgetId!==null)byId.set(group.budgetId,group);
 const rows=plans.map(plan=>{
  const paid=groups===null?null:(byId.get(plan.id)?.amount??0);
  const balance=paid===null||plan.total===null?null:Math.max(0,plan.total-paid);
  const excess=paid===null||plan.total===null?null:Math.max(0,paid-plan.total);
  return {...plan,paid,balance,excess,paymentCount:groups===null?null:(byId.get(plan.id)?.count??0)};
 });
 const ids=new Set(plans.map(p=>p.id));
 const unassigned=groups===null?null:groups.filter(g=>g.budgetId===null).reduce((a,g)=>({count:a.count+g.count,amount:a.amount+g.amount}),{count:0,amount:0});
 const unmatched=groups===null||truncated?null:groups.filter(g=>g.budgetId!==null&&!ids.has(g.budgetId)).map(g=>({...g}));
 return {plans:rows,unassigned,unmatched,plansTruncated:truncated,paymentsAvailable:groups!==null};
}
