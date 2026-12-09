"use client";
/**
 * Riel vertical de herramientas pegado a cada evolución: las acciones más usadas, apiladas, con etiquetas mínimas.
 * La evolución más reciente lo muestra completo; las anteriores, plegado en un solo botón para no recargar la ficha.
 */
import { useState } from "react";
import { CircleHelp, Camera, CalendarClock, CalendarPlus, CheckCircle2, ChevronDown, ClipboardCheck, ClipboardList, Ellipsis, FileText, FlaskConical, Calculator, Mic, MessageCircle, Pill, ScrollText, Wallet } from "lucide-react";
import type { ClinicalDocumentKind } from "@/lib/clinical-documents";

export type RailActions = {
  onDictate?: () => void;
  onBudget?: () => void;
  onMarkDone?: () => void;
  onCharge?: () => void;
  onControl?: () => void;
  onAppointment?: () => void;
  whatsappHref?: string | null;
  /** Abre Documentación con el tipo elegido en el árbol de documentos. */
  onDocument?: (kind: ClinicalDocumentKind) => void;
  /** Abre «Productos» de la ficha: foto de la etiqueta de un implante, injerto, membrana… para dejar su trazabilidad. */
  onProduct?: () => void;
};

const TOOL = "flex min-h-11 w-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[#594775] hover:bg-[#f6efe8] active:bg-[#eee7e0] focus-visible:outline-2 focus-visible:outline-[#594775]";
/** Árbol de documentos: cada tipo con su color (mismos que Documentación). */
const DOCUMENT_TREE: Array<{ kind: ClinicalDocumentKind; label: string; icon: typeof Pill; tint: string; color: string }> = [
  { kind: "receta", label: "Receta", icon: Pill, tint: "bg-[#dff0fc]", color: "text-[#4aa3d8]" },
  { kind: "receta_magistral", label: "Magistral", icon: FlaskConical, tint: "bg-[#e6f9fe]", color: "text-[#4cc3e3]" },
  { kind: "orden", label: "Orden", icon: ClipboardList, tint: "bg-[#e6dcd3]", color: "text-[#413580]" },
  { kind: "certificado", label: "Certificado", icon: ClipboardCheck, tint: "bg-[#f1ebe5]", color: "text-[#8171d5]" },
  { kind: "consentimiento", label: "Consent.", icon: ScrollText, tint: "bg-[#fbeed5]", color: "text-[#d68a1c]" },
];
/** Curva de resorte suave (estilo Apple): arranque rápido y frenado largo. */
const SPRING = "duration-[550ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none motion-reduce:duration-0";
const LABEL = "text-center text-[9px] font-medium leading-none tracking-tight text-[#646072]";

/** Qué hace cada botón, en palabras simples (globo al pasar el mouse/enfocar y lista del botón «Ayuda»). */
const HELP: Record<string, { title: string; text: string }> = {
  dictar: { title: "Esta sesión", text: "Dictas y lo nuevo se SUMA a esta misma atención. No crea otro registro ni reemplaza lo ya guardado. Para otra sesión usa «Dictar nueva sesión», arriba." },
  presupuestar: { title: "Presup.", text: "Arma un presupuesto nuevo con lo de esta evolución (diagnóstico y pieza): qué se hará y cuánto costará. No cobra ni mueve dinero." },
  realizado: { title: "Realizado", text: "Marca como terminadas las prestaciones ya presupuestadas de esta pieza (te pide confirmar). Solo cambia el avance del tratamiento; no registra dinero." },
  cobrar: { title: "Cobrar", text: "Registra un pago o abono del paciente contra el presupuesto de esta pieza. Presup. es el precio del plan; Cobrar es el dinero que entra." },
  control: { title: "Control", text: "Programa un control de seguimiento de esta evolución (por ejemplo, revisar en 7 días)." },
  cita: { title: "Cita", text: "Agenda una nueva hora para este paciente en la Agenda, con esta evolución como motivo." },
  whatsapp: { title: "WhatsApp", text: "Abre WhatsApp con el teléfono del paciente. Tú escribes y envías el mensaje." },
  documento: { title: "Documento", text: "Receta, receta magistral, orden, certificado o consentimiento, ya con los datos de esta evolución. «Producto»: foto de la etiqueta de un implante o injerto para dejar su trazabilidad." },
};
const TIP = "pointer-events-none absolute right-full top-1/2 z-30 mr-2 w-56 -translate-y-1/2 rounded-lg bg-[#3a2e4c] px-3 py-2 text-left text-xs font-normal leading-snug text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100 motion-reduce:transition-none";
const Tip = ({ id }: { id: string }) => <span role="tooltip" className={TIP}><strong className="block text-[11px]">{HELP[id].title}</strong>{HELP[id].text}</span>;

