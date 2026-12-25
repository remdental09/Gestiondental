import test from "node:test";
import assert from "node:assert/strict";
import { MobileClinicalScope, mobileTooth } from "../lib/mobile-clinical.ts";
import { androidHandsFree } from "../lib/android-audio-guard.ts";
import { mobileMarks, applyMobileChart, chartProblem } from "../lib/mobile-chart.ts";
import { reviewRecovery, reviewDetailMatches } from "../lib/mobile-review-chart.ts";
import { askVoiceConfirmation, takeVoiceConfirmation } from "../lib/live-voice-confirm.ts";
import { LiveDictationBridge } from "../lib/live-dictation-bridge.ts";
import { evolutionSaveQuestion } from "../lib/live-evolution-guide.ts";
import { isFinishedDialog, hasUnsavedTyping } from "../lib/live-cleanup.ts";
import { applyStatusToChart } from "../lib/tooth-status.ts";
import { parseLiveNavigation } from "../lib/live-navigation.ts";

const lookup = id => ({mobileIdentified:"name",matchCount:1,matches:[{id,name:"Persona Ficticia "+(id===1?"Uno":"Dos")}]});
const mod = () => mobileMarks({patientId:2,fullName:"Persona Ficticia Dos",changes:[{tooth:"3.6",surfaces:"MOD",condition:"restored",restorationMaterial:"Resina compuesta",restorationStage:"definitive"}]}).actions;

test("el supervisor de audio sigue siendo exclusivo de Android, incluido WebView",()=>{
  for (const ua of ["Android Chrome","Android wv SpeakDentApp/1"]) {
    assert.ok(androidHandsFree(ua,true,false));
    assert.equal(androidHandsFree(ua,true,true),false);
    assert.equal(androidHandsFree(ua,false,false),false);
  }
  for (const ua of ["Windows","iPhone"]) assert.equal(androidHandsFree(ua,true,false),false);
});

test("una búsqueda exacta sirve para leer, evolucionar y marcar sin heredar la ficha de fondo",()=>{
  const s = new MobileClinicalScope();
  s.found(lookup(2),3);
  for (const name of ["get_patient_record","get_evolution","list_patient_evolutions","get_dental_chart"]) {
    assert.equal(s.resolve(name,{},3,1).args.patientId,2);
    assert.ok(s.resolve(name,{patientId:1},3,1).problem);
  }
  for (const name of ["structure_clinical_evolution","mark_teeth","set_tooth_surface","set_tooth_status","save_clinical_review","amend_clinical_review","save_periodontal_exam"]) {
    assert.ok(s.resolve(name,{},3,1).problem);
    assert.ok(s.resolve(name,{patientId:1},3,1).problem);
    assert.equal(s.resolve(name,{patientId:2},3,1).problem,undefined);
    assert.equal(s.resolve(name,{},3).args.patientId,2);
  }
  assert.ok(s.resolve("mark_teeth",{fullName:"Persona Ficticia Uno"},3,2).problem);
  s.arrived(2,4,"Persona Ficticia Dos");
  assert.equal(s.resolve("structure_clinical_evolution",{},4,2).args.fullName,"Persona Ficticia Dos");
  assert.ok(s.resolve("get_patient_record",{},5,1).problem);
});

test("una búsqueda ambigua, fallida o con homónimos no reutiliza la selección",()=>{
  for (const data of [null,{}, {matchCount:1,matches:[{id:1,name:"Persona Prueba"}]}, {...lookup(2),needsClarification:true}, {...lookup(2),matchCount:2}]) {
    const s=new MobileClinicalScope();
    s.found(lookup(1),2); s.found(data,2);
    for (const n of ["mark_teeth","structure_clinical_evolution","get_evolution","open_patient_record"]) assert.ok(s.resolve(n,{patientId:1},2,1).problem);
  }
});

test("confirmaciones clínicas caducan incluso al volver a A después de consultar B",()=>{
  const s=new MobileClinicalScope();
  const unrelated=askVoiceConfirmation("otra_accion",{},"¿Continuar?");
  for (const name of ["save_periodontal_exam","save_clinical_review","mark_teeth","set_tooth_status","set_tooth_surface"]) {
    s.found(lookup(1),1);
    const a={patientId:1,revision:"r1"};
    const offer=askVoiceConfirmation(name,a,"¿Guardar?");
    s.found(lookup(2),1); s.found(lookup(1),1);
    assert.equal(takeVoiceConfirmation(name,{...a,confirmationId:offer.confirmationId}),false);
  }
  assert.ok(takeVoiceConfirmation("otra_accion",{confirmationId:unrelated.confirmationId}));
});

