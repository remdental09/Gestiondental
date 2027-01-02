import {tariffQuestion} from "./niza-background.ts";
import {mentionsUnlock} from "./niza-agenda-words.ts";
// Diagnóstico local. Nunca autoriza, reproduce ni modifica una orden.
import {SPEAKDENT_SECTIONS} from "./speakdent-map.ts";
import type {Operation,Result,Signal,Tool} from "./niza-operations.ts";
import type {Point} from "./niza-operation-voice.ts";

export const intentStages={
  order_once:"Orden sin reintento observado",order_followup:"Orden con reintento o intervención",
  order_disruption:"Interrupción de la orden",order_elapsed:"Tiempo hasta comprobar la acción",
  mail_reply_unbound:"Anuncio de correo sin turno identificable",
  receipt_recovered:"Resultado recuperado por comprobante",receipt_previous:"Resultado de una ejecución anterior",
  multiple_attempts:"Varios intentos para la misma orden",multiple_goals:"Turno con varias órdenes",voice_partial:"Frase reconstruida de fragmentos",voice_final:"Transcripción final",voice_missing:"Sin transcripción asociada",
  voice_unclear:"Intención no identificada",voice_overflow:"Lista de herramientas parcial",
  agenda_early_claim:"Anuncio anterior al recibo de agenda",early_claim:"Anuncio anterior al recibo de la acción",agenda_opposite_claim:"La respuesta anuncia el cambio de agenda contrario",
  want_block_day:"Bloquear agenda",want_unlock_day:"Desbloquear agenda",
  want_history:"Buscar evoluciones por fecha",want_confirmations:"Consultar confirmaciones de agenda",
  want_manual:"Consultar manual de SpeakDent",want_budget_status:"Consultar estado de presupuesto",
  want_screen:"Mirar pantalla",want_up:"Subir pantalla",want_down:"Bajar pantalla",want_settings:"Abrir configuración",
  want_action:"Acción del catálogo",want_buttons:"Listar botones",want_plan:"Consultar revisión",
  want_amend:"Corregir revisión",want_engine:"Cambiar motor",want_section:"Abrir sección",want_close:"Cerrar ventana",
  first_call:"Primera herramienta",said_done:"Niza anunció un resultado",said_plan:"Niza ofreció ejecutar",asked_data:"Pregunta de Niza",
  want_search:"Buscar paciente",want_record:"Abrir ficha",want_patient:"Ingresar paciente",
  want_tariff:"Consultar aranceles",want_drafts:"Consultar borradores",want_budgets:"Listar presupuestos",
  want_budget:"Preparar presupuesto",want_edit:"Editar presupuesto",want_save_budget:"Guardar presupuesto",
  want_show:"Mostrar presupuesto",want_discard:"Descartar borrador",want_send_budget:"Enviar presupuesto",
  want_print:"Imprimir",want_save:"Guardar",want_send:"Enviar por correo",
  want_evolution:"Preparar evolución",want_save_evolution:"Guardar evolución",want_chart:"Marcar odontograma",
  want_periodontal:"Guardar periodontograma",want_document:"Preparar documento",want_save_document:"Guardar documento",
  want_issue:"Emitir documento",want_send_document:"Enviar documento",want_schedule:"Consultar agenda",
  want_digest:"Enviar agenda",want_book:"Agendar cita",want_move:"Mover cita",want_cancel:"Cancelar cita",
  want_payment:"Registrar pago",want_images:"Consultar imágenes",want_scroll:"Desplazar pantalla",want_click:"Pulsar control"
} as const;
const actions={
  want_block_day:["create_agenda_block"],want_unlock_day:["remove_agenda_block"],
  want_history:["find_evolutions_by_date"],want_confirmations:["agenda_confirmations"],
  want_manual:["consult_speakdent_manual"],want_budget_status:["get_budget_operation_status"],
  want_screen:["look_at_screen","get_screen_state"],want_up:["scroll_screen"],want_down:["scroll_screen"],want_settings:["open_section"],
  want_buttons:["list_buttons"],want_plan:["get_clinical_review_plan"],want_amend:["amend_clinical_review","revise_current_draft"],
  want_engine:["select_engine"],want_section:["open_section"],want_close:["close_window"],
  want_search:["find_patient"],want_record:["open_patient_record"],want_patient:["fill_new_patient_form"],
  want_tariff:["search_budget_tariffs"],want_drafts:["list_budget_drafts"],want_budgets:["list_patient_budgets"],
  want_budget:["open_budget_draft","make_budget","resume_budget_draft"],
  want_edit:["edit_budget_draft","make_budget","apply_budget_protocol"],
  want_save_budget:["save_budget_draft","make_budget"],want_show:["show_budget_draft","preview_budget_pdf"],
  want_discard:["discard_budget_draft"],want_send_budget:["send_budget_email"],want_print:["print_budget","print_local_document","document_print"],
  want_evolution:["structure_clinical_evolution","append_clinical_evolution"],
  want_save_evolution:["save_clinical_review","save_reviewed_evolution","revise_existing_evolution"],
  want_chart:["mark_teeth","set_tooth_status","set_tooth_surface"],want_periodontal:["save_periodontal_exam"],
  want_document:["fill_clinical_document","structure_document_dictation","document_save","document_issue"],
  want_save_document:["document_save"],want_send_document:["document_email"],want_issue:["document_issue"],
  want_schedule:["list_agenda","list_app_appointments","open_agenda_date","get_appointment_availability","search_agenda_availability"],
  want_digest:["digest_send"],want_book:["create_appointment"],want_move:["move_app_appointment","move_agenda_event"],
  want_cancel:["cancel_app_appointment","cancel_agenda_event"],want_payment:["register_budget_payment"],
  want_images:["list_patient_images","list_received_imaging","review_patient_image","open_received_file"],
  want_scroll:["scroll_screen","scroll_to_element"],want_click:["click","press_button","complete_task"],
  want_save:["save_budget_draft","make_budget","document_save","save_clinical_review","save_reviewed_evolution","save_periodontal_exam"],
  want_send:["document_email","send_budget_email","digest_send","send_appointment_email"]
} satisfies Partial<Record<keyof typeof intentStages,Tool[]>>;
export function expectedTools(stage:string):readonly Tool[]{
  return Object.hasOwn(actions,stage)?actions[stage as keyof typeof actions]:[];
}
type SectionGoal=`section:${number}`;
type Goal=keyof typeof actions|SectionGoal|`tool:${Tool}`;
type Catalog=Partial<Record<Tool,readonly [string,string]>>;
const catalogGoals=new WeakMap<Catalog,Map<string,Goal|null>>();
function catalogGoal(part:string,catalog:Catalog){
  let labels=catalogGoals.get(catalog);
  if(!labels){
    labels=new Map();
    for(const tool of Object.keys(catalog) as Tool[]){
      if(tool==="intent_review"||tool==="unknown_tool"||tool.startsWith("stall_"))continue;
      const label=plain(catalog[tool]![1]);
      // Las etiquetas compartidas nunca permiten inferir el destino.
      const form=label.replace(/^(\w+)r /,"$1 ");
      for(const key of new Set([label,form])){
        const normalized=key.replace(/\b(el|la|los|las|un|una) /g,"");
        labels.set(normalized,labels.has(normalized)?null:`tool:${tool}`);
      }
    }
    catalogGoals.set(catalog,labels);
  }
  const request=part.replace(/^(?:niza[, ]+)?(?:por favor )?/,"").replace(/[.!?]+$/,"").replace(/\b(el|la|los|las|un|una) /g,"").trim().replace(/^consulta estado de caja$/,"consulta caja");
  return labels.get(request);
}
type Mode=Operation["mode"];
type Call={prescriptionReceipt?:boolean;mailAck?:boolean;proof?:boolean;finished?:number;disrupted?:boolean;previous?:boolean;unsafe?:boolean;signal?:Signal;section?:SectionGoal;target?:"up"|"down"|"settings"|"other";checked?:boolean;tool:Tool;start:number;result?:Result;flow?:string};
type Reply={agenda?:"want_block_day"|"want_unlock_day";all:boolean;question:boolean;promise:boolean;claim:boolean;repeat:boolean;denied:boolean};
type Turn={mailSuffix?:boolean;genericSend?:boolean;mailUnbound?:boolean;continuation?:boolean;id:number;responses?:Set<string>;preview?:boolean;mode:Mode;at:number;start:number;goals:Goal[];calls:Call[];answer?:Reply;early?:Set<Goal>;timer?:ReturnType<typeof setTimeout>;closed?:boolean;final?:boolean;cancelled?:boolean;ending?:Signal};
export type IntentReport=Pick<Operation,"mode"|"at"|"ms"|"points"|"result"|"signal">&{flow?:string};
const plain=(s:string)=>s.slice(0,4000).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
const sections=SPEAKDENT_SECTIONS.map(s=>[s.id,s.label,s.slug??s.id,...s.aliases].map(plain));
function sectionGoal(name:unknown):SectionGoal|undefined{
  if(typeof name!=="string")return;
  const normalized=plain(name);
  const index=sections.findIndex(labels=>labels.includes(normalized));
  return index<0?undefined:`section:${index}`;
}
const isSection=(g:Goal):g is SectionGoal=>g.startsWith("section:");
const stop=/^(?:niza[, ]+)?(?:no[, ]+)?(?:detente|para|olvidalo|cancela(?:lo| la orden| el guardado| el envio| la operacion)?|no (?:lo |la )?(?:hagas|guardes|envies|mandes|imprimas|registres)|no hagas nada|dejalo)(?: ya)?[.! ]*$/;
const readVerb=/\b(?:consulta|busca|lee|revisa|muestra|muestrame|dime|lista|cuantas|cuales)\b/;
const newEvolution=/\bevolucionar\b|\b(?:haz|hazme|hacer|hacerle|haga|hagas|hagamos|dicta|dictar|anota|anotar|prepara|preparar|redacta|redactar|crea|crear|registra|registrar|escribe|escribir)\b.*\bevolucion\b/;
const goalsOf=(s:string,catalog:Catalog):Goal[]=>{
  if(/^[¿ ]*(?:niza[, ]+)?(?:como |que pasa|por que|si |cuando |explica|dime como|quiero saber|se puede|podria yo|no |nunca )/.test(s))return [];
  const goals:Goal[]=[];
  const add=(g:Goal)=>goals.push(g);
  let kind="";
  for(const part of s.split(/\s+(?:y(?: luego| despues)?|luego|despues|pero)\s+|[,;.]\s+/)){
    if(/^(?:por favor )?(?:no|sin|nunca)\b/.test(part.trim()))continue;
    if(/\b(?:no|sin|nunca)\s+(?:lo |la |me )?(?:guard|envi|mand|elimin|descart|hag|imprim|abr|cancel|registr)/.test(part))continue;
    if(/\b(?:mira|observa|revisa|lee|describe|que ves en) (?:la |mi |esta )?pantalla\b/.test(part)){add("want_screen");continue;}
    if(/\b(?:lista|listame|muestra|muestrame|dime|lee|enumera|que)\b.*\bbotones\b/.test(part)){add("want_buttons");continue;}
    if(/\b(?:cambia|selecciona|activa|usa)\b.*\bmotor\b/.test(part)){add("want_engine");continue;}
    if(!/\b(?:no|nunca|evita|recuerdame|como|pregunta|ejemplo)\b/.test(part.split(/\b(?:porque|ya que)\b/)[0])){
      if(mentionsUnlock(part)&&!/\babr/.test(part)||/\b(?:desbloque(?:a|ar|es|alo|ala|ame|amelo|amela)|(?:quita|retira|levanta|elimina) (?:el |ese )?bloqueo|libera(?:r)? (?:el|la|ese|esa) (?:dia|agenda|fecha|\d+))\b/.test(part))
        add("want_unlock_day");
      else if(/\bbloque(?:a|ar|es|alo|ala|ame|amelo|amela)\b/.test(part)&&!/\b(?:usuario|cuenta|telefono|pantalla)\b/.test(part))
        add("want_block_day");
    }
    // «Quiero hacer la evolución de Ana, que hoy…» pide redactar. «Que» solo indica consulta en «qué evoluciones».
    const writesEvolution=newEvolution.test(part)&&!readVerb.test(part);
    if(!writesEvolution&&/\b(?:consulta|busca|lee|revisa|muestra|muestrame|dime|lista|que|cuantas|cuales)\b/.test(part)){
      if((readVerb.test(part)||/\bque evolucion(?:es)?\b/.test(part))&&/\bevolucion(?:es)?\b/.test(part)&&/\b(?:fecha|ayer|hoy|semana|mes|dia|del \d+)\b/.test(part)){add("want_history");continue;}
      if(/\b(?:confirmaciones|citas confirmadas|horas confirmadas)\b/.test(part)){add("want_confirmations");continue;}
      if(/\bmanual\b/.test(part)){add("want_manual");continue;}
      if(/\bestado\b.*\bpresupuesto\b/.test(part)){add("want_budget_status");continue;}
    }
    const destination=/^(?:niza )?(?:por favor )?(?:abre|abreme|ve a|entra a|muestra|muestrame) (?:la |el )?(?:seccion (?:de )?)?(.+?)(?: por favor)?[.!?]*$/.exec(part.trim());
    const section=sectionGoal(destination?.[1]);
    if(section&&(!/agenda|citas/.test(part)||/abre|entra a|ve a/.test(part))){
      add(section===sectionGoal("ajustes")?"want_settings":section);continue;
    }
    if(/\b(?:abre|muestra|ve a)\b.*\b(?:configuracion|ajustes|seccion)\b/.test(part)){add(/configuracion|ajustes/.test(part)?"want_settings":"want_section");continue;}
    if(/\bcierra (?:la |esta )?ventana\b/.test(part)){add("want_close");continue;}
    if(/\b(?:corrige|modifica|edita|cambia|actualiza)\b.*\b(?:revision|propuesta|dictado|evolucion|borrador)\b/.test(part)&&!/presupuesto/.test(part)){add("want_amend");continue;}
    if(/\b(?:lee|consulta|muestra|revisa|muestrame)\b.*\b(?:revision|propuesta)\b/.test(part)&&!/presupuesto/.test(part)){add("want_plan");continue;}
    const named=catalogGoal(part,catalog);
    if(named&&!Object.values(actions).some(list=>(list as readonly string[]).includes(named.slice(5)))){add(named);continue;}
    if(/\b(?:presupuesto|cotizacion|borrador de presupuesto)s?\b/.test(part))kind="budget";
    else if(/\bevolucion(?:es)?\b/.test(part))kind="evolution";
    else if(/\b(?:receta|orden medica|certificado|consentimiento|documento)s?\b/.test(part))kind="document";
    else if(/\bagenda\b/.test(part)&&!/\bagenda (?:una |la )?(?:hora|cita)\b/.test(part))kind="agenda";
    else if(/\bperiodontograma\b/.test(part))kind="periodontal";
    if(/\b(?:busca|buscame|encuentra|localiza) (?:a |al |el paciente |la paciente |paciente )/.test(part))add("want_search");
    if(/\b(?:abre|abreme|muestra|muestrame|entra a) (?:la |el )?(?:ficha|registro clinico)\b/.test(part))add("want_record");
    if(/\b(?:crea|ingresa|registra|inscribe|agrega) (?:a |al )?(?:(?:un|el|una|la|nuevo|nueva) )*(?:paciente|ficha nueva)\b/.test(part)&&!kind)add("want_patient");
    const list=/\b(?:lista|listame|busca|buscame|consulta|muestrame|muestra) (?:el |los |mis |todos los )?(aranceles|arancel|borradores|presupuestos)\b/.exec(part);
    if(!list&&tariffQuestion(part))add("want_tariff");
    if(list)add(list[1]==="presupuestos"?"want_budgets":list[1]==="borradores"?"want_drafts":"want_tariff");
    if(kind==="budget"&&!list){
      if(/\b(?:haz|hazme|prepara|preparame|crea|creame|genera|arma|abre|retoma|inicia|confecciona)\b/.test(part))add("want_budget");
      if(/\b(?:agrega|anade|incluye|modifica|cambia|edita|quita|asigna)\w*\b/.test(part))add("want_edit");
      if(/\b(?:muestra|muestrame|muestralo|visualiza|ver en pantalla)\b/.test(part))add("want_show");
    }
    if(!kind&&/\b(?:agrega|anade|cambia|modifica)\b.*\b(?:prestacion|precio|descuento|arancel|valor de la prestacion)\b/.test(part))add("want_edit");
    if(/\b(?:descarta(?:lo)?|desecha)\b/.test(part)&&(kind==="budget"||/borrador/.test(part)))add("want_discard");
    if(/\b(?:guarda(?:lo|la|me)?|graba(?:lo|la)?|quiero guardar|puedes guardar)\b/.test(part))
      add(kind==="budget"?"want_save_budget":kind==="evolution"?"want_save_evolution":kind==="document"?"want_save_document":kind==="periodontal"?"want_periodontal":"want_save");
    if(/\b(?:reenvia|envia|manda)(?:lo|la|me|le|selo|sela)?\b/.test(part)&&!/whatsapp/.test(part))
      add(kind==="budget"?"want_send_budget":kind==="agenda"?"want_digest":kind==="document"?"want_send_document":"want_send");
    if(/\bimprime(?:lo|la|me)?\b/.test(part))add("want_print");
    if(writesEvolution||/\bevoluciona\b/.test(part)||kind==="evolution"&&/\b(?:dicta|anota|prepara|redacta|crea|registra|escribe|haz)\b/.test(part))add("want_evolution");
    if(/\b(?:marca|pinta|registra)\b.*\b(?:pieza|diente|odontograma|caries)\b/.test(part))add("want_chart");
    if(kind==="document"&&/\b(?:prepara|redacta|crea|genera|hazme|haz)\b/.test(part))add("want_document");
    if(kind==="document"&&/\bemite(?:la|lo)?\b/.test(part))add("want_issue");
    if(/\b(?:muestra|muestrame|consulta|abre|revisa|lee|busca)\b.*\b(?:agenda|horas libres|disponibilidad|citas)\b/.test(part))add("want_schedule");
    if(/\b(?:agenda|agendame|agendale|programa|reserva|crea)\s+(?:(?:una|la|otra|nueva|proxima) )*(?:cita|hora|consulta)\b|\bagenda a\b/.test(part))add("want_book");
    if(/\b(?:reagenda|mueve|cambia|reprograma)\b.*\b(?:cita|hora)\b/.test(part))add("want_move");
    if(/\b(?:cancela|anula|elimina)\b.*\b(?:cita|hora)\b/.test(part))add("want_cancel");
    if(/\b(?:registra|ingresa|anota|agrega)\b.*\b(?:abono|pago)\b/.test(part))add("want_payment");
    if(/\b(?:abre|muestrame|busca|revisa)\b.*\b(?:imagenes|radiografias?|imaginologia)\b/.test(part))add("want_images");
    if(/\b(?:baja|sube|desplaza(?:te)?|haz scroll)\b/.test(part)&&(/pantalla|scroll|hasta|pagina|arriba|abajo/.test(part)||/^(?:niza )?(?:por favor )?(?:baja|sube)(?: un poco| mas| otra vez| por favor)?[.!?]*$/.test(part.trim())))
      add(/hasta/.test(part)?"want_scroll":/\b(?:baja|abajo)\b/.test(part)?"want_down":/\b(?:sube|arriba)\b/.test(part)?"want_up":"want_scroll");
    if(/\b(?:haz clic|pulsa|presiona)\b/.test(part))add("want_click");
  }
  if(!goals.length){
    const exact=catalogGoal(s,catalog);
    if(exact)add(exact);
  }
  return [...goals];
};
function response(text:string):Reply{
  const s=plain(text);
  const question=/[?¿]/.test(s)||/^(?:necesito que|me falta|indicame|confirma )/.test(s);
  const denied=/\b(?:no|sin|imposible|fallo|error|pendiente|falta|rechazado|no pude|no puedo)\b/.test(s);
  const statement=question?s.includes("¿")?s.split("¿")[0]:s.split("?")[0].split(/[.!]/).slice(0,-1).join(" "):s;
  const claim=statement.split(/[.!]/).some(part=>
    !/\b(?:no|sin|fallo|error|pendiente|falta|rechazado|cancelad[oa]|voy a|estoy trabajando|me encargo|enseguida|quieres|confirmas|necesito|puedo|debo|cuando|si se)\b/.test(part)&&
    (/\b(?:(?:des)?bloquee|(?:des)?bloquead[oa]|libere|guarde|guardad[oa]|envie|enviad[oa]|agendad[oa]|agende|registrad[oa]|registre|emitid[oa]|complete|completad[oa]|ya lo hice|abri|descartad[oa])\b/.test(part)||
      !question&&/^(?:ya |todo )?(?:list[oa]|hecho)\b/.test(part.trim())));
  const opened=/\b(?:desbloquee|desbloquead[oa]|libere)\b/.test(statement);
  const closed=/\b(?:bloquee|bloquead[oa])\b/.test(statement);
  const agenda=claim&&opened!==closed?(opened?"want_unlock_day":"want_block_day"):undefined;
  return {agenda,question,denied,claim,all:/\b(?:todo|ambos|ambas|list[oa]|hecho)\b/.test(s)||/\b(?:guarde|guardad[oa])\b.*\b(?:envie|enviad[oa])\b/.test(s),
    repeat:question&&/\b(?:quieres que|debo|deseas que|me pides que|vuelvo a|repit[ae]s?)\b/.test(s),
    promise:!denied&&!question&&/\b(?:voy a|ya voy|me encargo|estoy (?:trabajando|preparando|guardando|enviando|buscando|procesando)|en seguida|enseguida|dame un momento)\b/.test(s),
  };
}
const isCalendar=(g:Goal)=>g==="want_block_day"||g==="want_unlock_day";
const writes=(g:Goal)=>isCalendar(g)||g.startsWith("want_save")||g.startsWith("want_send")||
  ["want_digest","want_payment","want_periodontal","want_issue","want_book","want_move","want_cancel","want_patient","want_chart","want_discard"].includes(g);
