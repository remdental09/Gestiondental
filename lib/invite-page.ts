/**
 * Página de una invitación al equipo de una clínica (/invitacion). Es la puerta del correo «Aceptar invitación»:
 * no es la portada para dentistas (sin «Comenzar gratis» ni «Entrar a mi consulta»). Muestra la clínica, quién invita
 * y el rol, con el correo invitado ya fijado: se entra con Google o con un código a ese correo, siempre por la puerta de la clínica.
 * Sin scripts; sin dependencias del runtime.
 */
import { EMAIL_LOGIN_PATH, LOGIN_PATH } from "./google-login.ts";
import { GOOGLE_G } from "./portada-page.ts";
import { INVITE_DAYS, ROLE_LABEL, isSupportRole, type TeamRole } from "./clinic-team.ts";

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export type InvitePageState =
  | { kind: "pendiente"; clinicName: string; inviterName: string; role: TeamRole; email: string; expiresAt: string }
  | { kind: "aceptada"; clinicName: string; role: TeamRole; email: string }
  | { kind: "vencida"; clinicName: string; inviterName: string }
  | { kind: "no-vigente" };

const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" }).format(new Date(iso));

/** Botones para entrar con el correo invitado: Google (con el correo sugerido) o un código a ese correo. Siempre puerta «clínica». */
function loginButtons(email: string): string {
  return `<a class="google" href="${LOGIN_PATH}?entrada=clinica&amp;correo=${encodeURIComponent(email)}" data-testid="invite-google">${GOOGLE_G}Continuar con Google</a>
<p class="sep" aria-hidden="true">o</p>
<form method="post" action="${EMAIL_LOGIN_PATH}" data-testid="invite-code">
<input type="hidden" name="correo" value="${escape(email)}"><input type="hidden" name="entrada" value="clinica">
<button type="submit" class="code">Enviarme un código a ${escape(email)}</button>
<label class="own"><input type="checkbox" name="equipo" value="compartido"><span>Es un computador que no es mío. La sesión se cierra a los 15 minutos sin uso y a las 2 horas.</span></label>
</form>`;
}

export function invitePage(state: InvitePageState): string {
  let body = "";
  if (state.kind === "pendiente") {
    const role = ROLE_LABEL[state.role].toLowerCase();
    const support = isSupportRole(state.role);
    body = `<p class="kicker">Invitación a una clínica</p>
<h1>${escape(state.clinicName)}</h1>
<p class="lead"><strong>${escape(state.inviterName)}</strong> te invitó a ${support ? "trabajar" : "atender pacientes"} aquí como <strong>${escape(role)}</strong>.</p>
<div class="mail-box"><span>Entra con este correo</span><strong>${escape(state.email)}</strong></div>
${loginButtons(state.email)}
<p class="note">${support
      ? "Al entrar, la invitación se acepta sola y quedas dentro de la clínica. No tienes que crear una cuenta ni una consulta propia."
      : "Al entrar, la invitación se acepta sola y quedas dentro de la clínica. Si ya tienes tu consulta en SpeakDent, sigue aparte."}</p>
<p class="note small">Si entras con otro correo, la app no encontrará tu invitación. Vence el ${escape(day(state.expiresAt))}.</p>`;
  } else if (state.kind === "aceptada") {
    body = `<p class="kicker">Invitación aceptada</p>
<h1>${escape(state.clinicName)}</h1>
<p class="lead">Ya eres parte de esta clínica como <strong>${escape(ROLE_LABEL[state.role].toLowerCase())}</strong>. Entra con tu correo:</p>
<div class="mail-box"><span>Tu correo</span><strong>${escape(state.email)}</strong></div>
${loginButtons(state.email)}`;
  } else if (state.kind === "vencida") {
    body = `<p class="kicker">Invitación vencida</p>
<h1>${escape(state.clinicName)}</h1>
<p class="lead">Esta invitación ya venció (duran ${INVITE_DAYS} días). Pide a <strong>${escape(state.inviterName)}</strong> que te la reenvíe desde Configuración → Equipo de la clínica.</p>`;
  } else {
    body = `<p class="kicker">Invitación no disponible</p>
<h1>Esta invitación ya no está vigente</h1>
<p class="lead">Puede que la hayan anulado o que el enlace esté incompleto. Pide a quien te invitó que te envíe una nueva.</p>`;
  }
  return `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Invitación · SpeakDent</title><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#37353e;background:#f8f2ec}
main{width:min(440px,100%);background:#fff;border-radius:16px;border-top:4px solid #e07a50;padding:28px;box-sizing:border-box;box-shadow:0 10px 30px rgba(43,29,20,.12)}
.brand{margin:0 0 18px;font-weight:800;font-size:18px;color:#473a6d}.brand span{color:#c95f35}
.kicker{margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#c95f35}
h1{font-size:26px;line-height:1.2;margin:0 0 10px;overflow-wrap:anywhere}.lead{margin:0 0 18px;color:#4e4b5b}
.mail-box{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border-radius:12px;background:#f3eff9;margin:0 0 18px;overflow-wrap:anywhere}.mail-box span{font-size:13px;color:#646072}.mail-box strong{font-size:17px;color:#39304a}
.google,.code{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:50px;box-sizing:border-box;border-radius:12px;font-size:16px;font-weight:700;text-decoration:none;cursor:pointer;padding:10px 14px;text-align:center;overflow-wrap:anywhere}
.google{background:#fff;color:#37353e;border:1px solid #dfd8d2}.code{border:0;background:linear-gradient(135deg,#c95f35,#b2522c);color:#fff}
.google:focus-visible,.code:focus-visible{outline:2px solid #594775;outline-offset:2px}
.sep{text-align:center;margin:10px 0;color:#8a8796;font-size:14px}
form{margin:0}.own{display:flex;gap:8px;align-items:flex-start;margin:12px 0 0;font-size:13px;color:#646072}.own input{margin-top:3px}
.note{margin:18px 0 0;font-size:14px;color:#4e4b5b}.small{margin-top:8px;font-size:13px;color:#6e6b7b}</style></head>
<body><main>
<p class="brand">Speak<span>Dent</span></p>
${body}
</main></body></html>`;
}
