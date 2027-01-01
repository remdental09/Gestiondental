import type { Operation, Result, Tool } from "./niza-operations.ts";
import type { Point } from "./niza-operation-voice.ts";

type Data=Record<string,unknown>;
const text=(v:unknown):v is string=>typeof v==="string"&&!!v.trim();
export function agendaReadResult(v:Data){
  if(!Array.isArray(v.appointments)||typeof v.count!=="number"||!Number.isSafeInteger(v.count)||v.count<v.appointments.length||
    !text(v.from)||!text(v.to)||v.from>v.to||v.error||v.readChanged||v.ok===false)return "unknown";
  if(v.signalsCheck==="partial"||(v.sources as Data|undefined)?.googleCheck==="imported_only")return "partial";
  if(v.signalsCheck!=="complete"||!v.appointments.every(a=>a&&text(a.day)&&text(a.time)&&a.day>=String(v.from)&&a.day<=String(v.to)))return "unknown";
  return v.appointments.length?"read":v.count===0?"empty":"unknown";
}
export function buttonList(v:Data){
  return Array.isArray(v.buttons)&&v.buttons.every(text)&&Array.isArray(v.fields)&&v.fields.every(text)&&
    Array.isArray(v.selects)&&v.selects.every(s=>s&&text(s.label)&&typeof s.value==="string"&&
      Array.isArray(s.options)&&s.options.every((o:unknown)=>typeof o==="string"));
}

// Solo se comparan valores efímeros. No pasan argumentos ni respuestas a la cola.
export function reviewMatches(plan:Data,id:unknown,transcript?:string,date?:string){
  return text(id)&&plan.reviewId===id&&plan.found===true&&plan.ready===true&&plan.inProgress!==true&&
    text(plan.revision)&&(transcript===undefined||text(transcript)&&text(plan.transcript)&&plan.transcript.trim()===transcript.trim())&&
    (date===undefined||plan.clinicalDate===date);
}

export const persistent=new Set<Tool>([
  "save_periodontal_exam","create_appointment","move_app_appointment","cancel_app_appointment",
  "move_agenda_event","cancel_agenda_event","set_appointment_status","create_agenda_block","remove_agenda_block","set_agenda_block_reason",
  "register_budget_payment","update_patient_contact","rename_patient","create_reminder","delete_reminder",
  "update_reminder","import_clinical_records","upload_patient_image","upload_cadcam_file","manage_patient_image",
  "manage_patient_finance","manage_specialty_record","manage_implant_record","manage_periodontal_reading",
  "manage_clinic_operations","complete_budget_treatment","discard_budget_draft","clinical_preferences"
]);

