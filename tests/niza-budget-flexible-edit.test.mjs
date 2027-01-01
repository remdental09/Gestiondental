import test from "node:test";
import assert from "node:assert/strict";
import {editVoiceBudget} from "../lib/live-budget.ts";
import {priceDecision,requestsTariffPrice} from "../lib/niza-budget-discretion.ts";
import {voiceQuestion} from "../lib/niza-voice-completeness.ts";

test("86cf12b9 · una propuesta incompleta se vuelve a evaluar con el detalle del mismo turno",()=>{
  const call={items:[{treatment:"Implante",where:"pieza 12"}]};
  assert.equal(voiceQuestion("make_budget",call,"implante",[],false)?.blocked,true);
  assert.equal(voiceQuestion("make_budget",call,"implante en la pieza 12",[],true),undefined);
  assert.equal(voiceQuestion("make_budget",call,"implante",[],true)?.blocked,true);
  assert.equal(voiceQuestion("make_budget",call,"corona sobre implante en pieza 12",[],true)?.blocked,true);
});
test("el profesional puede corregir la propuesta del arancel sin validar una cifra anterior o ambigua",()=>{
  for(const text of ["Corrige el valor del arancel de 120 mil a 90 mil","Rectifica de $120.000 a $90.000",
    "Niza, corrige el valor en 90000","Déjalo en noventa mil sin usar el arancel","Cámbialo a 90000"]){
    assert.equal(priceDecision(90000,text,true),"confirmed",text);
    assert.equal(priceDecision(120000,text,true),"conflict",text);
  }
  assert.equal(priceDecision(90000,"Corrige el precio a 90 mil",false),"conflict");
  for(const text of ["No corrijas el precio a 90 mil","¿Corrige el precio a 90 mil?","90 mil o 85 mil",
    "Cambia de 120 mil a 90 mil, mejor a 85 mil","Corrige solo el arancel","Ficha 90000","Cámbialo sin valor a 90 mil"])
    assert.equal(priceDecision(90000,text,true),"conflict",text);
});
test("editar sin repetir el precio conserva el monto acordado para esa fila y no modifica el arancel",()=>{
  for(const key of ["custom:18","catalog:1234567"]){
    const tariff=Object.freeze({key,label:"Control",price:120000,unit:"pieza",favorite:false});
    const add=editVoiceBudget("Plan",[],{operation:"add",row:{tariffKey:key,teeth:[12]}},tariff);
    assert.equal(add.items[0].amount,120000);
    const change=(items,row,source)=>editVoiceBudget("Plan",items,{operation:"update",index:0,row},source).items;
    const priced=change(add.items,{priceInput:"90 mil"});
    const revised=change(priced,{tariffKey:key,quantity:2,phase:"Control"},tariff);
    assert.equal(revised.length,1);
    assert.equal(revised[0].itemId,add.items[0].itemId);
    assert.equal(revised[0].unitPrice,90000);
    assert.equal(revised[0].amount,180000);
    assert.deepEqual(revised[0].teeth,[12]);
    assert.equal(change(revised,{tariffKey:key,unitPrice:75000},tariff)[0].amount,150000);
    const restore={tariffKey:key,useTariffPrice:true};
    assert.equal(change(priced,restore,tariff)[0].unitPrice,120000);
    assert.equal(change(priced,restore,{...tariff,price:null}),undefined);
    const pending=change(add.items,{unitPrice:0});
    assert.equal(change(pending,{tariffKey:key},tariff)[0].unitPrice,120000);
    const other={...tariff,key:"custom:22",price:70000};
    assert.equal(change(revised,{tariffKey:other.key},other)[0].amount,140000);
    assert.equal(tariff.price,120000);
  }
});

test("restaurar el arancel requiere una orden sin negativa ni otro precio",()=>{
  for(const text of ["Según mi arancel","Aplica el precio del arancel","Vuelve al valor del arancel"])
    assert.equal(requestsTariffPrice(text),true,text);
  for(const text of ["No apliques el precio del arancel","Usa mi arancel pero a 90 mil","¿Usa el arancel?","Cambia la pieza","Solo cambia la fase de la prestación del arancel","Usa el arancel de referencia","Solo consulta el valor según arancel","Cuánto vale según arancel","Cámbiala según arancel a 90.000"])
    assert.equal(requestsTariffPrice(text),false,text);
});

test("una alternativa, consulta o condicional no fija un precio",()=>{
  for(const phrase of ["Cambia el precio a 85000 o 90000","¿Cambia el precio a 85000?","Si cambiamos el precio a 85000","Si viene, cambia el precio a 85000","Cambia el control a 85000 si acepta"])
    assert.equal(priceDecision(85000,phrase,true),"conflict",phrase);
});
