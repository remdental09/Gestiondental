"use client";

import { ChevronRight, Clock3 } from "lucide-react";
import { displayDocument } from "@/lib/patient-document";
import { parseRecentPatientIds, RECENT_PATIENTS_KEY, type SearchablePatient } from "@/lib/patient-search";
import { useEffect, useState } from "react";

export function RecentPatientsDropdown({
  patients,
  query,
  open,
  onOpen,
}: {
  patients: SearchablePatient[];
  query: string;
  open: boolean;
  onOpen: (id: number) => void;
}) {
  const [recentIds, setRecentIds] = useState<number[]>([]);

  useEffect(() => {
    if (!open || query.trim()) return;
    try {
      setRecentIds(parseRecentPatientIds(window.localStorage.getItem(RECENT_PATIENTS_KEY)));
    } catch { setRecentIds([]); }
  }, [open, query]);

  const recent = recentIds.flatMap(id => {
    const patient = patients.find(item => item.id === id);
    return patient ? [patient] : [];
  });
  if (!open || query.trim() || !recent.length) return null;

  return <div className="absolute inset-x-0 top-full z-30 mt-1 max-h-[60dvh] overflow-y-auto rounded-xl border border-[#dddbe6] bg-white p-1 shadow-xl" data-testid="recent-patients-dropdown">
    <p className="flex items-center gap-2 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#6b6a7c]"><Clock3 className="size-3.5" aria-hidden="true"/>Fichas recientes</p>
    <ul role="listbox" aria-label="Fichas recientes">
      {recent.map(patient => <li key={patient.id} role="option">
        <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => onOpen(patient.id)} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-[#f3f2f6] focus-visible:bg-[#e6e4ee] focus-visible:outline-none" data-testid={`recent-patient-${patient.id}`}>
          <span className="min-w-0 flex-1 truncate font-semibold text-[#35343f]">{patient.name}</span>
          {patient.rut && <span className="shrink-0 text-xs text-[#6b6a7c]">{displayDocument(patient.rut)}</span>}
          <ChevronRight className="size-4 shrink-0 text-[#8b8ca3]" aria-hidden="true"/>
        </button>
      </li>)}
    </ul>
  </div>;
}
