import { CLINICAL_IMAGE_KINDS, cleanImageMetadata } from "./clinical-image-metadata.ts";
import { withoutVoiceConfirmation } from "./live-voice-confirm.ts";
import { prepareImageUpload } from "./image-compress.ts";
import { sameClinicalValue } from "./clinical-value.ts";

type Data=Record<string,unknown>;
const record=(v:unknown):Data|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Data:null;
const started=new WeakMap<File,Set<number>>();
export const uploadPatientImageTool={
  type:"function" as const,name:"upload_patient_image",strict:false,
  description:"Guarda un archivo que el profesional adjuntó a Niza mediante el botón de archivo o pegó en el chat. Identifica la ficha, pregunta tipo, pieza si corresponde y nota si la dicta. Guarda de inmediato con la orden, sin otra confirmación, y verifica. Si no hay archivo adjunto pide que lo seleccione o pegue en Niza. No envía archivos por correo ni inventa imágenes.",
  parameters:{type:"object",additionalProperties:false,required:["patientId","kind","tooth","note"],properties:{
    patientId:{type:"integer",minimum:1},kind:{type:"string",enum:CLINICAL_IMAGE_KINDS.filter(k=>k!=="Producto biomédico")},
    tooth:{type:["integer","null"],description:"FDI compacto o null si es general"},note:{type:"string",description:"Nota dictada o vacío"}
  }}
};
export async function runPatientImageUpload(raw:Data,deps:{file:File|null;conversation:object;current:()=>boolean;request:typeof fetch}) {
  const args=withoutVoiceConfirmation(raw), patientId=args.patientId, file=deps.file;
  if(!file)return {ok:false,message:"Adjunta o pega primero el archivo en Niza."};
  if(typeof patientId!=="number"||!Number.isSafeInteger(patientId)||patientId<1||!deps.current())return {ok:false,message:"Abre y verifica la ficha correcta."};
  const metadata=cleanImageMetadata(args);
  if(!metadata||!file.size||file.size>12*1024*1024)return {ok:false,message:"Revisa los datos y usa un archivo de hasta 12 MB."};
  // La orden ya autoriza guardar (23-dic-2026): se puede corregir o quitar después. El mismo archivo no se sube dos veces a la ficha.
  const done=started.get(file)??new Set<number>();started.set(file,done);
  if(done.has(patientId))return {ok:false,uncertain:true,message:"Ese archivo ya se envió a esta ficha. Revisa sus imágenes antes de repetir."};
  done.add(patientId);
  try{
    const {file:upload,thumb}=await prepareImageUpload(file);
    if(!deps.current()){done.delete(patientId);return {ok:false,message:"Cambió la ficha. No se subió el archivo."};}
    const form=new FormData();form.set("file",upload);form.set("name",upload.name);form.set("patientId",String(patientId));
    form.set("kind",metadata.kind);form.set("note",metadata.note);if(metadata.tooth!==null)form.set("tooth",String(metadata.tooth));
    if(thumb)form.set("thumb",thumb,"miniatura.jpg");
    const response=await deps.request("/api/images",{method:"POST",credentials:"same-origin",body:form,signal:AbortSignal.timeout(30000)});
    const receipt=record(await response.json().catch(()=>null)), image=record(receipt?.image);
    if(!response.ok&&response.status<500)done.delete(patientId);
    if(!response.ok||!image)return {ok:false,uncertain:response.status>=500,message:typeof receipt?.error==="string"?receipt.error:"No se pudo confirmar la carga. Revisa la ficha antes de repetir."};
    const read=await deps.request("/api/clinical",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(15000)});
    const data=read.ok?record(await read.json()):null;
    const found=Array.isArray(data?.clinicalImages)&&data.clinicalImages.map(record).find(i=>!!i&&i.id===image.id&&i.patientId===patientId);
    if(!found||!sameClinicalValue({kind:found.kind,tooth:found.tooth??null,note:found.note??""},metadata)||!deps.current())
      return {ok:false,uncertain:true,message:"No pude verificar la carga. Revisa la ficha antes de repetir."};
    return {ok:true,saved:true,verified:true,patientId,imageId:image.id,message:"Archivo guardado y verificado."};
  }catch{return {ok:false,uncertain:true,message:"La conexión se interrumpió. Relee la ficha antes de repetir la carga."};}
}
