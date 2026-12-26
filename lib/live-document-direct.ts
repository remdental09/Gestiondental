// Receta y documentos por voz SIN mover la pantalla (Luis, 17-dic-2026: «saltarse la navegación»).
// Niza identifica al paciente con find_patient y prepara, guarda, emite con QR y envía el documento directo contra el
// servidor (/api/documentos, /emitir, /enviar), sin abrir la ficha ni la Documentación. Es el mismo flujo que el
// formulario en pantalla (components/documentation-panel.tsx): mismas preguntas, mismas reglas de guardado,
// mismo «sí» único para el correo. Solo imprimir necesita la pantalla (el diálogo de impresión es del dispositivo).
// Si la Documentación de ese paciente está abierta, se avisa con un evento para que se actualice sola.
import { parseMedications, requiresHabilitacionQr, habilitacionNoun, CLINICAL_DOCUMENT_LABEL, type ClinicalDocumentContent } from "./clinical-documents.ts";
import { documentFolio, describeDocumentFolio, selectDocumentByFolio } from "./document-folio.ts";
import { prepareLiveDocumentDelivery } from "./live-document-delivery.ts";
import { downloadClinicalPdf } from "./print-node.ts";
import { consentDeliveryMode, requestConsentSignature } from "./live-consent-delivery.ts";
import { consentTemplateProblem, newDocumentConflict, applyLiveDocument, isLiveDocumentKind, liveDocumentNext, liveDocumentReady, liveDocumentSummary, briefPrescription, liveDocumentSavePrompt, type LiveDocumentKind } from "./live-document.ts";

export type DirectPatient = { id: number; name: string; email: string };
type SavedDocument = { id: number; patientId: number; kind: string; title: string; content: string; status: string; createdAt: string; issuedAt?: string; verifyToken?: string | null; registration?: { qrUrl?: string | null } | null; signature?: { status: string } | null };
type Deps = {
  request?: typeof fetch;
  /** Alertas médicas del paciente, si se conocen. */
  alerts?: string[];
  /** Conversación de voz en curso: un borrador sin guardar nunca pasa a otra conversación. */
  conversation?: object;
  downloadPdf?: (id:number,kind:string,request:typeof fetch)=>Promise<void>;
};

/** Evento que avisa a la Documentación abierta de ese paciente que hay un folio nuevo o cambiado. */
export const DIRECT_DOCUMENT_EVENT = "gd-niza-document-changed";

const FIELD_KEYS: Record<LiveDocumentKind, string[]> = {
  receta: ["prescripcion", "instrucciones"],
  receta_magistral: ["prescripcion", "instrucciones"],
  orden: ["diagnostico", "examenes", "observaciones"],
  certificado: ["motivo", "observaciones", "vigencia"],
  consentimiento: ["procedimiento", "descripcion", "riesgos", "alternativas", "declaracion"],
};
export const blankDocumentContent = (): ClinicalDocumentContent => ({ medicamentos: "", diagnostico: "", examenes: "", indicacion: "", prescripcion: "", instrucciones: "", motivo: "", observaciones: "", vigencia: "", procedimiento: "", descripcion: "", riesgos: "", alternativas: "", declaracion: "" });
const contentHas = (kind: LiveDocumentKind, content: ClinicalDocumentContent) => FIELD_KEYS[kind].some(key => content[key]?.trim()) || (kind === "receta" && parseMedications(content.medicamentos).length > 0);

type Session = { conversation: object | undefined; patientId: number; patientName: string; kind: LiveDocumentKind; content: ClinicalDocumentContent; skipped: string[]; revision: number; key: string; composing: boolean; at: number };
type Workspace = {
  session:Session|null;
  parked:Map<string,Session>;
  delivery:{conversation:object|undefined;patientId:number;at:number}|null;
};
const workspace=():Workspace=>({session:null,parked:new Map(),delivery:null});
const live=workspace();
const sessionKey = (patientId: number, kind: LiveDocumentKind) => patientId + ":" + kind;
function park(value: Session, {parked}:Workspace=live) {
  for (const [key, saved] of parked) if (Date.now() - saved.at >= SESSION_TTL) parked.delete(key);
  if (contentHas(value.kind, value.content)) parked.set(sessionKey(value.patientId, value.kind), value);
  if (parked.size > 20) parked.delete(parked.keys().next().value!);
}
// Último folio guardado o emitido sin pantalla: emitir y enviar siguen sin pantalla aunque Niza no repita patientId.

