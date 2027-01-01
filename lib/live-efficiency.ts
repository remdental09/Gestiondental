// Approximate activity counters, not provider billing. No clinical content.
export const LIVE_HEARTBEAT_MS=10_000;
export const LIVE_LEASE_MS=45_000;
export const LIVE_START_LEASE_MS=90_000;
/** Tope de vida de una sesión de voz en OpenAI cuando la respuesta no trae expires_at (hoy nunca lo trae).
 * Pasado este plazo desde que se abrió, la sesión ya no puede seguir facturando y la reserva se libera como no confirmada. */
export const LIVE_PROVIDER_MAX_SESSION_MS=60*60_000;
export type LiveEfficiency={observed:number;speech:number;work:number;quiet:number};
export const emptyEfficiency=():LiveEfficiency=>({observed:0,speech:0,work:0,quiet:0});
export function countEfficiency(previous:LiveEfficiency,ms:number,speaking:boolean,working:boolean):LiveEfficiency {
 const delta=Math.min(2,Math.max(0,ms/1000));
 const next={...previous,observed:previous.observed+delta};
 if(speaking)next.speech+=delta;
 else if(working)next.work+=delta;
 else next.quiet+=delta;
 return next;
}
export function normalizeEfficiency(value:unknown,wallSeconds:number):LiveEfficiency|null {
 if(!value||typeof value!=="object")return null;
 const x=value as Record<string,unknown>;
 const parts=[x.observed,x.speech,x.work,x.quiet];
 if(parts.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0))return null;
 const [observed,speech,work,quiet]=parts.map(v=>Math.floor(v as number));
 if(observed>Math.ceil(wallSeconds)+2||speech+work+quiet>observed)return null;
 return {observed,speech,work,quiet};
}
