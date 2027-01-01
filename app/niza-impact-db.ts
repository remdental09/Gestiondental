import { reportScope, type ReportFilter } from "../lib/niza-operation-report.ts";
import { writeTools, type Tool } from "../lib/niza-operations.ts";
import { summarizeImpact, type OrderGroup, type WriteGroup, type VoiceSpend } from "../lib/niza-impact.ts";

// Escrituras con resultado identificable. Las acciones que mezclan consulta y
// modificación no se contabilizan como intentos solo por su nombre.
const writesForQuery = new Set<Tool>([...writeTools,
  "create_agenda_block","remove_agenda_block","set_agenda_block_reason","create_appointment",
  "move_app_appointment","move_agenda_event","cancel_app_appointment","cancel_agenda_event",
  "set_appointment_status","register_budget_payment","save_periodontal_exam","update_patient_contact",
  "rename_patient","create_reminder","update_reminder","delete_reminder","complete_budget_treatment",
  "discard_budget_draft","upload_patient_image","upload_cadcam_file"
]);
const writeNames=Array.from(writesForQuery).map(()=>"?").join(",");

// Una fila por orden antes de sumar. Las etapas auxiliares y los reenvíos del
// mismo id no añaden éxitos. No se envían recorridos ni comprobantes al panel.
function ordersSql(where:string){
  return `WITH turns AS (
    SELECT o.id,platform,mode!='text' voice,result,signal,
      max(CASE WHEN stage GLOB 'want_*' THEN stage END) goal,
      sum(stage GLOB 'want_*') goals,
      coalesce(max(CASE WHEN stage GLOB 'expected_*' THEN substr(stage,10) END),
        CASE WHEN count(DISTINCT CASE WHEN stage GLOB 'link_*' THEN stage END)=1
          THEN max(CASE WHEN stage GLOB 'link_*' THEN substr(stage,6) END) END) target,
      sum(stage IN ('order_once','order_followup')) marks,
      max(stage='order_once') singleAttempt,
      max(stage IN ('order_once','order_followup') AND code='ok') confirmed,
      max(stage GLOB 'want_*' AND code='ok') matched,
      max(stage GLOB 'link_*' AND code='ok') linked,
      max(stage='order_disruption') disrupted,
      max(stage='order_disruption' AND code='ok') recovered,
      max(CASE WHEN stage='order_elapsed' AND code='ok' AND duration BETWEEN 1 AND 300000 THEN duration ELSE 0 END) elapsed,
      max(stage IN ('multiple_goals','voice_overflow')) incomplete
    FROM (
      SELECT op.id,platform,mode,result,signal,
        json_extract(p.value,'$.stage') stage, json_extract(p.value,'$.code') code,
        json_extract(p.value,'$.ms') duration
      FROM (SELECT id,platform,mode,result,signal,points FROM niza_operations ${where}
        AND tool='intent_review' AND result!='voice_connected') op
      LEFT JOIN json_each(op.points) p ON true
    ) o GROUP BY o.id
  ), outcomes AS (
    SELECT *,coalesce(goals=1 AND marks=1 AND result NOT IN ('waiting','cancelled','running','intent_unclear')
      AND signal NOT IN ('human_stop','record_stop'),0) eligible,
      (result='intent_met' AND signal='none' AND confirmed AND matched AND linked) success
    FROM turns
  )
  SELECT platform,voice,goal,target,sum(eligible) evaluated,sum(1-eligible) excluded,
    sum(eligible AND singleAttempt AND success AND NOT disrupted) first,
    sum(eligible AND success) succeeded,sum(eligible AND disrupted) interruptions,
    sum(eligible AND disrupted AND recovered AND success) resumed,
    sum(eligible AND success AND elapsed>0 AND NOT incomplete) timed,
    sum(CASE WHEN eligible AND success AND NOT incomplete THEN elapsed ELSE 0 END) elapsed
  FROM outcomes GROUP BY platform,voice,goal,target`;
}

function writesSql(where:string){
  return `WITH events AS (
    SELECT tool,result,signal,
      (instr(points,'"stage":"same_turn_retry"')>0 OR instr(points,'"stage":"receipt_previous"')>0 OR signal='same_turn_retry') repeated,
      (instr(points,'"stage":"patient_mismatch"')>0 OR instr(points,'"stage":"order_target"')>0 OR
       instr(points,'"stage":"edit_step_patient"')>0 OR instr(points,'"stage":"unlock_patient"')>0 OR
       signal IN ('patient_mismatch','order_target','edit_step_patient','unlock_patient')) wrongTarget,
      (instr(points,'"stage":"effect","code":"ok"')>0 OR instr(points,'"stage":"post_read","code":"ok"')>0) proof,
      (requested=0 OR (requested=confirmed AND checked=confirmed)) marksOk
    FROM niza_operations ${where} AND tool IN (${writeNames})
      AND ((result='running' AND at_ms<=?) OR result IN ('verified','unverified','mismatch','partial','failed','blocked','interrupted','unknown','executed','stalled'))
      AND signal NOT IN ('human_stop','record_stop')
  )
  SELECT tool,count(*) attempts,
    sum(CASE WHEN result='verified' AND signal='none' AND proof AND marksOk AND NOT repeated AND NOT wrongTarget THEN 1 ELSE 0 END) verified,
    sum(result='mismatch') conflicts,sum(repeated) duplicates,sum(wrongTarget) identity
  FROM events GROUP BY tool`;
}

export async function readImpact(db:D1Database,f:ReportFilter,now=Date.now()){
  // Filtrar por desenlace antes de dividir sesgaría todas las tasas.
  const {where,values}=reportScope({...f,action:"",area:"",status:"",step:""},now);
  values[1]=now;
  const [orders,writes]=await db.batch([
    db.prepare(ordersSql(where)).bind(...values),
    db.prepare(writesSql(where)).bind(...values,...writesForQuery,now-180000),
  ]);
  let spend:VoiceSpend|null=null;
  if(!f.platform&&!f.browser&&!f.build&&!f.area&&!f.action&&(!f.mode||f.mode==="voice")){
    // Las sesiones no conocen la herramienta ni la plataforma. No prorratear el
    // costo global entre subconjuntos. Nunca duplicar el consumo de una sesión.
    try{
      const usage=await db.prepare(`SELECT count(*) sessions,sum(status!='final') pending,
        sum(estimated_cost_micros) micros FROM live_session_usage
        WHERE created_at BETWEEN ? AND ?${f.day?" AND day=?":""}`)
        .bind(new Date(Number(values[0])).toISOString(),new Date(now).toISOString(),...(f.day?[f.day]:[]))
        .first<VoiceSpend>();
      if(usage&&usage.sessions>0)spend=usage;
    }catch{/* Una medición de costo ausente no impide consultar resultados. */}
  }
  return summarizeImpact(orders.results as unknown as OrderGroup[],writes.results as unknown as WriteGroup[],f,spend);
}
