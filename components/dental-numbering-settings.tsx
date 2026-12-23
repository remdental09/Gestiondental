"use client";
import { useEffect, useState } from "react";
import { isDentalNumbering } from "@/lib/dental-numbering-preference";
import type { ToothNumbering } from "@/lib/tooth-numbering";

const changed = "speakdent-dental-numbering-changed";
let pending: Promise<ToothNumbering> | null = null;
function loadNumbering() {
  if (!pending) {
    pending = fetch("/api/dental-numbering", { cache: "no-store" }).then(async response => {
      const data = await response.json() as { numbering?: unknown; error?: string };
      if (!response.ok || !isDentalNumbering(data.numbering)) throw new Error(data.error || "No se pudo leer la preferencia.");
      return data.numbering;
    }).catch(cause => { pending = null; throw cause; });
  }
  return pending;
}

/** Relee la preferencia y avisa a toda la app (la cambió Niza, o el servidor respondió con otra). */
export function refreshDentalNumbering() { pending = null; window.dispatchEvent(new Event(changed)); }

export function useDentalNumbering() {
  const [numbering, setNumbering] = useState<ToothNumbering | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const value = await loadNumbering();
        if (active) { setNumbering(value); setError(""); }
      } catch { if (active) { setNumbering(null); setError("No se pudo leer la preferencia de nomenclatura."); } }
    };
    void load();
    window.addEventListener(changed, load);
    return () => { active = false; window.removeEventListener(changed, load); };
  }, []);
  return { numbering, error };
}

export function DentalNumberingSettings() {
  const { numbering, error: loadError } = useDentalNumbering();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  async function save(value: ToothNumbering) {
    if (saving || value === numbering) return;
    setSaving(true); setMessage("");
    try {
      const response = await fetch("/api/dental-numbering", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ numbering: value }) });
      const data = await response.json() as { numbering?: unknown; error?: string };
      if (!response.ok || data.numbering !== value) throw new Error(data.error || "No se pudo guardar.");
      pending = Promise.resolve(value);
      window.dispatchEvent(new Event(changed));
      setMessage("Preferencia guardada.");
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "No se pudo guardar."); }
    finally { setSaving(false); }
  }
  return <section className="space-y-3 rounded-xl border border-[#ece4dd] bg-white p-5" aria-labelledby="dental-numbering-title">
    <h3 id="dental-numbering-title" className="font-semibold text-[#39304a]">Nomenclatura dental predeterminada</h3>
    <p className="text-sm text-[#6e6b7b]">Elige cuál se muestra primero en tu odontograma y periodontograma, y cuál usan Niza, los botones «Dictar» y «Nueva evolución» cuando dices o escribes solo el número («pieza 14»). Ambas equivalencias seguirán disponibles. Esta preferencia es personal.</p>
    <div role="radiogroup" aria-label="Nomenclatura dental predeterminada" className="grid gap-2 sm:grid-cols-2">
      {([["chile", "Chilena", "1–32 · temporales A–T"], ["fdi", "FDI / ISO", "1.1–4.8 · temporales 5.1–8.5"]] as const).map(([value, label, description]) =>
        <button key={value} type="button" role="radio" aria-checked={numbering === value} disabled={saving || !numbering} onClick={() => void save(value)}
          className={`rounded-lg border p-3 text-left ${numbering === value ? "border-[#594775] bg-[#f2edf8] text-[#594775]" : "border-[#e9e0d8] bg-white"}`}>
          <span className="block font-semibold">{label}</span><span className="text-xs">{description}</span>
        </button>)}
    </div>
    {(message || loadError) && <p role="status" className="text-sm">{message || loadError}</p>}
  </section>;
}