const SESSION_TTL = 30 * 60_000;
const alive = (value: Session | null, conversation: object | undefined) => value && value.composing && value.conversation === conversation && Date.now() - value.at < SESSION_TTL ? value : null;
const deliverable = (conversation: object | undefined) => live.delivery && live.delivery.conversation === conversation && Date.now() - live.delivery.at < SESSION_TTL ? live.delivery : null;

/** Paciente del documento que Niza está preparando o acaba de guardar sin pantalla, en ESTA conversación. */
export const directDocumentPatientId = (conversation?: object): number | undefined => alive(live.session, conversation)?.patientId ?? deliverable(conversation)?.patientId;
/** ¿Hay un documento sin pantalla (a medias o recién guardado) para ese paciente en esta conversación? */
export const hasDirectDocument = (patientId: number, conversation?: object) => directDocumentPatientId(conversation) === patientId;
/** Captura la identidad del borrador sin copiar su contenido. Un folio ya guardado
 * o un borrador aparcado no identifica la propuesta actual. */
export function pinDirectDraft(conversation:object,explicitPatient?:number){
  const draft=alive(live.session,conversation);
  if(!draft||explicitPatient!==undefined&&draft.patientId!==explicitPatient)return;
  const {patientId,kind,revision}=draft;
  return {patientId, matches:(args:Record<string,unknown>)=>
    alive(live.session,conversation)===draft&&draft.revision===revision&&args.kind===kind&&
    (args.patientId===undefined||args.patientId===patientId)&&args.expectedRevision===revision&&
    args.save===true&&args.newDraft!==true};
}
export const resetDirectDocument = () => { live.session = null; live.delivery = null; live.parked.clear(); };

const notify = (patientId: number) => {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") return;
  window.dispatchEvent(new CustomEvent(DIRECT_DOCUMENT_EVENT, { detail: { patientId } }));
};

async function readJson<T>(response: Response): Promise<T> { return await response.json().catch(() => ({})) as T; }

/** fill_clinical_document sin pantalla. Devuelve lo mismo que el formulario en pantalla, más direct=true. */
export async function runDirectDocument(args: Record<string, unknown>, patient: DirectPatient, deps: Deps = {}): Promise<Record<string, unknown>> {
  return executeDocument(args,patient,deps,live,notify);
}