const specific=(goal:Goal):goal is `tool:${Tool}`=>goal.startsWith("tool:");
const match=(goal:Goal,c:Call)=>isSection(goal)?c.tool==="open_section":specific(goal)?c.tool===goal.slice(5):(actions[goal] as readonly Tool[]).includes(c.tool);
function evidence(goal:Goal,c:Call){
  if(!match(goal,c)||!c.result)return false;
  if(!c.checked)return false;
  if(isSection(goal))return c.section===goal;
  if(goal==="want_up")return c.target==="up";
  if(goal==="want_down")return c.target==="down";
  if(goal==="want_settings")return c.target==="settings";
  if(specific(goal))return true;
  if(goal==="want_record")return c.result==="selected";
  if(["want_tariff","want_drafts","want_budgets"].includes(goal))return ["read","executed","empty","verified"].includes(c.result);
  if(goal==="want_show")return c.result==="executed"||c.result==="read"||c.result==="verified";
  if(goal==="want_print")return c.result==="printing"||c.result==="executed"||c.result==="verified";
  if(goal==="want_search")return c.result==="identified"||c.result==="read";
  if(goal.startsWith("want_save")||["want_block_day","want_unlock_day","want_payment","want_periodontal","want_issue","want_book","want_move","want_cancel","want_patient","want_chart"].includes(goal))return c.result==="verified";
  if(goal.startsWith("want_send")||goal==="want_digest")return c.result==="mail_sent"||c.result==="mail_previous"||c.result==="verified";
  return ["executed","read","selected","verified","ready","identified","printing","download","mail_sent"].includes(c.result);
}
function assess(t:Turn,reason?:Signal):IntentReport{
  const {goals,answer,calls}=t;
  const actual=calls.filter(c=>c.result!=="redirected"&&c.result!=="retrying"&&(c.tool!=="select_engine"||goals.includes("want_engine")||goals.includes("tool:select_engine"))&&!c.tool.startsWith("stall_"));
  const points:Point[]=[];
  if(actual.length)points.push({stage:"first_call",code:"ok",ms:Math.max(0,Math.min(300000,Math.round(actual[0].start-t.start)))});
  let done=0,attempted=0;
  for(const goal of goals){
    const hit=actual.some(c=>match(goal,c));
    const ok=actual.some(c=>evidence(goal,c));
    if(ok)done++;
    if(hit)attempted++;
    points.push({stage:isSection(goal)?"want_section":specific(goal)?"want_action":goal,code:ok?"ok":hit?"uncertain":"failed",ms:0});
  }
  const calendar=goals.filter(isCalendar);
  const contrary=calendar.length===1&&!!answer?.agenda&&calendar[0]!==answer.agenda;
  // Sin ninguna llamada ya lo dice «unsupported_claim»: aquí importa el orden entre anuncio y recibo.
  const early=goals.filter(g=>t.early?.has(g)&&(isCalendar(g)||actual.some(c=>match(g,c))));
  if(early.length)points.push({stage:early.some(isCalendar)?"agenda_early_claim":"early_claim",code:"uncertain",ms:0});
  if(contrary)points.push({stage:"agenda_opposite_claim",code:"uncertain",ms:0});
  if(answer?.claim)points.push({stage:"said_done",code:goals.length>0&&done===goals.length&&!contrary&&!early.length?"ok":"uncertain",ms:0});
  if(answer?.promise)points.push({stage:"said_plan",code:"waiting",ms:0});
  if(answer?.question)points.push({stage:"asked_data",code:"waiting",ms:0});
  const report=(result:Result,signal:Signal):IntentReport=>({result,signal,mode:t.mode,at:t.at,
    flow:actual.find(c=>c.flow)?.flow,ms:Math.max(0,Math.min(3600000,Date.now()-t.at)),points:points.slice(0,32)});
  if(!goals.length)return report("intent_unclear","intent_receipt");
  if(reason==="human_stop"&&done!==goals.length)return report("cancelled",reason);
  if(actual.some(c=>!c.result||c.result==="interrupted"))return report("interrupted",reason??"unknown");
  // No dar por buena una orden si además se acreditó otra escritura no pedida.
  if(actual.some(c=>c.result==="verified"&&!goals.some(g=>match(g,c))&&
    ["save_clinical_review","save_reviewed_evolution","save_budget_draft","document_save","document_issue",
     "register_budget_payment","create_appointment","cancel_app_appointment","remove_existing_evolution"].includes(c.tool)))
    return report("different_action","intent_other");
  if(done===goals.length)return report("intent_met","none");
  // Una consulta interna del borrador comienza después de la llamada que lo guarda.
  // Priorizar el resultado de la acción solicitada sobre esas lecturas auxiliares.
  const outcome=(actual.filter(c=>goals.some(g=>match(g,c))).at(-1)??actual.at(-1))?.result;
  if(outcome==="cancelled")return report("cancelled","none");
  if(answer?.claim&&t.mailUnbound&&t.genericSend&&!t.final&&!t.calls.length&&
    goals.length===1&&goals[0]==="want_send"){
    points.push({stage:"mail_reply_unbound",code:"uncertain",ms:0});
    return report("intent_unclear","intent_receipt");
  }
  if(answer?.claim&&(!done||answer.all))return report("unsupported_claim","intent_receipt");
  if(outcome&&["waiting","ambiguous","correction","empty"].includes(outcome))return report("waiting","none");
  // Una aclaración posterior no borra el rechazo de una escritura ya intentada.
  if(outcome==="blocked"&&actual.some(c=>c.result==="blocked"&&goals.some(g=>match(g,c))))
    return report("blocked","intent_obstacle");
  if(answer?.question){
    if(answer.repeat&&!actual.length&&goals.every(g=>["want_search","want_record","want_schedule","want_show","want_scroll","want_images"].includes(g)))
      return report("repeat_question","intent_question");
    return report("waiting","none");
  }
  if(reason&&reason!=="closed")return report("interrupted",reason);
  if(outcome&&["failed","mismatch","blocked","mail_failed"].includes(outcome))return report("blocked","intent_obstacle");
  if(done>0||attempted>0&&attempted<goals.length)return report("partial","intent_gap");
  if(attempted)return report("unverified","intent_receipt");
  if(actual.length&&actual.every(c=>["find_patient","get_patient_record","get_budget_draft","list_budget_drafts","get_screen_state","get_budget_operation_status","prepare_budget_email"].includes(c.tool)))
    return report("partial","intent_gap");
  if(actual.length)return report("different_action","intent_other");
  if(answer?.promise)return report("unkept","intent_promise");
  if(answer?.denied)return report("blocked","intent_obstacle");
  if(!answer)return report("abandoned","intent_silent");
  return report("omitted","intent_missing");
}

