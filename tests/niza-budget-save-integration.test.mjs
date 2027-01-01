import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { BUDGET_DRAFTS_DDL } from "../lib/budget-draft-engine.ts";
import { runDraftOperation } from "../lib/budget-draft-service.ts";
import { normalizeBudgetItems, withBudgetItemIds } from "../lib/budget-plans.ts";
import { runBudgetSave } from "../lib/niza-budget-save.ts";

// SQLite aislado, con el esquema real del motor y adaptador D1. El persist clínico es ficticio.
// No se abre SpeakDent, ni se usa D1 de producción, ni se inserta una ficha real.
function fixture() {
  const sql=new DatabaseSync(":memory:");
  const db={prepare(query){
    const stmt=sql.prepare(query);
    const bound=(values)=>({
      first:async()=>stmt.get(...values)??null,
      all:async()=>({results:stmt.all(...values)}),
      run:async()=>({meta:{changes:Number(stmt.run(...values).changes)}}),
      bind:(...args)=>bound(args),
    });
    return bound([]);
  }};
  for(const ddl of BUDGET_DRAFTS_DDL)sql.exec(ddl);
  sql.exec("CREATE TABLE saved(id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT UNIQUE NOT NULL, patient_id INTEGER, title TEXT, items TEXT)");
  let writes=0;
  const readBudget=async id=>{
    const row=sql.prepare("SELECT * FROM saved WHERE id=?").get(id);
    return row?{id:row.id,patientId:row.patient_id,title:row.title,items:JSON.parse(row.items),parentBudgetId:null}:null;
  };
  const ctx={db,owner:{space:"ficticia",user:"profesional"},patient:async id=>id===7?{id,name:"Ficha ficticia"}:null,
    budgetSource:async()=>null,hasPayments:async()=>false,readBudget,persist:async input=>{
      if(input.action==="resolveBudgetCreation"){
        const row=sql.prepare("SELECT id FROM saved WHERE request_id=?").get(input.creationRequestId);
        return {status:200,body:row?{creationStatus:"committed",budget:{id:row.id}}:{creationStatus:"missing"}};
      }
      assert.equal(input.action,"addBudget");writes++;
      const items=withBudgetItemIds(normalizeBudgetItems(input.items,input.allowUndefinedValues===true));
      const row=sql.prepare("INSERT INTO saved(request_id,patient_id,title,items) VALUES(?,?,?,?) ON CONFLICT(request_id) DO NOTHING RETURNING id").get(input.creationRequestId,input.patientId,input.title,JSON.stringify(items))??sql.prepare("SELECT id FROM saved WHERE request_id=?").get(input.creationRequestId);
      return {status:201,body:{budget:{id:row.id}}};
    }};
  const handler=async(name,args,approved)=>{
    if(name==="get_budget_draft")return runDraftOperation("get",args,ctx);
    assert.equal(name,"save_budget_draft");assert.equal(approved,true);
    return runDraftOperation("save",args,ctx);
  };
  return {sql,ctx,handler,writes:()=>writes,count:()=>sql.prepare("SELECT COUNT(*) AS n FROM saved").get().n};
}
test("primer borrador nuevo listo: guardar desde el mismo ejecutor de voz y texto crea y verifica un solo folio",async()=>{
  for(const [channel,command] of [["voz","Termínalo"],["texto","Guárdalo"]]){
    const f=fixture();
    try{
      const created=await runDraftOperation("create",{patientId:7,channel},f.ctx);
      const edit=await runDraftOperation("edit",{draftId:created.draftId,revision:created.revision,operation:"add",row:{label:"Prestación ficticia",priceInput:"$85.000"}},f.ctx);
      assert.equal(edit.ok,true,JSON.stringify(edit));assert.equal(edit.status,"ready");
      const options={text:()=>command,supplied:{},activePatient:7,handler:f.handler,current:()=>true,confirmed:false,offerConfirmation:()=>{throw Error("La orden directa no requiere otra pregunta");}};
      const saved=await runBudgetSave(options);
      assert.equal(saved.saved,true,JSON.stringify(saved));assert.equal(saved.verified,true,JSON.stringify(saved));
      assert.equal(saved.totals.total,85000);assert.equal(f.count(),1);assert.equal(f.writes(),1);
      const reread=await runDraftOperation("get",{draftId:created.draftId},f.ctx);
      assert.equal(reread.status,"saved");assert.equal(reread.savedBudgetId,saved.budgetId);
      const repeated=await runBudgetSave({...options,supplied:{draftId:created.draftId}});
      assert.equal(repeated.budgetId,saved.budgetId);assert.equal(f.count(),1);assert.equal(f.writes(),1);
    }finally{f.sql.close();}
  }
});
