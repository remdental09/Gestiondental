"use client";

import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Building2, Check, Copy, LogOut, Mail, MessageCircle, RefreshCw, Stethoscope, UserPlus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ClinicianProfile } from "@/lib/clinician-profile";

/** El diálogo de perfil (con firma y QR) se descarga solo cuando se abre. */
const ProfileDialog = lazy(() => import("@/components/profile-dialog").then(module => ({ default: module.ProfileDialog })));

type Role = "admin" | "dentista" | "recepcion" | "asistente";
const support = (role: string) => role === "recepcion" || role === "asistente";
const ROLE_OPTIONS: Array<[Role, string]> = [["recepcion", "Recepción"], ["asistente", "Asistente"], ["dentista", "Dentista colaborador"], ["admin", "Administrador"]];
/** Qué puede hacer cada rol (se aplica en el servidor; aquí solo se explica). */
const ROLE_HELP: Record<Role, string> = {
  recepcion: "Agenda completa, datos de contacto del paciente, presupuestos, pagos, controles y dashboard. No ve evoluciones, anamnesis, odontograma, imágenes ni recetas.",
  asistente: "Ve la agenda y marca llegó, en box y atendida; abre la ficha en lectura y sube imágenes. No escribe evoluciones, no cobra ni cambia la configuración.",
  dentista: "Atiende a los pacientes de la clínica; sus evoluciones quedan firmadas a su nombre.",
  admin: "Todo lo del dentista, y además invita y quita personas del equipo.",
};
type Member = { email: string; name: string; specialty: string; role: Role; roleLabel: string; status: "invitada" | "activa" | "revocada" | "rechazada" | "vencida"; invitedAt: string; acceptedAt: string | null; expiresAt: string; isMe: boolean };
type TeamState = {
  /** Puerta por la que se entró desde la portada. */
  entry: "personal" | "clinica";
  email: string;
  profileComplete: boolean;
  hasClinics: boolean;
  /** Tiene rol de recepción o asistente en alguna clínica: no se le ofrece una consulta propia. */
  supportOnly: boolean;
  /** Invitación por la que llegó con el enlace del correo: se acepta sola si el correo coincide. */
  link: { clinicId: string; email: string; clinicName: string; role: Role; roleLabel: string; match: boolean } | null;
  space: { name: string; role: "titular" | Role; roleLabel: string; inClinic: boolean; manage: boolean };
  spaces: Array<{ id: string; name: string; current: boolean }>;
  invitations: Array<{ clinicId: string; clinicName: string; invitedBy: string; role: Role; roleLabel: string; expiresAt: string }>;
  team: { titular: string; members: Member[] };
  reload?: boolean;
  error?: string;
  /** Resultado del correo automático de invitación (solo en la respuesta a invitar o renovar). */
  mail?: { sent: true; to: string; from: string } | { sent: false; to: string; reason: "sin-correo" | "error"; detail?: string };
  /** Enlace y mensaje de la invitación recién enviada (para WhatsApp o copiar). */
  inviteLink?: string;
  inviteText?: string;
};

const STATUS_LABEL: Record<Member["status"], string> = { invitada: "Invitación pendiente", activa: "Activo", revocada: "Sin acceso", rechazada: "Rechazó", vencida: "Invitación vencida" };
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" }).format(new Date(iso));

