import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,writeFile,rm,access} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,isAbsolute} from "node:path";
import {createPrintService,physicalPrinter} from "./service.mjs";
const run=promisify(execFile);
if(process.platform!=="win32")throw Error("SpeakDent Print requiere Windows.");
// El profesional indica la instalación local de SumatraPDF, descargada de su sitio oficial.
const exe=process.argv[2];if(!exe||!isAbsolute(exe)||!/[\\/]SumatraPDF\.exe$/i.test(exe))throw Error("Indica la ruta absoluta de SumatraPDF.exe.");await access(exe);
const ps=join(process.env.SystemRoot||"C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
const printers=async()=>{
 const {stdout}=await run(ps,["-NoProfile","-NonInteractive","-Command","$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; @(Get-CimInstance Win32_Printer | Select-Object Name,Default) | ConvertTo-Json -Compress"],{windowsHide:true,timeout:10000,maxBuffer:1024*1024});
 const parsed=JSON.parse(stdout.trim()||"[]");return (Array.isArray(parsed)?parsed:[parsed]).map(p=>({name:p.Name,default:p.Default===true}));
};
const submit=async(bytes,name,copies)=>{
 const folder=await mkdtemp(join(tmpdir(),"speakdent-print-"));
 try{const file=join(folder,"document.pdf");await writeFile(file,bytes,{flag:"wx"});await run(exe,["-print-to",name,"-print-settings",copies+"x,fit,ignore-pdf-print-settings","-silent",file],{windowsHide:true,timeout:45000,maxBuffer:1024*1024});}
 finally{await rm(folder,{recursive:true,force:true}).catch(()=>{});}
};
// La autorización se decide en el propio Windows, no desde la página ni por Niza.
const installed=(await printers()).filter(p=>physicalPrinter(p.name));
const allowedPrinters=process.argv.slice(3);
if(!allowedPrinters.length||allowedPrinters.some(name=>!installed.some(p=>p.name===name))){
 console.error("Impresoras físicas detectadas:",installed.map(p=>p.name).join(" | "));
 throw Error("Indica después de SumatraPDF los nombres exactos de las impresoras que autorizas, o usa Iniciar-SpeakDent-Print.ps1.");
}
const {server,token}=createPrintService({printers,submit,allowedPrinters});
server.listen(18763,"127.0.0.1",()=>{console.log("SpeakDent Print activo. Clave de esta sesión (no compartir):\n"+token+"\nPégala en Configuración > SpeakDent Print. Ctrl+C para detener.");});
