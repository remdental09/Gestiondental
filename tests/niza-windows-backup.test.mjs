import {test} from "node:test";
import assert from "node:assert/strict";
import {WindowsBackup} from "../lib/niza-windows-backup.ts";

test("Windows · renovación por perfil y espacio, revocación y navegador sin permiso",async t=>{
 const bridge=new EventTarget(),win=new EventTarget(),doc=new EventTarget();
 const settings=new Map();
 win.chrome={webview:bridge};win.top=win;win.speakDentDesktop=1;
 const emit=nizaEnabled=>bridge.dispatchEvent(new MessageEvent("message",{data:{nizaEnabled}}));
 bridge.postMessage=msg=>{assert.equal(msg,"niza.status");emit(true);};
 for(const [key,value] of Object.entries({window:win,document:doc,location:{origin:"https://speakdent.cl"},localStorage:{
  getItem:k=>settings.get(k),setItem:(k,v)=>settings.set(k,v),removeItem:k=>settings.delete(k)
 }})){
  const prev=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  t.after(()=>{if(prev)Object.defineProperty(globalThis,key,prev);else delete globalThis[key];});
 }
 let active=false,arms=0,expire;
 const backup={authorized:()=>active,arm:async fn=>{arms++;expire=fn;active=true;return true;},revoke:()=>{active=false;}};
 const auto=new WindowsBackup();
 auto.connect("uno",backup);
 assert.equal(arms,0);
 assert.ok(auto.remember());await Promise.resolve();
 assert.equal(arms,1);assert.ok(active);
 auto.close();
 auto.connect("dos",backup);assert.equal(arms,1);assert.equal(auto.enabled,false);
 auto.close();auto.connect("uno",backup);await Promise.resolve();assert.equal(arms,2);
 active=false;expire();await Promise.resolve();assert.equal(arms,3);
 emit(false);assert.ok(!active&&!auto.enabled);assert.equal(settings.size,0);
 expire();emit(true);assert.equal(arms,3);
 auto.remember();assert.ok(active);assert.ok(auto.forget());assert.ok(!active);
 win.dispatchEvent(new Event("focus"));assert.equal(arms,4);auto.close();
 win.speakDentDesktop=0;auto.connect("uno",backup);assert.equal(auto.remember(),false);
 assert.equal(arms,4);
});
