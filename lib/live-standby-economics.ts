import {GPT_LIVE_ACTIVE_USD_PER_MINUTE,GPT_LIVE_STANDBY_USD_PER_MINUTE} from "./live-usage.ts";
/** Solo un modelo económico de laboratorio; no cambia la sesión de producción.
 * reconnectExtraSeconds representa duración facturable adicional medida, NO los 15 s iniciales
 * sumados por defecto (OpenAI acredita esa inicialización contra la duración).
 */
export function compareStandby({gapSeconds,activePrefixSeconds,reconnectExtraSeconds,reconnectProbability}:{gapSeconds:number;activePrefixSeconds:number;reconnectExtraSeconds:number;reconnectProbability:number}){
 const valid=[gapSeconds,activePrefixSeconds,reconnectExtraSeconds,reconnectProbability].every(x=>Number.isFinite(x)&&x>=0);
 if(!valid||reconnectProbability>1)throw new RangeError("invalid standby scenario");
 const active=Math.min(gapSeconds,activePrefixSeconds),paused=gapSeconds-active;
 const standbyUsd=(active*GPT_LIVE_ACTIVE_USD_PER_MINUTE+paused*GPT_LIVE_STANDBY_USD_PER_MINUTE)/60;
 const closeUsd=reconnectExtraSeconds*reconnectProbability*GPT_LIVE_ACTIVE_USD_PER_MINUTE/60;
 return {standbyUsd,closeUsd,cheaper:standbyUsd<closeUsd?"standby":"close"};
}
