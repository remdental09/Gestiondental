import {remember,reasons} from "./niza-visual-attempts.ts";
import {operationReceipt} from "./niza-operation-client.ts";
import type {Operation} from "./niza-operations.ts";
import {imageLimit,visualRequest,type Target,type Lesson} from "./niza-visual-evidence.ts";
import {learnedControl} from "./niza-learning.ts";
import {preciseControl} from "./live-computer.ts";
import {refNote} from "./live-refs.ts";
import {normalizeLabel} from "./live-labels.ts";

type Grant={scope:string;grant:string;until:number};
type Next={next:string;nextLabel:string;effect:boolean};
const short=(value:unknown)=>typeof value==="string"?value.trim().slice(0,120):"";
const targetLabel=(args:Record<string,unknown>)=>short(args.query??args.label??(typeof args.ref==="string"?refNote(args.ref)?.label:""));
function frame(video:HTMLVideoElement,source?:HTMLCanvasElement){
  if(source&&source.width&&source.height){
    for(const quality of [0.82,0.62,0.42]){
      const url=source.toDataURL("image/jpeg",quality);
      if(url.length<=imageLimit)return url;
    }
  }
  if(!video.videoWidth||!video.videoHeight||video.readyState<2)return;
  const canvas=document.createElement("canvas");
  try{
    const scale=Math.min(1,1440/video.videoWidth,1000/video.videoHeight);
    canvas.width=Math.round(scale*video.videoWidth);canvas.height=Math.round(scale*video.videoHeight);
    const ctx=canvas.getContext("2d");if(!ctx)return;
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    for(const quality of [0.82,0.62,0.42]){
      const url=canvas.toDataURL("image/jpeg",quality);
      if(url.length<=imageLimit)return url;
    }
  }finally{canvas.width=0;}
}

