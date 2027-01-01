import test from 'node:test';
import assert from 'node:assert/strict';
import {displayGate} from '../lib/live-display-gate.ts';

test('computador: llevar la vista, abrir fichas y bajar no exigen «muéstrame»',()=>{
 for(const text of ['ve a la pestaña de evoluciones','abre la ficha de Ana Pérez','baja hasta el odontograma','revisa la agenda de mañana','']){
  const g=displayGate({mobile:false,latest:text,atCall:text,sameTurn:true});
  assert.equal(g.allowed,true,text);
 }
});
test('celular: solo una petición expresa autoriza mostrar',()=>{
 assert.equal(displayGate({mobile:true,latest:'agenda a Ana mañana a las diez',atCall:'',sameTurn:true}).allowed,false);
 assert.equal(displayGate({mobile:true,latest:'muéstrame la evolución de Ana',atCall:'',sameTurn:true}).allowed,true);
});
test('celular manos libres: la transcripción parcial al llamar se completa después del mismo turno',()=>{
 // La llamada entra con «muéstrame la» y la transcripción final es otra cadena: antes se tomaba por otro turno.
 assert.equal(displayGate({mobile:true,latest:'Muéstrame la evolución de ayer',atCall:'muéstrame la',sameTurn:true}).explicit,true);
 assert.equal(displayGate({mobile:true,latest:'',atCall:'muéstrame la ficha',sameTurn:true}).explicit,true);
});
test('una intervención nueva no hereda la autorización',()=>{
 assert.equal(displayGate({mobile:true,latest:'muéstrame la ficha',atCall:'muéstrame la ficha',sameTurn:false}).allowed,false);
 assert.equal(displayGate({mobile:true,latest:'muéstrame la ficha',atCall:'',sameTurn:false}).explicit,false);
});
