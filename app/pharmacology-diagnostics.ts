import {env} from "cloudflare:workers";
import {PHARMA_TABLES,pharmaSchemaRow,pharmaSyntheticChecks,type PharmaTable} from "@/lib/pharmacology-diagnostics";
import type {DiagnosticRow} from "@/lib/live-diagnostics";
/** PRAGMA fijo: no inicializa tablas ni lee filas clínicas. */
export async function pharmacologyDiagnosticRows():Promise<DiagnosticRow[]>{
 const rows=await Promise.all((Object.keys(PHARMA_TABLES) as PharmaTable[]).map(async table=>{
  const start=Date.now();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   if(!env.DB)throw Error("missing binding");
   const result=await Promise.race([env.DB.prepare("PRAGMA table_info("+table+")").all<{name:string}>(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),4000);})]);
   return {...pharmaSchemaRow(table,result.results.map(c=>c.name)),ms:Date.now()-start};
  }catch{return {...pharmaSchemaRow(table,[]),status:"error" as const,detail:"No se pudo comprobar el esquema de la tabla. Revisar binding y despliegue.",ms:Date.now()-start};}
  finally{if(timer!==undefined)clearTimeout(timer);}
 }));
 return [...rows,...pharmaSyntheticChecks(),{id:"pharma_clinical_validation",label:"Validación clínica y flujo completo",status:"warning",detail:"Requiere cotejo clínico y pruebas funcionales de receta en entorno de prueba. No se validan dosis ni se ejecutan emisiones desde este panel."}];
}
