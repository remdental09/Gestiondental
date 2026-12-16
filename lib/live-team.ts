// Equipo para Niza por voz: quién es la persona que habla y quiénes forman la clínica (16-dic-2026).
// Solo lectura: no invita, no cambia roles ni quita a nadie (eso se hace en Configuración → Equipo).
// Lee lo mismo que ya muestran /api/profile, /api/equipo y /api/profesionales; nunca entrega RUT.

export const liveTeamNames = new Set(["list_team"]);

export const liveTeamFunctions = [{
  type: "function" as const, name: "list_team", strict: false,
  description: "Lee el perfil de quien está hablando (nombre, tratamiento, especialidad, rol y clínica) y el equipo de la clínica: titular, miembros con su rol (administrador, dentista, recepción, asistente) y los profesionales de la agenda con su especialidad. Úsala para «¿cómo me llamo?», «¿quién soy?», «¿quiénes trabajan aquí?», «¿cómo se llama la asistente?», «¿qué especialidad tiene la doctora Soto?». Solo lectura.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
}];

export const LIVE_TEAM_INSTRUCTION = "Equipo y perfiles: para el nombre, rol o especialidad de quien habla o de cualquier colega usa list_team (solo lectura) y responde con lo que devuelve, en frases cortas, sin correos. Si un miembro no tiene nombre (name vacío), dilo así en vez de inventarlo. No invitas, no cambias roles ni quitas a nadie del equipo: eso lo hace un administrador en Configuración → Equipo (abre open_section si lo pide). ";

type Raw = Record<string, unknown>;
type Fetcher = (url: string) => Promise<{ ok: boolean; data: Raw }>;

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is Raw => Boolean(item) && typeof item === "object") : [];

export async function runLiveTeam(name: string, _args: Raw, call: Fetcher): Promise<Raw> {
  if (name !== "list_team") return { done: false, message: "Función de equipo desconocida." };
  const [profile, team, pros] = await Promise.all([call("/api/profile"), call("/api/equipo"), call("/api/profesionales")]);
  if (!profile.ok && !team.ok && !pros.ok) return { done: false, message: "No pude leer los perfiles del equipo. No inventes nombres." };

  const own = profile.ok && profile.data.profile && typeof profile.data.profile === "object" ? profile.data.profile as Raw : null;
  const space = team.ok && team.data.space && typeof team.data.space === "object" ? team.data.space as Raw : {};
  const me = own
    ? { name: `${text(own.firstName)} ${text(own.lastName)}`.trim(), title: text(own.title), specialty: text(own.specialty), extraTitles: text(own.extraTitles), role: text(space.roleLabel) }
    : { name: "", role: text(space.roleLabel), missingProfile: true };
  const teamData = team.ok && team.data.team && typeof team.data.team === "object" ? team.data.team as Raw : {};
  const members = list(teamData.members).map(m => ({ name: text(m.name), role: text(m.roleLabel), specialty: text(m.specialty), status: text(m.status), ...(m.isMe ? { isMe: true } : {}) }));
  const professionals = pros.ok ? list(pros.data.professionals).map(p => ({ name: text(p.name), specialty: text(p.specialty), active: p.active !== false, ...(p.isOwner ? { isOwner: true } : {}) })) : [];

  const unreadable = [!profile.ok && "perfil propio", !team.ok && "miembros del equipo", !pros.ok && "profesionales de la agenda"].filter(Boolean);
  return {
    done: true,
    me,
    clinic: text(space.name),
    titular: text(teamData.titular),
    members,
    professionals,
    ...(unreadable.length ? { unreadable } : {}),
    message: (me.name ? `Hablas con ${me.name}.` : "Quien habla no ha completado su nombre en Mi perfil.") +
      ` Equipo: ${members.length} miembro${members.length === 1 ? "" : "s"} y ${professionals.length} profesional${professionals.length === 1 ? "" : "es"} en la agenda.` +
      (unreadable.length ? ` No se pudo leer: ${unreadable.join(", ")}.` : ""),
  };
}
