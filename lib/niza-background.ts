import {resolveSection} from "./speakdent-map.ts";
import {explicitMobileDisplay} from "./live-show-phrase.ts";

const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export function tariffQuestion(text:string){
  const s=fold(text);
  // Indicar el origen del precio no equivale a pedir una búsqueda.
  if(/\b(?:segun (?:el |mi |tu )?arancel|por lo que sale en el arancel)\b/.test(s)&&
    !/\b(?:cuanto|consulta|busca|dime|lista|muestra|muestrame|lee|cual|que precio|que valor|indicar|indica|indicame)\b/.test(s)&&
    !/^(?:el )?(?:precio|valor) (?:de|del)\b/.test(s))return false;
  return !/\b(?:agrega|cambia|elimina|modifica|guarda|crea|presupuest\w*|cotiza|registra|pago|saldo|deuda|evolucion\w*)\b/.test(s) &&
    /\b(?:arancel(?:es)?|prestaciones|precio[s]?|cuanto (?:me )?(?:cuesta|cuestan|sale|salen|vale|valen|cobro|cobramos|tengo)|valor(?:es)? (?:de|del|por)|tarifas?)\b/.test(s);
}
// Only pure queries. Never make a mutation available through a navigation shortcut.
export const sharedReads=new Set([
  "search_budget_tariffs","list_budget_protocols","list_budget_drafts","get_budget_draft","list_budget_treatments",
  "list_patient_payments","get_finance_report","get_cash_status","list_call_lists","list_reminders",
  "list_agenda","list_agenda_blocks","list_app_appointments","get_appointment_availability","search_agenda_availability",
  "list_patient_evolutions","get_evolution","find_evolutions_by_date","get_dental_chart","consult_specialty_record",
  "list_patient_images","list_received_imaging","list_received_medical","consult_clinical_catalog","consult_dental_knowledge",
  "consult_vademecum","get_clinical_review_plan","get_clinical_review_status","get_evolution_guide"
]);
type Args=Record<string,unknown>;
export function readOnlyCall(name:string,args:Args){
  return sharedReads.has(name)||["list_patient_budgets","list_clinical_documents","list_consent_templates","list_team",
    "get_patient_record","read_patient_anamnesis","consult_patient_sequence","review_clinical_alerts","consult_speakdent_manual"].includes(name)||
    (["manage_specialty_record","manage_patient_finance","manage_clinic_operations"].includes(name)&&args.action==="list")||
    (["manage_periodontal_reading","manage_implant_record","manage_patient_image","manage_clinical_document"].includes(name)&&args.operation==="list");
}
const sections=new Map([
  ["controles","controles"],["inventario","inventario"],["dashboard","dashboard"],["resumen","dashboard"],
  ["imagenologia recibida","bandeja"],["examenes y pases","bandeja"],["caja","caja"]
]);
function tariffFallback(order:string,args:Args){
  const s=fold(order);
  // No enviar la conversación ni nombres al buscador. Solo el término de una pregunta de precio aislada.
  const term=/^(?:niza )?(?:dime |consulta |lee )?(?:cuanto (?:cuesta|sale|vale|cobro)|(?:el )?(?:precio|valor|arancel) (?:de|del)) (?:la |el |un |una )?([a-z0-9 ]{2,72})$/.exec(s)?.[1];
  const query=typeof args.query==="string"?args.query:term&&!/\b(?:para|paciente|rut|debo|ficha|ocultas|ocultos|favoritos|favoritas)\b/.test(term)?term:"";
  return {name:"search_budget_tariffs",arguments:JSON.stringify({query,offset:args.offset??0,
    includeHidden:/\bocult[ao]s?\b/.test(s),favorites:/\bfavorit[ao]s?\b/.test(s)})};
}
export function backgroundRead(name:string,raw:string,mobile:boolean,order:string){
  // Una pregunta aislada no edita el borrador.
  if(name==="make_budget"){
    const s=fold(order).replace(/ (?:por favor|porfa)$/,"").replace(/ en (?:el|este|mi) presupuesto$/,"");
    if(!tariffQuestion(s))return;
    if(/\b(?:y|luego|tambien|pon|ponle|suma|anade|incluye|quita|agregale|haz|arma|prepara|cobra|aplica|deja|asigna|para|paciente|ficha|rut|no|sin)\b/.test(s))return;
    if(/^(?:niza )?(?:lee|leeme|consulta|dime|muestrame|lista) (?:los |las |mis )?(?:aranceles|prestaciones|precios)(?: propios| propias| del catalogo)?$/.test(s)){
      const source=/catalogo/.test(s)?"catalog":/propi[oa]s|mis prestaciones/.test(s)?"custom":"all";
      return {name:"search_budget_tariffs",arguments:JSON.stringify({query:"",source})};
    }
    // Pregunta libre sobre una prestación. Conservar la consulta como lectura incluso
    // si Live eligió make_budget. Nunca reenviar el dictado completo como búsqueda.
    const named=/^(?:niza )?(?:busca(?:me)?|consulta(?:me)?|revisa|lee(?:me)?|dime|muestrame|cual es)(?: (?:en|segun) (?:el|mi|tu) arancel)? (?:el |la )?(?:valor|precio|arancel|tarifa) (?:de |del |por )(?:la |el |una? )?([a-z0-9 ]{2,60})$/.exec(s);
    if(named&&!/\b(?:ocultas?|favoritas?|nombre|apellido|correo|telefono|identidad)\b/.test(named[1]))
      return tariffFallback(s,{query:named[1]});
    const read=tariffFallback(s,{});
    if(JSON.parse(read.arguments).query)return read;
    return;
  }
  if(!["open_section","manage_clinic_operations"].includes(name))return;
  let args:Args;
  try {args=JSON.parse(raw);}catch{return;}
  if(!args||typeof args!=="object")return;
  // Despachar por el manejador registrado, con los mismos controles de sesión, rol e identidad.
  if(name==="manage_clinic_operations"&&args.action==="read"){
    if(typeof args.readTool!=="string"||!sharedReads.has(args.readTool)||
       !args.readArgs||typeof args.readArgs!=="object"||Array.isArray(args.readArgs))return;
    return {name:args.readTool,arguments:JSON.stringify(args.readArgs)};
  }
  if(!mobile)return;
  if(name==="manage_clinic_operations"){
    if(args.action!=="list"||args.area!=="aranceles")return;
    return tariffFallback(order,args);
  }
  if(!order.trim()||explicitMobileDisplay(order)||typeof args.section!=="string")return;
  const section=fold(args.section);
  if(section==="aranceles"||section==="prestaciones")
    return tariffFallback(order,{});
  const area=sections.get(section);
  if(area)return {name:"manage_clinic_operations",arguments:JSON.stringify({action:"list",area})};
  // A section alone never identifies a patient, date, payment or document.
  const screen=resolveSection(args.section);
  if(screen)return {name:"manage_clinic_operations",arguments:JSON.stringify({action:"capabilities",screen})};
}

export const independentCatalog=(name:string)=>name==="search_budget_tariffs"||name==="list_budget_protocols";

