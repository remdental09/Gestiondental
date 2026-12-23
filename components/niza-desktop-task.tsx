"use client";

import { useEffect, useRef, useState } from "react";
import { runLiveTask } from "@/lib/live-task-agent";
import { desktopPlan, TaskMemory, type ModuleAccess } from "@/lib/niza-desktop-task";
import { cancelPendingAct, setShowcase } from "@/lib/live-showcase";
import { stopUiActions } from "@/lib/live-scroll-control";

export function NizaDesktopTask({ modules, scope, available }: {
  modules: ModuleAccess; scope: string; available: () => boolean;
}) {
  const memory = useRef(new TaskMemory());
  const [opened, setOpened] = useState(false);
  const [order, setOrder] = useState("");
  const [resumeId, setResumeId] = useState<string>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const pause = () => { if (running.current) { cancelPendingAct(); stopUiActions(); } };
    const visibility = () => { if (document.hidden) pause(); };
    const hand = (e: Event) => {
      if (e.isTrusted && !(e.target instanceof Element && e.target.closest('[data-testid="gpt-live-desktop-task"]'))) pause();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") pause(); else hand(e); };
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("pointerdown", hand, true);
    document.addEventListener("keydown", key, true);
    return () => {
      mounted.current = false;
      if (running.current) setShowcase(false);
      memory.current.clear();
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("pointerdown", hand, true);
      document.removeEventListener("keydown", key, true);
    };
  }, []);

  const start = async () => {
    if (running.current || !available() || document.hidden) return;
    if (modules.blocked()) { setStatus("Termina la edición abierta antes de continuar."); return; }
    const patientId = modules.screen()?.patientId;
    const rows = desktopPlan(order, patientId);
    if (typeof rows === "string") { setStatus(rows); return; }
    running.current = true;
    setBusy(true);
    setShowcase(true);
    try {
      const result = await runLiveTask(resumeId ? { reanudar: resumeId } : { pasos: rows }, false, {
        scope, patientId, modules, memory: memory.current, quiet: true,
        current: () => mounted.current && available() && modules.screen()?.patientId === patientId,
        place: () => JSON.stringify([modules.screen()?.section, modules.screen()?.tab]),
        progress: (n, total, label) => setStatus(`Paso ${n} de ${total} · ${label}`),
      });
      if (!mounted.current) return;
      setResumeId(result.resumeId);
      setStatus(result.done ? `Completé los ${rows.length} pasos.` :
        result.stopped && result.resumeId ? `Pausa en el paso ${(result.completedSteps ?? 0) + 1} de ${rows.length}.` : result.message);
    } catch {
      setResumeId(undefined);
      setStatus("No pude comprobar el resultado. Revisa la pantalla.");
    } finally {
      running.current = false;
      if (mounted.current) { setBusy(false); setShowcase(false); }
    }
  };

  return <div data-testid="gpt-live-desktop-task" data-live-filter="" className="text-sm text-[#473a6d]">
    {!opened ? <button type="button" onClick={() => setOpened(true)}
      className="rounded-full border border-[#d6c5b3] bg-white px-3 py-2 shadow-sm">Niza · modo silencioso</button> :
      <div className="w-64 space-y-2 rounded-2xl border border-[#e2dfea] bg-white p-3 shadow-lg">
        <div className="flex items-center justify-between"><strong>Recorrido sin voz</strong>
          {!busy && <button type="button" onClick={() => setOpened(false)}>Ocultar</button>}</div>
        {!busy && <><label htmlFor="niza-local-order">Abre, muestra o comprueba. Un paso por línea.</label>
          <textarea id="niza-local-order" rows={3} value={order} maxLength={8000}
            placeholder={modules.screen()?.patientId ? "Abre Evoluciones\nAbre Presupuestos\nAbre Pagos" : "Abre Agenda\nAbre Pacientes\nAbre Inicio"}
            onChange={event => { memory.current.clear(); setResumeId(undefined); setStatus(""); setOrder(event.target.value); }}
            className="w-full rounded-lg border p-2" /></>}
        {status && <p role="status" className="break-words">{status}</p>}
        {busy ? <button type="button" className="w-full rounded-lg bg-red-700 py-2 text-white"
          onClick={() => { cancelPendingAct(); stopUiActions(); }}>Pausar</button> :
          <button type="button" disabled={!order.trim()} onClick={() => void start()}
            className="w-full rounded-lg bg-[#594775] py-2 text-white disabled:opacity-50">{resumeId ? "Continuar" : "Ejecutar sin voz"}</button>}
        {!busy && order && <button type="button" onClick={() => {
          memory.current.clear(); setResumeId(undefined); setStatus(""); setOrder("");
        }}>Limpiar</button>}
      </div>}
  </div>;
}
