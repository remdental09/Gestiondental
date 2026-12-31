"use client";

import { TitleSelect } from "@/components/professional-title";
import { useEffect, useRef, useState } from "react";
import { BookA, CreditCard, PenLine, ShieldCheck, Stamp, UserRound, X } from "lucide-react";
import { PersonalGlossaryPanel } from "@/components/personal-glossary-panel";
import { SignatureEditor } from "@/components/signature-editor";
import { PrestadorPanel } from "@/components/prestador-card";
import { PaymentLinksSettings, usePaymentLinks } from "@/components/payment-links-settings";
import { COUNTRIES, DEFAULT_TITLE, SPECIALTIES, asProfessionalTitle, checkProfile, displayName, type ProfessionalTitle, formatDocument, professionalDocumentTypeOf, type ClinicianProfile, type ProfessionalDocumentType } from "@/lib/clinician-profile";

/** Atajos de «Mi perfil»: cada botón lleva a su bloque, para saber qué hay que configurar sin recorrer todo el formulario. */
const PROFILE_SHORTCUTS = [
  { id: "perfil-datos", label: "Mis datos", icon: UserRound },
  { id: "perfil-firma", label: "Firma", icon: PenLine },
  { id: "perfil-timbre", label: "Timbre", icon: Stamp },
  { id: "perfil-habilitacion", label: "Habilitación", icon: ShieldCheck },
  { id: "perfil-pagos", label: "Pagos", icon: CreditCard },
  { id: "perfil-glosario", label: "Mi glosario", icon: BookA },
] as const;

const field = "mt-1 block min-h-11 w-full rounded-lg border border-[#dfd8d2] bg-white px-3 text-base text-[#37353e] focus-visible:outline-2 focus-visible:outline-[#594775]";

