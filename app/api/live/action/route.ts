import { getChatGPTUser, managesSpace, spaceRoleOf } from "@/app/chatgpt-auth";
import { pageLiveRead, splitLiveReadArgs, validResponseOffset } from "@/lib/live-read-pagination";
import { clinicalRpc, liveNames, liveWrites } from "@/lib/live-clinical";
import { APPOINTMENT_WHATSAPP, validAppointmentMessageArgs, prepareAppointmentWhatsApp } from "@/lib/niza-appointment-message";
import { loadAgendaRange,todayInChile } from "@/app/mcp-agenda";
import { canUseLiveAgendaWrite, liveAgendaAuditKind } from "@/lib/live-agenda-role";
import { canUseLiveSharedWrite, liveSharedAuditKind } from "@/lib/live-shared-role";
import { recordEvent } from "@/app/account-events";
import { listBoxes } from "@/app/box-db";
import { bookingBoxChoice } from "@/lib/professional-box";
import { bookingProfessionals, listProfessionals, setProfessionalDefaultBox } from "@/app/professionals-db";
import { ownerSeedOf } from "@/app/professional-owner";
import {agendaWrite} from "@/lib/niza-agenda-route";
import {runPatientSequence} from "@/lib/live-patient-sequence";
import {runCommand} from "@/app/niza-command";
import {BLOCK_REASON} from "@/lib/niza-block-reason";
type LiveUser=NonNullable<Awaited<ReturnType<typeof getChatGPTUser>>>;
type LiveData={name:string;agendaPermission?:string;dayOrder?:string;args:Record<string,unknown>;approved?:boolean;mobileChartCheck?:boolean;androidChartCheck?:boolean};
export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user || !["titular","admin","dentista"].includes(spaceRoleOf(user)) || request.headers.get("origin") !== new URL(request.url).origin) return new Response(null,{status:403});
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return new Response(null,{status:400});
  const data=body as LiveData;
  if(data.name==="consult_patient_sequence"){
    if(!data.args||typeof data.args!=="object"||Array.isArray(data.args)||data.approved)
      return new Response(null,{status:400});
    const result=await runPatientSequence(data.args,()=>!request.signal.aborted,async(name,args)=>{
      if(liveWrites.includes(name))throw Error("Solo lectura");
      const response=await execute(user,{name,args});
      if(!response.ok)throw Error("Lectura no disponible");
      return response.json();
    },true);
    return Response.json(result,{headers:{"Cache-Control":"no-store"}});
  }
  if(agendaWrite(data.name)&&(!request.headers.has("x-niza-task")||!data.args||typeof data.args!=="object"||Array.isArray(data.args)||data.approved!==true))
    return Response.json({blocked:true,agendaAuthorized:false,saved:false,error:"Falta la orden de agenda vigente."},{status:409});
  if(!request.headers.has("x-niza-task")||!liveWrites.includes(data.name)||data.approved!==true||
    !data.args||typeof data.args!=="object"||Array.isArray(data.args))return execute(user,data);
  // Validar el rol antes de leer siquiera la franja de una cita.
  if(!managesSpace(user)&&!canUseLiveAgendaWrite(spaceRoleOf(user),data.name)&&!canUseLiveSharedWrite(spaceRoleOf(user),data.name))
    return Response.json({error:"Realiza esta escritura mediante el formulario clínico de tu cuenta."},{status:403});
  const result=await runCommand(data.name,data.args,async(name,args)=>{
    const response=await execute(user,{name,args:{...args},approved:name===data.name});
    return {status:response.status,body:await response.json().catch(()=>null)};
  },typeof data.dayOrder==="string"?{words:data.dayOrder,today:todayInChile()}:undefined,data.agendaPermission);
  return Response.json(result.body,{status:result.status,headers:{"Cache-Control":"no-store"}});
}
async function execute(user:LiveUser,data:LiveData){
  if ((!liveNames.has(data.name) && data.name !== APPOINTMENT_WHATSAPP) || !data.args || typeof data.args !== "object" || Array.isArray(data.args)) return new Response(null,{status:400});
  const {responseOffset,responseVersion,clinicalArgs:args}=splitLiveReadArgs(data.args);
  const offset=args.offset??0;
  if (!validResponseOffset(offset)||!validResponseOffset(responseOffset)) return new Response(null,{status:400});
  if (liveWrites.includes(data.name)) {
    // The legacy MCP write path uses the clinical owner as author. Do not silently attribute an invited dentist’s write to the clinic owner.
    if (!managesSpace(user) && !canUseLiveAgendaWrite(spaceRoleOf(user), data.name) && !canUseLiveSharedWrite(spaceRoleOf(user), data.name)) return Response.json({error:"Realiza esta escritura mediante el formulario clínico de tu cuenta."},{status:403});
    if (offset !== 0 || responseOffset !== 0 || responseVersion !== undefined) return new Response(null,{status:400}); // nunca repetir una escritura por paginación
    if (data.approved !== true) return new Response(null,{status:409});
    args.confirmed = true;
  }
  if (data.name === BLOCK_REASON) {
    const {saveBlockReason} = await import("@/app/niza-block-reason");
    const {waitUntil} = await import("cloudflare:workers");
    return Response.json(await saveBlockReason(user, args, waitUntil),{headers:{"Cache-Control":"no-store"}});
  }
  if (data.name === APPOINTMENT_WHATSAPP) {
    const headers = { "Cache-Control": "no-store" };
    if (offset !== 0 || responseOffset !== 0 || responseVersion !== undefined || !validAppointmentMessageArgs(args)) return Response.json({prepared:false,sent:false,message:"Identifica una cita futura con ficha, día, hora y referencia exactos."}, {headers});
    try {
      const day = String(args.day);
      const { rows, googleChecked } = await loadAgendaRange(user.userId, day, day, false);
      return Response.json(prepareAppointmentWhatsApp(rows, args, googleChecked), {headers});
    } catch { return Response.json({prepared:false,sent:false,message:"No pude verificar la cita y el teléfono. No se preparó ni envió ningún mensaje."}, {status:503,headers}); }
  }
  // La configuración de boxes no requiere importar Google ni recorrer citas.
  if (data.name === "get_appointment_availability" && args.boxesOnly === true) {
    if (responseOffset !== 0 || responseVersion !== undefined) return new Response(null,{status:400});
    const boxes = (await listBoxes(user.userId)).filter(box => box.enabled).map(({id,name}) => ({id,name}));
    return Response.json({bookingSetup:true, boxes},{headers:{"Cache-Control":"no-store"}});
  }
  // Niza no puede agendar sin elegir un box real del espacio actual, ni siquiera con aprobación o sobrecupo.
  let selectedBoxId: number | undefined, defaultBoxSaved = false;
  if (data.name === "create_appointment") {
    // El titular inicial puede no haber abierto todavía Configuración → Profesionales.
    let professionals = await bookingProfessionals(user.userId);
    if (!professionals.length && spaceRoleOf(user) === "titular") {
      await listProfessionals(user.userId, await ownerSeedOf(user));
      professionals = await bookingProfessionals(user.userId);
    }
    const boxes = await listBoxes(user.userId);
    const choice = bookingBoxChoice(boxes, professionals, args, { email: user.email, isOwner: spaceRoleOf(user) === "titular" });
    if (!choice.ok) return Response.json(choice.response,{headers:{"Cache-Control":"no-store"}});
    // «El predeterminado es el 1»: queda guardado para sus próximas citas. Solo el titular o el propio profesional.
    const self = (user.email ?? "").trim().toLowerCase();
    if (choice.rememberDefault && (spaceRoleOf(user) === "titular" || (!!self && choice.professional.email === self)))
      defaultBoxSaved = await setProfessionalDefaultBox(user.userId, choice.professional.id, choice.box.id).catch(() => false);
    delete args.rememberBox;
    args.box = choice.box.name;
    args.professional = choice.professional.name;
    selectedBoxId = choice.box.id;
    args.deferGoogleSync = true; // decisión del servidor: no esperar servicios de Google al agendar por voz
  }
  // Igual al mover o cancelar: primero SpeakDent verificado, después Google por la cola persistente.
  if (["move_app_appointment","cancel_app_appointment","move_agenda_event","cancel_agenda_event"].includes(data.name)) args.deferGoogleSync = true;
  const result = await clinicalRpc(user.userId,"tools/call",{name:data.name,arguments:args});
  let value = result.structuredContent ?? result.content;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if (data.name === "get_appointment_availability") {
      const boxes = (await listBoxes(user.userId)).filter(box => box.enabled).map(({id,name}) => ({id,name}));
      value = {...(value as Record<string,unknown>), boxes};
    }
    if (data.name === "create_appointment" && selectedBoxId !== undefined) value = {...(value as Record<string,unknown>), selectedBoxId, ...(defaultBoxSaved ? { defaultBoxSaved: true, defaultBoxNote: "Ese box quedó como predeterminado para las próximas citas." } : {})};
  }
  // El motor periodontal ya releyó la instantánea exacta. Conserva el ID aunque el examen sea extenso.
  if (data.name === "save_periodontal_exam" && value && typeof value === "object" && !Array.isArray(value)) {
    const examResult = value as Record<string,unknown>;
    const exam = examResult.exam && typeof examResult.exam === "object" ? examResult.exam as Record<string,unknown> : null;
    const audit = liveSharedAuditKind(data.name, value);
    if (audit && exam?.id) await recordEvent(user, audit, exam.id, {source:"niza"});
    const {exam: _fullExam, ...rest} = examResult;
    return Response.json({...rest,...(exam?{examId:exam.id,recordedAt:exam.recordedAt}:{}),compact:true},{headers:{"Cache-Control":"no-store"}});
  }
  const auditKind = liveAgendaAuditKind(data.name, value) ?? liveSharedAuditKind(data.name, value);
  if (auditKind) {
    const item = value as Record<string, unknown>;
    const appointment = item.appointment && typeof item.appointment === "object" ? item.appointment as Record<string, unknown> : null;
    await recordEvent(user, auditKind, appointment?.id ?? args.appointmentId ?? args.agendaRef ?? "", { source: "niza" });
  }
  // Lectura privada de comprobación. No enviar al modelo historia ni exámenes periodontales.
  if (data.name === "get_dental_chart" && (data.mobileChartCheck === true || data.androidChartCheck === true) && value && typeof value === "object") {
    const {found,patient,odontogram,odontogramUpdatedAt} = value as Record<string,unknown>;
    if (found === true) {
      const {history: _history,...chart} = (odontogram ?? {}) as Record<string,unknown>;
      return Response.json({found,patient,odontogram:chart,odontogramUpdatedAt},{headers:{"Cache-Control":"no-store"}});
    }
  }
  const serialized = JSON.stringify(value);
  // Un cambio guardado puede traer el odontograma completo: se responde solo lo esencial (saved, error…) para no partir
  // la respuesta en fragmentos y perder saved=true; repetir con offset volvería a escribir.
  if (liveWrites.includes(data.name) && serialized.length > 6000 && value && typeof value === "object" && !Array.isArray(value)) {
    const compact = Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => item === null || ["string", "number", "boolean"].includes(typeof item) || (Array.isArray(item) && item.every(entry => typeof entry === "string"))));
    return Response.json({ ...compact, compact: true }, { headers: { "Cache-Control": "no-store" } });
  }
  const output = liveWrites.includes(data.name) ? value : await pageLiveRead(data.name,value,responseOffset,responseVersion);
  return Response.json(output,{headers:{"Cache-Control":"no-store"}});
}
