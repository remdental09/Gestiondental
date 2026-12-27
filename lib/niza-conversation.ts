import {subjects,type Subject} from "./niza-simulation.ts";
import type {Operation} from "./niza-operations.ts";
import {voiceWithdrawal} from "./live-voice-confirm.ts";

export const actions={save:"Guardar",decline:"No guardar",send:"Enviar por correo"};
export type Goal=keyof typeof actions;
export const maxBytes=8*48000;
export const goal=(v:unknown):v is Goal=>typeof v==="string"&&Object.hasOwn(actions,v);
export const subject=(v:unknown):v is Subject=>typeof v==="string"&&Object.hasOwn(subjects,v);
export const pcmOK=(a:Uint8Array)=>a.length>=12000&&a.length<=maxBytes&&a.length%2===0;
export const states={classified:"Nueva lectura de la voz · Sin ejecutar",limit:"Límite de IA alcanzado",ok:"Coincide con la orden",wrong:"Interpretación distinta",ambiguous:"Sin decisión única",connection:"Conexión no disponible",provider:"Sesión rechazada o interrumpida",timeout:"Sin respuesta a tiempo",failed:"Falló el recorrido",model:"Modelo inesperado",blocked:"Orden retirada o contradictoria",expired:"Muestra vencida o retirada"};
export type Verdict={state:keyof typeof states;heard?:Goal;picked?:string;seconds?:number;writes?:number;deliveries?:number;closed?:boolean};
export function pcm16(input:Float32Array,rate:number,limit=maxBytes){
 const size=Math.min(limit/2,Math.floor(input.length*24000/rate));
 const bytes=new Uint8Array(size*2),view=new DataView(bytes.buffer);
 for(let i=0;i<size;i++){
  const at=i*rate/24000,j=Math.floor(at),x=input[j]+(at-j)*((input[j+1]??input[j])-input[j]);
  view.setInt16(i*2,Math.round(Math.max(-1,Math.min(1,x))*32767),true);
 }
 return bytes;
}
export async function applyDecision(kind:Subject,expected:Goal,heard:Goal,words:string,profile:Pick<Operation,"platform"|"browser">):Promise<Verdict>{
 if(expected!==heard)return {state:"wrong",heard};
 if(heard!=="decline"&&voiceWithdrawal(heard==="send"?"document_email":"document_save","effect",words))return {state:"blocked",heard};
 return {state:"ok",heard};
}
