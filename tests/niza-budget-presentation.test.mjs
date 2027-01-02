import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { budgetDraftTools, isBudgetCreationRequest, isBudgetDisplayRequest, isBudgetSaveRequest, isBudgetDiscardRequest, isBudgetActionDenied, isActiveBudgetSaveRequest, isBudgetUndefinedValueAuthorization } from "../lib/niza-budget-presentation.ts";
import { routeLiveContext } from "../lib/live-context-route.ts";
import { screenActivity } from "../lib/live-screen-activity.ts";
import { operationPhase } from "../lib/live-orchestrator.ts";
import { explicitMobileDisplay } from "../lib/live-show-phrase.ts";

test("abrir el borrador referido funciona con peticiones naturales en voz y chat", () => {
  for (const text of ["¿Puedes abrirlo?", "¿Podrías abrirlo?", "¿Me puedes abrirlo?"]) {
    assert.equal(explicitMobileDisplay(text), true, text);
    assert.equal(isBudgetDisplayRequest(text, true), true, text);
    assert.equal(isBudgetDisplayRequest(text, false), false, text);
  }
  for (const text of ["No puedes abrirlo", "Cuando puedas abrirlo", "No abras el borrador", "Guarda el borrador"]) {
    assert.equal(explicitMobileDisplay(text), false, text);
    assert.equal(isBudgetDisplayRequest(text, true), false, text);
  }
});

test("crear, mostrar y guardar presupuestos son solicitudes independientes", () => {
  for (const text of ["¿Puedes hacer un presupuesto para Ana?", "Necesito un nuevo presupuesto", "Prepara una cotización"]) {
    assert.equal(isBudgetCreationRequest(text), true, text);
    assert.equal(isBudgetDisplayRequest(text, true), false, text);
    assert.equal(isBudgetSaveRequest(text), false, text);
  }
  for (const text of ["Muéstrame el presupuesto", "¿Puedes mostrarme el PDF?", "Muéstramelo", "Muéstrame la pantalla"]) {
    assert.equal(isBudgetDisplayRequest(text, true), true, text);
    assert.equal(isBudgetCreationRequest(text), false, text);
  }
  for (const text of ["No me lo muestres", "Cuando te diga muéstrame el presupuesto", "Cómo mostrar el presupuesto", "Espera, todavía no"]) {
    assert.equal(isBudgetDisplayRequest(text, true), false, text);
  }
  assert.equal(isBudgetDisplayRequest("Muéstramelo", false), false);
  for(const text of ["Guárdalo","Guarda el presupuesto","Termínalo","Déjalo listo","Confirma el presupuesto","Finaliza la cotización"])assert.equal(isBudgetSaveRequest(text),true,text);
  for(const text of ["Sí","Guarda la receta","Déjalo listo sin guardar","Termina la evolución","No confirmes el presupuesto","Cómo guardar el presupuesto","Consulta el estado del presupuesto"])assert.equal(isBudgetSaveRequest(text),false,text);
  assert.equal(isBudgetDiscardRequest("Descarta el borrador"), true);
  assert.equal(isBudgetDiscardRequest("Descártalo"), true);
  assert.equal(isBudgetDiscardRequest("No descartes el borrador"), false);
  assert.equal(isBudgetDiscardRequest("Elimina el presupuesto guardado"), false);
  assert.equal(isBudgetSaveRequest("No lo guardes"), false);
  assert.equal(isBudgetSaveRequest("Cuando esté listo, guárdalo"), false);
});

test("solo una petición directa, no preguntas de diagnóstico ni órdenes diferidas, autoriza el guardado",()=>{
  for(const text of ["¿Por qué falla guardar el presupuesto?","¿Es necesario guardar este presupuesto?","Revisa si guardar el presupuesto funciona","Quiero guardar el presupuesto de Ana, pero primero revisa los valores","¿Guardar el presupuesto?","¿Guarda el presupuesto?","¿Guardarlo?","¿Confirma el presupuesto?","Guárdalo en borrador","Guarda el presupuesto sin finalizar","Guarda el presupuesto si está completo","Si guarda el presupuesto","Guarda la receta y revisa presupuesto","Guardar el presupuesto es obligatorio"]){
    assert.equal(isBudgetSaveRequest(text),false,text);
    assert.equal(isActiveBudgetSaveRequest(text),false,text);
  }
  for(const text of ["¿Puedes guardarlo?","Niza, por favor guarda el presupuesto","Sí, guárdalo","Si, guárdalo","Guárdame el presupuesto","Quiero que guardes el presupuesto","¿Podrías terminar el borrador?"]){
    assert.equal(isBudgetSaveRequest(text),true,text);
    assert.equal(isActiveBudgetSaveRequest(text),true,text);
  }
  assert.equal(isBudgetSaveRequest("Guarda el presupuesto de la ficha ficticia"),true);
  assert.equal(isActiveBudgetSaveRequest("Guarda el presupuesto de la ficha ficticia"),false);
  for(const text of ["Guárdalo sin precio","Guarda el presupuesto sin precios","Guárdalo aunque falten precios"])
    assert.equal(isBudgetUndefinedValueAuthorization(text),true,text);
  for(const text of ["Guárdalo, me preocupa que tenga prestaciones sin precio","Guarda el presupuesto con prestaciones sin precio que me preocupan","¿Se puede guardar sin precio?"])
    assert.equal(isBudgetUndefinedValueAuthorization(text),false,text);
});

