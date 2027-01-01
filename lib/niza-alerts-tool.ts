export const alertsTool={
 type:"function" as const,name:"review_clinical_alerts",strict:false,
 description:"Revisa avisos clínicos de la ficha identificada por patientId. Solo lectura. Puede comparar piezas y estados dictados o una evolución propuesta. Comunica avisos brevemente y permite continuar.",
 parameters:{type:"object",additionalProperties:false,required:["patientId"],properties:{
 patientId:{type:"integer",minimum:1},body:{type:"string"},clinicalDate:{type:"string"},
 teeth:{type:"array",items:{type:"object",properties:{tooth:{type:"integer"},status:{type:"string"}},required:["tooth","status"],additionalProperties:false}}
 }}};
