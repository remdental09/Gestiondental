export const adminSummaryTool={
 type:"function" as const,name:"review_patient_admin",strict:false,
 description:"Consulta de solo lectura citas del día, folios, saldos y abonos de una misma ficha. Identifica y abre primero al paciente. Usa el ID exacto y la fecha de Chile; omitir day es hoy. Informa resultados parciales y la limitación de Google. No suma planes alternativos ni asigna abonos sin folio. Si hay nextOffset usa list_agenda para el resto. No crea citas, pagos ni envíos. Para actuar usa las herramientas específicas y sus confirmaciones.",
 parameters:{type:"object",properties:{patientId:{type:"integer",minimum:1},day:{type:"string",description:"Fecha AAAA-MM-DD en Chile"}},required:["patientId"],additionalProperties:false}
};
