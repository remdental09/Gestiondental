export const preventiveBytes=232000;
export const engineLabels={inicio:"Inicio del motor directo",directo:"Directo",gestion:"Gestión",presupuestos:"Presupuestos",clinico:"Clínico completo",todos:"Todos",evolucion:"Evoluciones",odontograma:"Odontograma y periodonto",documentos:"Recetas y documentos",imagenes:"Imágenes y exámenes",ficha:"Ficha y antecedentes"};
export const engineIssues=["engine_timeout","engine_size","engine_incomplete","engine_rejected","engine_transport"] as const;
export type EngineIssue=typeof engineIssues[number];
export type LoadSample={engine:keyof typeof engineLabels;bytes:number;ms:number;result:EngineIssue|"ok";recovered:boolean;split:boolean;count:number};
export type EngineEvent=LoadSample & {platform:"pc"|"android"|"ios";build:number};
export const warningBytes=preventiveBytes*0.9;
export type EngineRow={engine:keyof typeof engineLabels;platform:EngineEvent["platform"];build:number;loads:number;peak:number;avgMs:number;maxMs:number;failures:number;timeouts:number;rejected:number;sizeErrors:number;transport:number;incomplete:number;recoveries:number;splits:number;last:number;maxTools:number};
export function validEngineEvent(value:unknown):value is EngineEvent{
 if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==9)return false;
 const v=value as EngineEvent;
 const int=(n:number,max:number)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
 return typeof v.engine==="string"&&Object.hasOwn(engineLabels,v.engine)&&["pc","ios","android"].includes(v.platform)
  &&(v.result==="ok"||engineIssues.includes(v.result))&&typeof v.split==="boolean"&&typeof v.recovered==="boolean"
  &&(!v.recovered||v.result==="ok")&&int(v.build,4102444800000)&&int(v.ms,3600000)&&int(v.count,1000)&&int(v.bytes,10000000);
}