test("preparar, consultar y enviar un presupuesto nunca navega automáticamente", async () => {
  const bridge = {
    screen: () => ({ section: "Inicio" }), active: () => true, blocked: () => false,
    navigate: () => { throw Error("No debe navegar"); },
    wait: async () => { throw Error("No debe esperar navegación"); },
  };
  for (const name of [...budgetDraftTools, "list_patient_budgets", "preview_budget_pdf", "prepare_budget_email", "send_budget_email"]) {
    assert.equal(await routeLiveContext(name, { patientId: 12 }, bridge), null, name);
  }
  for (const name of ["open_budget_draft", "edit_budget_draft", "save_budget_draft", "search_budget_tariffs", "list_patient_budgets", "preview_budget_pdf", "prepare_budget_email", "send_budget_email"]) {
    assert.equal(screenActivity(name, { patientId: 12 }, { section: "Inicio" }).target, undefined, name);
  }
});

test("el panel escrito y de voz usa la solicitud explícita para mostrar y guarda aparte", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  // La herramienta de presentación decide por contexto. Solo el canal de voz con pantalla del PC admite un parcial vinculado.
  assert.match(panel, /item.name==="show_budget_draft"\?planDraftView\(/);
  assert.match(panel, /desktopView=voiceInput&&!mobileSession&&mode==="screen"&&requestedItem\?\.name==="show_budget_draft"/);
  assert.match(panel, /display\?\.kind==="show"/);
  assert.match(panel, /display\?\.kind==="ask"/);
  assert.match(panel, /result=await runBudgetSave\(/);
  assert.match(panel, /budgetTurnRef\.current===budgetTurnAtCall/);
  assert.match(panel, /recoverSaveFromBudgetStatus\(/);
  assert.match(panel, /budgetDraftPatientRef.current=result.patientId/);
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  // Crear, editar y guardar van al motor del servidor sin abrir pantallas; solo show_budget_draft navega y abre el editor.
  const action = page.split("const liveBudgetDraftAction=async")[1].split("const liveBudgetAction=async")[0];
  const [beforeShow, rest] = action.split('if(name==="show_budget_draft"){');
  const afterShow = rest.slice(rest.indexOf('if(name==="save_budget_draft"&&!approved)'));
  for (const part of [beforeShow, afterShow]) assert.doesNotMatch(part, /navigateTo\(|setModal\((?!null)|setPrintingBudgetId\(/);
  assert.match(afterShow, /draftRequest\(op,body,request\)/);
});

test("un borrador oculto se reconoce como propuesta y espera antes de mostrarse", () => {
  assert.equal(operationPhase({prepared:true,shown:false,saved:false}), "proposal");
  assert.equal(operationPhase({shown:false,displayNotRequested:true}), "awaiting_input");
  assert.equal(operationPhase({shown:false}), "failed");
});

test("mostrar, imprimir, descartar y enviar: como la receta, solo una negativa explícita frena la llamada de Niza", () => {
  for (const text of ["", "Muéstramelo", "Imprime el presupuesto", "Descártalo", "Envíalo por correo", "Sí"]) assert.equal(isBudgetActionDenied(text), false, text);
  for (const text of ["No lo muestres", "No me lo imprimas", "No lo descartes", "No lo envíes", "Espera", "Todavía no", "Imprímelo después"]) assert.equal(isBudgetActionDenied(text), true, text);
});

test("negativas dentro de la frase frenan la acción; «no hay problema, guárdalo» no", () => {
  for (const text of ["Niza, no quiero ver el presupuesto", "Niza, no borres los borradores", "No, espera", "No", "Niza, no lo desechas todavía"]) assert.equal(isBudgetActionDenied(text), true, text);
  for (const text of ["No hay problema, guárdalo", "Guárdalo, no lleva descuento", "Elimina los otros 3"]) assert.equal(isBudgetActionDenied(text), false, text);
});
