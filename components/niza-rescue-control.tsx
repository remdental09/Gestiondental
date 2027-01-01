"use client";
import {useEffect,useState} from "react";
import type {RescueState,VisualRescue} from "@/lib/live-visual-rescue";
import {desktopBridge} from "@/lib/live-desktop-video";

export function NizaRescueControl({rescue,state,until,message,developer,floating,finish}:{
  rescue:VisualRescue;state:RescueState;until:number;message:string;developer:boolean;floating:boolean;finish:()=>void;
}){
  const [expanded,setExpanded]=useState(false);
  const [dismissed,setDismissed]=useState<string>();
  const native=!!desktopBridge();
  const [automatic,setAutomatic]=useState(false);
  const [failure,setFailure]=useState("");
  useEffect(()=>{
    const sync=()=>setAutomatic(!!rescue.windows?.enabled);
    sync();
    rescue.windows?.addEventListener("change",sync);
    return ()=>rescue.windows?.removeEventListener("change",sync);
  },[rescue]);
  const sending=state==="sharing",asking=state==="asking";
  const ready=sending||state==="armed"||state==="standby"||state==="desktopReady";
  const active=until>Date.now();
  const unavailable=native?state!=="desktopReady":!(typeof navigator.mediaDevices?.getDisplayMedia==="function"&&"setCaptureHandleConfig" in navigator.mediaDevices);
  const video=sending?"Enviando video · máximo 12 s":asking?"Elige esta pestaña de SpeakDent":
    state==="standby"?"Pestaña autorizada · sin transmitir":ready?"Video listo · sin transmitir":
    state==="desktopOff"?"Video desactivado en la barra de Windows":state==="denied"?"Activación incompleta · video apagado":
    native?"Inicia Niza en Windows":unavailable?"Video no disponible aquí":"Video desactivado";
  // Minimizar solo cambia la presentación. Una transmisión y el selector de permisos siempre se muestran.
  const compactable=floating&&developer&&!sending&&!asking;
  const status=(native?"":"Rescate web automático · ")+video+" · "+(active?"Respaldo activo":"Respaldo desactivado");
  const alert=state==="denied"||message&&message!=="Respaldo privado activo"?state+":"+message:undefined;
  if(compactable&&!expanded&&(!alert||dismissed===alert)){
    return <button type="button" data-testid="gpt-live-rescue" aria-expanded={false}
      aria-label={"Mostrar rescate visual · "+status} title={status}
      className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#d9d5e4] bg-white px-3 text-xs font-semibold text-[#473a6d] shadow-sm"
      onClick={()=>setExpanded(true)}>
      <svg className="size-4" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-4 0h8"/>
      </svg> Rescate
      <span aria-hidden="true" className={"size-2 rounded-full "+(active?"bg-emerald-600":"bg-slate-400")}/>
    </button>;
  }
  return <div data-testid="gpt-live-rescue"
    style={sending&&floating?{visibility:"visible",position:"fixed",bottom:16,right:16,maxWidth:"min(22rem,90vw)"}:undefined}
    className={"sticky top-0 z-10 max-w-sm shrink-0 rounded-xl border px-3 py-2 text-left text-xs shadow-sm "+
      (sending?"border-red-500 bg-red-50 text-red-900":active?"border-emerald-300 bg-emerald-50 text-emerald-950":"border-[#d9d5e4] bg-white text-[#473a6d]")}>
    {compactable&&<button type="button" aria-label="Minimizar rescate visual" title="Minimizar sin detener"
      className="float-right ml-2 inline-flex size-8 items-center justify-center rounded-full hover:bg-black/5"
      onClick={()=>{setDismissed(alert);setExpanded(false);}}>
      <svg className="size-4" aria-hidden="true" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="m4 4 8 8M4 12l8-8"/>
      </svg>
    </button>}
    <div role="status" className="font-semibold">
      {!native&&<p>Rescate web automático por controles</p>}
      <p>{video}</p>
      {developer&&<p>{automatic?(active?"Respaldo automático activo en este equipo":"Respaldo automático pendiente"):active?"Respaldo activo hasta medianoche · Chile":"Respaldo desactivado"}</p>}
      {failure&&<p role="alert">{failure}</p>}
      {message&&message!=="Respaldo privado activo"&&<p className="break-words font-normal">{message}</p>}
    </div>
    {developer&&<>
      {native&&<p className="mt-1">Autoriza el video en la barra de Windows. Solo ante atascos. Las capturas pueden incluir datos clínicos. Se cifran y conservan 7 días. El respaldo automático se renueva en esta cuenta y perfil de Windows hasta revocarlo.</p>}
      {native&&!automatic&&!active&&<button type="button" className="mt-1 min-h-8 rounded-lg bg-[#473a6d] px-2 font-semibold text-white"
        onClick={e=>{if(e.isTrusted)setFailure(rescue.windows.remember()?"":"Comprueba el permiso de video en Windows y el almacenamiento de este equipo.");}}>Autorizar respaldo automático en este equipo</button>}
      {!native&&!active&&!asking&&!unavailable&&<p className="mt-1">Opcional. Niza ya puede localizar controles sin video. Al compartir la pestaña, la vista puede incluir datos clínicos. Capturas privadas cifradas por 7 días. Hasta medianoche de Chile o al salir o recargar.</p>}
      {native&&automatic?<button type="button" className="mt-1 min-h-8 font-semibold underline"
        onClick={()=>{rescue.stop();setFailure(rescue.windows.forget()?"":"No se pudo borrar el permiso. Desmarca el video en la barra de Windows.");}}>Revocar respaldo automático</button>:active||asking?<button type="button" className="mt-1 min-h-8 font-semibold underline"
        onClick={()=>rescue.deactivateDay()}>{asking?"Cancelar":native?"Desactivar respaldo":"Detener video y respaldo"}</button>:
      <button type="button" disabled={unavailable} className="mt-1 min-h-8 rounded-lg bg-[#473a6d] px-2 font-semibold text-white disabled:opacity-50"
        onClick={e=>{if(e.isTrusted){setExpanded(false);setDismissed(undefined);void rescue.activateDay();}}}>{native?"Activar respaldo solo por hoy":"Compartir video con respaldo"}</button>}
    </>}
    {sending&&floating&&<button type="button" className="ml-3 min-h-8 font-semibold underline" onClick={finish}>Colgar</button>}
  </div>;
}
