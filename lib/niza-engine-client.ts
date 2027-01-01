import {BUILD_TIME} from "./build-info";
import {device} from "./niza-operations";
import type {LoadSample} from "./niza-engine-health";

export const enginePlatform=()=>device(navigator.userAgent,navigator.maxTouchPoints).platform;

export function reportEngineLoad(sample:LoadSample){
  const platform=enginePlatform();
  const build=Date.parse(BUILD_TIME)||0;
  void fetch("/api/live/engine-health",{method:"POST",credentials:"same-origin",keepalive:true,
    headers:{"Content-Type":"application/json"},body:JSON.stringify({...sample,platform,build})}).catch(()=>{});
}
