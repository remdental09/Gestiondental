"use client";
import { Input } from "@/components/ui/input";
import type { ReportFields } from "@/lib/report-reading";

export type ReportHold = { id: number; file: File; fields: ReportFields; notice: string; /** Si vino de la bandeja de correo: se quita de ahí al guardarlo. */ inboxId?: number };
export type InboxItem = {
  id: number; name: string; contentType: string; size: number; subject: string; receivedOn: string;
  /** pendiente | leido | fallido */ readStatus: string; docKind: string; patientName: string;
  center: string; radiologist: string; reportDate: string; examDate: string; exam: string;
};

/** Pide a la IA el centro, las fechas y el examen del informe; si no responde, devuelve campos vacíos para completar a mano. */
export async function readReport(file: File): Promise<{ fields: ReportFields; notice: string }> {
  const empty: ReportFields = { centro: "", fechaInforme: "", fechaExamen: "", examen: "", radiologo: "" };
  try {
    const data = new FormData();
    data.set("file", file, file.name);
    const response = await fetch("/api/images/informe", { method: "POST", body: data, signal: AbortSignal.timeout(50_000) });
    const answer = await response.json() as { result?: ReportFields; notice?: string; error?: string };
    if (!response.ok || !answer.result) return { fields: empty, notice: answer.notice || answer.error || "No se pudo leer el informe." };
    return { fields: answer.result, notice: "" };
  } catch { return { fields: empty, notice: "No se pudo leer el informe." }; }
}

const box = "mt-1 block w-full";
/** El profesional revisa lo que leyó la IA y confirma; nada se guarda sin ese paso. */
export function ReportReview({ item, busy, onChange, onSave, onDiscard }: { item: ReportHold; busy: boolean; onChange: (fields: ReportFields) => void; onSave: () => void; onDiscard: () => void }) {
  const set = (key: keyof ReportFields) => (event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...item.fields, [key]: event.target.value });
  return <section className="space-y-3 rounded-xl border-2 border-[#473a6d] bg-[#f7f6fa] p-3" data-testid="report-review" aria-label="Revisar datos del informe">
    <div><h4 className="font-semibold text-[#35343f]">Informe leído: revisa y guarda</h4><p className="truncate text-xs text-[#615f73]">{item.file.name}</p>
      <p className="text-xs text-[#615f73]">{item.notice || "La IA leyó estos datos del documento y puede equivocarse. Corrige lo que haga falta."}</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm font-medium sm:col-span-2">Centro radiológico<Input className={box} value={item.fields.centro} onChange={set("centro")} placeholder="Ej. INARAD"/></label>
      <label className="text-sm font-medium">Fecha del informe<Input className={box} type="date" value={item.fields.fechaInforme} onChange={set("fechaInforme")}/></label>
      <label className="text-sm font-medium">Fecha del examen (si el informe la indica)<Input className={box} type="date" value={item.fields.fechaExamen} onChange={set("fechaExamen")}/></label>
      <label className="text-sm font-medium sm:col-span-2">Radiólogo que firma<Input className={box} value={item.fields.radiologo} onChange={set("radiologo")} placeholder="Ej. Dr. Claudio Godoy"/></label>
      <label className="text-sm font-medium sm:col-span-2">Examen<Input className={box} value={item.fields.examen} onChange={set("examen")} placeholder="Ej. Tomografía computada cone beam"/></label>
    </div>
    <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={onSave} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#473a6d] px-4 text-sm font-semibold text-white hover:bg-[#3a2f5a] disabled:opacity-50">Guardar informe</button><button type="button" disabled={busy} onClick={onDiscard} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#c9c4da] bg-white px-4 text-sm font-semibold text-[#473a6d] hover:bg-[#f3f1f7] disabled:opacity-50">Descartar</button></div>
  </section>;
}
