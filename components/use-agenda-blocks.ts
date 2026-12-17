"use client";

import { useEffect, useState } from "react";
import { AGENDA_CHANGED } from "@/components/next-controls";
import { useAgendaRefresh } from "@/components/use-agenda-refresh";
import { type AgendaBlock } from "@/lib/agenda-box";

export type AgendaBlockBox = { id: number; name: string; enabled: boolean };
export type AgendaBlockProfessional = { id: number; name: string; active: boolean };
type Snapshot = { from: string; to: string; blocks: AgendaBlock[]; boxes: AgendaBlockBox[]; professionals: AgendaBlockProfessional[] };
export function useAgendaBlocks(from: string, to: string, enabled = true) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failure, setFailure] = useState<{ from: string; to: string; message: string } | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useAgendaRefresh();
  useEffect(() => {
    if (!enabled) return;
    const changed = () => setVersion(v => v + 1);
    window.addEventListener(AGENDA_CHANGED, changed);
    return () => window.removeEventListener(AGENDA_CHANGED, changed);
  }, [enabled]);
  useEffect(() => {
    if (!enabled || !from || !to) return;
    const controller = new AbortController();
    setFailure(null);
    setSnapshot(null);
    void (async () => {
      try {
        const res = await fetch("/api/agenda-box/blocks?" + new URLSearchParams({ from, to }), { cache: "no-store", signal: controller.signal });
        const data = await res.json().catch(() => null) as { blocks?: AgendaBlock[]; boxes?: AgendaBlockBox[]; professionals?: AgendaBlockProfessional[]; error?: string } | null;
        if (!res.ok || !data || !Array.isArray(data.blocks) || !Array.isArray(data.boxes)) throw new Error(data?.error || (res.status === 401 ? "Inicia sesión nuevamente." : "No se pudieron cargar los bloqueos. Reintenta."));
        if (!controller.signal.aborted) setSnapshot({ from, to, blocks: data.blocks, boxes: data.boxes, professionals: data.professionals ?? [] });
      } catch (cause) {
        if (!controller.signal.aborted) setFailure({ from, to, message: cause instanceof Error ? cause.message : "No se pudieron leer los bloqueos." });
      }
    })();
    return () => controller.abort();
  }, [from, to, enabled, version, refresh]);
  const data = snapshot?.from === from && snapshot.to === to ? snapshot : null;
  const error = failure?.from === from && failure.to === to ? failure.message : "";
  return { blocks: data?.blocks ?? [], boxes: data?.boxes ?? [], professionals: data?.professionals ?? [], loaded: Boolean(data) && !error, error, retry: () => setVersion(v => v + 1) };
}

export const agendaBlockLabel = (block: AgendaBlock, boxes: AgendaBlockBox[], professionals: AgendaBlockProfessional[] = []) =>
  block.professionalId != null ? "Profesional: " + (professionals.find(p => p.id === block.professionalId)?.name ?? block.professionalId) : block.boxId === null ? "Toda la agenda" : boxes.find(box => box.id === block.boxId)?.name ?? "Box " + block.boxId;
