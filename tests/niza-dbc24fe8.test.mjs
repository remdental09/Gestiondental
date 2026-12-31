import assert from "node:assert/strict";
import test from "node:test";
import {matchesDraftWindow,draftDisplayBlock,detachEditor} from "../lib/niza-window-proof.ts";
import {classify} from "../lib/niza-operations.ts";
import {budgetDiagnostic} from "../lib/niza-budget-diagnostic.ts";

test("dbc24fe8: volver a mostrar solo el editor de esta ficha y este borrador",()=>{
  const origin={scope:"a",patientId:1,editorKey:"editor",mode:"budget",budgetId:null,parentId:null};
  const shown={editorKey:"editor",patientId:1,draftId:"actual"};
  const same=(target,scope="a",patient=1,local=shown)=>matchesDraftWindow(origin,local,target,scope,patient,undefined);
  assert.ok(same({}));
  assert.ok(same({draftId:"actual"}));
  assert.ok(same({patientId:1}));
  assert.ok(!same({patientId:2}));
  assert.ok(!same({draftId:"otro"}));
  assert.ok(!same({},"b"));
  assert.ok(!same({},"a",2));
  assert.ok(!same({},"a",1,{...shown,editorKey:"otro"}));
  assert.ok(!same({draftId:"actual"},"a",1,null));
});
test("dbc24fe8: la ejecución sin comprobación visual no certifica el cierre",()=>{
  for(const tool of ["close_budget_preview","close_window"]){
    assert.notEqual(classify(tool,{ok:true,closed:true},[]),"verified");
    assert.equal(classify(tool,{ok:true,closed:true,visualVerified:true},[]),"verified");
    assert.notEqual(classify(tool,{ok:false,closed:false,visualVerified:false},[]),"verified");
  }
  assert.equal(classify("show_budget_draft",{ok:true,shown:true,visualVerified:true},[]),"verified");
  for(const reason of ["preview_still_open","editor_not_visible","other_window_open","preview_open","draft_read_failed"])
    assert.equal(budgetDiagnostic({reason}).kind,reason);
});

test("dbc24fe8: tras cancelar se puede retomar lo editable, nunca un folio cerrado",()=>{
  const origin={scope:"a",patientId:1,editorKey:"old",mode:"budget",budgetId:null,parentId:null};
  const shown={editorKey:"old",patientId:1,draftId:"draft"};
  const ref={current:shown};
  const released=detachEditor(origin,ref);
  assert.equal(ref.current,null);
  assert.deepEqual(released,{scope:"a",patientId:1,draftId:"draft"});
  assert.ok(matchesDraftWindow({...origin,editorKey:"new"},{...shown,editorKey:"new"},released,"a",1,null));
  assert.equal(detachEditor({...origin,patientId:2},{current:shown}),undefined);
  for(const status of ["ready","draft","editing","error"])assert.equal(draftDisplayBlock(status),null);
  for(const status of ["saved","discarded","saving","uncertain"])assert.equal(draftDisplayBlock(status).reason,"locked_"+status);
  assert.equal(draftDisplayBlock(undefined).shown,false);
});
