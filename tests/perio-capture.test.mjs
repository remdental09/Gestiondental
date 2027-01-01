import {PerioTurn,isPerioResume} from "../lib/perio-turn.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {runInNewContext} from "node:vm";
const source=readFileSync(new URL("../components/perio-guide.tsx",import.meta.url),"utf8");
function setup(){
 const timers=[],heard=[];
 const env={PerioTurn,isPerioResume,session:{current:null},turn:{current:null},active:{current:true},speaking:{current:false},muted:{current:false},recognizer:{current:null},clip:{current:{}},
 Recognition:class {starts=0;start(){this.starts++}},releaseMicHold(){},startClip(){},setListening(v){env.ready=v},setError(v){env.error=v},release:{},hearRef:{current:v=>heard.push(v)},setTimeout(fn){timers.push(fn)},ready:false};
 const listen=source.split("const listen = useCallback(")[1].split(", [startClip]);")[0];
 const bind=source.split("if (Recognition) {")[1].split("} else setError")[0];
 runInNewContext(stripTypeScriptTypes("this.listen="+listen+";this.bind=()=>{"+bind+"}"),env);
 env.bind();env.listen();
 return {env,r:env.recognizer.current,timers,heard};
}
test("La solicitud de inicio no acredita captura",()=>{
 const {env,r}=setup();assert.equal(env.ready,false);r.onaudiostart();assert.equal(env.ready,true);r.onaudioend();assert.equal(env.ready,false);
});
test("Un fin tardío no apaga el indicador de otra guía",()=>{
 const {env,r}=setup();env.bind();env.listen();env.recognizer.current.onaudiostart?.();r.onend();assert.equal(env.ready,true);
});
test("Reinicio tras silencio espera captura real",()=>{
 const {env,r,timers}=setup();r.onend();timers.shift()();assert.equal(r.starts,2);assert.equal(env.ready,false);
});
test("Una pausa por ruido descarta finales tardíos",()=>{
 const {env,r,heard}=setup();env.muted.current=true;r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:"prueba"}}]});assert.deepEqual(heard,[]);
});
test("No reinicia si habla la guía",()=>{
 const {env,r,timers}=setup();r.onend();env.speaking.current=true;timers.shift()();assert.equal(r.starts,1);
});
test("Solo entrega el resultado final una vez",()=>{
 const {r,heard}=setup();r.onresult({resultIndex:0,results:[{isFinal:false,0:{transcript:"parcial"}},{isFinal:true,0:{transcript:"prueba"}}]});assert.deepEqual(heard,["prueba"]);
});

test("Sin final: recuperación única aunque cierre el navegador",async()=>{
 const {r,heard}=setup();r.onspeechstart();r.onspeechend();r.onend();
 await new Promise(resolve=>setTimeout(resolve,300));assert.deepEqual(heard,[""]);
 r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:"tres"}}]});assert.deepEqual(heard,[""]);
});
test("Un final cancela la recuperación, el silencio no inventa respuestas",async()=>{
 const {r,heard}=setup();r.onspeechstart();r.onspeechend();
 r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:"dos"}}]});
 r.onend();await new Promise(resolve=>setTimeout(resolve,700));assert.deepEqual(heard,["dos"]);
});
test("Solo se reanuda mediante instrucción inequívoca",()=>{
 const {env,r,heard}=setup();env.muted.current=true;
 for(const transcript of ["no sigas","sigue tres","cuatro","reanuda"])r.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript}}]});
 assert.deepEqual(heard,["reanuda"]);
});