test("espera al revisor de la ficha exacta, conserva el relato y lo entrega una sola vez",async()=>{
  const b = new LiveDictationBridge();
  let pauses=0,calls=0;
  const req={patientId:2,transcript:"Pieza 3.6 ausente",isCurrent:()=>true,mobileHandsFree:true};
  const result=await b.prepare(req,async()=>{
    if (++pauses===12) b.register({patientId:2,isOpen:()=>false,prepare:async r=>{
      assert.equal(r.transcript,req.transcript);calls++;return {prepared:true,saved:false};
    }});
  });
  assert.ok(result.prepared);assert.equal(calls,1);
  const other=await b.prepare({...req,patientId:1,isCurrent:()=>false});
  assert.equal(other.prepared,false); assert.equal(calls,1);
  assert.equal((await new LiveDictationBridge().prepare(req,async()=>{})).prepared,false);
});

test("un revisor activo con controles deshabilitados no se cierra y la pregunta distingue el alcance",()=>{
  const dialog={getAttribute:k=>k==="data-mobile-voice-review"?"active":"open",querySelector:s=>s.includes("dialog-close"),querySelectorAll:()=>[]};
  assert.equal(isFinishedDialog(dialog),false);
  assert.equal(hasUnsavedTyping(dialog),true);
  assert.match(evolutionSaveQuestion({noteOnly:true},true),/solo como texto/);
  assert.match(evolutionSaveQuestion({changes:{odontogram:[{}]}},true),/con los cambios/);
  assert.match(evolutionSaveQuestion({changes:{odontogram:[]}},true),/sin modificar/);
});

test("el marcado y la navegación interpretan la misma pieza o piden aclaración",()=>{
  const s=new MobileClinicalScope();s.found(lookup(2),1);
  for (const [tooth,numbering,expected] of [["30",undefined,36],["3 punto 6",undefined,36],["tres punto seis",undefined,36],["36",undefined,36],["Universal 19",undefined,36],["Chile 19",undefined,46],["36","fdi",36],["12",undefined,24],["1,2",undefined,12],["A","chile",55]]) {
    const nav=s.resolve("open_patient_record",{tab:"odontograma",tooth,numbering},1);
    assert.equal(parseLiveNavigation("open_patient_record",nav.args,"2026-12-23").tooth,expected);
    assert.equal(mobileMarks({patientId:2,changes:[{tooth,numbering,status:"Ausente"}]}).actions[0].args.toothFDI,expected);
  }
  assert.equal(mobileTooth("3.6","chile"),null);
  assert.equal(mobileTooth("Chile 30","universal"),null);
  const universal = [18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28,38,37,36,35,34,33,32,31,41,42,43,44,45,46,47,48];
  universal.forEach((fdi,i)=>assert.equal(mobileTooth(i+1,"universal"),fdi));
});

test("se detiene antes de confirmar dos estados opuestos, la misma cara o datos que no pueden persistirse",()=>{
  const state={tooth:"3.6",status:"Ausente"}, face={tooth:"30",condition:"restored",surfaces:"M"};
  for (const changes of [[state,{tooth:"30",status:"Sin hallazgos"}],[state,face],[face,face],[{...face,condition:"other_restoration",restorationStage:"provisional"}],[{...face,condition:"caries"}]])
    assert.ok(mobileMarks({patientId:2,changes}).questions.length);
  assert.ok(chartProblem([{name:"set_tooth_surface",args:{toothFDI:36,surface:"O",finding:{condition:"other_restoration",restorationMaterial:"IRM"}}}]));
});

