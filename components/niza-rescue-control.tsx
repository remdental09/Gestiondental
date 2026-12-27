"use client";
import type {RescueState,VisualRescue} from "@/lib/live-visual-rescue";
import {desktopBridge} from "@/lib/live-desktop-video";

export function NizaRescueControl({rescue,state,until,message,developer,floating,finish}:{
  rescue:VisualRescue;state:RescueState;until:number;message:string;developer:boolean;floating:boolean;finish:()=>void;
}){
  const native=!!desktopBridge();
  const sending=state==="sharing",asking=state==="asking";
  const ready=sending||state==="armed"||state==="standby"||state==="desktopReady";
  const active=until>Date.now();
  const unavailable=native?state!=="desktopReady":!(typeof navigator.mediaDevices?.getDisplayMedia==="function"&&"setCaptureHandleConfig" in navigator.mediaDevices);
  const video=sending?"Enviando video · máximo 12 s":asking?"Elige esta pestaña de SpeakDent":
    state==="standby"?"Pestaña autorizada · sin transmitir":ready?"Video listo · sin transmitir":
    state==="desktopOff"?"Video desactivado en la barra de Windows":state==="denied"?"Activación incompleta · video apagado":
    native?"Inicia Niza en Windows":unavailable?"Video no disponible aquí":"Video desactivado";
  return <div data-testid="gpt-live-rescue"
    style={sending&&floating?{visibility:"visible",position:"fixed",bottom:16,right:16,maxWidth:"min(22rem,90vw)"}:undefined}
    className={"sticky top-0 z-10 max-w-sm shrink-0 rounded-xl border px-3 py-2 text-left text-xs shadow-sm "+
      (sending?"border-red-500 bg-red-50 text-red-900":active?"border-emerald-300 bg-emerald-50 text-emerald-950":"border-[#d9d5e4] bg-white text-[#473a6d]")}>
    <div role="status" className="font-semibold">
      <p>{video}</p>
      {developer&&<p>{active?"Respaldo activo hasta medianoche · Chile":"Respaldo desactivado"}</p>}
      {message&&message!=="Respaldo privado activo"&&<p className="break-words font-normal">{message}</p>}
    </div>
    {developer&&<>
      {!active&&!asking&&!unavailable&&<p className="mt-1">Solo ante atascos. La vista puede incluir datos clínicos. Capturas privadas cifradas por 7 días. Hasta medianoche de Chile o al salir o recargar.</p>}
      {active||asking?<button type="button" className="mt-1 min-h-8 font-semibold underline"
        onClick={()=>rescue.deactivateDay()}>{asking?"Cancelar":native?"Desactivar respaldo":"Detener rescate y respaldo"}</button>:
      <button type="button" disabled={unavailable} className="mt-1 min-h-8 rounded-lg bg-[#473a6d] px-2 font-semibold text-white disabled:opacity-50"
        onClick={e=>{if(e.isTrusted)void rescue.activateDay();}}>Activar rescate visual con respaldo</button>}
    </>}
    {sending&&floating&&<button type="button" className="ml-3 min-h-8 font-semibold underline" onClick={finish}>Colgar</button>}
  </div>;
}
