import type {Entry} from "./niza-audio-incident.ts";
import type {Operation} from "./niza-operations.ts";

// Solo entradas de la bóveda del titular con operación exacta del recorrido.
export function flowEvidence<T extends Entry>(events:Operation[],entries:T[],since:number){
  const times=new Map(events.map(e=>[e.id,e.at]));
  return entries.filter(e=>e.at>=since&&times.get(e.id)===e.at).sort((a,b)=>a.at-b.at);
}