/** Estado independiente por ejecución. El transporte es obligatorio y no se notifican cambios a la ficha. */
export function isolatedDocuments(request:typeof fetch){
  if(typeof request!=="function")throw Error("Falta el transporte local");
  const scope=workspace(),conversation={};
  return (args:Record<string,unknown>,patient:DirectPatient)=>
    executeDocument(args,patient,{request,conversation,downloadPdf:async()=>{throw Error("Sin impresora");}},scope,()=>{});
}
async function executeDocument(args:Record<string,unknown>,patient:DirectPatient,deps:Deps,scope:Workspace,notify:(id:number)=>void):Promise<Record<string,unknown>>{
  const request = deps.request ?? fetch;
  const {parked}=scope;
  const direct = { direct: true, patientId: patient.id };
  if (!isLiveDocumentKind(args.kind)) return { ...direct, done: false, message: "Indica el tipo de documento: receta, receta magistral, orden, certificado o consentimiento." };
  const docKind = args.kind;
  const templateProblem = consentTemplateProblem(args);
  if (templateProblem) return { ...direct, done: false, message: templateProblem };
  if(newDocumentConflict(args))return {...direct,done:false,message:"Abrir un documento nuevo no autoriza consultar folios, guardar, emitir ni enviar."};
  if (args.save === true && (args.emit === true || args.email === true || args.print === true || args.downloadPdf === true || args.list === true)) return { ...direct, saved: false, emitted: false, emailed: false, message: "Guarda primero el borrador; emisión, impresión y envío requieren una operación separada." };

  // Folios ya guardados: listar, emitir con QR y enviar por correo, directo contra el servidor.
  if (args.list === true || args.emit === true || args.print === true || args.downloadPdf === true || args.email === true) {
    const params = new URLSearchParams({ patientId: String(patient.id), kind: docKind });
    if (args.list !== true && args.documentId !== undefined) params.set("id", String(args.documentId));
    let known: SavedDocument[];
    try {
      const response = await request(`/api/documentos?${params}`, { cache: "no-store" });
      const data = await readJson<{ documents?: SavedDocument[]; error?: string }>(response);
      if (!response.ok || !data.documents) throw new Error(data.error || "No se pudieron consultar los documentos.");
      known = data.documents;
    } catch (failure) { return { ...direct, done: false, message: failure instanceof Error ? failure.message : "No se pudieron consultar los documentos." }; }
    const selection = selectDocumentByFolio(known, patient.id, docKind, args.list === true ? undefined : args.documentId);
    const candidates = selection.candidates.map(describeDocumentFolio);
    if (args.list === true) return { ...direct, done: true, patient: patient.name, email: patient.email, candidates, message: candidates.length ? "Lee los folios, fechas y resúmenes; pregunta cuál quiere. No se ha emitido ni enviado nada." : "No hay documentos vigentes de este tipo en esta ficha." };
    const saved = selection.selected;
    if (!saved) return { ...direct, done: false, emitted: false, emailed: false, candidates, message: selection.specified ? "Ese folio no está disponible para este paciente y tipo, o está anulado o reemplazado. Consulta list=true; no se envió nada." : candidates.length > 1 ? "Hay varios documentos. Lee los folios, fechas y resúmenes; pregunta cuál quiere y confirma el envío de ese folio antes de repetir con documentId. No se envió nada." : "No hay un documento disponible de este tipo. No se envió nada." };
    const preparation = await prepareLiveDocumentDelivery(args, saved, patient, request);
    if (!preparation.ok) return { ...direct, ...preparation.result };
    const { confirmedTo } = preparation;
    let doc = saved;
    if (doc.status === "borrador") {
      if (args.emit !== true && args.email !== true && args.print !== true && args.downloadPdf !== true) return { ...direct, done: false, emitted: false, message: "Para imprimir o enviar, el borrador se emite primero (queda bloqueado y con QR). Pregunta «¿lo emito con QR?»; con su sí repite con emit=true." };
      // La ruta de emisión valida la habilitación del autor del documento. Consultar
      // primero la del usuario actual rechazaba documentos válidos de otros autores.
      try {
        const response = await request("/api/documentos/emitir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: doc.id }) });
        const data = await readJson<{ document?: SavedDocument; error?: string }>(response);
        if (!response.ok || !data.document || data.document.id !== doc.id || data.document.status !== "emitido" || !data.document.verifyToken) throw new Error(data.error || "No se pudo confirmar la emisión del documento.");
        doc = data.document;
        if (args.email === true && briefPrescription(doc.kind) && (doc.patientId !== saved.patientId || doc.kind !== saved.kind || doc.content !== saved.content)) return {...direct,done:false,emitted:true,emailed:false,documentId:doc.id,message:"La receta cambió durante la emisión. No se envió; revisa el documento."};
        scope.delivery = { conversation: deps.conversation, patientId: patient.id, at: Date.now() };
        notify(patient.id);
      } catch (failure) { return { ...direct, done: false, emitted: false, message: failure instanceof Error ? failure.message : "No se pudo emitir el documento." }; }
    }
    const printBlocked = requiresHabilitacionQr(doc.kind) && !doc.registration?.qrUrl;
    if (args.email === true) {
      if (!confirmedTo) return { ...direct, done: false, emitted: doc.status === "emitido", emailed: false, documentId: doc.id, message: "El paciente no tiene correo registrado. Pregunta si se lo agregas (update_patient_contact)." };
      if (printBlocked) return { ...direct, done: false, emitted: true, emailed: false, documentId: doc.id, message: `${habilitacionNoun(doc.kind).esta} no se puede enviar sin el QR de habilitación de la Superintendencia de Salud.` };
      if (consentDeliveryMode(doc) === "signature") {
        const result = await requestConsentSignature(doc.id, confirmedTo, request);
        if (result.sent) notify(patient.id);
        return { ...direct, done: result.sent, emitted: true, emailed: result.sent, signatureRequested: result.sent, signed: false, documentId: doc.id, folio: documentFolio(doc.id), message: result.message };
      }
      try {
        const response = await request("/api/documentos/enviar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: doc.id, expectedTo: confirmedTo }) });
        const data = await readJson<{ to?: string; error?: string }>(response);
        if (!response.ok) throw new Error(data.error || "No se pudo enviar el correo.");
        const to = data.to ?? confirmedTo;
        return { ...direct, done: true, emitted: true, emailed: true, documentId: doc.id, folio: documentFolio(doc.id), message: briefPrescription(doc.kind) ? "Receta enviada." : `PDF enviado a ${to}.` };
      } catch (failure) { return { ...direct, done: false, emitted: true, emailed: false, documentId: doc.id, message: failure instanceof Error ? failure.message : "No se pudo enviar el correo." }; }
    }
    if (args.downloadPdf === true) {
      if (printBlocked) return { ...direct, done:false, emitted:true, downloadRequested:false, message:"Falta el QR de habilitación del documento." };
      try { await (deps.downloadPdf ?? downloadClinicalPdf)(doc.id,doc.kind,request); return { ...direct, done:true, emitted:true, downloadRequested:true, documentId:doc.id, message:"PDF generado. Se solicitó la descarga en este dispositivo; revisa Descargas." }; }
      catch(failure){return {...direct,done:false,emitted:true,downloadRequested:false,documentId:doc.id,message:failure instanceof Error?failure.message:"No se pudo descargar el PDF."};}
    }
    if (args.print === true) return { ...direct, done: false, emitted: true, printed: false, needsScreen: true, documentId: doc.id, message: "Abre la ficha exacta y llama print=true con este documentId. No se ha impreso." };
    return { ...direct, done: true, emitted: true, documentId: doc.id, message: "Documento emitido con QR de verificación. Si lo pide, envíalo por correo con email=true." };
  }

  // Preparar el borrador por voz: mismo dictado guiado que en pantalla, guardado en memoria hasta el «sí».
  const keyForDocument = sessionKey(patient.id, docKind);
  const active = alive(scope.session, deps.conversation);
  const stored = alive(parked.get(keyForDocument) ?? null, deps.conversation);
  const same = active?.patientId === patient.id && active.kind === docKind ? active : null;
  const current = same ?? stored;
  if (args.newDraft===true && current && contentHas(current.kind,current.content))
    return {...direct,done:false,blocked:true,message:"Ya hay un borrador de este tipo para este paciente. Reanúdalo antes de abrir otro."};
  if (active && !same) park(active,scope);
  parked.delete(keyForDocument);
  const opening = args.newDraft===true || !current;
  if (opening && args.save === true) return { ...direct, saved: false, message: "No hay un borrador abierto de ese tipo. Lee el contenido antes de confirmar." };
  const state: Session = opening || !current
    ? { conversation: deps.conversation, patientId: patient.id, patientName: patient.name, kind: docKind, content: blankDocumentContent(), skipped: [], revision: current?.patientId === patient.id ? current.revision : 0, key: "", composing: true, at: Date.now() }
    : current;
  const base = state.content;
  const change = applyLiveDocument(docKind, base, args, state.skipped);
  const key = JSON.stringify([patient.id, docKind, change.content, change.skipped]);
  if (args.save === true && (Number(args.expectedRevision) !== state.revision || key !== state.key)) {
    return { ...direct, saved: false, revision: state.revision, summary: liveDocumentSummary(docKind, base, patient.name), message: briefPrescription(docKind) ? "La receta cambió. Verifica que esté completa antes de continuar." : "El documento cambió desde la última lectura. Consulta el borrador y vuelve a confirmar." };
  }
  state.skipped = change.skipped; state.content = change.content; state.at = Date.now();
  if (key !== state.key) { state.key = key; state.revision += 1; }
  scope.session = state;
  const next = liveDocumentNext(docKind, change.content, change.skipped);
  const ready = liveDocumentReady(docKind, change.content, change.skipped);
  const summary = liveDocumentSummary(docKind, change.content, patient.name);
  const lead = opening ? `${CLINICAL_DOCUMENT_LABEL[docKind]} para ${patient.name}, sin cambiar la pantalla. ` : "";
  const info = { ...direct, kind: docKind, patient: patient.name, opened: opening, written: change.written, patientAlerts: deps.alerts ?? [], revision: state.revision, ready, summary, canSaveDraft: contentHas(docKind, change.content) };
  if (change.problems.length) return { ...info, saved: false, problems: change.problems, nextQuestion: change.problems[0], message: lead + "Pregunta: " + change.problems[0] };
  if (args.save === true) {
    if (!ready && args.allowIncompleteDraft !== true) return { ...info, saved: false, nextQuestion: next?.question, message: "Falta completar: " + (next?.question ?? "el documento") + ". Si el profesional prefiere guardar el borrador para editar después, confirma que está pendiente y usa allowIncompleteDraft=true." };
    if (!ready && !info.canSaveDraft) return { ...info, saved: false, message: "El documento está vacío; dicta al menos un dato." };
    let saved: SavedDocument;
    try {
      const response = await request("/api/documentos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId: patient.id, kind: docKind, content: change.content }) });
      const data = await readJson<{ document?: SavedDocument; error?: string }>(response);
      if (!response.ok || !data.document) throw new Error(data.error || "No se pudo guardar el borrador.");
      saved = data.document;
    } catch (failure) { return { ...info, saved: false, message: failure instanceof Error ? failure.message : "No se pudo guardar." }; }
    scope.session = null;
    parked.delete(keyForDocument);
    scope.delivery = { conversation: deps.conversation, patientId: patient.id, at: Date.now() };
    notify(patient.id);
    const folio = documentFolio(saved.id);
    if (!ready) return { ...info, saved: true, incompleteDraft: true, contentSent: change.content, documentId: saved.id, folio, message: "Borrador pendiente guardado en la ficha. Puedes completarlo y editarlo después. No se emitió ni se envió." };
    return { ...info, saved: true, contentSent: change.content, documentId: saved.id, folio, message: briefPrescription(docKind) ? "Receta completa guardada. Si ya pidió enviarla, solicita email=true con el documentId devuelto sin repetir la prescripción." : `${CLINICAL_DOCUMENT_LABEL[docKind]}: borrador guardado en la ficha. Si solicita emitir o enviar, usa el documentId devuelto con emit=true y email=true según su pedido. La herramienta pedirá la confirmación necesaria.` };
  }
  return next
    ? { ...info, nextQuestion: next.question, field: next.field, ...(next.medication ? { medication: next.medication } : {}), message: lead + "Anotado. Pregunta solo: " + next.question }
    : { ...info, summary, message: lead + liveDocumentSavePrompt(docKind, ready) + " Si autoriza guardar, llama save=true con expectedRevision " + state.revision + "." + (briefPrescription(docKind) ? " Si ya pidió enviar, guarda sin otra pregunta y solicita email=true con el documentId devuelto. No recites el resumen." : "") };
}

const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
/**
 * ¿Se prepara este documento sin mover la pantalla? Devuelve el paciente o undefined (flujo en pantalla de siempre).
 * - Un patientId explícito permite operar sin cambiar otra ficha visible. Las referencias implícitas requieren resolver la identidad.
 * - Si la Documentación de ese paciente ya está abierta en pantalla, se usa ese formulario (se ve lo que se escribe).
 * - Imprimir con la ficha del paciente abierta usa la pantalla (el diálogo de impresión es del dispositivo).
 */
export type DirectTarget = { mode: "direct"; patientId: number } | { mode: "screen"; patientId?: number } | { mode: "blocked"; message: string };
export function directDocumentTarget(args: Record<string, unknown>, screenPatientId: number | undefined, panelPatientId: number | undefined, conversation?: object, preferScreen=false): DirectTarget {
  if (args.patientId !== undefined && !validId(args.patientId)) return args.newDraft===true ? {mode:"blocked",message:"Identifica primero al paciente del nuevo documento."} : { mode: "screen" };
  const pending = directDocumentPatientId(conversation);
  const id = (args.patientId as number | undefined) ?? (args.newDraft===true ? screenPatientId : pending ?? screenPatientId);
  if (!validId(id)) return args.newDraft===true ? {mode:"blocked",message:"Identifica primero al paciente del nuevo documento."} : { mode: "screen" };
  if (screenPatientId !== undefined && screenPatientId !== id) {
    // Un ID explícito ya resuelto permite trabajar sin cambiar la ficha visible.
    // Una referencia implícita conserva la comprobación anterior para evitar mezclar pacientes.
    if (args.patientId !== undefined && args.print !== true) return { mode: "direct", patientId: id };
    if (args.newDraft === true || pending !== undefined) return { mode: "blocked", message: "Identifica explícitamente al paciente del documento antes de continuar." };
    return { mode: "screen" };
  }
  if(args.newDraft===true){
    const inProgress=alive(live.session,conversation);
    const requestedKind=isLiveDocumentKind(args.kind)?args.kind:undefined;
    const same=inProgress && inProgress.patientId===id && inProgress.kind===requestedKind;
    if(same && contentHas(inProgress.kind,inProgress.content))return {mode:"blocked",message:"Hay un documento sin guardar de este tipo. Reanúdalo antes de iniciar otro."};
    if((preferScreen && screenPatientId===id)||panelPatientId===id){
      if(inProgress)park(inProgress);
      live.session=null;
      return {mode:"screen",patientId:id};
    }
  }
  // La impresión física tiene prioridad sobre el motor de borradores sin pantalla.
  if (args.print === true && args.email !== true && args.downloadPdf !== true) return { mode: "screen", patientId: id };
  if (hasDirectDocument(id, conversation)) return { mode: "direct", patientId: id };
  if (panelPatientId === id) return { mode: "screen" };
  if (args.print === true && screenPatientId === id) return { mode: "screen" };
  return { mode: "direct", patientId: id };
}
