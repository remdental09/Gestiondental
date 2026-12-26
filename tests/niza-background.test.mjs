import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {independentCatalog,backgroundRead,readOnlyCall,sharedReads} from "../lib/niza-background.ts";
import {engineForOrder} from "../lib/niza-order-guide.ts";
import {inEngine,engineTools,NIZA_ENGINES} from "../lib/niza-engines.ts";
import {classify} from "../lib/niza-operations.ts";
import {MobileRecordScope} from "../lib/live-screen.ts";
import {isMobilePhoneBrowser} from "../lib/live-call-interruption.ts";
import {mobileToolProgress,mobileToolResult} from "../lib/live-mobile-progress.ts";
import {routeLiveContext} from "../lib/live-context-route.ts";
import {SPEAKDENT_SECTIONS} from "../lib/speakdent-map.ts";
import {liveBudgetFunctions} from "../lib/live-budget.ts";

const name="search_budget_tariffs";
const open=JSON.stringify({section:"Aranceles"});
for(const ua of ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)","Mozilla/5.0 (Linux; Android 15) Chrome Mobile"]){
 test(ua+" consulta desde cualquier motor sin navegación",async()=>{
  const mobile=isMobilePhoneBrowser(ua);
  for(const e of NIZA_ENGINES){
   assert.ok(engineTools(liveBudgetFunctions,e).some(t=>t.name===name));
   assert.ok(inEngine("manage_clinic_operations",e));
   for(const read of sharedReads){
    const args={action:"read",readTool:read,readArgs:{}};
    assert.equal(backgroundRead("manage_clinic_operations",JSON.stringify(args),mobile,"consulta").name,read);
   }
   assert.equal(backgroundRead("manage_clinic_operations",JSON.stringify({action:"read",readTool:"save_budget_draft",readArgs:{}}),mobile,"consulta"),undefined);
   assert.deepEqual(engineTools([],e),[]);
  }
  for(const s of ["Lee mis aranceles","¿Cuánto cuesta una corona de zirconio?","Lista mis prestaciones","Dime el precio de una limpieza","Lee los precios de endodoncia"]){
   assert.equal(engineForOrder(s),"presupuestos");
   const action=backgroundRead("open_section",open,mobile,s);
   assert.equal(action.name,name);
   assert.equal(await routeLiveContext(action.name,JSON.parse(action.arguments),{allowPresentation:false,navigate:()=>assert.fail("navegó")}),null);
  }
  assert.ok(inEngine(name,engineForOrder("¿Y una resina?")));
  for(const section of SPEAKDENT_SECTIONS){
   const read=backgroundRead("open_section",JSON.stringify({section:section.id}),mobile,"Consulta los datos");
   assert.ok(read,section.id);
   assert.ok(read.name===name||["list","capabilities"].includes(JSON.parse(read.arguments).action));
  }
  assert.equal(backgroundRead("open_section",open,mobile,"Muéstrame los aranceles"),undefined);
  assert.equal(backgroundRead("manage_clinic_operations",'{"area":"aranceles","action":"list"}',mobile,"lee").name,name);
  assert.equal(backgroundRead("manage_clinic_operations",'{"area":"aranceles","action":"apply"}',mobile,"cambia"),undefined);
  assert.equal(backgroundRead("open_section",open,false,"Lee aranceles"),undefined);
  assert.equal(readOnlyCall("save_budget_draft",{}),false);
  assert.equal(readOnlyCall("manage_patient_finance",{action:"apply"}),false);
  const scope=new MobileRecordScope();scope.accept(2,5);
  for(const tool of ["review_clinical_alerts","consult_patient_sequence","consult_specialty_record"]){
   assert.ok(scope.resolve(tool,{patientId:1},5,1).problem);
   assert.equal(scope.resolve(tool,{},5,1).args.patientId,2);
   assert.ok(scope.resolve(tool,{},6,1).problem);
  }
 });
}
test("API personal, propias, ocultas, valores pendientes, paginación y autorización",async()=>{
 const require=createRequire(import.meta.url);
 const {build}=createRequire(require.resolve("wrangler"))("esbuild");
 const bundle=await build({entryPoints:["app/api/live/budget-tariffs/route.ts"],bundle:true,platform:"node",format:"esm",write:false,plugins:[{
  name:"isolated",setup(b){
   b.onResolve({filter:/^@\/app\/(chatgpt-auth|budget-protocols-db|aranceles-db|custom-prestaciones-db)$/},()=>({path:"fixture",namespace:"mock"}));
   b.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
    export const getChatGPTUser=()=>({}), spaceRoleOf=()=>globalThis.__testTariffRole, personalIdOf=()=>"personal";
    const owned=(owner,data)=>{if(owner!=="personal")throw Error();return data};
    export const personalTariffsOnly=o=>owned(o,!!globalThis.__testPersonalOnly),loadPrices=o=>owned(o,{}),loadHidden=o=>owned(o,["1234567"]),loadNames=o=>owned(o,{}),loadTariffPreferences=o=>owned(o,{}),listProtocols=()=>[];
    export const listCustom=o=>owned(o,Array.from({length:20},(_,i)=>({id:i+1,name:"PruebaZeta "+i,price:i<15?1000:null,specialty:"Ficticia"})));
   `}));
   b.onResolve({filter:/prestaciones-catalog$/},()=>({path:"catalog",namespace:"catalog"}));
   b.onLoad({filter:/.*/,namespace:"catalog"},()=>({contents:'export const PRESTACIONES=[{code:"1234567",name:"Oculta",group:"Ficticia"}],prestacionLabel=x=>x;'}));
  }
 }]});
 const {POST}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
 const post=(body,origin="https://test.invalid")=>POST(new Request("https://test.invalid/api/live/budget-tariffs",{method:"POST",headers:{origin},body:JSON.stringify(body)}));
 try {
  globalThis.__testTariffRole="dentista";
  const a=await (await post({query:""})).json();
  assert.equal(a.count,20);assert.equal(a.nextOffset,12);
  const b=await (await post({query:"",offset:a.nextOffset})).json();
  assert.equal(b.nextOffset,null);assert.equal(new Set([...a.results,...b.results].map(x=>x.key)).size,20);
  assert.equal(b.results.filter(t=>t.price===null).length,5);
  assert.equal((await (await post({query:"1234567",includeHidden:true})).json()).results[0].hidden,true);
  assert.equal((await (await post({key:"catalog:1234567",includeHidden:true})).json()).count,0);
  assert.equal((await post({offset:-1})).status,400);
  assert.equal((await post({},"https://other.invalid")).status,403);
  for(const page of [a,b]){
   assert.equal(classify(name,page,[]),"read");
   assert.equal(mobileToolResult(mobileToolProgress(name),JSON.stringify(page)).phase,"finished");
  }
  assert.equal(classify(name,{results:[]},[]),"empty");
  globalThis.__testPersonalOnly=true;
  const own=await (await post({includeHidden:true})).json();
  assert.equal(own.personalOnly,true);
  assert.equal(own.count,20);
  assert.ok(own.results.every(t=>t.key.startsWith("custom:")));
  assert.equal((await (await post({query:"Oculta",includeHidden:true})).json()).count,0);
  assert.equal((await (await post({protocols:true})).json()).protocols.length,0);
  globalThis.__testTariffRole="recepcion";
  assert.equal((await post({})).status,403);
 }finally{delete globalThis.__testPersonalOnly;delete globalThis.__testTariffRole;}
});

test("el arancel no depende de la ficha ni sustituye las barreras de escritura",()=>{
 assert.equal(independentCatalog(name),true);
 assert.equal(independentCatalog("list_budget_protocols"),true);
 for(const t of ["save_budget_draft","get_patient_record","make_budget","edit_budget_draft"]) assert.equal(independentCatalog(t),false);
 const out=backgroundRead("open_section",open,true,"¿Cuánto cuesta una corona de zirconio?");
 assert.equal(JSON.parse(out.arguments).query,"corona de zirconio");
});