function fixture(failure="") {
  let version=0,reads=0;
  const chart={teeth:{},surfaces:{36:{}}},sent=[];
  const io={
    current:()=>true,
    read:async id=>{reads++;return {found:true,patient:{id},odontogram:structuredClone(chart),odontogramUpdatedAt:String(version)};},
    write:async({args})=>{
      assert.equal(args.expectedChartVersion,String(version));
      sent.push(args.surface);
      if (sent.length===2) {
        if (failure==="offline") throw Error("Failed to fetch");
        if (failure==="conflict") {version++;return {saved:false,concurrentChange:true};}
      }
      chart.surfaces[36][args.surface]={...args.finding};version++;
      if ((failure==="lost" && sent.length===3) || (failure==="lostMiddle" && sent.length===2)) throw Error("Failed to fetch");
      if (failure==="foreign" && sent.length===2) {chart.surfaces[36].D={condition:"caries"};throw Error("Failed to fetch");}
      if (failure==="wrong" && sent.length===3) delete chart.surfaces[36].M.restorationMaterial;
      return {patientId:2,saved:true,verified:true,chartVersion:String(version)};
    }
  };
  return {io,sent,reads:()=>reads};
}
test("MOD con corte en la segunda cara relee y recupera solo la pendiente",async()=>{
  const {io,sent,reads}=fixture("offline");
  const result=await applyMobileChart(mod(),io);
  assert.equal(result.verified,true);
  assert.deepEqual(sent,["M","O","O","D"]); assert.equal(reads(),3);
});
test("respuesta perdida tras guardar no duplica y un conflicto no se sobreescribe",async()=>{
  const lost=fixture("lost");assert.ok((await applyMobileChart(mod(),lost.io)).verified);
  assert.deepEqual(lost.sent,["M","O","D"]);
  const middle=fixture("lostMiddle");assert.ok((await applyMobileChart(mod(),middle.io)).verified);
  assert.deepEqual(middle.sent,["M","O","D"]);
  const foreign=fixture("foreign");assert.equal((await applyMobileChart(mod(),foreign.io)).verified,false);
  assert.deepEqual(foreign.sent,["M","O"]);
  const conflict=fixture("conflict");const partial=await applyMobileChart(mod(),conflict.io);
  assert.equal(partial.verified,false);assert.equal(partial.applied,1);assert.deepEqual(conflict.sent,["M","O"]);
});
test("la relectura manda incluso tras tres comprobantes positivos",async()=>{
  const {io}=fixture("wrong");const result=await applyMobileChart(mod(),io);
  assert.equal(result.verified,false);assert.equal(result.applied,2);
  assert.equal(result.failed[0].surface,"mesial");
  const empty=fixture();empty.io.read=async()=>null;
  assert.equal((await applyMobileChart(mod(),empty.io)).verified,false);assert.equal(empty.sent.length,0);
});
test("la recuperación del dictado comprueba la acción vinculada, sin recrear la nota",()=>{
  const a={sourceActionId:"demo",sourceEvolutionId:4,tooth:36,action:"setToothSurface",surface:"M",finding:{condition:"restored",restorationMaterial:"IRM"}};
  const before={teeth:{},surfaces:{}};
  const edited={teeth:{},surfaces:{36:{M:{condition:"restored"}}}};
  assert.equal(reviewRecovery(a,before,before),"retry");
  assert.equal(reviewRecovery(a,before,edited),"check");
  assert.equal(reviewRecovery(a,before,{...edited,history:[a]}),"received");
  assert.equal(reviewDetailMatches(a,edited),false);
});

test("Sin hallazgos se verifica con el estado canónico vacío y sin lesiones adicionales",async()=>{
  const actions=mobileMarks({patientId:2,changes:[{teeth:["3.6","3.7"],status:"Sin hallazgos"}]}).actions;
  assert.equal(actions.length,2);
  for (const preserveLesion of [false,true]) {
    const chart={teeth:{36:"Ausente",37:"Corona"},extras:{37:["Granuloma apical"]},surfaces:{}};
    let writes=0;
    const result=await applyMobileChart(actions,{
      current:()=>true,
      read:async id=>({found:true,patient:{id},odontogram:structuredClone(chart),odontogramUpdatedAt:String(writes)}),
      write:async ({args})=>{
        applyStatusToChart(chart,args.toothFDI,args.status);
        if (preserveLesion && args.toothFDI===37) chart.extras[37]=["Granuloma apical"];
        return {saved:true,verified:true,patientId:2,chartVersion:String(++writes)};
      }
    });
    assert.equal(writes,2);
    assert.deepEqual(chart.teeth,{});
    assert.equal(result.verified,!preserveLesion);
    assert.equal(result.applied,preserveLesion?1:2);
  }
});
