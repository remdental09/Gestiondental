import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ReminderPostIt } from "@/components/reminders";
import type { Reminder } from "@/lib/reminders";
import "@/app/globals.css";

const texts = ["Revisar instrumental", "Llamar al laboratorio y confirmar entrega del material de prueba", "Preparar documentación y revisar todos los insumos antes de confirmar la entrega. Comprobar el inventario, las fechas y los materiales del laboratorio.", "Comprobar los insumos"];
const all: Reminder[] = texts.map((text, index) => ({ id: index + 1, text, patientId: null, patientName: "", eventDay: "", time: "09:00", remindDays: 0, repeatEvery: 0, nextAt: null, doneAt: null, lastShownAt: null, createdAt: "2026-12-12T12:00:00Z" }));
const now = new Date("2026-12-12T12:00:00Z");
function Fixture() {
  const [count, setCount] = useState(1);
  const items = all.slice(0, count);
  return <main className="mx-auto max-w-[1480px] overflow-x-clip px-5 pb-16 pt-8 md:px-9">
    <div className="relative mb-7 flex flex-wrap items-end justify-between gap-4">
      <ReminderPostIt items={items} now={now}/>
      <div className="max-md:order-1 max-md:self-start"><h1 className="text-3xl">Inicio</h1></div>
      <div className="flex flex-wrap items-center gap-2 max-md:order-3"><button data-testid="add" onClick={() => setCount(v => Math.min(v + 1, all.length))}>Agregar nota de prueba</button></div>
    </div>
    <section id="recordatorios-panel" style={{marginTop: 700}}>{items.map(item => <p key={item.id} id={`recordatorio-${item.id}`}>{item.text}</p>)}</section>
  </main>;
}
// Precalentar el módulo para que el tiempo del compilador Vite no mida el vuelo.
void import("@/lib/postit-gl").then(() => createRoot(document.getElementById("root")!).render(<Fixture/>));
