"use client";

import { useState } from "react";
import { CONSENT_SPECIALTIES, consentTemplatesOf, consentTemplateContent, type ConsentTemplate } from "@/lib/consent-templates";

/** Elige una especialidad y un procedimiento para rellenar el consentimiento. Todo queda editable antes de guardar. */
export function ConsentTemplatePicker({ onPick }: { onPick: (content: ReturnType<typeof consentTemplateContent>, template: ConsentTemplate) => void }) {
  const [specialty, setSpecialty] = useState("");
  const [pickedId, setPickedId] = useState("");
  const templates = specialty ? consentTemplatesOf(specialty) : [];
  return <section className="mt-4 rounded-xl border border-[#efe9e3] bg-[#fdfaf8] p-3" data-testid="consent-templates">
    <h3 className="text-sm font-semibold text-[#37353e]">Parte desde una plantilla (opcional)</h3>
    <p className="mt-0.5 text-xs text-[#646072]">Elige la especialidad y el procedimiento: se llenan los campos y los puedes editar a tu gusto antes de guardar.</p>
    <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Especialidad">
      {CONSENT_SPECIALTIES.map(item => <button key={item} type="button" aria-pressed={specialty === item} onClick={() => { setSpecialty(item); setPickedId(""); }}
        className={`min-h-10 rounded-full border px-3 text-sm font-semibold ${specialty === item ? "border-[#594775] bg-[#594775] text-white" : "border-[#bbb6c9] bg-white text-[#594775] hover:bg-[#f9f4ef]"}`}>{item}</button>)}
    </div>
    {templates.length > 0 && !pickedId && <p className="mt-3 text-sm font-semibold text-[#594775]" data-testid="consent-template-hint">Ahora toca el procedimiento para llenar el consentimiento:</p>}
    {pickedId && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-2 text-sm font-semibold text-emerald-900" data-testid="consent-template-applied">Plantilla cargada. Revisa y edita los campos de abajo antes de guardar.</p>}
    {templates.length > 0 && <ul className="mt-2 space-y-2" aria-label="Procedimientos">
      {templates.map(template => <li key={template.id}>
        <button type="button" data-testid={`consent-template-${template.id}`} onClick={() => { setPickedId(template.id); onPick(consentTemplateContent(template), template); window.setTimeout(() => document.getElementById("consent-procedimiento")?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }}
          className={`min-h-11 w-full rounded-lg border px-3 py-2 text-left text-sm ${pickedId === template.id ? "border-[#594775] bg-[#f6efe9] font-semibold" : "border-[#eee7e0] bg-white hover:bg-[#f9f4ef]"}`}>{template.procedure}</button>
      </li>)}
    </ul>}
  </section>;
}
