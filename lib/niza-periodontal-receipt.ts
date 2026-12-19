/** La ruta compacta el examen después de verificar en D1 la instantánea completa. */
export function periodontalReceipt(status:number, raw:unknown, patientId:number, current:boolean) {
  const blocked = (message:string) => ({saved:false, verified:false, refresh:false, message});
  const uncertain = (message:string) => ({...blocked(message), uncertain:true, verificationFailed:true, refresh:current});
  if (!current) return uncertain("Cambió la ficha o la sesión durante el guardado. Comprueba la ficha original antes de repetir.");
  if (status===401 || status===403) return blocked("La sesión o el rol no permiten guardar el examen periodontal. Comprueba el acceso a la ficha.");
  if (status===409) return blocked("Falta la confirmación del examen. Revisa la propuesta.");
  if (status===400) return blocked("Datos del examen inválidos. Revisa paciente, piezas y sitios.");
  const data=raw as {saved?:boolean;verified?:boolean;verificationFailed?:boolean;patient?:{id?:number};examId?:number;recordedAt?:string;error?:string;message?:string}|null;
  if (status===200 && data?.saved===false && !data.verificationFailed && (!data.patient || data.patient.id===patientId))
    return {...data,verified:false,refresh:false,message:data.message||data.error||"Revisa la identidad y los campos del examen."};
  if (status!==200 || data?.saved!==true || data.verified!==true || data.verificationFailed || data.error ||
      data.patient?.id!==patientId || !Number.isSafeInteger(data.examId) || Number(data.examId)<=0 ||
      typeof data.recordedAt!=="string" || !Number.isFinite(Date.parse(data.recordedAt)))
    return uncertain("No pude comprobar el examen. Consulta get_dental_chart y compara la ficha y las mediciones antes de repetir.");
  return {saved:true,verified:true,refresh:true,patientId,examId:data.examId,recordedAt:data.recordedAt};
}