async function call(body: Record<string, unknown>): Promise<TeamState> {
  const response = await fetch("/api/equipo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({})) as TeamState;
  if (!response.ok) throw new Error(data.error || "No se pudo guardar el cambio.");
  return data;
}

function useTeam(prepareSpaceChange?:()=>false|(()=>void)) {
  const [state, setState] = useState<TeamState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/equipo", { cache: "no-store" })
      .then(async response => {
        const data = await response.json() as TeamState;
        if (!response.ok) throw new Error(data.error || "No se pudo leer el equipo.");
        if (live) { setState(data); setError(""); }
      })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : "No se pudo leer el equipo."); });
    return () => { live = false; };
  }, []);
  const act = useCallback(async (body: Record<string, unknown>) => {
    const completeSpaceChange=(body.action==="espacio"||body.action==="aceptar")?prepareSpaceChange?.():undefined;
    if(completeSpaceChange===false)return false;
    setBusy(true); setError("");
    try {
      const data = await call(body);
      // Cambió el espacio de trabajo: se recarga para leer las fichas del nuevo espacio.
      if (data.reload) { completeSpaceChange?.(); window.location.reload(); return true; }
      setState(data); return true;
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar el cambio."); return false; }
    finally { setBusy(false); }
  }, [prepareSpaceChange]);
  return { state, error, busy, act };
}

/**
 * Franja superior según la puerta de entrada:
 * - «Entrar a una clínica»: barra coral fija con el nombre de la clínica y el rol (para no confundir dónde se escribe),
 *   selector entre clínicas si hay varias y enlace a la consulta personal. Sin clínica activa, una pantalla que tapa
 *   la app y solo ofrece aceptar invitaciones o ir a la consulta personal.
 * - «Entrar a mi consulta»: invitaciones recibidas y, si ya pertenece a alguna clínica, el acceso a esa otra puerta.
 */
function InvitationCards({ state, busy, act, auto = null }: { state: TeamState; busy: boolean; act: (body: Record<string, unknown>) => Promise<boolean>; auto?: string | null }) {
  const [identify, setIdentify] = useState<string | null>(null);
  const [profileComplete, setProfileComplete] = useState(state.profileComplete);
  const [tried, setTried] = useState(false);
  // Aceptación automática (entró por el enlace del correo o por la puerta de la clínica con una sola invitación):
  // asistente y recepción entran sin más; un dentista sin perfil profesional primero lo completa y luego se acepta solo.
  const target = auto ? state.invitations.find(inv => inv.clinicId === auto) : undefined;
  useEffect(() => {
    if (!target || tried || busy) return;
    setTried(true);
    if (!profileComplete && !support(target.role)) setIdentify(target.clinicId);
    else void act({ action: "aceptar", clinicId: target.clinicId });
  }, [target, tried, busy, profileComplete, act]);
  return <>{state.invitations.map(inv => (
    <section key={inv.clinicId} className="flex flex-wrap items-center gap-3 rounded-xl border border-[#dbd2ca] bg-[#f8f2ec] p-4" aria-label="Invitación a una clínica" data-testid="clinic-invitation">
      <Building2 className="size-5 shrink-0 text-[#594775]" aria-hidden="true"/>
      <p className="min-w-0 flex-1 text-sm text-[#39304a]"><strong>{inv.invitedBy}</strong> te invitó a {support(inv.role) ? "trabajar en" : "atender pacientes de"} <strong>{inv.clinicName}</strong> como {inv.roleLabel.toLowerCase()}. Vence el {day(inv.expiresAt)}.</p>
      <div className="flex gap-2">
        {inv.clinicId === target?.clinicId && busy
          ? <span className="text-sm font-medium text-[#594775]" role="status" data-testid="auto-accepting">Entrando a la clínica…</span>
          : !profileComplete && !support(inv.role)
            ? <Button type="button" size="sm" disabled={busy} className="bg-[#594775] text-white hover:bg-[#4b3b62]" onClick={() => setIdentify(inv.clinicId)}>Identificarme</Button>
            : <Button type="button" size="sm" disabled={busy} className="bg-[#594775] text-white hover:bg-[#4b3b62]" onClick={() => act({ action: "aceptar", clinicId: inv.clinicId })} data-testid="accept-invitation"><Check className="mr-1.5 size-4"/>Aceptar</Button>}
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "rechazar", clinicId: inv.clinicId })}>Rechazar</Button>
      </div>
    </section>
  ))}{identify && <Suspense fallback={null}><ProfileDialog email={state.email} onClose={() => setIdentify(null)} onSaved={(_profile: ClinicianProfile) => {
    setProfileComplete(true);
    // Venía de la aceptación automática: con el perfil listo, entra a la clínica sin otro paso.
    if (identify === target?.clinicId) void act({ action: "aceptar", clinicId: identify });
  }}/></Suspense>}</>;
}