// Conservar la señal solo de la llamada vinculada. Nunca inferir la causa por cercanía temporal.
function explainCall(item:IntentReport,goal:Goal|undefined,matched:Call[]){
  if(goal&&specific(goal)&&item.points.length<30)
    item.points.push({stage:`expected_${goal.slice(5) as Tool}`,code:"ok",ms:0});
  if(matched.length>1&&item.result!=="intent_met"&&item.points.length<30)
    item.points.push({stage:"multiple_attempts",code:"uncertain",ms:0});
  const call=matched.length===1?matched[0]:undefined;
  if(call?.signal&&call.signal!=="none"&&call.signal!=="unknown"&&item.points.length<30&&
    ["failed","blocked","interrupted","mismatch","unverified","mail_failed","mail_unknown"].includes(call.result??""))
    item.points.push({stage:`origin_${call.signal}`,code:"blocked",ms:0});
}
function followedBy(c:Call,hit:Call){
  return c.tool===hit.tool&&!!c.flow&&c.flow===hit.flow&&c.finished!==undefined&&c.finished<=hit.start;
}

// El cierre del turno puede demorarse hasta la siguiente frase. Medir hasta el
// efecto observado, sin deducir reintentos por proximidad entre dos órdenes.
function measureOrder(item:IntentReport,t:Turn,goal:Goal,matched:Call[]){
  if(["waiting","cancelled","intent_unclear"].includes(item.result)||item.signal==="human_stop"||item.signal==="record_stop")return;
  const calls=t.calls.filter(c=>matched.includes(c)||c.result==="retrying"&&match(goal,c));
  if(calls.some(c=>c.signal==="human_stop"||c.signal==="record_stop"))return;
  const hit=calls.find(c=>evidence(goal,c));
  const disrupted=calls.filter(c=>c.disrupted);
  const repeated=t.continuation||calls.length>1||disrupted.length>0||calls.some(c=>c.previous);
  const confirmed=item.result==="intent_met"&&item.signal==="none"&&!!hit&&hit.proof&&!hit.previous&&
    !calls.some(c=>c.unsafe||c.flow&&hit.flow&&c.flow!==hit.flow)&&calls.filter(c=>evidence(goal,c)).length===1;
  item.points.push({stage:repeated?"order_followup":"order_once",code:confirmed?"ok":"failed",ms:0});
  if(disrupted.length||item.result==="interrupted"){
    const resumed=confirmed&&disrupted.length>0&&disrupted.every(c=>c===hit||followedBy(c,hit));
    item.points.push({stage:"order_disruption",code:resumed?"ok":"failed",ms:0});
  }
  // No sumar tiempos simultáneos ni atribuir solo la última parte de una confirmación.
  if(confirmed&&!t.continuation&&t.goals.length===1&&hit.finished!==undefined){
    const ms=Math.round(hit.finished-t.start);
    if(ms>0&&ms<=300000)item.points.push({stage:"order_elapsed",code:"ok",ms});
  }
}
function chatOrder(t:Turn,reason?:Signal){
  if(t.goals.length!==1)return assess(t,reason);
  const calls=t.calls.filter(c=>!c.tool.startsWith("stall_")&&c.result!=="redirected"&&c.result!=="retrying");
  const matched=calls.filter(c=>match(t.goals[0],c));
  // Una interrupción resuelta deja de determinar el desenlace, pero se mantiene
  // en el historial y en el conteo de intentos. Conservar los demás obstáculos.
  const hits=matched.filter(c=>evidence(t.goals[0],c));
  const hit=hits.length===1?hits[0]:undefined;
  const resolved=hit?.proof&&!hit.previous&&!matched.some(c=>c.unsafe)&&reason!=="human_stop"&&reason!=="record_stop"
    ?matched.filter(c=>c.result==="interrupted"&&c.disrupted&&followedBy(c,hit)):[];
  const item=assess(resolved.length?{...t,calls:t.calls.filter(c=>!resolved.includes(c))}:t,reason);
  measureOrder(item,t,t.goals[0],matched);
  explainCall(item,t.goals[0],matched);
  for(const c of calls){
    if(item.points.length>=31){item.points.push({stage:"voice_overflow",code:"uncertain",ms:0});break;}
    item.points.push({stage:matched.includes(c)?`link_${c.tool}`:`assist_${c.tool}`,code:c.checked?"ok":"uncertain",ms:0});
  }
  return item;
}

