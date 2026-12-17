import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RemindersPanel } from "@/components/reminders";
import type { Reminder } from "@/lib/reminders";
import "@/app/globals.css";

// Datos ficticios. Panel de recordatorios con recordatorios personales (sin ficha) y eventos que se repiten.
const now = new Date("2026-12-17T15:00:00Z");
const base = { patientId: null, patientName: "", time: "09:00", remindDays: 1, repeatEvery: 0, doneAt: null, lastShownAt: null, createdAt: "2026-12-17T12:00:00Z" };
const start: Reminder[] = [
  { ...base, id: 1, text: "Cumpleaños de mi mamá", eventDay: "2027-03-03", nextAt: "2027-03-02T12:00:00.000Z", eventRepeat: "año", eventAnchor: 3 },
  { ...base, id: 2, text: "Pagar el arriendo", eventDay: "2027-01-05", remindDays: 2, nextAt: "2027-01-03T12:00:00.000Z", eventRepeat: "mes", eventAnchor: 5 },
  { ...base, id: 3, text: "Revisar los insumos para la cirugía", patientName: "Ana Prueba", eventDay: "2026-12-19", nextAt: "2026-12-18T12:00:00.000Z", eventRepeat: "", eventAnchor: 19 },
];
function Fixture() {
  const [items, setItems] = useState(start);
  return <main className="mx-auto max-w-[760px] p-4"><RemindersPanel items={items} error="" now={now} onAct={async body => { if (body.action === "create") { const item = { ...base, ...(body as object), id: items.length + 1, nextAt: null } as Reminder; setItems([...items, item]); return item; } return null; }} /></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