/** Entró con un correo distinto del invitado: se explica con cuál entrar, sin crear nada ni aceptar por error. */
function WrongEmail({ link, email }: { link: NonNullable<TeamState["link"]>; email: string }) {
  const again = `/invitacion?c=${encodeURIComponent(link.clinicId)}&e=${encodeURIComponent(link.email)}`;
  return (
    <div className="space-y-3" data-testid="invite-wrong-email">
      <p className="text-sm text-[#39304a]">La invitación de <strong>{link.clinicName}</strong> como {link.roleLabel.toLowerCase()} es para <strong className="break-all">{link.email}</strong>, pero entraste como <strong className="break-all">{email}</strong>.</p>
      <p className="text-sm text-[#646072]">Vuelve a entrar con el correo invitado. Si ese correo no es tuyo o no lo puedes abrir, pide que te inviten de nuevo con el correo correcto.</p>
      <a href={again} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#c95f35] px-4 text-sm font-semibold text-white hover:bg-[#b2522c]" data-testid="invite-switch-email"><Mail className="size-4"/>Entrar con {link.email}</a>
    </div>
  );
}

export function ClinicSpaceBar({prepareSpaceChange}:{prepareSpaceChange?:()=>false|(()=>void)}={}) {
  const { state, error, busy, act } = useTeam(prepareSpaceChange);
  if (!state) return null;
  const errorLine = error && <p role="alert" className="text-sm text-rose-800">{error}</p>;

  if (state.entry === "clinica" && !state.space.inClinic) {
    const wrongEmail = state.link && !state.link.match ? state.link : null;
    // Aceptación automática: la invitación del enlace del correo o, sin enlace, la única pendiente (entró por la puerta de la clínica).
    const auto = state.link?.match ? state.link.clinicId : state.invitations.length === 1 ? state.invitations[0].clinicId : null;
    // Recepción y asistentes no tienen consulta propia: no se les ofrece.
    const noPersonal = state.supportOnly || state.invitations.some(inv => support(inv.role)) || Boolean(state.link && support(state.link.role));
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="puerta-clinica" data-back="ignorar" className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#2b1d14]/75 p-4 sm:items-center" data-testid="clinic-entry-gate">
        <div className="my-6 w-full max-w-lg space-y-4 rounded-xl border-t-4 border-[#e07a50] bg-white p-6 shadow-xl">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#c95f35]"><Building2 className="size-4"/>Entrada de clínica</p>
          <h2 id="puerta-clinica" className="text-2xl font-semibold text-[#37353e]">{wrongEmail ? "Entraste con otro correo" : state.invitations.length ? (auto ? "Entrando a la clínica" : "Acepta la invitación para entrar") : "Aún no perteneces a ninguna clínica"}</h2>
          {wrongEmail
            ? <WrongEmail link={wrongEmail} email={state.email}/>
            : state.invitations.length
              ? <InvitationCards state={state} busy={busy} act={act} auto={auto}/>
              : <p className="text-sm text-[#646072]">Pide al administrador de la clínica que te invite con este mismo correo ({state.email}). Cuando llegue la invitación, pulsa «Aceptar invitación» en el correo.</p>}
          {errorLine}
          <div className="flex flex-wrap gap-2 pt-1">
            {!noPersonal && <a href="/auth/entrada?tipo=personal" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#e9e0d8] px-4 text-sm font-semibold text-[#594775] hover:bg-[#f8f2ec]" data-testid="gate-go-personal"><Stethoscope className="size-4"/>Ir a mi consulta</a>}
            <a href="/auth/salir" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium text-[#5b5769] hover:text-[#594775]"><LogOut className="size-4"/>Salir</a>
          </div>
        </div>
      </div>
    );
  }

  if (state.entry === "clinica") {
    const several = state.spaces.length > 1;
    return (
      <div className="mb-5 space-y-3" data-testid="clinic-space-bar">
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#f0b49a] bg-gradient-to-r from-[#fde7dc] to-[#fbeee8] px-4 py-3" data-testid="clinic-entry-badge">
          <Building2 className="size-5 shrink-0 text-[#c95f35]" aria-hidden="true"/>
          <p className="min-w-0 flex-1 text-sm text-[#5a2a16]" data-testid="connected-as">Estás en <strong>{state.space.name}</strong> como <strong>{state.space.roleLabel.toLowerCase()}</strong> ({state.email}). {support(state.space.role) ? "Ves solo lo que tu rol permite." : "Lo que escribas queda en las fichas de esta clínica, firmado por ti."}</p>
          {several && (
            <select className="min-h-10 rounded-lg border border-[#f0b49a] bg-white px-3 text-base font-semibold text-[#c95f35] sm:text-sm" disabled={busy} value={state.spaces.find(s => s.current)?.id ?? ""} onChange={e => act({ action: "espacio", spaceId: e.target.value })} aria-label="Cambiar de clínica" data-testid="space-switcher">
              {state.spaces.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {!support(state.space.role) && !state.supportOnly && <a href="/auth/entrada?tipo=personal" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#f0b49a] bg-white px-3 text-sm font-semibold text-[#594775] hover:bg-[#f8f2ec]" data-testid="go-personal"><Stethoscope className="size-4"/>Ir a mi consulta</a>}
        </div>
        <InvitationCards state={state} busy={busy} act={act} auto={state.link?.match ? state.link.clinicId : null}/>
        {errorLine}
      </div>
    );
  }

  if (!state.invitations.length && !state.hasClinics) return null;
  return (
    <div className="mb-5 space-y-3" data-testid="clinic-space-bar">
      <InvitationCards state={state} busy={busy} act={act}/>
      {state.hasClinics && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-[#5b5769]">
          <Stethoscope className="size-4 text-[#594775]"/>Estás en <strong className="text-[#594775]">tu consulta</strong>.
          <a href="/auth/entrada?tipo=clinica" className="inline-flex items-center gap-1 font-semibold text-[#c95f35] underline-offset-2 hover:underline" data-testid="go-clinic"><Building2 className="size-4"/>Entrar a una clínica</a>
        </p>
      )}
      {errorLine}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  "cita.crear": "Agendó una cita", "cita.editar": "Editó una cita", "cita.borrar": "Borró una cita", "cita.motivo": "Cambió el motivo de una cita", "cita.mover": "Movió una cita", "cita.estado": "Cambió el estado de una cita",
  "pago.crear": "Registró un pago", "presupuesto.crear": "Creó un presupuesto", "presupuesto.editar": "Editó un presupuesto", "presupuesto.estado": "Cambió el estado de un presupuesto", "presupuesto.items": "Agregó prestaciones a un presupuesto",
  "presupuesto.alternativa": "Eligió una alternativa de presupuesto", "presupuesto.avance": "Marcó avance de una prestación", "presupuesto.realizado": "Marcó una prestación realizada",
  "paciente.crear": "Creó un paciente", "paciente.editar": "Editó datos de un paciente", "agenda.bloquear": "Bloqueó un horario", "agenda.desbloquear": "Quitó un bloqueo", "agenda.desbloquear.motivo": "Indicó el motivo de un desbloqueo", "niza.agenda.block_reason": "Agregó el motivo de un bloqueo", "agenda.horario": "Cambió horarios",
  "espera.agregar": "Agregó a la lista de espera", "espera.quitar": "Quitó de la lista de espera",
};
const ROLE_SHORT: Record<string, string> = { titular: "Titular", admin: "Administrador", dentista: "Dentista", recepcion: "Recepción", asistente: "Asistente" };

function withdrawalReason(kind: string, detail?: string) {
  if (kind !== "agenda.desbloquear" && kind !== "agenda.desbloquear.motivo" || !detail) return null;
  try {
    const reason = JSON.parse(detail)?.unlockReason;
    return typeof reason === "string" && reason ? <span className="basis-full break-words">Motivo del desbloqueo · {reason}</span> : null;
  } catch { return null; }
}

/** Quién hizo cada cambio (citas, pagos, presupuestos, pacientes). Se carga solo al abrirlo. */
function TeamActivity() {
  type Event = { id: number; actor_email: string; actor_role: string; kind: string; detail?: string; at: string };
  const [events, setEvents] = useState<Event[] | null>(null);
  const load = () => { if (events) return; fetch("/api/actividad", { cache: "no-store" }).then(async r => (r.ok ? await r.json() as { events?: Event[] } : { events: [] })).then(d => setEvents(d.events ?? [])).catch(() => setEvents([])); };
  return (
    <details className="text-sm text-[#646072]" onToggle={e => { if ((e.target as HTMLDetailsElement).open) load(); }} data-testid="team-activity">
      <summary className="cursor-pointer font-medium text-[#594775]">Actividad del equipo (quién hizo cada cambio)</summary>
      {!events ? <p className="mt-2">Cargando…</p> : !events.length ? <p className="mt-2">Aún no hay cambios registrados.</p> : (
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">{events.map(ev => (
          <li key={ev.id} className="flex flex-wrap gap-x-2"><span className="text-[#6e6b7b]">{new Date(ev.at).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}</span><span className="text-[#37353e]">{KIND_LABEL[ev.kind] ?? ev.kind}</span><span className="text-[#6e6b7b]">· {ev.actor_email} ({ROLE_SHORT[ev.actor_role] ?? ev.actor_role})</span>{withdrawalReason(ev.kind, ev.detail)}</li>
        ))}</ul>
      )}
    </details>
  );
}

/** Configuración → Equipo: invitar colegas por su Gmail, ver el estado de cada uno, cambiar su rol o quitarle el acceso. */
export function EquipoPanel() {
  const { state, error, busy, act } = useTeam();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("recepcion");
  const [invited, setInvited] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [copied, setCopied] = useState<"" | "mensaje" | "enlace">("");

  if (!state) return <section className="surface text-sm text-[#6e6b7b]" role="status">{error || "Cargando equipo…"}</section>;
  const { space, team } = state;
  const sentMail = state.mail && state.mail.to === invited ? state.mail : null;
  const share = state.mail?.to === invited && state.inviteText && state.inviteLink ? { text: state.inviteText, link: state.inviteLink } : null;

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    const target = email.trim().toLowerCase();
    if (await act({ action: "invitar", email: target, role })) { setInvited(target); setEmail(""); setCopied(""); }
  }
  async function copy(what: "mensaje" | "enlace") {
    if (!share) return;
    try { await navigator.clipboard.writeText(what === "mensaje" ? share.text : share.link); setCopied(what); } catch { setCopied(""); }
  }

  const visible = team.members.filter(m => m.status !== "revocada" && m.status !== "rechazada");
  const past = team.members.filter(m => m.status === "revocada" || m.status === "rechazada");

  return (
    <section className="surface space-y-5" aria-labelledby="equipo-titulo" data-live-record="equipo" data-testid="team-panel">
      <div>
        <h3 id="equipo-titulo" className="flex items-center gap-2 text-base font-semibold text-[#39304a]"><Users className="size-5 text-[#594775]"/>Equipo de la clínica</h3>
        <p className="mt-1 text-sm text-[#646072]">
          {space.manage
            ? "Invita a tu recepcionista, asistente u otros dentistas. Cada uno entra con su propio correo y ve solo lo que su rol permite; cada evolución queda firmada por quien la escribe."
            : space.role === "recepcion" || space.role === "asistente" ? `Trabajas en ${space.name} como ${space.roleLabel.toLowerCase()}. ${ROLE_HELP[space.role]}` : `Trabajas en ${space.name} como ${space.roleLabel.toLowerCase()}. Ves a sus pacientes y tus evoluciones quedan a tu nombre.`}
        </p>
      </div>

      <ul className="divide-y divide-[#f5ede6] rounded-xl border border-[#efe9e3]" aria-label="Personas del equipo">
        <li className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><span><strong className="text-[#37353e]">{team.titular}</strong> <span className="text-[#6e6b7b]">· Titular</span></span></li>
        {visible.map(m => (
          <li key={m.email} className="flex flex-wrap items-center gap-2 p-3 text-sm" data-testid="team-member">
            <span className="min-w-0 flex-1"><strong className="block truncate text-[#37353e]">{m.name || m.email}{m.isMe ? " (tú)" : ""}</strong><span className="block truncate text-xs text-[#6e6b7b]">{m.email}{m.specialty ? ` · ${m.specialty}` : ""} · {STATUS_LABEL[m.status]}{m.status === "invitada" ? ` hasta el ${day(m.expiresAt)}` : ""}</span></span>
            {space.manage && !m.isMe ? (
              <span className="flex flex-wrap items-center gap-2">
                <select aria-label={`Rol de ${m.email}`} className="min-h-9 rounded-lg border border-[#e9e0d8] bg-white px-2 text-sm" disabled={busy || m.status === "vencida"} value={m.role} onChange={e => act({ action: "rol", email: m.email, role: e.target.value })}>
                  {ROLE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {(m.status === "invitada" || m.status === "vencida") && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={async () => { if (await (m.status === "vencida" ? act({ action: "invitar", email: m.email, role: m.role }) : act({ action: "reenviar", email: m.email }))) { setInvited(m.email); setCopied(""); } }}><RefreshCw className="mr-1 size-4"/>{m.status === "vencida" ? "Renovar plazo" : "Renovar y reenviar"}</Button>}
                {confirmRemove === m.email
                  ? <span className="flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-rose-900">¿Desea quitar el acceso a {m.name || m.email}?<Button type="button" size="sm" variant="ghost" className="text-rose-800" disabled={busy} onClick={async () => { await act({ action: "revocar", email: m.email }); setConfirmRemove(null); }}>Sí, quitar</Button><Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemove(null)}>No</Button></span>
                  : <Button type="button" size="sm" variant="ghost" className="text-[#a43542] hover:bg-rose-50" disabled={busy} onClick={() => setConfirmRemove(m.email)} data-testid="team-remove"><X className="mr-1 size-4"/>{m.status === "activa" ? "Quitar acceso" : "Anular invitación"}</Button>}
              </span>
            ) : <span className="text-xs text-[#6e6b7b]">{m.roleLabel}</span>}
          </li>
        ))}
      </ul>

      {space.manage && (
        <form onSubmit={invite} className="space-y-3 rounded-xl border border-[#efe9e3] bg-[#fbf8f5] p-4" data-testid="team-invite">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-[#39304a]"><UserPlus className="size-4"/>Invitar a alguien del equipo</h4>
          <div className="flex flex-wrap gap-2">
            <input type="email" required inputMode="email" autoComplete="off" placeholder="correo que la persona revisa" value={email} onChange={e => setEmail(e.target.value)} aria-label="Correo de la persona" className="min-h-11 min-w-[14rem] flex-1 rounded-lg border border-[#dfd8d2] bg-white px-3 text-base sm:text-sm"/>
            <select value={role} onChange={e => setRole(e.target.value as Role)} aria-label="Rol" className="min-h-11 rounded-lg border border-[#dfd8d2] bg-white px-3 text-base sm:text-sm">
              {ROLE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <Button type="submit" disabled={busy || !email.trim()} className="min-h-11 bg-[#594775] text-white hover:bg-[#4b3b62]">Invitar</Button>
          </div>
          <p className="text-xs text-[#4e4b5b]" data-testid="role-help"><strong>{ROLE_OPTIONS.find(([value]) => value === role)?.[1]}:</strong> {ROLE_HELP[role]}</p>
          <p className="text-xs text-[#6e6b7b]" data-testid="invite-how">Le llega un correo con el botón «Aceptar invitación». Entra con ese mismo correo (con Google o con un código) y queda dentro de la clínica con su rol, sin crear una cuenta aparte. Usa el correo que la persona revisa de verdad.</p>
          {invited && share && (
            <div className="space-y-2 rounded-lg border border-[#dbd2ca] bg-white p-3 text-sm" role="status">
              {sentMail?.sent
                ? <p className="text-[#39304a]" data-testid="invite-mail-sent"><Check className="mr-1 inline size-4 text-emerald-700"/>Correo de invitación enviado a <strong>{invited}</strong> desde {sentMail.from}. Si quieres, avísale también por:</p>
                : sentMail && sentMail.reason === "error"
                  ? <p className="text-amber-900" data-testid="invite-mail-error">La invitación quedó lista, pero Gmail no envió el correo ({sentMail.detail}). Avísale por:</p>
                  : <p className="text-[#39304a]" data-testid="invite-mail-none">Invitación lista para <strong>{invited}</strong>. Para que el correo salga solo, conecta un Gmail en Agenda → «Correo de confirmación de citas». Por ahora avísale por:</p>}
              <div className="flex flex-wrap gap-2">
                <a className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#e9e0d8] px-3 font-medium text-[#594775] hover:bg-[#f8f2ec]" href={`https://wa.me/?text=${encodeURIComponent(share.text)}`} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4"/>WhatsApp</a>
                <a className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#e9e0d8] px-3 font-medium text-[#594775] hover:bg-[#f8f2ec]" href={`mailto:${encodeURIComponent(invited)}?subject=${encodeURIComponent("Invitación a SpeakDent")}&body=${encodeURIComponent(share.text)}`}><Mail className="size-4"/>Correo</a>
                <button type="button" onClick={() => copy("mensaje")} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#e9e0d8] px-3 font-medium text-[#594775] hover:bg-[#f8f2ec]"><Copy className="size-4"/>{copied === "mensaje" ? "Copiado" : "Copiar mensaje"}</button>
                <button type="button" onClick={() => copy("enlace")} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#e9e0d8] px-3 font-medium text-[#594775] hover:bg-[#f8f2ec]" data-testid="copy-invite-link"><Copy className="size-4"/>{copied === "enlace" ? "Enlace copiado" : "Copiar enlace"}</button>
              </div>
            </div>
          )}
        </form>
      )}

      {space.inClinic && (
        confirmLeave
          ? <p className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">¿Desea salir de {space.name}? Tus evoluciones quedan en las fichas con tu nombre.<Button type="button" size="sm" variant="ghost" className="text-rose-800" disabled={busy} onClick={() => act({ action: "salir" })}>Sí, salir</Button><Button type="button" size="sm" variant="ghost" onClick={() => setConfirmLeave(false)}>No</Button></p>
          : <Button type="button" variant="ghost" size="sm" className="text-[#a43542] hover:bg-rose-50" onClick={() => setConfirmLeave(true)}>Salir de esta clínica</Button>
      )}

      {space.manage && <TeamActivity/>}
      {space.manage && past.length > 0 && (
        <details className="text-sm text-[#646072]"><summary className="cursor-pointer">Historial ({past.length})</summary>
          <ul className="mt-2 space-y-1">{past.map(m => <li key={m.email}>{m.name || m.email} · {STATUS_LABEL[m.status]}</li>)}</ul>
        </details>
      )}
      {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    </section>
  );
}
