import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {structureTranscript} from "../lib/dictation/proposal.ts";
import {chartStep,textOnly} from "../lib/niza-review-chart.ts";
import {chartOfferMessage,evolutionSaveQuestion} from "../lib/live-evolution-guide.ts";
import {aboutAction,asksChart,declinesClinicalWrite} from "../lib/live-voice-confirm.ts";
import {outputAwaitsAnswer} from "../lib/live-idle.ts";
import {requiredQuestion} from "../lib/niza-quiet-voice.ts";

const chart={teeth:{},surfaces:{},findings:{}};
const reviewed=text=>structureTranscript(text).odontogram.map(item=>({...item,decision:"accepted",toothText:`${String(item.tooth)[0]}.${String(item.tooth)[1]}`}));

test("un aviso ajeno a la pieza, como la hora del control, no quita el odontograma",()=>{
  const step=chartStep(reviewed("Se cementa corona de zirconio en la pieza 1.6. Control en una semana."),chart);
  assert.equal(step.items.length,1);
  assert.match(step.question,/^¿Marco en el odontograma: pieza .*corona de zirconio\?$/);
  assert.deepEqual(step.needs,[]);
});

test("una pieza dudosa queda pendiente y no frena a la clara",()=>{
  const items=[...reviewed("Se cementa corona de zirconio en la pieza 1.6."),
    {id:"x",kind:"surface",tooth:37,surface:undefined,finding:{condition:"caries"},decision:"rejected",incompleteCaries:true,toothText:"3.7"}];
  const step=chartStep(items,chart);
  assert.deepEqual(step.items.map(item=>item.tooth),[16]);
  assert.equal(step.needs.length,1);
  assert.match(step.needs[0],/falta la cara/);
  assert.match(chartOfferMessage(step.question,step.needs),/ya quedó guardada.*no se marcó pieza/);
});

test("lo que el profesional quitó a mano no se vuelve a ofrecer y una contradicción no se escribe",()=>{
  const items=reviewed("Se cementa corona de zirconio en la pieza 1.6.");
  assert.deepEqual(chartStep(items.map(item=>({...item,decision:"rejected"})),chart),{items:[],question:"",needs:[]});
  assert.equal(chartStep(items,chart,["La pieza 1.6 figura ausente."]).question,"");
});

test("la pregunta de guardar es solo por el texto; el odontograma se anuncia para después",()=>{
  assert.equal(evolutionSaveQuestion({patientName:"Alba Ejemplo",chartNext:true}),"Primero guardo el texto y después te pregunto por el odontograma. ¿Guardo la evolución de Alba Ejemplo?");
  assert.equal(evolutionSaveQuestion({patientName:"Alba Ejemplo",noteOnly:true}),"¿Guardo la evolución de Alba Ejemplo?");
});

test("contestar cómo guardarla no es negarse; un «no guardes» sí",()=>{
  const declines=text=>declinesClinicalWrite(aboutAction("save_clinical_review",text));
  for(const text of ["No, con odontograma","No, quiero con odontograma","Con el odontograma","Entonces solo como texto","No, solo texto","Sin odontograma"])assert.equal(declines(text),false,text);
  for(const text of ["No","No, espera","No la guardes","No la guardes con odontograma","No la guardes solo como texto"])assert.equal(declines(text),true,text);
});

test("«solo como texto» omite la segunda pregunta; «con odontograma» la conserva",()=>{
  for(const text of ["Solo como texto","Entonces guárdala solo texto","Sin odontograma","Guárdala sin tocar el odontograma"])assert.equal(textOnly(text),true,text);
  for(const text of ["Sí","No, con odontograma","No la quiero solo como texto"])assert.equal(textOnly(text),false,text);
  assert.equal(asksChart("No, con odontograma"),false);
});

test("la segunda pregunta se lee y Niza espera la respuesta",()=>{
  const output=JSON.stringify({saved:true,verified:true,nextQuestion:"¿Marco en el odontograma: pieza 1.6, corona de zirconio?",confirmationId:"c"});
  assert.equal(outputAwaitsAnswer(output),true);
  assert.match(requiredQuestion(output),/^¿Marco/);
});

test("el revisor no escribe piezas al guardar el texto y las liga a la evolución en el segundo paso",()=>{
  const review=readFileSync(new URL("../components/clinical-dictation.tsx",import.meta.url),"utf8");
  assert.match(review,/const writtenTeeth = chartLater \? \[\] : acceptedTeeth/);
  assert.match(review,/applyAcceptedChanges\(\{patientId,noteId:step\.evolutionId/);
});
