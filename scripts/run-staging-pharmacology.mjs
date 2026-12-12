import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {setTimeout as delay} from "node:timers/promises";
const root=fileURLToPath(new URL("../",import.meta.url));
const folder=await mkdtemp(join(tmpdir(),"speakdent-staging-"));
const server=createServer();
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
const port=server.address().port;
await new Promise(resolve=>server.close(resolve));
const child=spawn(process.execPath,[join(root,"node_modules/wrangler/bin/wrangler.js"),"dev","--local","--config",join(root,"wrangler.staging.jsonc"),"--persist-to",folder,"--ip","127.0.0.1","--port",String(port),"--inspector-port","0"],{cwd:root,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HOME:folder,USERPROFILE:folder,TMP:folder,TEMP:folder,CI:"true",WRANGLER_SEND_METRICS:"false",WRANGLER_LOG_PATH:join(folder,"wrangler.log")},stdio:["ignore","pipe","pipe"]});
let logs="",exited=false;
child.on("exit",()=>{exited=true;});
child.stdout.on("data",b=>{logs=(logs+b.toString()).slice(-8000);});
child.stderr.on("data",b=>{logs=(logs+b.toString()).slice(-8000);});
try{
 const url="http://127.0.0.1:"+port;
 let ready=false;
 for(let i=0;i<120&&!exited;i++){try{const res=await fetch(url+"/ready",{signal:AbortSignal.timeout(1000)});if(res.status===404){ready=true;break;}}catch{}await delay(500);}
 if(!ready)throw Error("Worker local no disponible: "+logs);
 const res=await fetch(url+"/run",{method:"POST",signal:AbortSignal.timeout(60000)});
 const result=await res.json();
 if(!res.ok||!result.allPassed||result.outcomes?.length!==10)throw Error("Falló staging: "+JSON.stringify(result)+"\n"+logs);
 console.log(JSON.stringify(result,null,2));
}finally{
 child.kill();
 for(let i=0;i<20&&!exited;i++)await delay(100);
 if(!exited)child.kill("SIGKILL");
 await rm(folder,{recursive:true,force:true,maxRetries:5});
}
