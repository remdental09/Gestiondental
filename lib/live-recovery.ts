/** Recuperación de alcance cerrado: exclusivamente comprobaciones técnicas de lectura. */
export const recoveryActions={
 recheck_db:{label:"Recuperar comprobación de base de datos",description:"Repite SELECT 1 si la primera lectura falla. No consulta ni altera fichas."},
 recheck_storage:{label:"Recuperar comprobación de almacenamiento",description:"Repite HEAD de una clave de prueba si falla. No abre archivos clínicos."},
 refresh_catalog:{label:"Volver a consultar catálogo",description:"Consulta de nuevo el catálogo de herramientas si falla. No ejecuta ninguna herramienta clínica."},
 recheck_queue:{label:"Revalidar orquestador aislado",description:"Ejecuta una cola sintética nueva; no toca la sesión, borradores ni tareas reales."}
} as const;
export type RecoveryAction=keyof typeof recoveryActions;
export type RecoveryOutcome="already_ok"|"check_recovered"|"still_failed";
export type RecoveryReceipt={action:RecoveryAction;before:"ok"|"failed";after:"ok"|"failed";attempts:1|2;outcome:RecoveryOutcome;checkedAt:string};
export function parseRecoveryRequest(value:unknown):RecoveryAction|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const v=value as Record<string,unknown>;
 return Object.keys(v).length===2&&v.confirmed===true&&typeof v.action==="string"&&Object.hasOwn(recoveryActions,v.action)?v.action as RecoveryAction:null;
}
/** A lo sumo dos intentos, únicamente sobre funciones de prueba inyectadas por el servidor. */
export async function supervisedRecovery(action:RecoveryAction,probe:()=>Promise<boolean>,now=()=>new Date()):Promise<RecoveryReceipt>{
 const check=async()=>{try{return await probe()===true;}catch{return false;}};
 const before=await check();
 const after=before?true:await check();
 return {action,before:before?"ok":"failed",after:after?"ok":"failed",attempts:before?1:2,outcome:before?"already_ok":after?"check_recovered":"still_failed",checkedAt:now().toISOString()};
}
export const recoveryOutcomeText:Record<RecoveryOutcome,string>={
 already_ok:"Comprobación correcta desde el primer intento; no fue necesario repetirla.",
 check_recovered:"La comprobación falló inicialmente y respondió al repetirla. La causa de fondo no está confirmada.",
 still_failed:"La comprobación continúa fallando. Requiere revisión del desarrollador."
};
