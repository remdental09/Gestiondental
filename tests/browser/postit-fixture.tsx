import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ReminderPostIt } from "@/components/reminders";
import type { Reminder } from "@/lib/reminders";
import "@/app/globals.css";

const texts = ["Revisar instrumental", "Llamar al laboratorio y confirmar entrega del material de prueba", "Preparar documentación y revisar todos los insumos antes de confirmar la entrega. Comprobar el inventario, las fechas y los materiales del laboratorio.", "Comprobar los insumos"];
const extra = ["Pedir resina A2", "Control de Ana Prueba", "Enviar presupuesto a Pedro Ficticio", "Renovar licencia del rayos", "Pagar al laboratorio", "Cumpleaños de la asistente", "Revisar autoclave", "Comprar guantes talla S"];
const all: Reminder[] = [...texts, ...extra].map((text, index) => ({ id: index + 1, text, patientId: null, patientName: "", eventDay: index >= texts.length && index % 2 ? `2026-12-${String(13 + index).padStart(2, "0")}` : "", time: "09:00", remindDays: 0, repeatEvery: 0, nextAt: null, doneAt: null, lastShownAt: null, createdAt: "2026-12-12T12:00:00Z", eventRepeat: "", eventAnchor: 0 }));
const now = new Date("2026-12-12T12:00:00Z");
function Fixture() {
  const [count, setCount] = useState(() => Number(new URLSearchParams(location.search).get("n")) || 1);
  const items = all.slice(0, count);
  return <main className="mx-auto max-w-[1480px] overflow-x-clip px-5 pb-16 pt-8 md:px-9">
    <div className="relative mb-7 flex flex-wrap items-end justify-between gap-4">
      <ReminderPostIt items={items} now={now}/>
      <div className="max-md:order-1 max-md:self-start"><h1 className="text-3xl font-semibold tracking-tight md:text-[2.1rem]">Inicio</h1><p className="mt-1 text-sm text-[#6e6b7b]">Tu día de un vistazo</p></div>
      <div className="flex flex-wrap items-center gap-2 max-md:order-3">{["Agendar cita", "Nuevo paciente", "Preingreso"].map(label => <span key={label} className="inline-flex min-h-11 items-center rounded-md border border-[#594775] bg-white px-4 text-sm text-[#594775]">{label}</span>)}<button data-testid="add" className="text-xs underline" onClick={() => setCount(v => Math.min(v + 1, all.length))}>Agregar nota de prueba</button></div>
    </div>
    <section id="recordatorios-panel" style={{marginTop: 700}}>{items.map(item => <p key={item.id} id={`recordatorio-${item.id}`}>{item.text}</p>)}</section>
  </main>;
}
// Precalentar el módulo para que el tiempo del compilador Vite no mida el vuelo.
void import("@/lib/postit-gl").then(() => createRoot(document.getElementById("root")!).render(<Fixture/>));