// Sin persistencia de imágenes en el cliente. No solicita permisos ni abre otra pista.
export class VisualBackup{
  private grant?:Grant;
  private lessons:Lesson[]=[];
  private generation=0;
  private abort=new AbortController();
  private timer?:ReturnType<typeof setTimeout>;
  private notify:(message:string,until:number)=>void;
  private scope="";
  private place:()=>{section?:string;tab?:string}=()=>({});
  constructor(notify:(message:string,until:number)=>void){this.notify=notify;}
  connect(scope:string,place:()=>{section?:string;tab?:string}){
    this.scope=scope;this.place=place;
    void this.refresh();
  }
  async refresh(){
    const n=++this.generation;
    this.lessons=[];
    if(!this.scope)return;
    try{
      const r=await visualRequest<{lessons:Lesson[]}>("lessons",{scope:this.scope},undefined,this.abort.signal);
      if(n===this.generation&&Array.isArray(r.lessons))this.lessons=r.lessons;
    }catch{/* La búsqueda normal funciona sin correcciones. */}
  }
  async arm(expired?:()=>void){
    const scope=this.scope,signal=this.abort.signal;
    if(!scope||this.grant)return false;
    try{
      const g=await visualRequest<Grant>("shift",{scope,consent:true},undefined,signal);
      if(signal.aborted||this.scope!==scope||g.scope!==scope||!Number.isSafeInteger(g.until)||g.until<=Date.now()||!g.grant?.startsWith("day."))return false;
      this.grant=g;
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>{if(this.grant===g){this.revoke();expired?.();}},g.until-Date.now());
      this.notify("Respaldo privado activo",g.until);
      return true;
    }catch{if(!signal.aborted)this.notify("No se pudo activar el respaldo.",0);return false;}
  }
  revoke(){
    clearTimeout(this.timer);this.abort.abort();this.abort=new AbortController();
    this.grant=undefined;this.notify("",0);
  }
  close(){this.scope="";this.lessons=[];this.generation++;this.revoke();}
  target(tool:string,args:Record<string,unknown>):Target{
    const place=this.place();
    return {section:short(place.section),tab:short(place.tab),tool,query:targetLabel(args),context:short(args.context)};
  }
  lookup(tool:string,args:Record<string,unknown>){
    const original=preciseControl(args,tool);
    if(original||args.ref||args.expect||!this.lessons.length)return original;
    const label=learnedControl(this.lessons,this.target(tool,args));
    if(!label)return;
    const match=preciseControl({...args,label,query:label},tool);
    if(match&&normalizeLabel(match.label)===normalizeLabel(label))return match;
  }
  authorized(){return !!this.grant&&this.grant.until>Date.now();}
  missed(event?:Operation){
    if(!event)return;
    const reason=this.grant?"source":"off";
    remember(this.scope,event,reason);
    this.notify(reasons[reason],this.grant?.until??0);
  }
  start(track:MediaStreamTrack,tool:string,args:Record<string,unknown>,current:()=>boolean,source?:HTMLCanvasElement){
    const grant=this.grant,signal=this.abort.signal;
    if(!grant||grant.until<=Date.now()||!this.scope)return;
    const target=this.target(tool,args),scope=this.scope;
    const safe=()=>!signal.aborted&&this.grant===grant&&Date.now()<grant.until&&current()&&!document.hidden&&
      !document.querySelector('input[type="password"]:not([hidden])')&&track.readyState==="live"&&track.enabled;
    if(!safe())return;
    const video=document.createElement("video");
    video.muted=true;video.playsInline=true;video.srcObject=new MediaStream([track]);
    let before:string|undefined,after:string|undefined,step:Next|undefined,ended=false;
    let ready!:()=>void;
    const first=new Promise<void>(resolve=>{ready=resolve;});
    const release=()=>{ended=true;ready();track.stop();video.pause();video.srcObject=null;};
    signal.addEventListener("abort",release,{once:true});
    const snap=()=>{try{if(!ended&&safe())return frame(video,source);}catch{}};
    // El primer JPEG del puente ya está decodificado aunque WebRTC siga detenido.
    const initial=()=>{
      if(!step&&!before)before=snap();
      if(before)ready();
    };
    initial();
    let newerFrame=false;
    const sample=()=>{
      if(ended||step)return;
      if(before){newerFrame=true;return;}
      initial();
      video.requestVideoFrameCallback?.(sample);
    };
    video.requestVideoFrameCallback?.(sample);
    video.onloadeddata=initial;
    void video.play().catch(()=>{});
    this.notify("Buscando "+(target.query||"el control")+" · "+target.section,grant.until);
    return {
      first:()=>Promise.race([first,new Promise<void>(resolve=>setTimeout(resolve,1000))]),
      async follow(next:string,nextArgs:Record<string,unknown>,effect:boolean){
        if(ended||!safe())return;
        step={next,nextLabel:targetLabel(nextArgs),effect};
        if(!before)return;
        // Esperar una imagen posterior al resultado. Nunca prolongar el límite de 12 s.
        await new Promise<void>(resolve=>{
          const timeout=setTimeout(resolve,460);
          video.requestVideoFrameCallback(()=>{clearTimeout(timeout);after=snap();resolve();});
        });
      },
      finish:(event?:Operation)=>{
        // Si solo observó, usar la última vista disponible sin atribuirle una acción.
        if(!step&&before&&newerFrame&&(event?.result==="rescue_timeout"||event?.result==="unresolved"))after=snap();
        if(!step&&!before)before=snap();
        const valid=safe()&&!ended;
        signal.removeEventListener("abort",release);release();
        if(!event)return;
        const status=(reason:keyof typeof reasons)=>{
          remember(scope,event,reason);
          if(!signal.aborted)this.notify(reasons[reason],grant.until);
        };
        if(!valid||!before){
          status(signal.aborted?"expired":!valid?"context":"frame");
          return;
        }
        const pair={...target,event,before,after,...step};
        status("pending");
        void (async()=>{
          try{
            const ack=await Promise.race([operationReceipt(event),new Promise<false>(r=>setTimeout(()=>r(false),15000))]);
            if(signal.aborted||this.grant!==grant||Date.now()>=grant.until)return status("expired");
            if(!ack)return status("receipt");
            await visualRequest("store",{scope:grant.scope,pair},grant.grant,signal);
            status(after?"pair":"initial");
          }catch(error){
            const code=error instanceof Error?error.message:"";
            status(signal.aborted?"expired":code==="403"?"denied":code==="409"?"conflict":
              code==="400"?"invalid":code==="503"?"unavailable":"network");
          }
        })();
      }
    };
  }
}
