import test from "node:test";
import assert from "node:assert/strict";
import {asksChart,asksPeriodontal,voiceWithdrawal} from "../lib/live-voice-confirm.ts";
import {withdrawsReviewSave,ReviewReply} from "../lib/niza-review-acceptance.ts";
import {areaTools} from "../lib/niza-clinical-areas.ts";

// 27-dic-2026, 02:02 a 02:05 (iPhone): Luis pidió guardar la evolución y marcar el odontograma.
test("pedir también el odontograma no corrige ni retira la evolución",()=>{
 for(const said of ["Guarda la evolución y agrega la pieza 16 en el odontograma","Sí, guárdala y después marca en el odontograma la 16 con caries",
  "Guárdala, después guarda el odontograma","Agrega en el odontograma la 16 y guarda la evolución"]){
  assert.equal(withdrawsReviewSave(said),false,said);
  assert.equal(voiceWithdrawal("save_clinical_review","effect",said),false,said);
  assert.equal(asksChart(said),true,said);
  const reply=new ReviewReply();reply.offered("q",1,"¿La guardo?");reply.hear(2,said);
  assert.equal(reply.accepted("q"),true,said);
 }
});
test("un «no», una corrección o dejarlo para después siguen deteniendo la evolución",()=>{
 for(const said of ["Guárdala y agrega la pieza 16","No la guardes y marca el odontograma","Sí, pero cambia la pieza y marca el odontograma",
  "Guárdala y marca el odontograma, no, espera","Guárdala después y marca el odontograma",
  "Guárdala y marca la 16 en el odontograma, corrige la fecha a ayer","Guárdala y marca la 16 en el odontograma y agrega que hubo dolor",
  "Marca la 16 en el odontograma, cambia la fecha y guarda la evolución"])
  assert.equal(withdrawsReviewSave(said),true,said);
});
test("odontograma no es periodontograma",()=>{
 assert.equal(asksPeriodontal("Marca la 16 en el odontograma"),false);
 for(const said of ["Guarda el periodontograma","Sondaje de la 16, tres milímetros"])assert.equal(asksPeriodontal(said),true,said);
 assert.equal(asksChart("No marques el odontograma"),false);
});
test("con el odontograma cargado se puede guardar la evolución, y con la evolución, marcar piezas",()=>{
 for(const name of ["get_clinical_review_plan","save_clinical_review","get_clinical_review_status","amend_clinical_review"])
  assert.ok(areaTools.odontograma.includes(name),name);
 for(const name of ["mark_teeth","set_tooth_status","set_tooth_surface"])assert.ok(areaTools.evolucion.includes(name),name);
});
