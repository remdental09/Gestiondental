import { nizaToothLabel } from "./dental-numbering-preference.ts";
import { cleanImplantFields, cleanStageNote, isPhase, phaseLabel, stageMarks, stageOptions, IMPLANT_VIEWS, IMPLANT_CONNECTIONS, type Implant } from "./implants.ts";
import { spokenTooth } from "./live-chart.ts";
import { validPeriodontalSnapshot } from "./periodontal-snapshot.ts";
import { isFdiTooth } from "./tooth-numbering.ts";
import { askVoiceConfirmation, takeVoiceConfirmation, withoutVoiceConfirmation } from "./live-voice-confirm.ts";

type Data = Record<string, unknown>;
const record = (v: unknown): Data | null => v && typeof v === "object" && !Array.isArray(v) ? v as Data : null;
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
import { cleanImageMetadata, CLINICAL_IMAGE_KINDS } from "./clinical-image-metadata.ts";
import { cleanClinicalDocumentContent, isClinicalDocumentKind, CLINICAL_DOCUMENT_LABEL } from "./clinical-documents.ts";
import { clinicalValueKey as stable, sameClinicalValue } from "./clinical-value.ts";
export { sameClinicalValue } from "./clinical-value.ts";
const editable = ["tooth", "brand", "system", "connection", "diameter", "length", "placedOn", "torque", "isq", "productId", "note", "treatmentPlan"];
const pick = (r: Data, keys: string[]) => Object.fromEntries(keys.filter(k => Object.hasOwn(r,k)).map(k => [k,r[k]]));
const error = (message: string) => ({ ok: false as const, message });