export function EvolutionRail({ actions }: { actions: RailActions; latest?: boolean }) {
  const [open, setOpen] = useState(true);
  const [docsOpen, setDocsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const tools: Array<{ key: string; label: string; icon: typeof Mic; run?: () => void; href?: string | null }> = [
    { key: "dictar", label: "Esta sesión", icon: Mic, run: actions.onDictate },
    { key: "presupuestar", label: "Presup.", icon: Calculator, run: actions.onBudget },
    { key: "realizado", label: "Realizado", icon: CheckCircle2, run: actions.onMarkDone },
    { key: "cobrar", label: "Cobrar", icon: Wallet, run: actions.onCharge },
    { key: "control", label: "Control", icon: CalendarClock, run: actions.onControl },
    { key: "cita", label: "Cita", icon: CalendarPlus, run: actions.onAppointment },
    { key: "whatsapp", label: "WhatsApp", icon: MessageCircle, href: actions.whatsappHref },
  ].filter(tool => tool.run || tool.href);
  if (!open) return <div className="sticky top-36 self-start"><button type="button" className={TOOL} onClick={() => setOpen(true)} aria-label="Herramientas de esta evolución" data-testid="rail-expand"><Ellipsis className="size-4" aria-hidden="true" /><span className={LABEL}>Más</span></button></div>;
  return <nav aria-label="Herramientas de la evolución" className="sticky top-36 flex flex-col items-center gap-0.5 self-start rounded-xl border border-[#efe9e3] bg-white/95 p-0.5 shadow-sm" data-testid="evolution-rail">
    {tools.map(tool => {
      const Icon = tool.icon;
      const inner = <><Icon className="size-[18px]" aria-hidden="true" /><span className={LABEL}>{tool.label}</span></>;
      const help = HELP[tool.key];
      return <div key={tool.key} className="group/tip relative">
        {tool.href
          ? <a href={tool.href} target="_blank" rel="noopener noreferrer" className={TOOL} aria-label={`${help.title}: ${help.text}`} data-testid={`rail-${tool.key}`}>{inner}</a>
          : <button type="button" className={TOOL} onClick={tool.run} data-live-human-only={["presupuestar", "realizado", "cobrar"].includes(tool.key) ? true : undefined} aria-label={`${help.title}: ${help.text}`} data-testid={`rail-${tool.key}`}>{inner}</button>}
        <Tip id={tool.key} />
      </div>;
    })}
    {(actions.onDocument || actions.onProduct) && <div className="flex w-full flex-col items-center" data-testid="rail-documento-grupo">
      <div className="group/tip relative">
        <button type="button" className={`${TOOL} ${docsOpen ? "bg-[#f6efe8]" : ""}`} onClick={() => setDocsOpen(value => !value)} aria-expanded={docsOpen} aria-controls="rail-documentos-arbol" aria-label={`${HELP.documento.title}: ${HELP.documento.text}`} data-testid="rail-documento">
          <span className="relative"><FileText className="size-[18px]" aria-hidden="true" /><ChevronDown className={`absolute -right-2.5 -bottom-1 size-3 transition-transform ${SPRING} ${docsOpen ? "rotate-180" : ""}`} aria-hidden="true" /></span>
          <span className={LABEL}>Documento</span>
        </button>
        <Tip id="documento" />
      </div>
      <div id="rail-documentos-arbol" className={`grid w-full transition-[grid-template-rows,opacity] ${SPRING} ${docsOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`} data-testid="rail-documentos-arbol" data-open={docsOpen ? "true" : "false"} inert={!docsOpen}>
        <ul className="relative ml-1.5 min-h-0 overflow-hidden border-l border-[#e8ded5] pl-1" aria-label="Tipos de documento">
          {(actions.onDocument ? DOCUMENT_TREE : []).map((item, index) => {
            const Icon = item.icon;
            return <li key={item.kind} className={`transition-[opacity,transform] ${SPRING} ${docsOpen ? "translate-y-0 scale-100 opacity-100" : "-translate-y-2 scale-90 opacity-0"}`} style={{ transitionDelay: docsOpen ? `${index * 45}ms` : "0ms" }}>
              <button type="button" className="group flex min-h-11 w-[2.65rem] flex-col items-center justify-center gap-0.5 rounded-lg text-[#594775] hover:bg-[#f9f5f0] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#594775] motion-safe:transition-transform" onClick={() => { setDocsOpen(false); actions.onDocument?.(item.kind); }} title={`${item.label}: crea este documento con los datos de la evolución`} data-testid={`rail-doc-${item.kind}`}>
                <span className={`flex size-7 items-center justify-center rounded-full ${item.tint} ${item.color} shadow-[inset_0_0_0_1px_rgba(255,255,255,.6)]`}><Icon className="size-4" aria-hidden="true" /></span>
                <span className={LABEL}>{item.label}</span>
              </button>
            </li>;
          })}
          {actions.onProduct && <li className={`transition-[opacity,transform] ${SPRING} ${docsOpen ? "translate-y-0 scale-100 opacity-100" : "-translate-y-2 scale-90 opacity-0"}`} style={{ transitionDelay: docsOpen ? `${DOCUMENT_TREE.length * 45}ms` : "0ms" }}>
            <button type="button" className="group flex min-h-11 w-[2.65rem] flex-col items-center justify-center gap-0.5 rounded-lg text-[#594775] hover:bg-[#f9f5f0] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#594775] motion-safe:transition-transform" onClick={() => { setDocsOpen(false); actions.onProduct?.(); }} data-testid="rail-producto" aria-label="Registrar un producto: tomar foto de su etiqueta">
              <span className="flex size-7 items-center justify-center rounded-full bg-[#e0f5ea] text-[#2f9e6e] shadow-[inset_0_0_0_1px_rgba(255,255,255,.6)]"><Camera className="size-4" aria-hidden="true" /></span>
              <span className={LABEL}>Producto</span>
            </button>
          </li>}
        </ul>
      </div>
    </div>}
    <div className="relative w-full border-t border-[#f5ede6] pt-0.5">
      <button type="button" className={`${TOOL} ${helpOpen ? "bg-[#f6efe8]" : ""}`} onClick={() => setHelpOpen(value => !value)} aria-expanded={helpOpen} aria-label="Ayuda: qué hace cada botón" data-testid="rail-ayuda">
        <CircleHelp className="size-[18px]" aria-hidden="true" /><span className={LABEL}>Ayuda</span>
      </button>
      {helpOpen && <div role="dialog" aria-label="Qué hace cada botón" className="absolute right-full bottom-0 z-30 mr-2 w-72 rounded-xl border border-[#e8ded5] bg-white p-3 text-left shadow-xl" data-testid="rail-ayuda-panel">
        <p className="text-xs font-semibold text-[#594775]">Qué hace cada botón</p>
        <ul className="mt-2 space-y-2">
          {Object.entries(HELP).map(([key, item]) => <li key={key} className="text-xs leading-snug text-[#4b3f5e]"><strong>{item.title}:</strong> {item.text}</li>)}
        </ul>
        <button type="button" className="mt-2 text-xs font-semibold text-[#594775] underline" onClick={() => setHelpOpen(false)}>Cerrar</button>
      </div>}
    </div>
  </nav>;
}
