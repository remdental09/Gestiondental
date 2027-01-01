import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeFromTranscript, finalizeEvolution} from '../lib/dictation/proposal.ts';
import {performedFaces,optionalRestorationQuestions,reconcileRestoration,restorationReview} from '../lib/dictation/restoration-review.ts';
import {evolutionSaveQuestion} from '../lib/live-evolution-guide.ts';
import {buildEvolutionLines} from '../lib/evolution-lines.ts';
const phrase='Niza, hice una obturación de composite oclusomesial en la pieza 3, con dos tubos de lidocaína.';
const parse=async(transcript,sensitivity='basic')=>(await proposeFromTranscript({transcript},null,()=>{},{sensitivity})).proposal;
const item={teeth:[16],label:'Composite posterior compuesto',code:'5005018',amount:100};
const budget=(id,...items)=>({id,title:'Plan de prueba',items});
for(const mode of ['basic','full'])test('una nota, dos superficies y anestesia literal en '+mode,async()=>{
 const p=await parse(phrase,mode);
 assert.deepEqual(p.odontogram.map(c=>[c.tooth,c.surface,c.finding.restorationMaterial]),[[16,'O','Resina compuesta'],[16,'M','Resina compuesta']]);
 const body=finalizeEvolution(p.evolution.body,p.odontogram);
 assert.match(body,/dos tubos de lidocaína/);assert.doesNotMatch(body,/%|mg|epinefrina/);
 assert.equal(reconcileRestoration(p,phrase).evolution.body,p.evolution.body);
 assert.equal(optionalRestorationQuestions(p).length,1);
 const lines=buildEvolutionLines({items:p.items,budgets:[]});
 assert.equal(lines[0].code,'5005018');
 const [row]=restorationReview(p.odontogram,[budget(9,item)]);
 assert.deepEqual([row.chile,row.fdi,row.faces,row.materials],['3','1.6',['oclusal','mesial'],['Resina compuesta']]);
 assert.equal(row.matches[0].folio,9);
 // El odontograma se pregunta aparte, después de guardar el texto (27-dic-2026).
 assert.match(evolutionSaveQuestion({chartNext:true}),/^Primero guardo el texto y después te pregunto por el odontograma/);
 assert.doesNotMatch(evolutionSaveQuestion({}),/odontograma/);
});
test('se muestran coincidencias sin elegir, cobrar ni cerrar prestaciones',async()=>{
 const p=await parse(phrase);
 const plans=[budget(1,item,{...item,doneOn:'2026-12-01'},{...item,teeth:[15]},{...item,code:'5005017'},{...item,code:undefined,label:'Amalgama'},{...item,code:undefined,label:'Resina simple'}),budget(2,{...item,status:'iniciada'})];
 const before=structuredClone(plans);
 assert.deepEqual(restorationReview(p.odontogram,plans)[0].matches.map(m=>m.folio),[1,2]);
 assert.deepEqual(plans,before);
 assert.deepEqual(restorationReview(p.odontogram,[])[0].matches,[]);
});
test('al corregir la pieza y las caras desaparece el folio previo',async()=>{
 const p=await parse(phrase.replace('pieza 3','pieza 4').replace('oclusomesial','oclusodistal'));
 const [row]=restorationReview(p.odontogram,[budget(1,item)]);
 assert.deepEqual([row.fdi,row.faces,row.matches],['1.5',['oclusal','distal'],[]]);
});
test('planes y negaciones no proponen marcar ni registrar anestesia realizada',async()=>{
 for(const text of [phrase.replace('hice','no hice'),phrase.replace('hice','se indica')]){
 const p=await parse(text);
 assert.deepEqual(restorationReview(p.odontogram,[]),[]);
 assert.deepEqual(optionalRestorationQuestions(p),[]);
 assert.doesNotMatch(p.evolution?.body||'',/^Anestesia\n/m);
 }
});
test('las caras del presupuesto deben coincidir incluso si coincide el código',async()=>{
 const p=await parse(phrase);
 const plans=[budget(1,{...item,surfaces:['O','D']}),budget(2,{...item,surfaces:['m','o']}),budget(3,{...item,surfaces:['M']})];
 assert.deepEqual(restorationReview(p.odontogram,plans)[0].matches.map(m=>m.folio),[2]);
});
test('no atribuye anestesia futura, incierta o de otro procedimiento a la restauración',async()=>{
 for(const clause of ['y mañana haré otra','y la siguiente será','pero tengo duda','y la próxima vez usaré anestesia en la pieza 4','y programé otro tratamiento']){
  const p=await parse(phrase.replace(', con dos',' '+clause+' con dos'));
  assert.doesNotMatch(p.evolution?.body||'',/^Anestesia\n/m,clause);
 }
});
test('separa la obturación histórica de la realizada en la misma pieza',async()=>{
 const p=await parse('Pieza 3 tiene una obturación vestibular antigua. Hice una obturación oclusomesial de composite en pieza 3.');
 assert.deepEqual(p.odontogram.map(c=>c.surface),['V','O','M']);
 const [row]=restorationReview(performedFaces(p),[budget(4,{...item,surfaces:['O','M']})]);
 assert.deepEqual(row.faces,['oclusal','mesial']);
 assert.equal(row.matches[0].folio,4);
 assert.deepEqual(p.items.find(i=>i.kind==='realizado').surfaces,['O','M']);
});