export const recordManagementTools = [
  {type:"function" as const,name:"manage_implant_record",strict:false,
    description:"Gestiona implantes de la ficha identificada por orden del profesional. Para crear indica fields.tooth FDI con punto y solo datos conocidos. Para modificar, marcar etapa, agregar nota, vincular/quitar imagen o eliminar usa implantId exacto de consult_specialty_record. En stage indica phase y date (fecha real o vacío sin fecha); removeStage solo si pide quitar la marca. En note indica phase y text para agregar. En linkImage indica imageId y view; unlinkImage solo quita el vínculo. Si devuelve una pregunta, repite los mismos datos con confirmationId tras el sí. No inventes datos ni confundas quitar ficha con retirar implante clínicamente. No reintentes una escritura incierta.",
    parameters:{type:"object",additionalProperties:false,required:["patientId","operation"],properties:{
      patientId:{type:"integer",minimum:1},operation:{type:"string",enum:["create","update","stage","removeStage","note","linkImage","unlinkImage","delete"]},
      implantId:{type:"integer",minimum:1},fields:{type:"object",description:"Solo campos expresamente indicados",properties:{
        tooth:{type:"string"},brand:{type:"string"},system:{type:"string"},connection:{type:"string"},diameter:{type:["number","null"]},length:{type:["number","null"]},
        placedOn:{type:"string"},torque:{type:["number","null"]},isq:{type:["number","null"]},productId:{type:["integer","null"]},note:{type:"string"},
        treatmentPlan:{type:"object",description:"Plan estructurado existente; para cambios complejos conserva su estructura y pide datos faltantes."}
      },additionalProperties:false},phase:{type:"string",enum:["evaluacion","plan","cirugia","cicatrizacion","osteointegracion","conexion","rehabilitacion","mantencion"]},
      date:{type:"string",description:"AAAA-MM-DD o vacío si expresamente sin fecha"},text:{type:"string"},imageId:{type:"integer",minimum:1},view:{type:"string"}
    }}},
  {type:"function" as const,name:"manage_periodontal_reading",strict:false,
    description:"Lista, corrige o quita mediciones periodontales existentes. Con list y patientId consulta los ID de exámenes y piezas; con offset continúa la lista, y con examId y toothFDI opcionales consulta una pieza exacta. Para update envía solo mediciones dictadas en reading, conservando el resto. Cada sitio requiere depth, margin, bleeding y suppuration explícitos; no infieras ausencias. Para remove elimina la medición de esa pieza, lo que puede eliminar el examen si era la última: primero solicita el sí y repite con confirmationId. Para examen nuevo usa save_periodontal_exam.",
    parameters:{type:"object",additionalProperties:false,required:["patientId","operation"],properties:{
      patientId:{type:"integer",minimum:1},examId:{type:"integer",minimum:1},toothFDI:{type:"integer",description:"FDI compacto, por ejemplo 36 = 3.6"},offset:{type:"integer",minimum:0},
      operation:{type:"string",enum:["list","update","remove"]},reading:{type:"object",properties:{
        sites:{type:"object",description:"Sitios MV, V, DV, ML, L, DL con depth, margin, bleeding, suppuration"},
        gingivalIndex:{type:"object",description:"Puntajes por V, L, D, M"},mobility:{type:"string"},furcation:{type:"string"}
      },additionalProperties:false}
    }}},
  {type:"function" as const,name:"manage_patient_image",strict:false,
    description:"Corrige metadatos o elimina una imagen clínica existente. Usa list_patient_images para identificar imageId exacto de la ficha. Para update indica solo kind, tooth (FDI compacto o null) y note que cambian. Para delete solicita el sí. Las etiquetas de productos y comprobantes se gestionan en sus módulos. No puede inventar ni cargar un archivo sin que el profesional lo aporte al dispositivo.",
    parameters:{type:"object",additionalProperties:false,required:["patientId","imageId","operation"],properties:{
      patientId:{type:"integer",minimum:1},imageId:{type:"integer",minimum:1},operation:{type:"string",enum:["update","delete"]},
      metadata:{type:"object",additionalProperties:false,properties:{kind:{type:"string",enum:[...CLINICAL_IMAGE_KINDS]},tooth:{type:["integer","null"]},note:{type:"string"}}}
    }}},
  {type:"function" as const,name:"manage_clinical_document",strict:false,
    description:"Gestiona un documento clínico existente de la ficha por folio exacto. Para corregir un borrador usa update y content con los campos dictados. Para recetas, medicamentos debe ser una cadena JSON con la lista estructurada completa de medicamentos existente y corregida. Para corregir uno emitido usa replace para crear un borrador de reemplazo; se anula el anterior solo cuando se emite el nuevo. delete borra solo borradores, annul anula solo emitidos. delete y annul esperan el sí. Para emitir, imprimir o enviar usa fill_clinical_document. No repitas resultados inciertos.",
    parameters:{type:"object",additionalProperties:false,required:["patientId","documentId","operation"],properties:{
      patientId:{type:"integer",minimum:1},documentId:{type:"integer",minimum:1},operation:{type:"string",enum:["update","replace","delete","annul"]},
      content:{type:"object",description:"Solo campos del documento expresamente corregidos"}
    }}}
];
export const recordManagementNames = new Set(recordManagementTools.map(t => t.name));

type Plan = { path: string; method: "POST"|"PATCH"|"DELETE"; body?: Data; fingerprint: string; question: string; verify: (data: Data, receipt: Data) => boolean };
const snapshots = new WeakMap<object, Map<string, string>>();
const getMap = (session: object) => { let m=snapshots.get(session); if(!m){m=new Map();snapshots.set(session,m);} return m; };

