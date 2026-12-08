import { Input } from "@/components/ui/input";
import { moveStart, tramoLabel, tramoMinutes } from "@/lib/tramo";

/** «Desde» y «Hasta» de una cita, con la duración escrita debajo para ver de un vistazo si el tramo está mal. */
export function TramoFields({ from, to, min, onChange }: { from: string; to: string; min?: string; onChange: (from: string, to: string) => void }) {
  const ok = tramoMinutes(from, to) !== null;
  return <div className="space-y-1.5" data-testid="tramo">
    <div className="grid grid-cols-2 gap-3">
      <label className="block space-y-1.5 text-sm font-medium">Desde<Input type="time" min={min} value={from} onChange={event => onChange(event.target.value, moveStart(from, to, event.target.value))} /></label>
      <label className="block space-y-1.5 text-sm font-medium">Hasta<Input type="time" value={to} onChange={event => onChange(from, event.target.value)} aria-invalid={!ok} /></label>
    </div>
    <p role="status" className={ok ? "text-sm text-[#594775]" : "text-sm font-medium text-[#a43542]"} data-testid="tramo-label">{tramoLabel(from, to)}</p>
  </div>;
}
