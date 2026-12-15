import { preferenceKinds } from "./niza-preferences.ts";
export const preferenceTool={
 type:"function" as const,name:"clinical_preferences",strict:false,
 description:"Consulta preferencias personales de Niza. list lee, remember guarda una preferencia expresamente solicitada, observe registra una corrección léxica explícita y repetida, forget elimina la preferencia indicada. Nunca incluyas datos de pacientes ni infieras hechos clínicos.",
 parameters:{type:"object",additionalProperties:false,required:["action"],properties:{
 action:{type:"string",enum:["list","remember","observe","forget"]},
 kind:{type:"string",enum:[...preferenceKinds]},phrase:{type:"string",description:"Término o nombre de preferencia"},replacement:{type:"string",description:"Forma preferida o protocolo expresamente definido"}
 }}};
