import { hasMinimumPatientName, normalizePatientName } from "../app/patient-identity.ts";
import { cleanRutValue, isValidChileanRut } from "./patient-document.ts";
import { sameRut } from "./live-rut-field.ts";
import { fold } from "./dictation/spoken.ts";

type Data = Record<string,unknown>;
export type AttachmentContext = {
  file: File | null; channel: object; scope: number; turn: number;
};
type Identity = { name: string; rut: string };
type Finding = Identity | { problem: string };
export type AttachmentDecision = { problem: string } | { identity: Identity; current: () => boolean };
const incomplete = "No tengo una lectura completa del adjunto actual. Vuelve a leerlo antes de ingresar al paciente.";
const ambiguous = "Hay más de una identificación en el adjunto. ¿Qué nombre y RUT corresponden al paciente?";
const noName = "No puedo vincular el nombre con el RUT del paciente en el adjunto. ¿Cuál es el nombre completo del paciente?";
const MAX_AGE = 5 * 60_000;

// Solo una identificación rotulada. Un número en el membrete, la firma o los
// datos del tutor nunca constituye por sí mismo identificación del paciente.
export function attachmentIdentity(text: string): Finding {
  const plain = fold(text).replace(/[‐‑‒–—−]/gu,"-").replace(/[\t\u00a0 ]+/gu," ");
  const digits = /(?<![\p{L}\d.])(?:\d{1,2}(?:[. ]\d{3}){2}|\d{7,8})\s*-\s*[\dk](?![\p{L}\d])/gu;
  const ids = [...plain.matchAll(digits)];
  if (new Set(ids.map(m => cleanRutValue(m[0]))).size > 1) return {problem:ambiguous};
  const labels = [...plain.matchAll(/\br\.?\s*u\.?\s*[tn]\.?(?:\s*\/\s*r\.?\s*u\.?\s*[tn]\.?)?\b/gu)];
  const candidates = new Set<string>();
  for (const label of labels) {
    const after = plain.slice(label.index!+label[0].length);
    const value = after.match(/^\.?\s*(?:(?:del?\s+)?paciente\s*)?[:#º°.-]?\s*((?:\d{1,2}(?:[. ]\d{3}){2}|\d{7,8})\s*-\s*[\dk]|\d{7,8}k|\d{9})(?![\p{L}\d])/u);
    if (!value) return {problem:labels.length > 1 ? ambiguous : "No se distingue el RUT completo del paciente. ¿Qué RUT figura en el documento?"};
    candidates.add(cleanRutValue(value[1]));
  }
  if (candidates.size > 1 || (candidates.size && ids.some(m=>!candidates.has(cleanRutValue(m[0]))))) return {problem:ambiguous};
  const rut = [...candidates][0];
  if (!rut) return {problem:"No encuentro un RUN o RUT identificado como del paciente. ¿Cuál corresponde al paciente?"};
  if (!isValidChileanRut(rut)) return {problem:"El dígito verificador del RUT leído no coincide. ¿Puedes revisar ese dato en el original?"};
  const patient = /\b(?:nombre(?:s)?(?: y apellidos)?(?: completo)?(?: del? paciente)?|paciente)\s*[:=-]?\s*([\p{L}][\p{L} '’.-]{1,179}?)(?=\s+(?:r\.?u\.?[tn]\b|edad|sexo|fecha|nacimiento|direccion|telefono|prevision|correo|diagnostico|examen|orden|solicitud|profesional|medico|doctor|dr\b)|[,;|\n\r]|$)/gu;
  const names = new Set<string>();
  for (const match of plain.matchAll(patient)) {
    const name = normalizePatientName(match[1]);
    if (!hasMinimumPatientName(name)) continue;
    const start = Math.min(match.index!,labels[0].index!);
    const end = Math.max(match.index!+match[0].length,labels[0].index!+labels[0][0].length);
    const block = plain.slice(start,end);
    const before = plain.slice(Math.max(0,start-120),start);
    const preceding = before.split(/[\r\n|;]/u).at(-1) ?? "";
    const thirdParty = /\b(?:tutor|apoderado|representante|madre|padre|acompanante|profesional|solicitante|prestador|empresa|medico|dentista|doctor|dra?|firma|clinica|institucion|establecimiento)\b/u;
    if (block.length > 420 || thirdParty.test(preceding+" "+block)) return {problem:noName};
    if ((start===labels[0].index || !/\bpaciente\b/u.test(block)) && thirdParty.test(before)) return {problem:noName};
    names.add(name);
  }
  if (names.size !== 1) return {problem:names.size > 1 ? ambiguous : noName};
  return {name:[...names][0],rut};
}

const sameSource = (a:AttachmentContext,b:AttachmentContext) =>
  !!a.file && a.file===b.file && a.channel===b.channel && a.scope===b.scope;
type Reading = { context:AttachmentContext; at:number; finding:Finding; part?:{text:string; version:string; next:number} };

// Solo vive en el panel. Nunca se hidrata con el historial ni con datos del modelo.
export class AttachmentIntake {
  private reading?:Reading;
  private handoff?:{context:AttachmentContext; patientId?:number; wantsOrder:boolean};
  clear(){
    this.reading=undefined;
    if (this.handoff) this.handoff.context={...this.handoff.context,file:null};
  }
  reset(){this.reading=undefined;this.handoff=undefined;}
  private fresh(r:Reading,ctx:AttachmentContext) {
    return sameSource(r.context,ctx) && ctx.turn>=r.context.turn && ctx.turn-r.context.turn<=4 &&
      Date.now()-r.at<=MAX_AGE;
  }
  read(ctx:AttachmentContext,args:Data,result:Data,approved:boolean) {
    const previous=this.reading;
    this.reading=undefined;
    if (!ctx.file || args.source!=="attachment") return;
    const read:Reading={context:ctx,at:Date.now(),finding:{problem:incomplete}};
    this.reading=read;
    if (result.ok!==true || result.truncated!==false || typeof result.text!=="string" || !result.text.trim() ||
        args.entryIndex!==undefined || args.archiveVersion!==undefined ||
        result.offset!==(args.offset??0) || (result.ocr===true || args.ocr===true) &&
          (!approved || args.ocr!==true || result.ocr!==true || result.offset!==0 || result.nextOffset!==null)) return;
    let text=result.text;
    if (result.offset!==0) {
      if (!previous?.part || !this.fresh(previous,ctx) || previous.part.next!==result.offset ||
          result.version!==previous.part.version || args.version!==previous.part.version) return;
      text=previous.part.text+text;
    }
    if (text.length>200_000) return;
    if (result.nextOffset===null) read.finding=attachmentIdentity(text);
    else if (typeof result.version==="string" && result.version && result.nextOffset===text.length)
      read.part={text,version:result.version,next:result.nextOffset};
  }
  decide(args:Data,order:string,context:()=>AttachmentContext):AttachmentDecision|undefined {
    const read=this.reading, ctx=context();
    const command=fold(order);
    const refers=/\b(?:adjunto|archivo|documento|imagen|foto|pdf|esa orden|esta orden|ese paciente|esta paciente)\b/u.test(command);
    const wantsIntake=/\b(?:ingresa(?:r|lo|la)?|registra(?:r|lo|la)?|agrega(?:r|lo|la)?|crea(?:r|le)?|haz(?:le)?|genera(?:r|le)?)\s+(?:(?:a|al|un|una|el|la|este|esta|nuevo|nueva|como)\s+){0,4}(?:paciente|ficha|ingreso)\b/u.test(command)
      || /\b(?:abre(?:le)?|abrir)\s+(?:(?:un|una|el|la)\s+)?(?:paciente nuevo|nuevo paciente|ficha nueva|nueva ficha|nuevo ingreso)\b/u.test(command)
      || /\b(?:ingresalo|ingresala|registralo|registrala)\b/u.test(command);
    const match=read && "rut" in read.finding && sameRut(read.finding.rut,args.rut);
    if (args.fromAttachment!==true && !(ctx.file && refers && wantsIntake) &&
        !(read && match && !/\d/u.test(command) && this.fresh(read,ctx))) return;
    if (this.handoff?.context.turn===ctx.turn && this.handoff.context.channel===ctx.channel && this.handoff.patientId)
      return {problem:"El paciente ya está identificado. No repitas el ingreso. Continúa solo con la orden solicitada."};
    this.handoff={context:{...ctx},wantsOrder:/\borden(?:es)?\b/u.test(command)};
    if (!read || !this.fresh(read,ctx)) return {problem:incomplete};
    if (!wantsIntake || /\b(?:no|nunca|detente|espera|cancela|corrige|equivocado|otro paciente|otra paciente)\b/u.test(command))
      return {problem:"¿Quieres crear la ficha del paciente del adjunto?"};
    if ("problem" in read.finding) return read.finding;
    const {rut,name}=read.finding;
    const raw=typeof args.name==="string"?args.name.trim():"";
    if (!hasMinimumPatientName(raw) || normalizePatientName(raw)!==name)
      return {problem:"El nombre propuesto no coincide con el del adjunto. ¿A qué paciente corresponde la orden?"};
    if ((args.rut!=null && args.rut!=="" && (typeof args.rut!=="string" || !/^[0-9.\s\-kK]+$/u.test(args.rut) || !match)) ||
        (args.documentType!=null && args.documentType!=="rut") || args.resume===true || args.differentPerson===true ||
        (Array.isArray(args.skip) && args.skip.includes("rut")))
      return {problem:"Los datos propuestos y el documento no coinciden. ¿Qué identificación corresponde al paciente?"};
    return {identity:{name:raw,rut},current:()=>this.reading===read && ctx.turn===context().turn && this.fresh(read,context())};
  }

  finish(ctx:AttachmentContext,result:Data) {
    const h=this.handoff;
    if (!h || h.context.channel!==ctx.channel || h.context.turn!==ctx.turn || !ctx.file || h.context.file!==ctx.file) return;
    // Una escritura informada se reconcilia, aunque falle la relectura. No se reintenta.
    if (result.created===true || result.alreadyRegistered===true) this.reading=undefined;
    if (result.verified!==true || result.verifiedBy!=="relectura" || typeof result.patientId!=="number" ||
        !Number.isSafeInteger(result.patientId) || result.patientId<=0) return;
    h.patientId=result.patientId;
    if(h.wantsOrder) return "Continúa ahora con fill_clinical_document, kind=orden y este patientId. Prepara solo el borrador con los datos solicitados.";
  }

  // Una segunda herramienta del mismo turno no puede caer en la ficha que estaba abierta.
  orderProblem(ctx:AttachmentContext,args:Data,screenPatient?:number):string|undefined {
    const h=this.handoff;
    if (!h || h.context.channel!==ctx.channel || h.context.turn!==ctx.turn) return;
    if (!h.patientId || !ctx.file || h.context.file!==ctx.file || args.patientId!==h.patientId ||
        (ctx.scope!==h.context.scope && (ctx.scope!==h.context.scope+1 || screenPatient!==h.patientId)))
      return "No se identificó la misma ficha del adjunto. Usa solo el patientId verificado antes de preparar la orden.";
    if (!h.wantsOrder || args.kind!=="orden" || args.save || args.emit || args.email || args.print ||
        args.downloadPdf || args.list || args.documentId!==undefined)
      return "Este ingreso solo permite preparar la orden solicitada. No se guardó ni emitió un documento.";
  }
}
