import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { addDismissed, intakeAlertText, intakeArrivalTime, intakesToAnnounce, INTAKE_ALERT_MEMORY, newArrivals, readDismissed } from "../lib/intake-alert.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const now = Date.parse("2026-12-10T20:30:00.000Z");
const at = minutesAgo => new Date(now - minutesAgo * 60_000).toISOString();

test("anuncia los preingresos recientes no cerrados, el más nuevo primero", () => {
  const pending = [
    { id: 1, name: "Paciente Uno", receivedAt: at(30) },
    { id: 2, name: "Paciente Dos", receivedAt: at(2) },
    { id: 3, name: "Paciente Antiguo", receivedAt: at(60 * 13) },
    { id: 4, name: "Paciente Cerrado", receivedAt: at(5) },
    { id: 5, name: "  ", receivedAt: at(1) },
  ];
  assert.deepEqual(intakesToAnnounce(pending, [4], now).map(item => item.id), [2, 1]);
  assert.deepEqual(intakesToAnnounce([], [], now), []);
});

test("solo suena lo que llegó después de la primera revisión", () => {
  const list = [{ id: 7, name: "A", receivedAt: at(1) }, { id: 8, name: "B", receivedAt: at(1) }];
  assert.deepEqual(newArrivals(null, list), [], "al abrir la app no suena lo que ya estaba");
  assert.deepEqual(newArrivals([7], list).map(item => item.id), [8]);
  assert.deepEqual(newArrivals([7, 8], list), []);
});

test("los cerrados se guardan acotados y toleran datos dañados", () => {
  assert.deepEqual(readDismissed(null), []);
  assert.deepEqual(readDismissed("no es json"), []);
  assert.deepEqual(readDismissed('[1,"x",-2,3.5,4]'), [1, 4]);
  const many = addDismissed(Array.from({ length: INTAKE_ALERT_MEMORY }, (_, index) => index + 1), [999, 1]);
  assert.equal(many.length, INTAKE_ALERT_MEMORY);
  assert.deepEqual(many.slice(-2), [999, 1]);
});

test("el texto lleva solo nombre y hora, en hora de Chile", () => {
  assert.equal(intakeAlertText([{ id: 1, name: " Ana   Pérez ", receivedAt: at(1) }]), "Ana Pérez envió su preingreso");
  assert.equal(intakeAlertText([{ id: 1, name: "Ana", receivedAt: at(1) }, { id: 2, name: "Beto", receivedAt: at(2) }]), "Ana y 1 paciente más enviaron su preingreso");
  assert.equal(intakeAlertText([{ id: 1, name: "Ana", receivedAt: at(1) }, { id: 2, name: "B", receivedAt: at(2) }, { id: 3, name: "C", receivedAt: at(3) }]), "Ana y 2 pacientes más enviaron su preingreso");
  assert.equal(intakeArrivalTime("2026-12-10T20:23:00.000Z", now), "hoy 17:23");
  assert.equal(intakeArrivalTime("2026-12-10T02:05:00.000Z", now), "ayer 23:05");
  assert.equal(intakeArrivalTime("basura", now), "");
});

test("el banner está en la app, sin datos clínicos, y se oculta mientras se revisa el preingreso", () => {
  const page = source("app/page.tsx");
  assert.match(page, /modal!=="patient"&&<IntakeAlertBanner items=\{intakeAlerts\}/);
  assert.match(page, /spaceRole==="asistente"\?\[\]:intakesToAnnounce\(/, "la asistente no ve preingresos (no tiene permiso)");
  const banner = source("components/intake-alert-banner.tsx");
  assert.doesNotMatch(banner, /health|rut|phone|email|birthDate/i);
  // Sigue usando la ruta liviana; con la pestaña oculta, una de cada tres vueltas.
  assert.match(page, /hiddenTicks%3!==0/);
  assert.match(page, /fetch\("\/api\/ingreso-paciente\/pendientes"/);
});

test("abrir desde el aviso recarga el preingreso completo (con declaración de salud) y el aviso vence aunque la lista no cambie", () => {
  const page = source("app/page.tsx");
  assert.match(page, /const openIntakeFromAlert=\(item:IntakeAlertItem\)=>void openReceivedPatientIntake\(/);
  const open = page.slice(page.indexOf("const openReceivedPatientIntake=async(intakeId?:number)=>{"));
  assert.ok(open.indexOf("await refreshPendingPatientIntakes()") < open.indexOf("choosePendingPatientIntake(chosen.id,chosen)"));
  assert.match(page, /intakesToAnnounce\(pendingPatientIntakes,intakeAlertDismissed,intakeAlertNow\)/);
});
