// Propiedad de la voz durante una sesión local. Un callback antiguo nunca
// puede liberar el micrófono de otro dictado.
const owners=new Set<symbol>();
let revision=0;
export function trackClinicalVoice(){
 const start=revision,occupied=clinicalVoiceActive();
 return ()=>occupied||clinicalVoiceActive()||revision!==start;
}
const listeners=new Set<()=>void>();
export const clinicalVoiceActive=()=>owners.size>0;
export function observeClinicalVoice(listener:()=>void){
 listeners.add(listener);listener();
 return ()=>{listeners.delete(listener);};
}
export function takePeriodontalVoice(){
 if(clinicalVoiceActive())return;
 return claimClinicalVoice();
}
export function claimClinicalVoice(){
 revision++;
 const key=Symbol();owners.add(key);
 listeners.forEach(fn=>fn());
 return ()=>{
  if(!owners.delete(key)||owners.size)return;
  listeners.forEach(fn=>fn());
 };
}
// Algunos navegadores omiten end y error al cancelar la síntesis.
export function speakClinical(synth:SpeechSynthesis,utterance:SpeechSynthesisUtterance){
 const release=claimClinicalVoice();
 const timer=setInterval(()=>{if(!synth.speaking&&!synth.pending)finish();},200);
 function finish(){clearInterval(timer);release();}
 try{
  utterance.addEventListener?.("end",finish,{once:true});
  utterance.addEventListener?.("error",finish,{once:true});
  synth.speak(utterance);
 }catch(error){finish();throw error;}
}
export function hidePeriodontalView(text:string){
 return /^(?:niza[, ]+)?(?:cierra|cerrar|oculta|ocultar) (?:la )?(?:ventana(?: emergente| periodontal| de la pieza)?|vista ampliada|pieza)[.!]?$/i.test(text.trim());
}
