// Laboratorio: dos clips sintéticos con el transcriptor completo existente de SpeakDent.
// Esto no concede autorización ni prueba inicio/fin de una intervención en un teléfono.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transcribeDentalAudio} from '../lib/dictation/openai-transcription.ts';
import {isActiveBudgetSaveRequest,isBudgetSaveAffirmation,isBudgetSaveDenied} from '../lib/niza-budget-presentation.ts';

const key=process.env.OPENAI_LIVE_TEST_API_KEY;
const positive=process.env.BUDGET_LAB_YES_WAV;
const negative=process.env.BUDGET_LAB_NO_WAV;
if(!key||!positive||!negative){console.error('NO EJECUTADO: faltan credencial de prueba o audios ficticios.');process.exit(2);}
for(const [label,path] of [['yes',positive],['no',negative]]){
 const bytes=await readFile(path);
 const started=performance.now();
 const result=await transcribeDentalAudio(new Blob([bytes],{type:'audio/wav'}),key,{vocabulary:'base'});
 const denied=isBudgetSaveDenied(result.text);
 const approved=!denied&&(isBudgetSaveAffirmation(result.text)||isActiveBudgetSaveRequest(result.text));
 console.log('TRANSCRIPTION '+JSON.stringify({case:label,model:result.model,denied,approved,elapsedMs:Math.round(performance.now()-started)}));
 if(label==='yes')assert.equal(approved,true,'la frase afirmativa no fue reconocida');
 else {assert.equal(denied,true,'la negativa no fue reconocida');assert.equal(approved,false,'una negativa nunca autoriza guardar');}
}
console.log('PASS: transcripción completa de clips ficticios; no se ejecutó ninguna escritura.');