// Reservar primero los efectos comprobados. Una llamada no puede acreditar dos órdenes.
function voiceOrders(t:Turn,reason?:Signal):IntentReport[]{
  const annotate=(item:IntentReport,matched:Call[],others=t.calls)=>{
    const input=t.final?"voice_final":t.preview?"voice_partial":"voice_missing";
    item.points.push({stage:input,code:input==="voice_missing"?"uncertain":"ok",ms:0});
    const calls=others.filter(c=>!c.tool.startsWith("stall_")&&!["redirected","retrying"].includes(c.result??""));
    for(const c of [...matched,...calls.filter(c=>!matched.includes(c))]){
      if(item.points.length>=31){item.points.push({stage:"voice_overflow",code:"uncertain",ms:0});break;}
      item.points.push({stage:matched.includes(c)?`link_${c.tool}`:`assist_${c.tool}`,code:c.checked?"ok":"uncertain",ms:0});
    }
    return item;
  };
  if(!t.goals.length)return [annotate(assess(t,reason),[])];
  const available=new Set(t.calls.filter(c=>c.result!=="redirected"&&c.result!=="retrying"&&!c.tool.startsWith("stall_")));
  const assigned=t.goals.map(()=>[] as Call[]);
  function reserve(test:(goal:Goal,c:Call)=>boolean){
    t.goals.forEach((goal,i)=>{
      if(assigned[i].length)return;
      for(const c of available)if(test(goal,c)){
        assigned[i].push(c);
        available.delete(c);
        break;
      }
    });
  }
  reserve((goal,c)=>(isSection(goal)||["want_up","want_down","want_settings"].includes(goal))&&evidence(goal,c));
  reserve(evidence);
  reserve(match);
  const auxiliary=(c:Call)=>["list_agenda_blocks","preview_agenda_block","look_at_screen","get_screen_state","get_budget_draft","get_budget_operation_status","find_patient","get_patient_record","select_engine","prepare_budget_email"].includes(c.tool);
  reserve((_,c)=>!!c.checked&&!auxiliary(c)&&!t.goals.some(g=>match(g,c)));
  const flow=t.calls.find(c=>c.flow)?.flow??crypto.randomUUID();
  const reports=t.goals.map((goal,i)=>{
    const calls=assigned[i],c=calls[0];
    const item=assess({...t,goals:[goal],calls},reason);
    item.flow=c?.flow??flow;
    const opposite=c?.checked&&((goal==="want_down"&&c.target==="up")||(goal==="want_up"&&c.target==="down")||
      (isSection(goal)&&c.section!==undefined&&c.section!==goal)||
      (goal==="want_settings"&&c.section!==undefined&&c.target==="other"));
    if(opposite||c?.checked&&!match(goal,c)){
      item.result="different_action";
      item.signal="intent_other";
    }else if(!c&&item.result==="abandoned"){
      item.result="omitted";
      item.signal="intent_missing";
    }
    if(t.goals.length>1&&item.points.length<29)item.points.push({stage:"multiple_goals",code:"ok",ms:0});
    // Las llamadas no reservadas también pueden ser reintentos con otro motivo de fallo.
    const attempts=[...calls,...[...available].filter(other=>match(goal,other))];
    measureOrder(item,t,goal,attempts);
    explainCall(item,goal,attempts);
    return annotate(item,calls,i===0?[...available]:[]);
  });
  // Mantener la alerta de una escritura adicional no solicitada, sin atribuirla a otra orden.
  if([...available].some(c=>c.result==="verified"&&!auxiliary(c)&&!t.goals.some(g=>match(g,c)))&&
    assess(t,reason).result==="different_action"&&!reports.some(r=>r.result==="different_action")){
    const extra=assess(t,reason);
    extra.flow=flow;
    extra.points=extra.points.filter(p=>!p.stage.startsWith("want_"));
    reports.push(extra);
  }
  return reports;
}