export function listPeriodontalReadings(args:Data,data:Data):Data {
  const id=args.patientId, exams=positive(id)?record(data.periodontalExams)?.[String(id)]:null;
  if(!positive(id)||!Array.isArray(data.patients)||!data.patients.some(p=>record(p)?.id===id)||!Array.isArray(exams))
    return error("No pude verificar los exámenes de esa ficha.");
  if(args.examId!==undefined&&!positive(args.examId)||args.toothFDI!==undefined&&(!positive(args.toothFDI)||!isFdiTooth(args.toothFDI)||args.toothFDI>=50))
    return error("Indica un examen y una pieza permanente válidos.");
  if(args.toothFDI!==undefined&&args.examId===undefined)return error("Selecciona primero el examen exacto.");
  const offset=args.offset===undefined?0:args.offset;
  if(typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0)return error("Indica un desplazamiento válido.");
  const rows=exams.map(record).filter((e):e is Data=>!!e&&(args.examId===undefined||e.id===args.examId));
  if(args.examId!==undefined&&!rows.length)return error("No encontré ese examen en la ficha.");
  return {ok:true,patientId:id,total:rows.length,exams:rows.slice(offset,offset+20).map(e=>{
    const teeth=record(e.teeth)??{};
    return {examId:e.id,recordedAt:e.recordedAt,teethFDI:Object.keys(teeth).map(Number),
      ...(args.toothFDI!==undefined?{reading:teeth[String(args.toothFDI)]??null}:{}),
      ...(e.epb!==undefined?{epb:e.epb}:{}),...(e.classification!==undefined?{classification:e.classification}:{})};
  }),nextOffset:rows.length>offset+20?offset+20:null};
}

