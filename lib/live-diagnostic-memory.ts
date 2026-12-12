import { appendDiagnosticSample, diagnosticSample, type DiagnosticSample } from "./live-diagnostics.ts";
// Solo memoria de la pestaña, no localStorage, no contenido clínico ni mensajes.
let samples:DiagnosticSample[]=[];
const listeners=new Set<()=>void>();
export function readNizaDiagnostics(){return samples;}
export function subscribeNizaDiagnostics(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};}
export function recordNizaDiagnostic(tool:string,output:string,ms:number){
  const next=appendDiagnosticSample(samples,diagnosticSample(tool,output,ms));
  if(next===samples)return;
  samples=next;
  for(const listener of listeners){try{listener();}catch{/* no afecta voz */}}
}
export function clearNizaDiagnostics(){samples=[];for(const listener of listeners){try{listener();}catch{/* no afecta voz */}}}
