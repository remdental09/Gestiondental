"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { displayDocument } from "@/lib/patient-document";
import { isSearchShortcut, RECENT_PATIENTS_KEY, rememberPatient, searchPatients, type SearchablePatient } from "@/lib/patient-search";

const RECENT_KEY = RECENT_PATIENTS_KEY;

type Props = {
  patients: SearchablePatient[];
  /** Ficha que se está viendo (0 = ninguna): pasa a las recientes. */
  activeId: number;
  onOpen: (id: number) => void;
  /** Sin esta función (p. ej. asistente) no se ofrece crear la ficha. */
  onCreate?: (name: string) => void;
};

/** Buscador fijo de la cabecera: siempre visible en pantallas anchas, un toque en las angostas, ⌘K / Ctrl K / «/». */
export function PatientSearch({ patients, activeId, onOpen, onCreate }: Props) {
  const [query, setQuery] = useState(""), [listOpen, setListOpen] = useState(false), [panelOpen, setPanelOpen] = useState(false);
  const [index, setIndex] = useState(0), [recent, setRecent] = useState<number[]>([]), [mac, setMac] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
    try { const saved = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]"); if (Array.isArray(saved)) setRecent(saved.filter((id): id is number => Number.isSafeInteger(id))); } catch { /* sin almacenamiento */ }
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
  }, [mac, reveal]);

  const typed = query.trim();
  const results = typed
    ? searchPatients(patients, typed)
    : recent.filter(id => id !== activeId).flatMap(id => patients.find(patient => patient.id === id) ?? []);
  const canCreate = Boolean(onCreate && typed.length >= 3 && !results.length && !/\d/.test(typed));
  const active = Math.min(index, Math.max(0, results.length - 1));

  const choose = (id: number) => {
    setQuery(""); close(); input.current?.blur();
    onOpen(id);
    window.scrollTo({ top: 0 });
  };
  const create = () => { const name = typed; setQuery(""); close(); input.current?.blur(); onCreate?.(name); };

  return <div ref={root} className="ml-auto mr-1 shrink-0 xl:mx-4 xl:min-w-[16rem] xl:max-w-md xl:flex-1 xl:shrink" data-testid="patient-search"
    onBlur={event => { if (!root.current?.contains(event.relatedTarget as Node | null)) close(); }}>
    <button type="button" className="flex size-10 items-center justify-center rounded-lg border border-[#dddbe6] bg-white text-[#473a6d] hover:border-[#9d93c4] xl:hidden" aria-label="Buscar paciente" aria-expanded={panelOpen} onClick={() => (panelOpen ? close() : reveal())} data-testid="patient-search-toggle"><Search className="size-5" /></button>
    <div className={`${panelOpen ? "absolute inset-x-0 top-[76px] z-30 border-b border-[#dddbe6] bg-white p-3 shadow-lg" : "hidden"} xl:relative xl:inset-auto xl:block xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none`}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#8b8ca3]" aria-hidden="true" />
        <input ref={input} type="text" role="combobox" aria-label="Buscar paciente por nombre, RUT o teléfono" aria-expanded={listOpen} aria-controls="patient-search-list" aria-autocomplete="list"
          aria-activedescendant={listOpen && results[active] ? `patient-search-${results[active].id}` : undefined}
          placeholder="Buscar paciente: nombre o RUT" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          className="h-11 w-full rounded-xl border border-[#d2d4df] bg-white pl-10 pr-16 text-base text-[#35343f] outline-none focus:border-[#473a6d] focus:ring-2 focus:ring-[#473a6d]/20 md:text-sm"
          value={query}
          onFocus={() => setListOpen(true)}
          onClick={() => setListOpen(true)}
          onChange={event => { setQuery(event.target.value); setIndex(0); setListOpen(true); }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault(); setListOpen(true);
              if (results.length) setIndex((active + (event.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (results[active]) choose(results[active].id); else if (canCreate) create();
            } else if (event.key === "Escape") {
              event.preventDefault();
              if (query) setQuery(""); else { close(); input.current?.blur(); }
            }
          }} />
        {query ? <button type="button" className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#6b6a7c] hover:bg-[#efeef4]" aria-label="Borrar la búsqueda" onMouseDown={event => event.preventDefault()} onClick={() => { setQuery(""); input.current?.focus(); }}><X className="size-4" /></button>
          : <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-[#dddbe6] bg-[#f7f6fa] px-1.5 py-0.5 font-sans text-[11px] text-[#6b6a7c] md:block" aria-hidden="true">{mac ? "⌘ K" : "Ctrl K"}</kbd>}
        {listOpen && (typed || results.length > 0) && <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-[60dvh] overflow-y-auto rounded-xl border border-[#dddbe6] bg-white p-1 shadow-xl" onMouseDown={event => event.preventDefault()}>
          {!typed && <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#6b6a7c]">Fichas recientes</p>}
          <ul id="patient-search-list" role="listbox" aria-label={typed ? "Pacientes encontrados" : "Fichas recientes"}>
            {results.map((patient, position) => <li key={patient.id} id={`patient-search-${patient.id}`} role="option" aria-selected={position === active}>
              <button type="button" tabIndex={-1} className={`flex min-h-11 w-full flex-wrap items-center gap-x-2 rounded-lg px-3 py-2 text-left text-sm ${position === active ? "bg-[#e6e4ee]" : "hover:bg-[#f3f2f6]"}`} onMouseEnter={() => setIndex(position)} onClick={() => choose(patient.id)}>
                <span className="font-semibold text-[#35343f]">{patient.name}</span>
                {patient.rut ? <span className="text-xs text-[#6b6a7c]">{displayDocument(patient.rut)}</span> : null}
              </button>
            </li>)}
          </ul>
          {typed && !results.length && <p className="px-3 py-2 text-sm text-[#6b6a7c]" role="status">No hay pacientes que coincidan.</p>}
          {canCreate && <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[#473a6d] hover:bg-[#f3f2f6]" onClick={create}><Plus className="size-4" />Crear paciente «{typed}»</button>}
        </div>}
      </div>
    </div>
  </div>;
}