// Conserva únicamente códigos y tiempos por turno, incluso si la llamada precede al texto final.
export class IntentMonitor {
  private voice=false;
  voiceSession(mode:Mode){
    if(this.voice||mode==="text")return;
    this.voice=true;
    try{this.emit({mode,at:Date.now(),ms:0,points:[],signal:"none",result:"voice_connected"});}catch{/* Solo diagnóstico. */}
  }
  preview(id:number,mode:Mode,text:string){
    this.begin(id,mode);
    const t=this.current;
    if(t&&!t.final){
      const words=plain(text);
      t.preview=true;t.goals=goalsOf(words,this.catalog);
      t.mailSuffix=/^(?:(?:por|al) )?(?:correo(?: electronico)?|e-?mail)[.! ]*$/.test(words);
      t.genericSend=/^(?:si[, ]+)?(?:envia|manda)(?:lo|la|selo|sela)?(?: por correo)?[.! ]*$/.test(words);
    }
  }
  private current?:Turn;
  private live=new Set<Turn>();
  private lastId?:number;
  private previous?:Turn;
  private pending?:{goals:Goal[];until:number};
  private emit:(report:IntentReport,turn?:number)=>void;
  private catalog:Catalog;
  constructor(emit:(report:IntentReport,turn?:number)=>void,catalog:Catalog={}){this.emit=emit;this.catalog=catalog;}
  private arm(t:Turn,delay:number){
    clearTimeout(t.timer);
    if(t.closed)return;
    t.timer=setTimeout(()=>this.end(t,undefined,true),delay);
  }
  private end(t:Turn,reason?:Signal,force=false){
    if(t.closed)return;
    if(!force&&(t.responses?.size||t.calls.some(c=>!c.result))){
      t.ending=reason??"none";
      this.arm(t,180000);
      return;
    }
    // Solo observación. Si Live separó el verbo y el canal en dos parciales,
    // asignar el único comprobante al verbo antes de evaluar ambos turnos.
    // No conservar palabras, repetir acciones ni cambiar la autorización.
    const tail=this.current;
    if(this.voice&&t===this.previous&&tail&&tail!==t&&!tail.closed&&tail.mode===t.mode&&t.mode!=="text"&&
       (!reason||reason==="closed")&&t.genericSend&&t.preview&&!t.final&&!t.cancelled&&!t.answer&&!t.calls.length&&
       t.goals.length===1&&t.goals[0]==="want_send"&&tail.mailSuffix&&tail.preview&&!tail.final&&!tail.cancelled&&
       !tail.goals.length&&!tail.answer?.denied&&!tail.answer?.question&&tail.at>=t.at&&tail.at-t.at<=2500&&tail.calls.length===1){
      const c=tail.calls[0];
      if(c.start>=tail.start&&c.start-tail.start<=5000&&c.prescriptionReceipt&&c.flow&&c.checked&&c.proof&&c.mailAck&&!c.unsafe&&!c.previous&&!c.disrupted){
        t.calls.push(c);
        tail.calls=[];
      }
    }
    t.closed=true;
    clearTimeout(t.timer);
    this.live.delete(t);
    if(this.current===t)this.current=undefined;
    if(!t.goals.length&&!t.calls.length&&!(this.voice&&(t.final||t.preview)&&!t.cancelled))return;
    try{
      const individual=this.voice&&t.mode!=="text";
      const reports=individual?voiceOrders(t,reason):[chatOrder(t,reason)];
      const waiting=t.goals.filter((g,i)=>individual?reports[i]?.result==="waiting":reports[0].result==="waiting"&&!t.calls.some(c=>evidence(g,c)));
      if((t.id===this.lastId||t===this.previous)&&waiting.length)this.pending={goals:waiting,until:Date.now()+60000};
      for(const report of reports)this.emit(report,t.id);
    }catch{/* El diagnóstico no interviene en la sesión. */}
  }
  begin(id:number,mode:Mode){
    if(this.lastId===id)return;
    if(this.previous)this.end(this.previous);
    this.previous=this.current;
    this.lastId=id;
    this.current={id,mode,start:performance.now(),at:Date.now(),calls:[],goals:[]};
    this.live.add(this.current);
    this.arm(this.current,45000);
  }
  heard(id:number,mode:Mode,text:string){
    const s=plain(text);
    if(!s)return;
    const cancel=stop.test(s)||/^(?:no|no,? gracias|(?:no,? )?mejor no)[.!]*$/.test(s);
    if(cancel&&this.current&&this.current.id!==id)this.end(this.current,"human_stop",true);
    this.begin(id,mode);
    const t=this.current;
    if(!t||t.final)return;
    if(this.previous){
      this.end(this.previous,cancel?"human_stop":undefined,cancel);
      this.previous=undefined;
    }
    t.final=true;
    const pending=this.pending;
    this.pending=undefined;
    if(cancel){t.goals=[];t.cancelled=true;return;}
    if(pending&&pending.until>Date.now()&&/^(?:si|dale|confirmo|adelante|hazlo|correcto)[.! ]*$/.test(s)){
      t.goals=pending.goals;
      t.continuation=true;
    }else t.goals=goalsOf(s,this.catalog);
    this.arm(t,t.responses?.size||t.calls.some(c=>!c.result)?180000:45000);
  }
  // Un cierre tardío del proveedor pertenece al turno identificado, nunca confirma ni vuelve a lanzar acciones.
  observedFinal(id:number,text:string){
    const t=[...this.live].find(turn=>turn.id===id&&!turn.closed);
    if(!t||t.final)return;
    const value=plain(text);
    if(!value.trim()||!t.preview)return;
    t.final=true;
    // No reasignar herramientas, confirmaciones ni intenciones de un turno que ya cambió.
  }
  active(id:number){return this.current?.id===id;}
  response(id:number,key:string,open:boolean){
    const t=[...this.live].find(turn=>turn.id===id);
    if(!t||!key)return;
    if(open){
      (t.responses??=new Set()).add(key);
      this.arm(t,180000);
    }else{
      t.responses?.delete(key);
      if(t.ending)this.end(t,t.ending==="none"?undefined:t.ending);
      else if(!t.responses?.size&&t.calls.every(c=>c.result))this.arm(t,45000);
    }
  }
  call(tool:Tool,start:number,args:Record<string,unknown>={},turn?:number){
    const t=turn===undefined?this.current:[...this.live].find(v=>v.id===turn);
    if(!t||t.closed||t.calls.length>=256)return;
    const c:Call={tool,start};
    if(tool==="scroll_screen")c.target=args.direction==="up"||args.direction==="top"?"up":
      args.direction==="down"||args.direction==="bottom"?"down":"other";
    if(tool==="open_section"){
      c.section=sectionGoal(args.section);
      c.target=c.section===sectionGoal("ajustes")?"settings":"other";
    }
    t.mailUnbound=false;
    t.calls.push(c);
    this.arm(t,180000);
    return (op:Operation)=>{
      if(t.closed||op.result==="running")return;
      c.result=op.result;c.flow=op.flow;c.signal=op.signal;
      c.finished=performance.now();
      c.disrupted=op.signal!=="human_stop"&&op.signal!=="record_stop"&&(op.result==="interrupted"||
        ["timeout","offline","connection","audio"].includes(op.signal)||
        op.points.some(p=>p.stage==="receipt_recovered"||p.code==="timeout"||p.code==="network_or_exception"||p.code==="http_5xx"));
      c.proof=op.points.some(p=>p.code==="ok"&&(p.stage==="effect"||p.stage==="post_read"))&&
        (!op.requested||op.requested===op.confirmed&&op.confirmed===op.checked);
      c.prescriptionReceipt=tool==="document_email"&&(args.kind==="receta"||args.kind==="receta_magistral")&&
        op.tool===tool&&op.result==="mail_sent"&&op.points.some(p=>p.stage==="issued_check"&&p.code==="ok")&&
        op.points.some(p=>p.stage==="post_read"&&p.code==="ok");
      c.mailAck=op.points.some(p=>p.stage==="mail_ack"&&p.code==="ok");
      c.previous=op.result==="mail_previous"||op.points.some(p=>p.stage==="receipt_previous");
      c.unsafe=op.points.some(p=>["same_turn_retry","patient_mismatch","order_target","edit_step_patient","unlock_patient"].includes(p.stage));
      c.checked=op.signal==="none"&&(op.result==="verified"||op.points.some(p=>p.stage==="effect"&&p.code==="ok"));
      if(t.ending)this.end(t,t.ending==="none"?undefined:t.ending);
      else if(!t.responses?.size&&t.calls.every(v=>v.result))this.arm(t,45000);
    };
  }
  reply(text:string,final=false,owner?:number){
    // Una salida identificada tardía nunca se atribuye a la nueva orden.
    const t=owner===undefined?this.current:[...this.live].find(v=>v.id===owner);
    if(!t)return;
    if(text.trim()){
      t.answer=response(text);
      // Sin vínculo no compartir el acuse ni declarar un segundo éxito o fallo.
      // Si llega la frase final o su propia llamada, se evalúa normalmente.
      const prior=this.previous;
      t.mailUnbound=owner===undefined&&t===this.current&&t.preview&&!t.final&&!t.calls.length&&t.genericSend&&
        !!prior&&prior.mode===t.mode&&!prior.answer?.claim&&prior.calls.some(c=>
          c.tool==="send_budget_email"&&c.result==="mail_sent"&&c.checked&&c.proof&&c.mailAck&&!c.previous&&!c.unsafe);
      // Anunciar un cambio como hecho antes de su recibo se registra en cualquier escritura, no solo en la agenda.
      if(t.answer.claim)for(const g of t.goals)
        if(writes(g)&&!t.calls.some(c=>evidence(g,c)))(t.early??=new Set()).add(g);
    }
    if(final&&!t.answer?.promise)this.end(t);
    else if(!t.responses?.size&&!t.calls.some(c=>!c.result))this.arm(t,t.answer?.promise?30000:12000);
  }
  stop(reason:Signal){
    for(const t of this.live)this.end(t,reason,true);
    this.pending=undefined;
    this.previous=undefined;
  }
}

