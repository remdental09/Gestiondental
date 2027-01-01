// Dos copias locales aisladas con exactamente la misma prueba sintética. Sin argumentos del MCP.
import {spawnSync} from "node:child_process";
import {readFileSync,realpathSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

function run(cwd,file){
  const start=performance.now();
  const child=spawnSync(process.execPath,["--experimental-strip-types","--test","--test-reporter=tap",file],
    {cwd,timeout:120000,encoding:"utf8",env:{NODE_ENV:"test"},shell:false});
  const tap=child.stdout??"";
  const count=key=>Number(tap.match(new RegExp("^# "+key+" ([0-9]+)$","m"))?.[1]??-1);
  const failedNames=Array.from(tap.matchAll(/^not ok [0-9]+ - (regresion-[a-z-]+)$/gm),m=>m[1]);
  return {status:child.status,failedNames,assertion:tap.includes("ERR_ASSERTION"),total:count("tests"),
    passed:count("pass"),failed:count("fail"),ms:Math.round(performance.now()-start)};
}
export function verifyProposal(base,candidate,file){
  if(!/^tests\/niza-auto-[a-z0-9-]+\.test\.mjs$/.test(file)||realpathSync(base)===realpathSync(candidate))
    throw Error("Se requieren dos copias y una prueba específica.");
  const read=root=>{
    const path=join(realpathSync(root),file);
    if(realpathSync(path)!==path)throw Error("Prueba fuera de la copia.");
    return readFileSync(path);
  };
  const spec=read(base);
  if(!spec.equals(read(candidate)))throw Error("Pruebas distintas.");
  const before=run(base,file),after=run(candidate,file);
  const reproduced=before.status===1&&before.assertion&&before.failed>0&&before.total===before.passed+before.failed;
  const fixed=reproduced&&after.status===0&&after.total===before.total&&after.passed===after.total&&after.failed===0&&
    spec.equals(read(base))&&spec.equals(read(candidate));
  return {before,after,reproduced,fixed,autoPublish:false};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const result=verifyProposal(...process.argv.slice(2));
  console.log(JSON.stringify(result));
  if(!result.fixed)process.exitCode=1;
}
