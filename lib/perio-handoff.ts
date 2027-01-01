import {device} from "./niza-operations.ts";
type Tracks = { input:MediaStream|null; output:MediaStream|null; connected:boolean; voiceBusy?:boolean };
let inspect:(()=>Tracks)|undefined;
export function observePerioGate(read:()=>Tracks){
  inspect=read;
  return ()=>{if(inspect===read)inspect=undefined;};
}
// Solo las sesiones de voz móviles reservan el dictado para Niza.
export function mobilePerioDirect(ua=navigator.userAgent,touches=navigator.maxTouchPoints){
  if(device(ua,touches).platform==="pc")return false;
  const state=inspect?.();
  return !!state&&(state.voiceBusy??state.connected);
}
export const directPerioHint="Niza dirige el periodontograma. Dile qué pieza quieres medir.";
// Confirmar el estado de las pistas después de que los observadores reciban el cambio.
export function perioGate(waiting:boolean){
  try{
    const state=inspect?.();
    if(!state?.connected)return "offline";
    const inputs=state.input?.getAudioTracks().filter(t=>t.readyState==="live")??[];
    const outputs=state.output?.getAudioTracks().filter(t=>t.readyState==="live")??[];
    if(!inputs.length||!outputs.length)return "unknown";
    if(waiting)return [...inputs,...outputs].every(t=>!t.enabled)?"waiting":"overlap";
    return inputs.some(t=>t.enabled)&&outputs.some(t=>t.enabled)?"back":"held";
  }catch{return "unknown";}
}