// Un acuse de ejecución no basta para validar un cambio persistente.
export function checkedEffect(tool:Tool,result:Result,v:Data,points:Point[],write:boolean){
  if(tool==="unknown_tool"||tool==="intent_review"||v.cancelled||v.blocked||v.error||v.uncertain||v.partial===true||
      v.verificationFailed||v.verificationUnavailable||v.inProgress||v.pending||v.ok===false||
      v.success===false||v.done===false||v.failed===true||v.verified===false||
      points.some(p=>["failed","timeout","network_or_exception","http_4xx","http_5xx","blocked"].includes(p.code)))return false;
  if(result==="verified")return true;
  if(tool==="fill_clinical_document"&&!points.length)return false;
  if(result==="mail_sent"||result==="mail_previous"||result==="signature_sent")return true;
  if(!["identified","read","selected","ready","empty","executed"].includes(result))return false;
  if(tool==="find_patient")return result==="identified"&&v.matchCount===1&&v.foundInApp===true||
    result==="empty"&&v.matchCount===0&&v.foundInApp!==true;
  if(tool==="list_agenda"||tool==="open_agenda_date"&&v.internalAccess===true)return (result==="empty"||result==="read")&&agendaReadResult(v)===result;
  if(tool==="list_buttons")return result==="read"&&buttonList(v);
  if(tool==="find_evolutions_by_date")return Array.isArray(v.evolutions)&&result===(v.evolutions.length?"read":"empty");
  if(tool==="agenda_confirmations")return result==="read"&&v.signalsCheck==="complete"&&Array.isArray(v.confirmadas)&&
    !!v.totals&&typeof v.totals==="object"&&!Array.isArray(v.totals);
  if(tool==="consult_speakdent_manual")return Array.isArray(v.topics)&&Array.isArray(v.examples)&&
    result===(v.topics.length||v.examples.length||Array.isArray(v.fixes)&&v.fixes.length?"read":"empty");
  if(tool==="open_patient_record")return result==="selected"&&
    (v.internalAccess===true&&v.ok===true&&Number.isSafeInteger(v.patientId)&&Number(v.patientId)>0||
      v.shown===true&&points.some(p=>p.stage==="navigation"&&p.code==="ok"));
  if(tool==="open_section")return v.shown===true&&points.some(p=>p.stage==="navigation"&&p.code==="ok");
  if(tool==="select_engine")return v.loaded===true&&v.engineMatched===true;
  if(tool==="structure_clinical_evolution"||tool==="get_clinical_review_plan")
    return reviewMatches(v,v.reviewId);
  if(tool==="amend_clinical_review")return v.updated===true&&v.amendmentMatched===true;
  if(v.saved===true||persistent.has(tool))return false;
  if(result==="ready")return v.prepared===true||v.ready===true;
  if(write)return false;
  if(tool==="search_budget_tariffs")return Array.isArray(v.results);
  if(tool==="get_budget_draft")return text(v.draftId);
  if(tool==="list_team")return Array.isArray(v.members)&&Array.isArray(v.professionals)&&!v.unreadable;
  if(tool==="list_reminders")return Array.isArray(v.reminders);
  if(tool==="list_patient_budgets")return Array.isArray(v.budgets);
  if(tool==="list_budget_drafts")return Array.isArray(v.drafts);
  if(tool==="scroll_screen")return v.done===true&&v.moved===true;
  if(tool==="list_clinical_documents")return Array.isArray(v.documents);
  if(tool==="list_patient_evolutions")return Array.isArray(v.evolutions)||typeof v.patientId==="number"&&Array.isArray(v.evolutionIds);
  if(tool==="list_agenda_blocks")return Array.isArray(v.blocks)&&typeof v.total==="number";
  if(tool==="consult_vademecum"&&result==="empty")return v.found===false&&v.unavailable!==true;
  if(tool==="get_current_evolution_draft")return v.found===true&&text(v.body);
  if(tool==="get_screen_state")return text(v.section)||Array.isArray(v.buttons)||Array.isArray(v.fields);
  if(tool.startsWith("send_")||tool.startsWith("print_"))return false;
  if(result==="read"||result==="executed"){
    return v.retrieved===true||v.found===true||v.shown===true||v.pressed===true||v.done===true||
      v.updated===true||v.valid===true||v.ok===true&&Object.values(v).some(Array.isArray);
  }
  return false;
}

export function outcome(row:Pick<Operation,"tool"|"result"|"points"|"signal">){
  const {tool,result,signal,points}=row;
  if(result==="cancelled"||signal==="human_stop"||signal==="record_stop")return "cancelled";
  if(["running","waiting","ambiguous","continued","retrying","redirected"].includes(result))return "pending";
  if(["failed","blocked","mismatch","partial","mail_failed","different_action","omitted","unsupported_claim",
      "unkept","unresolved","rescue_timeout","stalled"].includes(result))return "failed";
  if(signal==="none"&&(tool==="intent_review"?result==="intent_met":
    result==="verified"||(["read","selected","identified","empty","executed","ready","mail_sent","signature_sent","mail_previous"].includes(result)&&
      points.some(p=>p.stage==="effect"&&p.code==="ok"))))return "confirmed";
  return "unchecked";
}
