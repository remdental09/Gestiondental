import test from "node:test";
import assert from "node:assert/strict";
import {withDomRescue} from "../lib/live-dom-rescue.ts";
import {claimClinicalVoice} from "../lib/clinical-voice-owner.ts";

test("rescate web preserva el resultado y no lee la vista al confirmar, guardar, detener o ceder la voz",()=>{
  let reads=0;
  const saved=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,get(){reads++;return undefined;}});
  try{
    const miss={done:false,uiIssue:"ui_missing"};
    for(const extra of [{done:true},{saved:true},{written:["x"]},{blocked:true},{pressed:true},
      {needsConfirmation:true},{needsVoiceConfirmation:true},{uncertain:true},{cancelled:true},
      {partial:true},{verified:false},{visualVerified:false},{error:"fallo"},{httpStatus:403}]){
      const r={...miss,...extra};
      assert.equal(withDomRescue("click",{},r,()=>{}),r);
    }
    const release=claimClinicalVoice();
    try{assert.equal(withDomRescue("click",{},miss,()=>{}),miss);}finally{release();}
    assert.equal(reads,0);
    assert.equal(withDomRescue("click",{},miss,()=>{}),miss);
    assert.equal(reads,1);
  }finally{
    if(saved)Object.defineProperty(globalThis,"document",saved);else delete globalThis.document;
  }
});
