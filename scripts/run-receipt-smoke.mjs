import {mkdtemp,rm,writeFile,readdir,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawn,spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {setTimeout as delay} from "node:timers/promises";
const root=fileURLToPath(new URL("../",import.meta.url));
const key=process.env.OPENAI_LAB_API_KEY?.trim();
if(!key||/[\r\n]/.test(key))throw Error("Falta el secreto exclusivo OPENAI_LAB_API_KEY");
const folder=await mkdtemp(join(tmpdir(),"speakdent-receipt-smoke-"));
const envFile=join(folder,"receipt.env"),sqlFile=join(folder,"schema.sql");
const wrangler=join(root,"node_modules/wrangler/bin/wrangler.js"),config=join(root,"wrangler.receipt-smoke.jsonc");
const isolated={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HOME:folder,USERPROFILE:folder,TMP:folder,TEMP:folder,CI:"true",CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:"false",CLOUDFLARE_INCLUDE_PROCESS_ENV:"false",WRANGLER_SEND_METRICS:"false",WRANGLER_LOG_PATH:join(folder,"wrangler.log")};
let child,exited=false;
try{
 await writeFile(envFile,"OPENAI_API_KEY="+JSON.stringify(key)+"\n",{mode:0o600});
 const dir=join(root,"drizzle"),files=(await readdir(dir)).filter(f=>/^\d{4}_.+\.sql$/.test(f)).sort();
 await writeFile(sqlFile,(await Promise.all(files.map(f=>readFile(join(dir,f),"utf8")))).join("\n"));
 const result=spawnSync(process.execPath,[wrangler,"d1","execute","DB","--local","--config",config,"--persist-to",folder,"--file",sqlFile],{cwd:root,env:isolated,encoding:"utf8"});
 if(result.status!==0)throw Error("Inicialización D1 local falló: "+(result.stderr||result.stdout||"").slice(-1800));
 const server=createServer();await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const port=server.address().port;await new Promise(resolve=>server.close(resolve));
 child=spawn(process.execPath,[wrangler,"dev","--local","--env-file",envFile,"--config",config,"--persist-to",folder,"--ip","127.0.0.1","--port",String(port),"--inspector-port","0"],{cwd:root,env:{...isolated,CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:"true"},stdio:["ignore","pipe","pipe"]});
 let logs="";child.on("exit",()=>{exited=true;});child.on("error",e=>{exited=true;logs+=String(e);});
 for(const stream of [child.stdout,child.stderr])stream.on("data",b=>{logs=(logs+b.toString()).slice(-8000);});
 const url="http://127.0.0.1:"+port;let ready=false;
 for(let i=0;i<120&&!exited;i++){try{if((await fetch(url+"/ready",{signal:AbortSignal.timeout(1000)})).status===404){ready=true;break;}}catch{}await delay(500);}
 if(!ready)throw Error("Worker temporal no disponible: "+logs.replaceAll(key,"[REDACTED]"));
 const response=await fetch(url+"/run",{method:"POST",signal:AbortSignal.timeout(120000)});
 const data=await response.json();console.log(JSON.stringify(data,null,2).replaceAll(key,"[REDACTED]"));
 if(!response.ok||!data.passed||data.results?.length!==14)throw Error("Prueba real de voucher no aprobada");
}finally{
 if(child){child.kill();for(let i=0;i<20&&!exited;i++)await delay(100);if(!exited)child.kill("SIGKILL");}
 await rm(folder,{recursive:true,force:true,maxRetries:5});
}