export function planImplantChange(args: Data, data: Data, today: string): Plan | ReturnType<typeof error> {
  const patientId=args.patientId, op=args.operation;
  if(!positive(patientId)||data.patientId!==patientId||!Array.isArray(data.implants))return error("No pude verificar la ficha del implante.");
  const list=data.implants as Implant[];
  if(list.some(i => !record(i) || (i as unknown as Data).patientId !== undefined && (i as unknown as Data).patientId!==patientId))return error("Cambió la ficha.");
  const target=list.find(i=>i.id===args.implantId);
  const fields=record(args.fields);
  const fingerprint=stable(target ?? list.map(i=>({id:i.id,tooth:i.tooth})));
  if(op==="create"||op==="update"){
    if(op==="create"&&args.implantId!==undefined)return error("Para crear un implante no indiques un ID existente.");
    if(op==="update"&&!target)return error("Indica el implante exacto.");
    if(!fields||!Object.keys(fields).length||Object.keys(fields).some(k=>!editable.includes(k)))return error("Indica los campos que quieres cambiar.");
    if(fields.connection!==undefined && fields.connection!=="" && !IMPLANT_CONNECTIONS.some(c=>c.id===fields.connection))
      return error("Elige una conexión registrada válida.");
    if(fields.productId!==undefined&&fields.productId!==null&&!positive(fields.productId))return error("Indica un producto registrado válido.");
    for(const [key,max] of [["brand",80],["system",80],["note",600]] as const){
      if(fields[key]!==undefined&&(typeof fields[key]!=="string"||fields[key].length>max))return error("Revisa la longitud del campo "+key+".");
    }
    if(fields.treatmentPlan!==undefined&&!record(fields.treatmentPlan))return error("Revisa el plan del implante.");
    const base=target?pick(target as unknown as Data,[...editable,"phase"]):{};
    const next={...base,...fields,...(record(fields.treatmentPlan)?{treatmentPlan:{...record(base.treatmentPlan),...record(fields.treatmentPlan)}}:{})};
    const cleaned=cleanImplantFields(next,today);
    if("error" in cleaned)return error(cleaned.error);
    const expected=cleaned.fields;
    return {path:"/api/implantes",method:op==="create"?"POST":"PATCH",
      body:op==="create"?{patientId,...expected}:{id:target!.id,...expected,base},
      fingerprint,question:op==="create"?"¿Creo la ficha del implante "+expected.tooth+"?":"¿Actualizo los datos del implante "+expected.tooth+"?",
      verify:(fresh,receipt)=>{const rows=Array.isArray(fresh.implants)?fresh.implants as Implant[]:[];const id=op==="create"?record(receipt.implant)?.id:target!.id;const found=rows.find(i=>i.id===id);return !!found&&Object.entries(expected).every(([k,v])=>sameClinicalValue((found as unknown as Data)[k],v));}};
  }
  if(!target)return error("Indica el implante exacto de esta ficha.");
  if(op==="stage"||op==="removeStage"||op==="note"){
    if(!isPhase(args.phase))return error("Indica una etapa válida.");
    const phase=args.phase, marks=stageMarks(target.history,target.phase,target.placedOn);
    if(!stageOptions(Object.keys(marks)).some(s=>s.id===phase))return error("Esa etapa no está disponible.");
    if(op==="note"){
      const text=typeof args.text==="string"?cleanStageNote(args.text):"";
      if(!text||text.length>1000)return error("Indica la nota de la etapa, hasta 1000 caracteres.");
      const was=target.stageNotes[phase]??"", note=was?was+"\n"+text:text;
      if(cleanStageNote(note)!==note)return error("La nota supera el límite permitido.");
      return {path:"/api/implantes",method:"PATCH",body:{id:target.id,stageNote:{phase,was,note}},fingerprint,
        question:"¿Agrego la nota a "+phaseLabel(phase)+" del implante "+target.tooth+"?",
        verify:fresh=>((fresh.implants as Implant[]|undefined)?.find(i=>i.id===target.id)?.stageNotes[phase]??"")===note};
    }
    if(op==="stage" && (typeof args.date!=="string" || (args.date!=="" && (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)||args.date>today))))return error("Indica una fecha válida de la etapa o explícitamente sin fecha.");
    if(op==="removeStage"&&marks[phase]===undefined)return error("La etapa no está marcada.");
    const markStage={phase,was:marks[phase]??null,...(op==="removeStage"?{remove:true}:{date:args.date})};
    return {path:"/api/implantes",method:"PATCH",body:{id:target.id,markStage},fingerprint,
      question:(op==="removeStage"?"¿Quito la marca de ":"¿Marco ")+phaseLabel(phase)+" en el implante "+target.tooth+"?",
      verify:fresh=>{const found=(fresh.implants as Implant[]|undefined)?.find(i=>i.id===target.id);if(!found)return false;const m=stageMarks(found.history,found.phase,found.placedOn);return op==="removeStage"?m[phase]===undefined:m[phase]===args.date;}};
  }
  if(op==="linkImage"||op==="unlinkImage"){
    if(!positive(args.imageId))return error("Indica el ID exacto de la imagen de esta ficha.");
    if(op==="linkImage" && (typeof args.view!=="string" || !(IMPLANT_VIEWS as readonly string[]).includes(args.view)))return error("Indica la vista de la imagen.");
    if(op==="unlinkImage"&&!target.images.some(i=>i.imageId===args.imageId))return error("La imagen no está vinculada a ese implante.");
    const body=op==="linkImage"?{id:target.id,addImage:{imageId:args.imageId,view:args.view,...(isPhase(args.phase)?{stage:args.phase}:{})}}:{id:target.id,removeImageId:args.imageId};
    return {path:"/api/implantes",method:"PATCH",body,fingerprint,question:(op==="linkImage"?"¿Vinculo":"¿Desvinculo")+" la imagen "+args.imageId+" del implante "+target.tooth+"?",
      verify:fresh=>{const found=(fresh.implants as Implant[]|undefined)?.find(i=>i.id===target.id);return !!found&&(op==="linkImage"?found.images.some(i=>i.imageId===args.imageId&&i.view===args.view&&(!isPhase(args.phase)||i.stage===args.phase)):!found.images.some(i=>i.imageId===args.imageId));}};
  }
  if(op==="delete")return {path:"/api/implantes?id="+target.id,method:"DELETE",fingerprint,
    question:"¿Elimino la ficha del implante "+target.tooth+" y sus etapas y notas?",verify:fresh=>Array.isArray(fresh.implants)&&!fresh.implants.some(i=>i.id===target.id)};
  return error("Operación de implante no reconocida.");
}

