import assert from "node:assert/strict";
import test from "node:test";
import {cancelPendingAct} from "../lib/live-showcase.ts";
import {waitForUiMatch,trackUiInterrupt} from "../lib/live-ui-wait.ts";
import {waitVideo} from "../lib/live-web-video.ts";
import {VisualRescue} from "../lib/live-visual-rescue.ts";
import {watchWindow} from "../lib/niza-window-proof.ts";

test("62849b13 · detener y continuar no renueva las comprobaciones ni cierres anteriores",async()=>{
  const before=trackUiInterrupt();
  const hidden={isConnected:false,getAttribute:()=>null};
  const closed=watchWindow(hidden);
  const waiting=waitForUiMatch(()=>null,4000);
  cancelPendingAct();
  const now=trackUiInterrupt();
  assert.equal(await waiting,null);
  assert.equal(await closed(),false);
  assert.ok(before()&&!now());
  assert.equal(await waitForUiMatch(()=>"visible",4000),"visible");
});
test("4d635668 · un nuevo destino DOM no acredita el clic ni abre vídeo",async()=>{
  const rescue=new VisualRescue(()=>{});
  let reports=0;
  const output=JSON.stringify({done:false,uiIssue:"ui_stale",domRescue:{controls:[{ref:"e8"}],recoveredRef:"e8"}});
  const unchanged=await rescue.outcome("click",output,1,()=>true,()=>{reports++});
  assert.equal(reports,0);
  assert.equal(unchanged,output);
});
test("Revocar vídeo interrumpe la espera del fotograma sin esperar al plazo",{timeout:1000},async()=>{
  const stop=new AbortController();
  const pending=waitVideo(4000,stop.signal);
  stop.abort();
  await pending;
  await waitVideo(4000,stop.signal);
});