/** «Mi perfil»: el profesional corrige sus datos o suma un título. Queda ligado al correo con el que ingresó; el correo no se edita aquí. */
export function ProfileDialog({ email, onClose, onSaved }: { email: string; onClose: () => void; onSaved: (profile: ClinicianProfile) => void }) {
  const [form, setForm] = useState({ firstName: "", lastName: "", rut: "", specialty: "", extraTitles: "", clinicName: "", country: "Chile", title: DEFAULT_TITLE as ProfessionalTitle, documentType: "rut" as ProfessionalDocumentType });
  const [original, setOriginal] = useState<typeof form | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(""), [saving, setSaving] = useState(false), [done, setDone] = useState("");
  const firstRef = useRef<HTMLInputElement | null>(null);
  const paymentLinks = usePaymentLinks();
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  const set = (key: keyof typeof form) => (value: string) => { setForm(current => ({ ...current, [key]: value })); setDone(""); };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch("/api/profile", { cache: "no-store" });
        const data = await response.json() as { profile?: ClinicianProfile | null; error?: string };
        if (!response.ok) throw new Error(data.error || "No se pudo leer tu perfil.");
        const loaded = { firstName: data.profile?.firstName ?? "", lastName: data.profile?.lastName ?? "", rut: data.profile?.rut ?? "", specialty: data.profile?.specialty ?? "", extraTitles: data.profile?.extraTitles ?? "", clinicName: data.profile?.clinicName ?? "", country: data.profile?.country || "Chile", title: asProfessionalTitle(data.profile?.title), documentType: professionalDocumentTypeOf(data.profile?.rut) };
        if (active) { setForm(loaded); setOriginal(loaded); setLoading(false); setTimeout(() => firstRef.current?.focus(), 0); }
      } catch (e) { if (active) { setError(e instanceof Error ? e.message : "No se pudo leer tu perfil."); setLoading(false); } }
    })();
    return () => { active = false; };
  }, []);
  // Mientras «Mi perfil» está abierto, la página de atrás no se desplaza (la rueda mueve solo la ventana).
  useEffect(() => {
    const html = document.documentElement, previous = html.style.overflow;
    html.style.overflow = "hidden";
    return () => { html.style.overflow = previous; };
  }, []);
  const changed = Boolean(original) && (Object.keys(form) as Array<keyof typeof form>).some(key => form[key] !== original![key]);
  const attemptClose = () => { if (changed && !window.confirm("Hay cambios sin guardar. ¿Cerrar y descartarlos?")) return; onClose(); };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") attemptClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });


  async function submit(event: React.FormEvent) {
    event.preventDefault();
    // Sin cambios en los datos: no hay nada que enviar (la firma y el certificado se guardan solos).
    if (!changed) { setError(""); setDone("Tus datos ya están guardados. La firma se guarda con su botón «Guardar» y el certificado de habilitación al subirlo."); return; }
    const checked = checkProfile(form);
    if (!checked.ok) { setError(checked.error); return; }
    const before = original, after = checked.profile;
    const renamed = before && (before.firstName !== after.firstName || before.lastName !== after.lastName || before.rut !== after.rut);
    if (renamed && !window.confirm(`¿Guardar el cambio de nombre o documento?\n\nSe mostrará como ${displayName(after)}, documento ${after.rut}.`)) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const data = await response.json().catch(() => ({})) as { error?: string; profile?: ClinicianProfile };
      if (!response.ok || !data.profile) { setError(data.error || "No se pudo guardar. Inténtalo de nuevo."); return; }
      const saved = { firstName: data.profile.firstName, lastName: data.profile.lastName, rut: data.profile.rut, specialty: data.profile.specialty, extraTitles: data.profile.extraTitles ?? "", clinicName: data.profile.clinicName ?? "", country: data.profile.country || "Chile", title: asProfessionalTitle(data.profile.title), documentType: professionalDocumentTypeOf(data.profile.rut) };
      setForm(saved); setOriginal(saved); setDone("Perfil actualizado.");
      onSaved(data.profile);
    } catch { setError("No se pudo conectar. Revisa tu conexión e inténtalo de nuevo."); }
    finally { setSaving(false); }
  }

  // La ventana tiene altura fija (la pantalla menos un margen) y se desplaza por dentro: la cabecera con «Cerrar» queda siempre a la vista,
  // se llega al principio y al final con la rueda o el dedo, y la página de atrás no se mueve mientras está abierta.
  return <div role="dialog" data-live-record="perfil enlaces_pago" data-live-editing aria-modal="true" aria-labelledby="perfil-titulo" data-back="confirma" className="fixed inset-0 z-50 flex items-center justify-center overscroll-none bg-[#38304a]/70 p-2 sm:p-4" data-testid="profile-dialog">
    <form onSubmit={submit} noValidate className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl md:max-w-3xl lg:max-w-5xl">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#efe9e3] px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
        <div><p className="text-xs font-bold uppercase tracking-wide text-[#594775]">Gestión Dental</p><h2 id="perfil-titulo" className="mt-1 text-2xl font-semibold text-[#37353e]">Mi perfil</h2></div>
        <button type="button" onClick={attemptClose} aria-label="Cerrar" className="rounded-lg p-2 text-[#5b5769] hover:bg-[#f8f2ed]"><X className="size-5" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-6" data-testid="profile-scroll">
      <div className="mt-3 rounded-lg border border-[#dfd8d2] bg-[#fbf8f5] p-3 text-sm text-[#4b3f5e]">
        <p>Correo de ingreso: <strong className="break-all">{email}</strong></p>
        <p className="mt-1 text-xs text-[#646072]">Tu ficha y tus pacientes están ligados a este correo. Puedes cambiar tus datos cuando quieras, pero para ver tu ficha siempre hay que ingresar con este correo.</p>
      </div>
      {loading ? <p className="mt-5 text-sm text-[#646072]" role="status">Cargando tu perfil…</p> : <>
        <nav aria-label="Qué puedes configurar aquí" data-testid="profile-shortcuts" className="z-10 -mx-4 mt-4 md:sticky md:top-0 border-y border-[#efe9e3] bg-white/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 sm:py-3">
          <p className="hidden text-xs font-semibold text-[#646072] sm:block">Aquí configuras tus datos, firma, timbre, habilitación, pagos y tu glosario del dictado. Toca para ir directo:</p>
          <div className="flex flex-wrap gap-2 sm:mt-2">
            {PROFILE_SHORTCUTS.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => goTo(id)} data-testid={`profile-go-${id.replace("perfil-", "")}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#dfd8d2] bg-[#fbf8f5] px-3 text-sm font-medium text-[#594775] hover:bg-[#f4ece5]"><Icon className="size-4" aria-hidden="true" />{label}</button>)}
          </div>
        </nav>
        <div id="perfil-datos" className="mt-5 grid scroll-mt-4 md:scroll-mt-28 gap-4 lg:grid-cols-2 lg:gap-x-6">
          <label className="text-sm font-medium text-[#37353e]">Título en tus documentos
            <TitleSelect className={field} value={form.title} onChange={title => { setForm(current => ({ ...current, title })); setDone(""); }}/>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium text-[#37353e]">Nombre<input ref={firstRef} className={field} autoComplete="given-name" value={form.firstName} onChange={e => set("firstName")(e.target.value)} /></label>
            <label className="text-sm font-medium text-[#37353e]">Apellido<input className={field} autoComplete="family-name" value={form.lastName} onChange={e => set("lastName")(e.target.value)} /></label>
          </div>
          <label className="text-sm font-medium text-[#37353e]">País
            <select className={field} value={form.country} onChange={(e) => { const country = e.target.value, documentType: ProfessionalDocumentType = country === "Chile" ? "rut" : "extranjero"; setForm((c) => ({ ...c, country, documentType, rut: formatDocument(c.rut, documentType) })); }} data-testid="professional-country">
              {COUNTRIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium text-[#37353e]">Tipo de documento
            <select className={field} value={form.documentType} onChange={(e) => setForm((c) => ({ ...c, documentType: e.target.value === "extranjero" ? "extranjero" : "rut", rut: formatDocument(c.rut, e.target.value === "extranjero" ? "extranjero" : "rut") }))} data-testid="professional-document-type">
              <option value="rut">RUT chileno</option>
              <option value="extranjero">Documento extranjero (DNI, cédula, DPI, pasaporte…)</option>
            </select>
          </label>
          <label className="text-sm font-medium text-[#37353e]">{form.documentType === "extranjero" ? "Número de documento" : "RUT"}<input className={field} inputMode="text" autoCapitalize="characters" autoComplete="off" placeholder={form.documentType === "extranjero" ? "Ej. 1-0234-0567, pasaporte…" : "12.345.678-5"} value={form.rut} onChange={e => set("rut")(e.target.value)} onBlur={() => set("rut")(formatDocument(form.rut, form.documentType))} data-testid="professional-document" /></label>
          <label className="text-sm font-medium text-[#37353e]">Especialidad principal
            <select className={field} value={form.specialty} onChange={e => set("specialty")(e.target.value)}>
              <option value="">Elige una opción</option>
              {SPECIALTIES.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
            <span className="mt-1 block text-xs font-normal text-[#646072]">Si obtuviste un nuevo título, cámbiala aquí o súmalo abajo.</span>
          </label>
          <label className="text-sm font-medium text-[#37353e]">Nombre de tu clínica o consulta <span className="font-normal text-[#6e6b7b]">(opcional)</span>
            <input className={field} maxLength={60} value={form.clinicName} onChange={e => set("clinicName")(e.target.value)} placeholder="Ej. Clínica Sonrisa Sur" data-testid="profile-clinic" />
            <span className="mt-1 block text-xs font-normal text-[#646072]">Se muestra arriba en el menú y en tus presupuestos. Vacío = «Gestión Dental».</span>
          </label>
          <label className="text-sm font-medium text-[#37353e] lg:col-span-2">Otros títulos o especialidades <span className="font-normal text-[#6e6b7b]">(opcional)</span>
            <textarea className={field + " min-h-20 py-2"} rows={2} maxLength={300} value={form.extraTitles} onChange={e => set("extraTitles")(e.target.value)} placeholder="Ej. Diplomado en implantología; magíster en…" />
          </label>
        </div>
        <div id="perfil-firma" className="mt-5 scroll-mt-4 md:scroll-mt-28 border-t border-[#efe9e3] pt-4"><SignatureEditor compact/></div>
        <div id="perfil-timbre" className="mt-5 scroll-mt-4 md:scroll-mt-28 border-t border-[#efe9e3] pt-4"><SignatureEditor kind="timbre" compact/></div>
        <div id="perfil-habilitacion" className="mt-5 scroll-mt-4 md:scroll-mt-28 border-t border-[#efe9e3] pt-4"><PrestadorPanel/></div>
        <div id="perfil-pagos" className="mt-5 scroll-mt-4 md:scroll-mt-28 border-t border-[#efe9e3] pt-4" data-testid="profile-payments"><PaymentLinksSettings links={paymentLinks} className="space-y-4"/></div>
        <div id="perfil-glosario" className="mt-5 scroll-mt-4 md:scroll-mt-28 border-t border-[#efe9e3] pt-4"><PersonalGlossaryPanel/></div>
        <p className="mt-3 text-xs text-[#6e6b7b]">Se mostrará como {form.firstName.trim() && form.lastName.trim() ? displayName(form) : `${form.title} Nombre Apellido`}.</p>
        {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {done && !error && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{done}</p>}
        <p className="mt-4 text-xs text-[#6e6b7b]" data-testid="profile-save-hint">{changed ? "Tienes cambios sin guardar en tus datos." : "«Guardar cambios» guarda tu nombre, RUT, especialidad y clínica. La firma y el timbre se guardan con su propio botón «Guardar», el certificado de habilitación al subirlo y cada link de pago con su botón «Guardar»."}</p>
        <div className="mt-3 flex gap-3">
          <button type="submit" disabled={saving} className="min-h-11 flex-1 rounded-lg bg-[#594775] px-4 text-base font-semibold text-white hover:bg-[#4b3b62] disabled:opacity-50" data-testid="profile-save">{saving ? "Guardando…" : "Guardar cambios"}</button>
          <button type="button" onClick={attemptClose} className="min-h-11 rounded-lg border border-[#dfd8d2] px-4 text-base font-medium text-[#5b5769] hover:bg-[#fbf8f5]">Cerrar</button>
        </div>
        <div className="mt-5 border-t border-[#efe9e3] pt-4" data-testid="logout-everywhere">
          <p className="text-xs text-[#6e6b7b]">¿Dejaste la sesión abierta en un computador ajeno? Esto la cierra en todos los equipos y vuelves a entrar aquí.</p>
          <a href="/auth/salir-todo" className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-[#dfd8d2] px-3 text-sm font-medium text-[#5b5769] hover:bg-[#fbf8f5]">Cerrar sesión en todos los equipos</a>
        </div>
      </>}
      </div>
    </form>
  </div>;
}