/** Corrige solo la pieza elegida y conserva el resto del examen. */
export function planPeriodontalChange(args: Data, data: Data): Plan | ReturnType<typeof error> {
  const {patientId,examId,toothFDI,operation}=args;
  if(!positive(patientId)||!positive(examId)||!positive(toothFDI)||!isFdiTooth(toothFDI)||toothFDI>=50)
    return error("Indica ficha, examen y pieza permanente FDI válidos.");
  const all=record(data.periodontalExams), patients=Array.isArray(data.patients)?data.patients:[];
  if(!all||!patients.some(p=>record(p)?.id===patientId)||!Array.isArray(all[String(patientId)]))
    return error("No pude verificar los exámenes de esa ficha.");
  const exams=all[String(patientId)] as Data[], exam=exams.find(e=>e.id===examId);
  const teeth=record(exam?.teeth), old=record(teeth?.[String(toothFDI)]);
  if(!exam||!old)return error("La pieza no tiene medición en ese examen.");
  const fingerprint=stable(exam);
  if(operation==="remove")return {path:"/api/clinical",method:"POST",
    body:{action:"deletePerioToothReading",patientId,examId,tooth:toothFDI,expectedReading:old,expectedRecordedAt:exam.recordedAt},
    fingerprint,question:Object.keys(teeth!).length===1
      ? "¿Quito la medición de la pieza "+nizaToothLabel(toothFDI)+" y elimino todo este examen, incluidos su EPB y clasificación si existen?"
      : "¿Quito la medición de la pieza "+nizaToothLabel(toothFDI)+" de este examen?",
    verify:fresh=>{const rows=record(fresh.periodontalExams)?.[String(patientId)];if(!Array.isArray(rows))return false;const e=rows.find(x=>x.id===examId);return !e||!record(e.teeth)?.[String(toothFDI)];}};
  const patch=record(args.reading);
  if(operation!=="update"||!patch||!Object.keys(patch).length||Object.keys(patch).some(k=>!["sites","gingivalIndex","mobility","furcation"].includes(k)))
    return error("Indica las mediciones que quieres corregir.");
  const reading={...old,...patch,
    ...(record(patch.sites)?{sites:{...(record(old.sites)??{}),...record(patch.sites)}}:{}),
    ...(record(patch.gingivalIndex)?{gingivalIndex:{...(record(old.gingivalIndex)??{}),...record(patch.gingivalIndex)}}:{})};
  if(!validPeriodontalSnapshot({[toothFDI]:reading},undefined,undefined))return error("Revisa los valores de la medición periodontal.");
  return {path:"/api/clinical",method:"POST",body:{action:"updatePerioToothReading",patientId,examId,tooth:toothFDI,reading,expectedReading:old,expectedRecordedAt:exam.recordedAt},
    fingerprint,question:"¿Corrijo la medición de la pieza "+nizaToothLabel(toothFDI)+" en este examen?",
    verify:fresh=>{const rows=record(fresh.periodontalExams)?.[String(patientId)];if(!Array.isArray(rows))return false;const e=rows.find(x=>x.id===examId);return sameClinicalValue(record(e?.teeth)?.[String(toothFDI)],reading);}};
}

export function planImageChange(args: Data, data: Data): Plan | ReturnType<typeof error> {
  const {patientId,imageId,operation}=args;
  if(!positive(patientId)||!positive(imageId)||!Array.isArray(data.clinicalImages))return error("Indica la imagen y ficha exactas.");
  const image=data.clinicalImages.map(record).find(i=>i?.id===imageId&&i.patientId===patientId);
  if(!image||typeof image.kind!=="string"||image.kind.startsWith("Comprobante de pago")||image.kind==="Producto biomédico")
    return error("Esta imagen no está disponible para cambios desde Niza.");
  const expected={kind:image.kind,tooth:image.tooth??null,note:image.note??""}, fingerprint=stable(image);
  if(operation==="delete")return {path:"/api/images/"+imageId,method:"DELETE",body:{patientId,expected},fingerprint,
    question:"¿Elimino la imagen "+String(image.name)+" de esta ficha?",
    verify:fresh=>Array.isArray(fresh.clinicalImages)&&!fresh.clinicalImages.some(i=>record(i)?.id===imageId)};
  const patch=record(args.metadata);
  if(operation!=="update"||!patch||!Object.keys(patch).length||Object.keys(patch).some(k=>!["kind","tooth","note"].includes(k)))
    return error("Indica los metadatos que quieres corregir.");
  const metadata=cleanImageMetadata({...expected,...patch});
  if(!metadata)return error("Revisa tipo, pieza y nota de la imagen.");
  return {path:"/api/images/"+imageId,method:"PATCH",body:{patientId,metadata,expected},fingerprint,
    question:"¿Corrijo los datos de la imagen "+String(image.name)+"?",
    verify:fresh=>Array.isArray(fresh.clinicalImages)&&fresh.clinicalImages.some(i=>{const r=record(i);return r?.id===imageId&&sameClinicalValue({kind:r.kind,tooth:r.tooth??null,note:r.note??""},metadata);})};
}

