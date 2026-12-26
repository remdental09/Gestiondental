import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mobileClinicalSearch, continuesEvolution } from "../lib/niza-order-guide.ts";
import { appointmentCommunicationTurn } from "../lib/niza-appointment-message.ts";
import { MobileClinicalScope } from "../lib/mobile-clinical.ts";
import { withAttentionTime, attentionTimeLine, validAttentionTime } from "../lib/attention-time.ts";
import { noteFidelity } from "../lib/dictation/note-fidelity.ts";
import { evolutionSaveQuestion } from "../lib/live-evolution-guide.ts";

test("una atención pasada identifica la ficha aunque se diga «cita»", () => {
  for (const order of ["Alba Ejemplo tuvo cita hace tres días a las diez", "La cita de Alba Ejemplo fue el 23 de diciembre",
    "Hace 3 días a las diez le hice una resina y le receté ibuprofeno a Alba Ejemplo", "Alba Ejemplo, la atendí ayer, le tomé una radiografía"])
    assert.equal(mobileClinicalSearch(order, []), true, order);
  const previous = ["Quiero evolucionar a una paciente"];
  assert.equal(continuesEvolution("La cita fue hace tres días a las diez", previous), true);
  assert.equal(mobileClinicalSearch("La cita fue hace tres días a las diez", previous, "gestion"), true);
});

test("las gestiones de agenda y pagos conservan su búsqueda", () => {
  for (const order of ["Reagenda la cita que tuvo ayer", "Cancela la cita de Alba Ejemplo", "Cobra la consulta de hace tres días",
    "Prepara el presupuesto de la cita de ayer", "Agenda una cita para mañana", "¿A qué hora es la cita de Alba Ejemplo?"]) {
    assert.equal(mobileClinicalSearch(order, []), false, order);
    assert.equal(continuesEvolution(order, ["Quiero evolucionar a una paciente"]), false, order);
  }
});

test("pedir una evolución cierra el modo de envío; seguir con el envío no", () => {
  assert.equal(appointmentCommunicationTurn(null, "Envíalo por correo"), "email");
  assert.equal(appointmentCommunicationTurn("email", "Evoluciona a Alba Ejemplo de hace tres días a las diez"), null);
  assert.equal(appointmentCommunicationTurn("whatsapp", "Quiero hacer una evolución"), null);
  assert.equal(appointmentCommunicationTurn("email", "La de las diez"), "email");
  assert.equal(appointmentCommunicationTurn("email", "Envíale la cita después de la evolución"), "email");
});

test("tras un bloqueo por identidad la búsqueda siguiente se verifica hasta encontrar la ficha", () => {
  const scope = new MobileClinicalScope();
  const row = { matchCount: 1, matches: [{ id: 42, name: "Alba Ejemplo" }] };
  scope.found(row, 1);
  assert.equal(scope.needsIdentity, false);
  assert.equal(scope.resolve("open_patient_record", { patientId: 42 }, 1).recordSignal, "record_identity");
  assert.equal(scope.needsIdentity, true);
  scope.found({ ...row, matchCount: 2, needsClarification: true }, 1);
  assert.equal(scope.needsIdentity, true);
  scope.found({ ...row, mobileIdentified: "name" }, 1);
  assert.equal(scope.needsIdentity, false);
  assert.equal(scope.resolve("open_patient_record", { patientId: 42 }, 1).problem, undefined);
  assert.ok(scope.resolve("open_patient_record", { patientId: 7 }, 1).problem);
});

test("la hora dictada queda una vez en el texto, sin aviso de cifra sin respaldo", () => {
  const body = "Procedimientos realizados\nSe realiza restauración de resina en pieza 3.6.";
  const dated = withAttentionTime(body, "10:00");
  assert.equal(dated, "Atención realizada a las 10:00.\n\n" + body);
  assert.equal(withAttentionTime(dated, "10:00"), dated);
  for (const time of ["", "25:00", "10", "10:60"]) { assert.equal(validAttentionTime(time), false); assert.equal(withAttentionTime(body, time), body); }
  assert.equal(withAttentionTime("  ", "10:00"), "  ");
  assert.deepEqual(noteFidelity(dated, ["le hice una resina en la pieza 3.6 a las diez", attentionTimeLine("10:00")]).filter(flag => flag.kind === "cifra"), []);
});

test("la pregunta de guardar dice el día y la hora, y el revisor los conserva", () => {
  assert.equal(evolutionSaveQuestion({ patientName: "Alba Ejemplo", atDate: "23 de diciembre a las 10:00" }, true),
    "¿Guardo la evolución de Alba Ejemplo del 23 de diciembre a las 10:00 sin modificar el odontograma?");
  const review = readFileSync(new URL("../components/clinical-dictation.tsx", import.meta.url), "utf8");
  // La hora entra antes de setOutcome: es parte de la propuesta y no cuenta como corrección del profesional.
  assert.ok(review.indexOf("body = withAttentionTime(") < review.indexOf("setOutcome(data);"));
});
