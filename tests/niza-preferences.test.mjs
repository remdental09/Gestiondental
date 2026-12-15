import test from "node:test";
import assert from "node:assert/strict";
import {parsePreference,updatePreferences,preferenceInstruction} from "../lib/niza-preferences.ts";
test("las correcciones recurrentes activan preferencias sin inferir hechos",()=>{
 const entry=parsePreference({kind:"correccion",phrase:"muela del juicio",replacement:"tercer molar"});
 assert.ok(entry);
 const once=updatePreferences([],"observe",entry);
 assert.equal(once[0].count,1);
 const twice=updatePreferences(once,"observe",entry);
 assert.equal(twice[0].count,2);
 assert.deepEqual(updatePreferences(twice,"forget",entry),[]);
 assert.match(preferenceInstruction(twice),/Nunca infieras hallazgos/);
});
test("preferencias explícitas y entradas inválidas",()=>{
 const entry=parsePreference({kind:"estilo",phrase:"redacción",replacement:"breve"});
 assert.equal(updatePreferences([],"remember",entry)[0].count,2);
 assert.equal(parsePreference({kind:"otro",phrase:"x",replacement:"y"}),null);
 assert.equal(parsePreference({kind:"estilo",phrase:"x",replacement:"y\nz"}),null);
});