export function planDocumentChange(args: Data, data: Data): Plan | ReturnType<typeof error> {
  const {patientId,documentId,operation}=args;
  if(!positive(patientId)||!positive(documentId)||!Array.isArray(data.documents))return error("Indica el folio y ficha exactos.");
  const doc=data.documents.map(record).find(d=>d?.id===documentId&&d.patientId===patientId);
  if(!doc||!isClinicalDocumentKind(doc.kind)||typeof doc.content!=="string")return error("No encontré ese documento en la ficha.");
  const fingerprint=stable(doc), expectedContent=doc.content;
  const title=(typeof doc.title==="string" ? doc.title.replace(/\s+/g," ").trim().slice(0,90) : "") || CLINICAL_DOCUMENT_LABEL[doc.kind];
  if(operation==="delete"||operation==="annul"){
    if(operation==="delete"&&doc.status!=="borrador"||operation==="annul"&&doc.status!=="emitido")
      return error("Solo se borran borradores y se anulan documentos emitidos.");
    return {path:operation==="delete"?"/api/documentos/borrar":"/api/documentos/anular",method:"POST",
      body:{id:documentId,patientId,expectedContent},fingerprint,
      question:operation==="delete"?"¿Borro el borrador «"+title+"»?":"¿Anulo «"+title+"»?",
      verify:fresh=>Array.isArray(fresh.documents)&&(operation==="delete"?!fresh.documents.some(d=>record(d)?.id===documentId)
        :fresh.documents.some(d=>record(d)?.id===documentId&&record(d)?.status==="anulado"))};
  }
  if(operation!=="update"&&operation!=="replace")return error("Operación de documento no reconocida.");
  if(operation==="update"&&doc.status!=="borrador"||operation==="replace"&&doc.status!=="emitido")
    return error("Edita un borrador o crea un reemplazo de un documento emitido.");
  const patch=record(args.content);
  if(!patch||!Object.keys(patch).length||Object.values(patch).some(v=>typeof v!=="string"))return error("Indica los campos dictados.");
  let original:Data;
  try {original=record(JSON.parse(expectedContent))??{};}catch{return error("No se pudo leer el documento anterior.");}
  const content=cleanClinicalDocumentContent(doc.kind,{...original,...patch});
  if(Object.keys(patch).some(k=>!Object.hasOwn(content,k)))return error("Hay campos que no pertenecen a este tipo de documento.");
  // No permitir que una receta dictada como texto libre borre silenciosamente la lista estructurada.
  const meds=(patch.medicamentos??original.medicamentos);
  if(doc.kind==="receta"&&typeof meds==="string"&&meds.trim()&&!content.medicamentos)
    return error("La lista de medicamentos no es válida. Conserva la lista estructurada y revisa la receta.");
  if(Object.entries(patch).some(([key,value])=>key!=="medicamentos"&&typeof value==="string"&&content[key]!==value.normalize("NFC").trim()))
    return error("Un campo excede el límite o contiene caracteres inválidos. Revísalo antes de guardar.");
  return {path:"/api/documentos",method:"POST",body:{patientId,kind:doc.kind,content,
    ...(operation==="update"?{draftId:documentId,expectedContent}:{replacesId:documentId,expectedContent})},fingerprint,
    question:operation==="update"?"¿Guardo la corrección de «"+title+"»?":"¿Creo un borrador de reemplazo de «"+title+"»?",
    verify:(fresh,receipt)=>{const id=operation==="update"?documentId:record(receipt.document)?.id;
      return Array.isArray(fresh.documents)&&fresh.documents.some(d=>{const r=record(d);if(!r||r.id!==id||r.status!=="borrador")return false;
        try{return sameClinicalValue(JSON.parse(String(r.content)),content);}catch{return false;}});}};
}

