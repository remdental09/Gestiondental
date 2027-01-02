// node --expose-gc tests/bench-niza-resources.mjs [directorio-de-la-versión-base]
// Con una copia base local se alterna el orden de las versiones en cada ronda.
// No usa red. No mide micrófono, GPT-Live, D1 ni localStorage real.
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {controlTone,controlFrame,operationEvent} from "./fixtures/niza-resources.mjs";

const tone=controlTone(),delayed=tone.map(x=>x*.3),mixed=delayed.map((x,i)=>x+.03*Math.sin(i));
const frames=Array(175).fill(controlFrame()),samples=frames.length*frames[0].length;
const events=Array.from({length:512},()=>operationEvent());
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
async function tasks(root){
  const file=name=>pathToFileURL(resolve(root,"lib",name));
  const {OutputEcho,recoveryWave}=await import(file("niza-transcript-recovery.ts"));
  const {ReportQueue}=await import(file("niza-operation-client.ts"));
  return {
    "WAV 35 s x 24"(){
      let bytes=0;
      for(let i=0;i<24;i++)bytes+=recoveryWave(frames,samples).size;
      assert.equal(bytes,24*(samples*2+44));
    },
    "Eco y mezcla 48 kHz x 512"(){
      const echo=new OutputEcho();
      let matches=0;
      for(let i=0;i<512;i++)matches+=+echo.sample(i%2?mixed:delayed,tone,48000);
      assert.equal(matches,256);
    },
    async "512 eventos sin conexión y reenvío en memoria"(){
      let value="[]",connected=false,delivered=0;
      const q=new ReportQueue(async batch=>{
        if(!connected)return false;
        delivered+=batch.length;
        return batch.map(({id,result})=>({id,result}));
      },{getItem:()=>value,setItem:(_,next)=>{value=next;}});
      try{
        for(const event of events)q.push(event);
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(JSON.parse(value).length,events.length);
        connected=true;
        await q.flush();
        assert.equal(value,"[]");
        assert.equal(delivered,events.length);
      }finally{q.stop();}
    }
  };
}

const current=await tasks(process.cwd());
const baseline=process.argv[2]?await tasks(process.argv[2]):null;
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,gc:!!global.gc}));
for(const name of Object.keys(current)){
  const cases=baseline?[["base",baseline[name]],["actual",current[name]]]:[["actual",current[name]]];
  const runs=cases.map(([version,fn])=>({version,fn,times:[],cpu:[]}));
  for(const {fn} of runs)await fn();
  for(let i=0;i<9;i++){
    for(const {fn,times,cpu} of i%2?[...runs].reverse():runs){
      global.gc?.();
      const start=performance.now(),usage=process.cpuUsage();
      await fn();
      const spent=process.cpuUsage(usage);
      times.push(performance.now()-start);
      cpu.push((spent.user+spent.system)/1000);
    }
  }
  for(const {version,times,cpu} of runs){
    console.log(JSON.stringify({name,version,ms:median(times),cpuMs:median(cpu),times,cpu}));
  }
}
