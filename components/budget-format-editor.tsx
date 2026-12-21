"use client";

import { CLINIC_PLACEMENTS, PALETTES, type BudgetClinicData, type BudgetFormat, type NamePosition, type PaletteKey } from "@/lib/budget-format";

const POSITIONS: Array<{ key: NamePosition; label: string; hint: string }> = [
  { key: "ambos", label: "Arriba y en la firma", hint: "Cabecera y bloque de firma" },
  { key: "cabecera", label: "Solo arriba", hint: "En la cabecera, junto a la clínica" },
  { key: "firma", label: "Solo en la firma", hint: "Al pie, sobre la línea de firma" },
];

/** Controles del diseño del PDF (colores, nombre, datos, condiciones). Los usan Configuración y la vista previa del presupuesto. */
export function BudgetFormatEditor({ format, onChange, logo, profileClinic, hasHabilitacionQr }: { format: BudgetFormat; onChange: (next: BudgetFormat) => void; logo: { has: boolean; embeddable: boolean }; profileClinic?: BudgetClinicData | null; hasHabilitacionQr?: boolean }) {
  const set = (patch: Partial<BudgetFormat>) => onChange({ ...format, ...patch });
  const pickPalette = (palette: PaletteKey) => set(palette === "propio" ? { palette } : { palette, primary: PALETTES[palette].primary, accent: PALETTES[palette].accent });
  const check = (key: "showRut" | "showSpecialty" | "showTitles" | "showLogo" | "showHabilitacionQr" | "showChile" | "keepDefaultNotes", label: string, disabled = false) =>
    <label className={"flex items-center gap-2 text-sm " + (disabled ? "text-[#a5a4b0]" : "text-[#37353e]")}><input type="checkbox" className="size-4 accent-[#594775]" checked={format[key] && !disabled} disabled={disabled} onChange={e => set({ [key]: e.target.checked })}/>{label}</label>;
  const setClinic = (patch: Partial<BudgetClinicData>) => set({ clinic: { ...format.clinic, ...patch } });
  const hasProfile = Boolean(profileClinic && Object.values(profileClinic).some(Boolean));
  const field = (key: keyof BudgetClinicData, label: string, max: number, placeholder: string, wide = false) =>
    <label className={"block text-sm text-[#37353e] " + (wide ? "sm:col-span-2" : "")}>{label}
      <input maxLength={max} value={format.clinic[key]} onChange={e => setClinic({ [key]: e.target.value })} placeholder={placeholder} inputMode={key === "phone" ? "tel" : key === "email" ? "email" : undefined} className="mt-1 block min-h-10 w-full rounded-lg border border-[#dfd8d2] bg-white px-3 text-base sm:text-sm" data-testid={`clinic-${key}`}/>
    </label>;
  return <div className="space-y-5">
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-[#37353e]">Colores</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(PALETTES) as Array<Exclude<PaletteKey, "propio">>).map(key => <button key={key} type="button" aria-pressed={format.palette === key} onClick={() => pickPalette(key)} className={"flex items-center gap-2 rounded-lg border px-3 py-2 text-sm " + (format.palette === key ? "border-[#594775] ring-2 ring-[#594775]/30" : "border-[#e9e0d8] hover:bg-[#fbf8f5]")}>
          <span className="flex"><span className="size-5 rounded-l border border-black/10" style={{ background: PALETTES[key].primary }}/><span className="size-5 rounded-r" style={{ background: PALETTES[key].accent }}/></span>{PALETTES[key].label}
        </button>)}
        <button type="button" aria-pressed={format.palette === "propio"} onClick={() => pickPalette("propio")} className={"rounded-lg border px-3 py-2 text-sm " + (format.palette === "propio" ? "border-[#594775] ring-2 ring-[#594775]/30" : "border-[#e9e0d8] hover:bg-[#fbf8f5]")}>Colores propios</button>
      </div>
      {format.palette === "blanco" && <p className="text-xs text-[#6e6b7b]">Fondo blanco, texto oscuro y líneas finas para imprimir con menos tinta. El logo y la firma conservan su imagen original.</p>}
      {format.palette === "propio" && <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">Principal (cabecera)<input type="color" value={format.primary} onChange={e => set({ primary: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-[#e9e0d8]"/></label>
        <label className="flex items-center gap-2">Acento (líneas)<input type="color" value={format.accent} onChange={e => set({ accent: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-[#e9e0d8]"/></label>
        <span className="text-xs text-[#6e6b7b]">El principal debe ser oscuro: lleva texto blanco encima.</span>
      </div>}
      <div className="overflow-hidden rounded-lg border border-[#e9e0d8]" aria-hidden="true">
        <div className="flex items-center justify-between px-4 py-3" style={{ background: format.primary, color: format.palette === "blanco" ? "#000000" : "#ffffff" }}><span className="font-semibold">Tu clínica</span><span className="text-xs opacity-80">PRESUPUESTO DE TRATAMIENTO</span></div>
        <div style={{ height: format.palette === "blanco" ? 1 : 4, background: format.accent }}/>
      </div>
    </fieldset>

    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-[#37353e]">Dónde va tu nombre</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {POSITIONS.map(p => <label key={p.key} className={"cursor-pointer rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-[#594775]/40 " + (format.namePosition === p.key ? "border-[#594775] bg-[#f8f2ec]" : "border-[#e9e0d8]")}>
          <input type="radio" name="name-position" className="sr-only" checked={format.namePosition === p.key} onChange={() => set({ namePosition: p.key })}/>
          <span className="block font-medium text-[#37353e]">{p.label}</span><span className="text-xs text-[#6e6b7b]">{p.hint}</span>
        </label>)}
      </div>
    </fieldset>

    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-[#37353e]">Qué datos mostrar</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {check("showSpecialty", "Especialidad")}
        {check("showTitles", "Otros títulos (de tu perfil)")}
        {check("showRut", "RUT")}
        {check("showChile", "Numeración chilena junto a la FDI")}
        {check("showHabilitacionQr", "QR de la Superintendencia de Salud")}
        {check("showLogo", logo.has ? (logo.embeddable ? "Logo de la clínica" : "Logo de la clínica (súbelo en PNG o JPG para que salga en el PDF)") : "Logo de la clínica (agrégalo en el perfil de la clínica)", !logo.embeddable)}
      </div>
      {format.showHabilitacionQr && <p className="text-xs text-[#6e6b7b]">{hasHabilitacionQr === false ? "Para mostrar el QR, sube y aprueba tu certificado de inscripción en Habilitación para emitir recetas." : "El QR de habilitación se mostrará junto a la verificación del presupuesto cuando esté disponible."}</p>}
      <label className="block text-sm text-[#37353e]">N° de registro de prestador (opcional)
        <input maxLength={60} value={format.registry} onChange={e => set({ registry: e.target.value })} placeholder="Ej.: 123456 (Superintendencia de Salud)" className="mt-1 block min-h-10 w-full rounded-lg border border-[#dfd8d2] bg-white px-3 text-base sm:text-sm"/>
      </label>
    </fieldset>


    <fieldset className="space-y-3" data-testid="clinic-data">
      <legend className="text-sm font-semibold text-[#37353e]">Datos de tu clínica</legend>
      <p className="text-xs text-[#6e6b7b]">Son los de tu consulta: salen en tus presupuestos. En una clínica donde eres invitado salen los datos de esa clínica, en el lugar que elijas aquí. Deja en blanco lo que no quieras mostrar; si escribes el nombre, reemplaza al de arriba.</p>
      {hasProfile && <button type="button" onClick={() => set({ clinic: { ...format.clinic, ...Object.fromEntries(Object.entries(profileClinic!).filter(([, value]) => value)) } })} className="rounded-lg border border-[#bcb7d0] px-3 py-1.5 text-sm text-[#594775] hover:bg-[#fbf8f5]">Usar los datos del perfil de la clínica</button>}
      <div className="grid gap-2 sm:grid-cols-2">
        {field("name", "Nombre de la clínica", 60, "Ej.: Centro Dental Viña Norte")}
        {field("rut", "RUT de la clínica", 20, "Ej.: 76.123.456-7")}
        {field("address", "Dirección", 120, "Ej.: Av. Libertad 1234, of. 502", true)}
        {field("city", "Ciudad o comuna", 60, "Ej.: Viña del Mar")}
        {field("phone", "Teléfono", 40, "Ej.: +56 9 1234 5678")}
        {field("email", "Correo", 120, "Ej.: contacto@clinica.cl")}
        {field("web", "Sitio web", 80, "Ej.: www.clinica.cl")}
      </div>
      <div role="radiogroup" aria-label="Dónde van los datos de la clínica" className="grid gap-2 sm:grid-cols-2">
        {CLINIC_PLACEMENTS.map(p => <label key={p.key} className={"cursor-pointer rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-[#594775]/40 " + (format.clinicPlacement === p.key ? "border-[#594775] bg-[#f8f2ec]" : "border-[#e9e0d8]")}>
          <input type="radio" name="clinic-placement" className="sr-only" checked={format.clinicPlacement === p.key} onChange={() => set({ clinicPlacement: p.key })}/>
          <span className="block font-medium text-[#37353e]">{p.label}</span><span className="text-xs text-[#6e6b7b]">{p.hint}</span>
        </label>)}
      </div>
    </fieldset>

    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-[#37353e]">Condiciones al pie</legend>
      {check("keepDefaultNotes", "Incluir las condiciones generales (valores en CLP, presupuesto informativo, plan modificable)")}
      <textarea rows={4} maxLength={600} value={format.note} onChange={e => set({ note: e.target.value })} placeholder={"Una por línea. Ej.:\nPresupuesto válido por 30 días.\nFormas de pago: efectivo, transferencia o tarjeta.\nImplantes con garantía de 5 años."} className="block w-full rounded-lg border border-[#dfd8d2] bg-white p-3 text-base sm:text-sm" data-testid="format-note"/>
    </fieldset>
  </div>;
}
