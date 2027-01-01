/** LAB intentionally starts with an explicit route/action allowlist. No default allow for new APIs. */
export const LAB_HOST = "staging.speakdent.cl";
export const LAB_MARKER = "speakdent-lab-isolated-v1";
const READ = new Set(["/ensayo-integral","/api/audio-transcription","/","/api/clinical","/api/profile","/api/estado","/api/preferencias","/api/clinica","/api/aranceles","/api/aranceles/custom","/api/presupuesto/formato","/api/presupuesto/protocolos","/api/payment-receipts","/api/appointment-confirmations","/api/asistencia","/api/agenda-box","/api/box","/api/dashboard","/api/controles","/api/anamnesis","/api/endodontics","/api/orthodontics","/api/implantes","/api/productos","/api/live/usage","/api/recordatorios"]);
const WRITE = new Set(["POST /api/live/operations","POST /api/live/usage","DELETE /api/audio-transcription","POST /api/payment-receipts","POST /api/profile","PATCH /api/profile","POST /api/presupuesto/pdf","POST /api/images","POST /api/images/tipo","POST /api/images/informe","POST /api/dictation/structure","POST /api/dictation/identify","POST /api/dictation/tooth-answer","POST /api/text-correction","POST /api/audio-transcription","POST /api/live/session","POST /api/live/guard","POST /api/live/action"]);
const ACTIONS = new Set(["createPatient","updatePatient","addBudget","resolveBudgetCreation","updateBudget","addBudgetItems","setBudgetStatus","removeBudgetItem","setBudgetItemDone","setBudgetItemStatus","selectBudgetAlternative","listBudgetTrash","restoreBudget","deleteBudget","savePaymentSchedule","addPayment","addNote","updateEvolution","annulEvolution","setEvolutionDiagnoses","setToothStatus","setToothSurface","savePerio","saveEvolutionPieces"]);
const LIVE = new Set(["find_patient","list_patient_evolutions","get_evolution","find_evolutions_by_date","get_patient_record","get_dental_chart","list_patient_images","list_patient_payments","append_clinical_evolution","set_tooth_status","set_tooth_surface","save_periodontal_exam"]);
export function labAsset(path:string) {return /^\/_next\/static\//.test(path)||/^\/(?:icons|odontograma|perio|periodontograma|portada)\//.test(path)||path==="/favicon.svg";}
export function labRequestAllowed(method:string,path:string,body?:Record<string,unknown>):boolean {
  if(method==="GET"||method==="HEAD")return READ.has(path)||labAsset(path)||/^\/api\/images\/\d+$/.test(path);
  if(method==="POST"&&path==="/api/clinical"){
    if(!body||typeof body.action!=="string"||!ACTIONS.has(body.action))return false;
    if(body.action==="createPatient"||body.action==="updatePatient"){
      if(typeof body.name!=="string"||!/^LAB\s+/i.test(body.name.trim()))return false;
      if(body.rut||body.phone||body.intakeId)return false;
      if(body.email&&!(typeof body.email==="string"&&body.email.endsWith("@example.invalid")))return false;
    }
    return true;
  }
  if(method==="POST"&&path==="/api/live/action")return typeof body?.name==="string"&&LIVE.has(body.name);
  return WRITE.has(method+" "+path);
}