type ManagementDeps = {home?:{name:string;scope:string}; request:typeof fetch; conversation:object; current:()=>boolean; today:string; /** La orden basta: no se pregunta (lib/niza-direct-order.ts). */ direct?:boolean};
export async function runRecordManagement(name:string, raw:Data, deps:ManagementDeps):Promise<Data> {
  const args=withoutVoiceConfirmation(raw), patientId=args.patientId;
  if(!recordManagementNames.has(name)||!positive(patientId)||!deps.current())return error("Abre y verifica la ficha correcta.");
  if(name==="manage_clinical_document"&&!positive(args.documentId))return error("Indica el folio exacto del documento.");
  const confirmationId=typeof raw.confirmationId==="string"?raw.confirmationId:"";
  const savedFingerprint=confirmationId?getMap(deps.conversation).get(confirmationId):undefined;
  if(confirmationId){
    getMap(deps.conversation).delete(confirmationId);
    if(!savedFingerprint||!takeVoiceConfirmation(name,raw))return error("La confirmación venció o cambió. Revisa de nuevo.");
  }
  const read=async():Promise<Data|null>=>{
    const path=name==="manage_implant_record"?"/api/implantes?patientId="+patientId:
      name==="manage_clinical_document"?"/api/documentos?patientId="+patientId+"&id="+args.documentId:"/api/clinical";
    const res=await deps.request(path,{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(15000)});
    return res.ok?record(await res.json()):null;
  };
  try {
    const data=await read();
    if(!data||!deps.current())return error("No pude verificar la ficha activa.");
    if(name==="manage_periodontal_reading"&&args.operation==="list")return listPeriodontalReadings(args,data);
    const plan=name==="manage_implant_record"?planImplantChange(args,data,deps.today):
      name==="manage_patient_image"?planImageChange(args,data):
      name==="manage_clinical_document"?planDocumentChange(args,data):planPeriodontalChange(args,data);
    if(!("path" in plan))return plan;
    const fingerprint=deps.home ? stable([deps.home.scope,deps.home.name,patientId,plan.fingerprint]) : plan.fingerprint;
    if(!confirmationId&&!deps.direct){
      const question=askVoiceConfirmation(name,args,deps.home ? "Ficha de "+deps.home.name+(name==="manage_clinical_document"?". ":" (ID "+patientId+"). ")+plan.question : plan.question);
      getMap(deps.conversation).set(question.confirmationId,fingerprint);
      return {...question,review:plan.body??{operation:args.operation,implantId:args.implantId}};
    }
    if(confirmationId&&savedFingerprint!==fingerprint||!deps.current())return error("El registro cambió desde la revisión. Solicita una nueva revisión.");
    const implantRows=Array.isArray(data.implants)?data.implants.map(record):[];
    const implant=implantRows.find(i=>i?.id===args.implantId);
    const body=name==="manage_implant_record"&&implant&&typeof implant.updatedAt==="string"
      ? {...plan.body,patientId,expectedUpdatedAt:implant.updatedAt} : plan.body;
    const res=await deps.request(plan.path,{method:plan.method,credentials:"same-origin",headers:{"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});
    const receipt=record(await res.json().catch(()=>null));
    if(!res.ok||!receipt||receipt.error)return {ok:false,message:typeof receipt?.error==="string"?receipt.error:"No se pudo confirmar la operación. Relee la ficha antes de reintentar.",uncertain:res.status>=500};
    const fresh=await read();
    const verified=!!fresh&&deps.current()&&plan.verify(fresh,receipt);
    return verified?{ok:true,saved:true,verified:true,patientId,message:"Cambio guardado y verificado."}
      :{ok:false,verified:false,uncertain:true,message:"No pude verificar el resultado. Relee la ficha antes de repetir."};
  } catch {
    return {ok:false,verified:false,uncertain:!!confirmationId||deps.direct===true,message:"Se interrumpió la conexión. Revisa la ficha antes de repetir."};
  }
}
