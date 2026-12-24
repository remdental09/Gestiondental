import test from "node:test";
import assert from "node:assert/strict";
import {IntentMonitor} from "../lib/niza-intent.ts";

test("un anuncio de éxito sin buscar el arancel requiere revisión",()=>{
  const events=[],m=new IntentMonitor(e=>events.push(e));
  m.heard(1,"text","busca el arancel");
  m.reply("Listo",true);
  m.stop("closed");
  assert.equal(events.at(-1)?.result,"unsupported_claim");
});
