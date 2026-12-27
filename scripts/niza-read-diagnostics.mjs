// Cliente de respaldo para el MISMO servidor MCP, solo en entornos con concesión técnica.
// La credencial nunca se pasa a las pruebas ni se incluye en errores.
import {fileURLToPath} from "node:url";
const endpoint="https://speakdent.cl/niza-mcp";
export async function readDiagnostics(token,request=fetch){
  if(!token)throw Error("Falta la autorización OAuth de diagnóstico.");
  let id=0;
  async function rpc(method,params){
    const notification=method==="notifications/initialized";
    const body=JSON.stringify({jsonrpc:"2.0",method,params,...(notification?{}:{id:++id})});
    const response=await request(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{"Content-Type":"application/json",Accept:"application/json, text/event-stream",
        Authorization:"Bearer "+token,"MCP-Protocol-Version":"2025-03-26"},body});
    if(!response.ok)throw Error("MCP de diagnóstico HTTP "+response.status);
    if(notification)return;
    const data=await response.json();
    if(data.id!==id||data.jsonrpc!=="2.0"||data.error||!data.result||data.result.isError)throw Error("Respuesta de diagnóstico no válida.");
    return data.result;
  }
  const init=await rpc("initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"niza-analysis",version:"1"}});
  if(init.serverInfo?.name!=="niza-diagnostics")throw Error("La conexión no es de diagnóstico.");
  await rpc("notifications/initialized",{});
  const {tools}=await rpc("tools/list",{});
  if(!Array.isArray(tools)||tools.length<1||tools.length>2||new Set(tools.map(t=>t?.name)).size!==tools.length||
    !tools.some(t=>t?.name==="read_niza_diagnostics")||tools.some(t=>!["read_niza_diagnostics","read_niza_diagnostic_detail"].includes(t?.name)||t?.annotations?.readOnlyHint!==true))
    throw Error("Se requiere el acceso exclusivo de lectura técnica.");
  const result=await rpc("tools/call",{name:"read_niza_diagnostics",arguments:{}});
  if(!Array.isArray(result.structuredContent?.failures))throw Error("Faltan agregados de diagnóstico.");
  return result.structuredContent;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(await readDiagnostics(process.env.NIZA_DIAGNOSTICS_TOKEN)));}
  catch(error){
    console.error(/^MCP de diagnóstico HTTP \d{3}$/.test(error.message)?error.message:
      process.env.NIZA_DIAGNOSTICS_TOKEN?"No se pudo verificar el canal técnico.":"Falta la autorización OAuth de diagnóstico.");
    process.exitCode=1;
  }
}
