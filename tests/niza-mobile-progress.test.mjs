import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mobileThinking, mobileToolProgress, mobileToolResult, mobileResponseFinished } from "../lib/live-mobile-progress.ts";
import { isMobilePhoneBrowser } from "../lib/live-call-interruption.ts";
const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
test("Android, iPhone y cápsula Android usan el progreso sin activar navegación", () => {
  for (const ua of ["Android Mobile Chrome", "Android SpeakDentApp/1", "iPhone Mobile Safari"]) assert.equal(isMobilePhoneBrowser(ua), true);
  assert.equal(isMobilePhoneBrowser("Windows Chrome"), false);
  assert.match(panel, /const mobileSession = isMobilePhoneBrowser\(\)/);
  assert.match(panel, /nizaModeRef\.current === "pantalla" && !taskStop && !retryReasoning && !engineCall/);
  assert.match(panel, /data-testid="niza-mobile-progress"/);
  assert.match(panel, /data-testid="niza-compact-progress"/);
  assert.match(panel, /<\/NizaHandsFreeControls>\s*\{mobileActivity\}/);
});
test("el progreso muestra trabajo real y distingue espera, error y verificación", () => {
  const step = mobileToolProgress("create_appointment");
  assert.equal(step.label, "Agendar cita");
  assert.equal(step.phase, "working");
  assert.equal(mobileToolProgress("list_patient_images").label, "Consultar imágenes de la ficha");
  assert.equal(mobileToolProgress("unmapped_internal_tool").label, "Procesar solicitud");
  const result = value => mobileToolResult(step, JSON.stringify(value));
  assert.equal(result({needsVoiceConfirmation:true,done:false}).phase, "waiting");
  assert.equal(result({nextQuestion:"dato ficticio"}).phase, "waiting");
  assert.equal(result({saved:false}).phase, "error");
  assert.equal(result({saved:true,verified:true}).status, "Resultado verificado");
  assert.notEqual(result({saved:true}).status, "Resultado verificado");
  assert.equal(result({blocked:true}).phase, "waiting");
  assert.equal(result({partial:true}).phase, "error");
  assert.equal(mobileToolResult(step,"texto sin verificar").phase, "error");
  assert.equal(mobileResponseFinished(mobileThinking(),false).phase, "finished");
  assert.equal(mobileResponseFinished(step,true).phase, "error");
  assert.equal(mobileResponseFinished(result({needsVoiceConfirmation:true}),false).phase,"waiting");
});
test("el indicador se actualiza antes de ejecutar, después del resultado y se limpia al cerrar la sesión", () => {
  assert.ok(panel.indexOf("if (mobileStep) setMobileProgress(mobileStep)") < panel.indexOf("const { dialogs } = await withVoiceDialogs"));
  assert.match(panel,/setMobileProgress\(mobileToolResult\(mobileStep, output\)\)/);
  assert.match(panel,/orchestratorRef\.current\.endSession\(\);\s*setMobileProgress\(null\)/);
  assert.match(panel,/session\.delegation\.created[^\n]*mobileThinking/);
});

test("guardar presupuesto muestra el motivo estructurado: espera, precio, identidad, revisión o fallo real",()=>{
  const step=mobileToolProgress("save_budget_draft");
  const result=value=>mobileToolResult(step,JSON.stringify({saved:false,...value}));
  const ask=result({needsVoiceConfirmation:true,question:"¿Guardar?",message:"El borrador se conserva."});
  assert.equal(ask.phase,"waiting");assert.equal(ask.status,"Esperando tu confirmación");
  assert.equal(result({reason:"save_intent_required",message:"El borrador sigue preparado."}).phase,"waiting");
  assert.equal(result({reason:"draft_identity_required"}).phase,"waiting");
  assert.equal(result({reason:"no_open_draft",message:"Sin borrador."}).status,"No se encontró el borrador activo.");
  for(const value of [{message:"El borrador se conserva"},{reason:"editor_unavailable"},{reason:"draft_response_invalid"},{reason:"patient_mismatch"},{reason:"permission"},{reason:"save_context_changed"},{reason:"stale_revision"},{needsPriceDecision:true},{needsChoice:true},{uncertain:true},{pending:true}])assert.notEqual(result(value).status,"No se encontró el borrador activo.");
  assert.equal(result({pending:true}).phase,"working");assert.equal(result({needsPriceDecision:true}).phase,"waiting");
  const completed=mobileToolResult(step,JSON.stringify({ok:true,saved:true,verified:true}));
  assert.equal(mobileResponseFinished(completed,true).status,"Resultado verificado");
  assert.deepEqual(mobileResponseFinished(ask,true),ask);
});

test("al mostrar la agenda con grabación, los avisos tienen su propia fila y el resultado normal se anuncia sin ocuparla", () => {
  const compact = panel.slice(panel.indexOf("if (compactView) {"), panel.indexOf("if (floating && !sessionOpen && !draft && !error && !chatOpen) {"));
  const phone = compact.slice(compact.indexOf("if (phoneWake)"), compact.indexOf("\n    }"));
  const status = phone.match(/<div role="status"[\s\S]*?<\/div>/)?.[0];
  assert.ok(status);
  assert.match(status, /progress.phase === "finished" && !progress.calendarWarning \? "sr-only" : "line-clamp-2/);
  assert.match(status, /niza-compact-notice/);
  assert.doesNotMatch(status, /<button|<label/);
  assert.match(phone, /flex flex-wrap[^"]*" role="group"/);
  assert.doesNotMatch(phone, /\{captureControl\}|mobileProgress\.label|right-24/);
  assert.match(phone, /onClick=\{returnToMicByVoice\}/);
  assert.match(phone, /recording\.current\?\.stop\(\)/);
  assert.match(phone, /onClick=\{finishSession\}/);
  assert.match(phone, /<audio ref=\{audioRef\}/);
  assert.match(phone, /attachImage\(file\)/);
  assert.match(phone, /attachImage\(null\)/);
  const step = mobileToolProgress("show_app");
  const result = mobileToolResult(step, JSON.stringify({shown:true}));
  assert.equal(result.label,"Procesar solicitud");
  assert.equal(result.phase,"finished");
  assert.equal(result.status,"Resultado recibido; Niza te informa");
  assert.ok(!result.calendarWarning);
  for (const calendar of ["pending","queue-error"]) {
    const appointment = mobileToolResult(mobileToolProgress("create_appointment"),JSON.stringify({created:true,saved:true,verified:true,calendar}));
    assert.equal(appointment.calendarWarning,true);
  }
});
