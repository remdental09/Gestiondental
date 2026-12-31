import {LiveOrchestrator} from "../lib/live-orchestrator.ts";
import {LiveStopLedger} from "../lib/live-stop-ledger.ts";
import {continueMotion,resumeTask,resumesWork,safeChatInterruption} from "../lib/live-order-resume.ts";
import {executionPolicy} from "../lib/niza-execution.ts";
import {tools} from "../lib/niza-operations.ts";

// Solo orden y estado técnico observados en niza_operations. Sin reproducción de datos ni mutaciones.
export function checkPausedTask(){
 const check=(ok,reason)=>{if(!ok)throw Error(reason)};
 const queue=new LiveOrchestrator(),ledger=new LiveStopLedger(),task=queue.continuity;
 queue.beginSession();
 // 396e2857: open_section → stop_ui_actions → scroll_screen → inspecciones → open_section.
 task.start(1,"open_section","navigation",0)('{"done":true}');
 const previous=ledger.responseOrigin(Symbol());
 ledger.queued("before","scroll_screen",previous);
 ledger.stop("stop_voice");task.interrupt(1,false,1);
 check(ledger.blocks("before","navigate","scroll_screen"),"Movimiento anterior");
 for(const tool of ["look_at_screen","get_screen_state","list_buttons"])
   check(!ledger.blocksScreen(tool),"Inspección bloqueada");
 check(ledger.blocksScreen("open_section"),"Movimiento durante pausa");
 check(resumesWork("continúa")&&resumeTask("Continúa")&&!resumeTask("no continúes"),"Orden de continuidad");
 ledger.newOrder(3,Symbol());
 check(task.resume(1,2,3)?.tool==="open_section","Punto de retorno");
 check(!ledger.blocksScreen("open_section")&&ledger.blocks("before","navigate","scroll_screen"),"No reaparecer la cola cancelada");
 check(!task.guard(1,2,"navigation","scroll_screen"),"Debe poder moverse");
 // 0f07084b y dbc24fe8: el comprobante de guardado llega tras una interrupción.
 const receipt=task.start(1,"save_budget_draft","effect",5);
 task.interrupt(1,true,6);
 task.start(1,"get_screen_state","read",7);
 task.start(1,"list_patient_budgets","read",8)('{"done":true}');
 check(task.resume(1,4,9)?.phase==="running","Perdió el paso pendiente");
 receipt('{"verified":true,"saved":true}');
 check(task.hint(1,4)?.phase==="verified_success","Perdió el comprobante tardío");
 check(!task.hint(2,4)&&!task.hint(1,5),"Fuga entre fichas o turnos");
 for(const tool of Object.keys(tools)){
   const {kind}=executionPolicy(tool,{});
   if(kind==="effect"||kind==="draft")check(task.guard(1,4,kind,tool)?.executed===false,"No repetir "+tool);
 }
 check(!task.guard(1,5,"effect","save_budget_draft"),"La orden posterior conserva sus validaciones propias");
 check(task.resume(1,5,10)?.phase==="verified_success" && task.guard(1,5,"effect","save_budget_draft"),
   "Una segunda continuación no autoriza guardar otra vez");
 // ea1fcaa9: fallo de relectura y búsquedas sin coincidencia.
 const uncertain=task.start(1,"document_save","effect",11);
 uncertain('{"verificationFailed":true,"saved":true}');task.interrupt(1,false,12);
 check(task.resume(1,6,13)?.phase==="unknown"&&task.guard(1,6,"effect","document_email"),"Relectura antes de enviar");
 check(!task.guard(1,6,"read","find_ui_element"),"Puede inspeccionar");
 // 61ef336f: preservar el bloqueo comprobado y permitir el siguiente turno de edición.
 task.start(1,"create_agenda_block","effect",15)('{"saved":true,"verified":true}');
 task.interrupt(1,false,16);task.resume(1,7,17);
 check(task.guard(1,7,"effect","create_agenda_block")&&!task.guard(1,8,"effect","set_agenda_block_reason"),"Bloqueo duplicado");
 task.observeOnly(9);
 check(task.guard(1,9,"navigation","open_section")&&!task.guard(1,9,"navigation","stop_ui_actions"),"Demostración sin efectos");
 task.interrupt(1,false,19);check(!task.resume(2,10,20),"Otra ficha");
 task.interrupt(1,false,21);check(!task.resume(1,11,900016),"Caducidad");
 queue.endSession();check(!task.hint(1,7),"Otra sesión");
 check(resumeTask("retoma con el presupuesto")&&!continueMotion("retoma con el presupuesto"),"No desplazar al retomar una tarea");
 for(const words of ["envíalo","guárdalo","sí","cobra","elimina la cita","continúa y envíalo","no, espera"])
   check(!safeChatInterruption(words),"Se puso en espera una acción sensible");
 return Object.keys(tools).length;
}
