import {desktopBridge} from "./live-desktop-video.ts";
import type {VisualBackup} from "./niza-visual-backup.ts";

// El permiso de vídeo del ejecutable no concede permiso para conservar imágenes.
// La preferencia no viaja al servidor. WebView2 usa su propio perfil en este PC.
export class WindowsBackup extends EventTarget {
  private bridge?:ReturnType<typeof desktopBridge>;
  private key="";
  private backup?:VisualBackup;
  private busy=false;
  private retry?:ReturnType<typeof setTimeout>;
  private generation=0;
  enabled=false;
  private allowed=false;
  private revoked=false;
  private changed(){this.dispatchEvent(new Event("change"));}
  private saved(){
    try{return !!this.key&&localStorage.getItem(this.key)==="yes";}catch{return false;}
  }
  private permission=(event:Event)=>{
    const on=(event as MessageEvent).data?.nizaEnabled;
    if(typeof on!=="boolean"||!this.bridge)return;
    this.allowed=on;
    if(!on){this.forget();return;}
    this.sync();
  };
  private storage=(event:StorageEvent)=>{
    if(event.key===this.key||event.key===null)this.sync();
  };
  private sync=()=>{
    const enabled=!this.revoked&&this.saved();
    if(enabled!==this.enabled){
      if(!enabled)this.stop();
      this.enabled=enabled;
      this.changed();
    }
    void this.renew();
  };
  private stop(){
    this.generation++;this.busy=false;clearTimeout(this.retry);
    this.backup?.revoke();
  }
  private renew=async()=>{
    const backup=this.backup;
    if(!backup||!this.allowed||!this.enabled||!this.saved()||this.busy||backup.authorized()||document.hidden)return;
    const n=this.generation;
    this.busy=true;
    clearTimeout(this.retry);
    const ok=await backup.arm(()=>{if(n===this.generation)this.sync();});
    if(n!==this.generation)return;
    this.busy=false;
    if(!ok)this.retry=setTimeout(this.sync,60000);
  };
  connect(scope:string,backup:VisualBackup){
    const bridge=desktopBridge();
    if(!bridge||!scope)return;
    this.bridge=bridge;
    this.backup=backup;
    this.key="niza.windows.backup.v1."+scope;
    bridge.addEventListener("message",this.permission);
    window.addEventListener("storage",this.storage);
    window.addEventListener("focus",this.sync);
    document.addEventListener("visibilitychange",this.sync);
    this.sync();
    try{bridge.postMessage("niza.status");}catch{this.close();}
  }
  remember(){
    if(!this.bridge||!this.allowed||!this.key||document.hidden)return false;
    try{localStorage.setItem(this.key,"yes");}catch{return false;}
    this.revoked=false;
    this.sync();
    return this.enabled;
  }
  forget(){
    this.revoked=true;
    this.stop();
    this.enabled=false;
    this.changed();
    try{if(this.key)localStorage.removeItem(this.key);return !this.saved();}catch{return false;}
  }
  close(){
    if(!this.bridge)return;
    this.bridge.removeEventListener("message",this.permission);
    window.removeEventListener("storage",this.storage);
    window.removeEventListener("focus",this.sync);
    document.removeEventListener("visibilitychange",this.sync);
    this.stop();
    this.bridge=undefined;this.backup=undefined;this.allowed=false;this.key="";this.enabled=false;this.revoked=false;
    this.changed();
  }
}
