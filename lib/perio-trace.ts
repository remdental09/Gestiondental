import type {GuideState} from "./dictation/perio-guide.ts";
import type {ToothNumbering} from "./tooth-numbering.ts";

// Solo en el cuerpo cifrado del turno. Nunca en los metadatos de R2.
export type GuideTrace={before:GuideState;numbering:ToothNumbering|null;expected:string};
export function validGuideTrace(trace?:GuideTrace){
  const s=trace?.before;
  const teeth=(xs:number[])=>Array.isArray(xs)&&xs.length<=32&&xs.every(x=>Number.isInteger(x)&&x>=11&&x<=48&&x%10>=1&&x%10<=8);
  return !!trace&&!!s&&Object.keys(trace).length===3&&["fdi","chile",null].includes(trace.numbering)&&
    typeof trace.expected==="string"&&trace.expected.length<=8192&&teeth(s.order)&&teeth(s.absent)&&
    Number.isInteger(s.index)&&s.index>=0&&s.index<s.order.length&&Number.isInteger(s.pos)&&s.pos>=0&&s.pos<=12&&
    ["await","site","flags"].includes(s.step)&&Number.isInteger(s.misses)&&s.misses>=0&&
    typeof s.noisy==="boolean"&&typeof s.paused==="boolean"&&s.done===false;
}
