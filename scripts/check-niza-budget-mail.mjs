import {BudgetMailHandoff} from "../lib/niza-budget-coordinator.ts";
import {BudgetAnnouncements} from "../lib/niza-receipts.ts";

// Secuencia de diagnóstico reproducida con datos sintéticos, sin red ni fichas.
export function checkBudgetMail(){
  const handoff=new BudgetMailHandoff(), announcements=new BudgetAnnouncements();
  const context={scope:1,pause:0,turn:1,patient:7};
  const saved={patientId:7,budgetId:41,draftId:"test",verified:true,saved:true};
  handoff.remember("make_budget",saved,{patientId:7},context);
  context.turn++;
  const order="Envíalo al correo del paciente";
  const run=(name,args={})=>handoff.route(name,args,order,context);
  run("select_engine",{engine:"gestion"});
  run("manage_clinic_operations",{action:"list"});
  run("select_engine",{engine:"presupuestos"});
  const results=Array.from({length:12},()=>run("list_patient_budgets",{patientId:7}));
  const target=results[0];
  announcements.observe(context.turn,"prepare_budget_email",'{"prepared":true}',target);
  return {target,stops:results.filter(r=>r==="stop").length,
    drafts:run("list_budget_drafts"),reply:announcements.reply(context.turn,"Ya se envió el presupuesto.")};
}
