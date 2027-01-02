"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { displayDocument } from "@/lib/patient-document";
import { isSearchShortcut, parseRecentPatientIds, RECENT_PATIENTS_KEY, rememberPatient, searchPatients, type SearchablePatient } from "@/lib/patient-search";

const RECENT_KEY = RECENT_PATIENTS_KEY;

type Props = {
  patients: SearchablePatient[];
  /** Ficha que se está viendo (0 = ninguna): pasa a las recientes. */
  activeId: number;
  onOpen: (id: number) => void;
  /** Sin esta función (p. ej. asistente) no se ofrece crear la ficha. */
  onCreate?: (name: string) => void;
  /** En Inicio, bajo «Dictar»: caja grande y siempre visible, en nácar. No toma el atajo de teclado (lo tiene el de la cabecera). */
  home?: boolean;
};

/** Buscador fijo de la cabecera: siempre visible en pantallas anchas, un toque en las angostas, ⌘K / Ctrl K / «/». */
export function PatientSearch({ patients, activeId, onOpen, onCreate, home = false }: Props) {
  const [query, setQuery] = useState(""), [listOpen, setListOpen] = useState(false), [panelOpen, setPanelOpen] = useState(false);
  const [index, setIndex] = useState(0), [recent, setRecent] = useState<number[]>([]), [mac, setMac] = useState(false);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    try { setRecent(parseRecentPatientIds(window.localStorage.getItem(RECENT_KEY))); } catch { /* sin almacenamiento */ }
  }, []);
  useEffect(() => {
    if (activeId <= 0) return;
    setRecent(current => {
      const next = rememberPatient(current, activeId);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
      return next;
    });
  }, [activeId]);

  const reveal = useCallback(() => {
    setPanelOpen(true); setListOpen(true); setIndex(0);
    window.requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
  }, []);
  const close = () => { setListOpen(false); setPanelOpen(false); };

  useEffect(() => {
    if (home) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = Boolean(target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']"));
      if (!isSearchShortcut(event, { mac, typing })) return;
      // Con una ventana abierta (dictado, edición) no se salta a otra ficha por detrás.
      if (document.querySelector("[role='dialog'], [role='alertdialog']")) return;
      event.preventDefault();
      reveal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, reveal, home]);

  const typed = query.trim();
  const results = useMemo(() => {
    if (!listOpen) return [];
    if (typed) return searchPatients(patients, typed);
    return recent.filter(id => id !== activeId).flatMap(id => patients.find(patient => patient.id === id) ?? []);
  }, [listOpen, typed, patients, recent, activeId]);
  const expanded = listOpen && Boolean(typed || results.length);
  const canCreate = Boolean(onCreate && typed.length >= 3 && !results.length && !/\d/.test(typed));
  const active = Math.min(index, Math.max(0, results.length - 1));

  const choose = (id: number) => {
    setQuery(""); close(); input.current?.blur();
    onOpen(id);
    window.scrollTo({ top: 0 });
  };
  const create = () => { const name = typed; setQuery(""); close(); input.current?.blur(); onCreate?.(name); };

  return <div ref={root} className={home ? "w-full rounded-2xl border border-[#dfd4c9] bg-gradient-to-br from-[#fbf7f2] via-[#f3eae0] to-[#e9dccd] p-3 sm:flex sm:items-center sm:gap-4 sm:px-5" : "ml-auto mr-1 shrink-0 xl:mx-1 xl:min-w-[17rem] xl:max-w-xl xl:flex-[2_0_0%]"} data-testid={home ? "patient-search-home" : "patient-search"}
    onBlur={event => { if (!root.current?.contains(event.relatedTarget as Node | null)) close(); }}>
    {home && <p className="mb-2 text-base font-semibold text-[#473a6d] sm:mb-0 sm:shrink-0">Buscar paciente</p>}
    {!home && <button type="button" className="flex size-10 items-center justify-center rounded-lg border border-[#e9e0d8] bg-white text-[#594775] hover:border-[#a29cbb] xl:hidden" aria-label="Buscar paciente" aria-expanded={panelOpen} onClick={() => (panelOpen ? close() : reveal())} data-testid="patient-search-toggle"><Search className="size-5" /></button>}
    <div className={home ? "relative block min-w-0 flex-1" : `${panelOpen ? "absolute inset-x-0 top-[76px] z-30 border-b border-[#e9e0d8] bg-white p-3 shadow-lg" : "hidden"} xl:relative xl:inset-auto xl:block xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none`}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#8f8da1]" aria-hidden="true" />
        <input ref={input} type="text" role="combobox" aria-label="Buscar paciente por nombre, RUT, pasaporte o teléfono" aria-expanded={expanded} aria-controls={expanded ? listId : undefined} aria-autocomplete="list"
          aria-activedescendant={expanded && results[active] ? `${listId}-${active}` : undefined}
          placeholder={home ? "Nombre, RUT o pasaporte" : "Buscar paciente"} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          className={(home ? "h-12 border-[#d6c5b3] " : "h-11 border-[#dfd8d2] ") + "w-full rounded-xl border bg-white pl-10 pr-11 md:pr-16 text-base text-[#37353e] outline-none focus:border-[#594775] focus:ring-2 focus:ring-[#594775]/20 md:text-sm"}
          value={query}
          onFocus={() => setListOpen(true)}
          onClick={() => setListOpen(true)}
          onChange={event => { setQuery(event.target.value); setIndex(0); setListOpen(true); }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault(); setListOpen(true);
              if (results.length) {
                const next = (active + (event.key === "ArrowDown" ? 1 : results.length - 1)) % results.length;
                setIndex(next);
                document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
              }
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (results[active]) choose(results[active].id); else if (canCreate) create();
            } else if (event.key === "Escape") {
              event.preventDefault();
              if (query) setQuery(""); else { close(); input.current?.blur(); }
            }
          }} />
        {query ? <button type="button" className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#6e6b7b] hover:bg-[#f7f1eb]" aria-label="Borrar la búsqueda" onMouseDown={event => event.preventDefault()} onClick={() => { setQuery(""); input.current?.focus(); }}><X className="size-4" /></button>
          : <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-[#e9e0d8] bg-[#fbf8f5] px-1.5 py-0.5 font-sans text-[11px] text-[#6e6b7b] md:block" aria-hidden="true">{mac ? "⌘ K" : "Ctrl K"}</kbd>}
        {expanded && <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-[60dvh] overflow-y-auto rounded-xl border border-[#e9e0d8] bg-white p-1 shadow-xl" onMouseDown={event => event.preventDefault()}>
          {!typed && <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#6e6b7b]">Fichas recientes</p>}
          <ul id={listId} role="listbox" aria-label={typed ? "Pacientes encontrados" : "Fichas recientes"}>
            {results.map((patient, position) => <li key={patient.id} id={`${listId}-${position}`} role="option" aria-selected={position === active}>
              <button type="button" tabIndex={-1} className={`flex min-h-11 w-full flex-wrap items-center gap-x-2 rounded-lg [overflow-wrap:anywhere] px-3 py-2 text-left text-sm ${position === active ? "bg-[#efe9e3]" : "hover:bg-[#f9f4ef]"}`} onMouseEnter={() => setIndex(position)} onClick={() => choose(patient.id)}>
                <span className="font-semibold text-[#37353e]">{patient.name}</span>
                {patient.rut ? <span className="text-xs text-[#6e6b7b]">{displayDocument(patient.rut)}</span> : null}
              </button>
            </li>)}
          </ul>
          {typed && !results.length && <p className="px-3 py-2 text-sm text-[#6e6b7b]" role="status">No hay pacientes que coincidan.</p>}
          {canCreate && <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold [overflow-wrap:anywhere] text-[#594775] hover:bg-[#f9f4ef]" onClick={create}><Plus className="size-4" />Crear paciente «{typed}»</button>}
        </div>}
      </div>
    </div>
  </div>;
}
