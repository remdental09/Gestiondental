/** Portada pública de speakdent.cl: presentación editorial, propuesta gratuita y acceso seguro por correo o Google. No muestra ni pide datos clínicos. */
import { LOGIN_PATH, EMAIL_LOGIN_PATH, GOOGLE_SIGN_OUT_URL } from "./google-login.ts";
import { PAPEL, PAPEL_CSS } from "./portada-papel.ts";
import { VENTAJAS_CSS, VENTAJAS_HTML } from "./portada-ventajas.ts";
import { COMPANY_LOCATION, COMPANY_NAME, COMPANY_RUT, PUBLIC_CONTACT_EMAIL, PUBLIC_WHATSAPP_URL } from "./company.ts";

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export const PORTADA_CSP = "default-src 'none'; img-src 'self'; manifest-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
/** Solo la portada ejecuta scripts: los propios de /portada/ (animaciones) y el contador de visitas de Cloudflare Web Analytics,
 *  que Cloudflare inserta solo y envía la visita al mismo dominio (/cdn-cgi/rum). Las demás páginas de acceso siguen sin scripts. */
export const PORTADA_SCENE_CSP = `${PORTADA_CSP}; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self'`;

const BUILDING = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#c95f35" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5M10 9h4M12 7v4"/></svg>`;
export const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
const CHECK = `<svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="#bdb7d3" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.6 3.6L15.5 6.8"/></svg>`;

const MARK = `<svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="sdg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e9e7f0"/><stop offset="55%" stop-color="#bdb7d3"/><stop offset="100%" stop-color="#ef895f"/></linearGradient></defs><path d="M13 8c-4 0-7 3.2-7 8 0 4.6 1.6 7.4 2.6 11.6.8 3.4 1.4 6.4 3.4 6.4 2.4 0 2.2-4.2 3.6-7.2.8-1.6 1.6-2.4 2.4-2.4s1.6.8 2.4 2.4c1.4 3 1.2 7.2 3.6 7.2 2 0 2.6-3 3.4-6.4C32.4 23.4 34 20.6 34 16c0-4.8-3-8-7-8-3 0-4.4 1.6-7 1.6S16 8 13 8z" fill="none" stroke="url(#sdg)" stroke-width="2.3" stroke-linejoin="round"/><path d="M2 20h5l2-5 3 10 3-7 2 2h2M38 20h-3" fill="none" stroke="#ef895f" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/></svg>`;

/** Silueta del diente (1 = hay cuadro). La usan el dibujo fijo de respaldo y la escena 3D de /portada/diente-vacio.js. */
function toothMask(): string[] {
  const rows: string[] = [];
  for (let row = 0; row < 28; row++) {
    let line = "";
    for (let col = 0; col < 26; col++) {
      const x = (col + .5) / 26 - .5;
      const y = (row + .5) / 28;
      const crownTop = .025 + .06 * Math.exp(-((x / .115) ** 2));
      const halfWidth = y < .16 ? .30 + y * .88 : .44 - Math.max(0, y - .36) * .42;
      const crown = y >= crownTop && y < .55 && Math.abs(x) < halfWidth;
      const rootCenter = .145 + Math.max(0, y - .54) * .12;
      const rootWidth = .17 - Math.max(0, y - .54) * .22;
      const roots = y >= .52 && Math.abs(Math.abs(x) - rootCenter) < rootWidth;
      line += crown || roots ? "1" : "0";
    }
    rows.push(line);
  }
  return rows;
}

/** Diente fijo: se ve si el navegador no tiene WebGL o el script no carga. */
function toothStill(mask: string[]): string {
  const tones = ["#9d93c4", "#e9e7f0", "#7a5f9e"];
  const cells = mask.flatMap((line, row) => [...line].map((cell, col) => cell === "1"
    ? `<rect x="${col + .08}" y="${row + .08}" width=".84" height=".84" rx=".2" fill="${tones[(col * 7 + row * 11) % 3]}"/>` : ""));
  return `<svg class="void-still" viewBox="0 0 26 28" aria-hidden="true">${cells.join("")}</svg>`;
}

/** Mensajes de error conocidos; cualquier otro código muestra un texto genérico (nunca se refleja texto del usuario). */
const ERRORS: Record<string, string> = {
  cancelado: "Se canceló el inicio de sesión con Google.",
  vencido: "El inicio de sesión tardó demasiado. Vuelve a intentarlo.",
  "no-verificado": "Esa cuenta de Google no tiene el correo verificado.",
  "correo-invalido": "Escribe un correo válido, por ejemplo nombre@dominio.cl.",
  "sin-acceso": "Esa cuenta no tiene acceso. Escríbenos si eres dentista y quieres usar SpeakDent.",
  configuracion: "El inicio de sesión aún se está configurando. Intenta más tarde.",
  codigo: "El código de ingreso venció o se equivocó demasiadas veces. Vuelve a entrar para recibir uno nuevo.",
  demasiados: "Se pidieron demasiados códigos o intentos de ingreso. Espera unos minutos y vuelve a intentarlo.",
};

/** Instalar en el teléfono desde la portada (iPhone: Safari → Compartir → Agregar a inicio, sin haber entrado aún). */
export const INSTALL_HEAD = `<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="SpeakDent">`;

export function portadaPage(errorCode?: string | null): string {
  const mask = toothMask();
  const error = errorCode ? (ERRORS[errorCode] ?? "No se pudo iniciar sesión. Vuelve a intentarlo.") : "";
  return `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>SpeakDent · Ficha clínica odontológica por voz · Acceso gratuito</title>
<meta name="description" content="Dicta tu ficha clínica y revisa la evolución propuesta. Los hallazgos aprobados actualizan el odontograma; también puedes dictar el periodontograma. Acceso gratuito con 500 MB.">
<meta name="theme-color" content="#0d0a16">
${INSTALL_HEAD}
<style>
*{box-sizing:border-box}
html{scroll-behavior:smooth;background:#0d0a16}html,body{margin:0;min-height:100%}body{background:#e9e8f0}
body{font:16px/1.5 Arial,Helvetica,sans-serif;color:#241f38;-webkit-font-smoothing:antialiased}
a{color:inherit}.canvas{width:min(1280px,calc(100% - 48px));margin:0 auto;padding-top:1px;background:#fbfafc;box-shadow:0 24px 70px rgba(53,45,90,.12);overflow:hidden}
.topbar{min-height:84px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:20px;padding:0 clamp(24px,4.5vw,66px);border-bottom:1px solid #e9e7f0}
.brand{display:inline-flex;align-items:center;gap:8px;width:max-content;text-decoration:none;color:#27223c;font-size:22px;letter-spacing:-.06em;font-weight:800}.brand svg{width:31px;height:31px;filter:grayscale(1) brightness(.35)}.brand .word span{color:#27223c}
.nav{display:flex;align-items:center;gap:24px}.nav a{font-size:13px;font-weight:800;letter-spacing:.08em;text-decoration:none}.nav a:hover,.footer-links a:hover{text-decoration:underline;text-underline-offset:4px}
.nav-action{justify-self:end;border:1px solid #27223c;padding:10px 17px;text-decoration:none;font-size:13px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;transition:background .15s,color .15s}.nav-action:hover{background:#27223c;color:#fff}


h1{position:relative;z-index:1;margin:0 0 24px;text-align:center;font-size:clamp(58px,8.3vw,126px);line-height:.96;font-weight:900;letter-spacing:-.095em;color:#231e37}h1 em{font-style:normal;color:#726f86}


.outline-link{display:inline-flex;align-items:center;justify-content:center;min-height:43px;padding:0 17px;border:1px solid #27223c;text-decoration:none;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.outline-link:hover{background:#27223c;color:#fff}

.trust-strip{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 25px;padding:18px clamp(24px,4.5vw,66px);border-block:1px solid #e9e7f0;background:#f5f4f8}.trust-strip span{font-size:12px;font-weight:750;letter-spacing:.02em}.trust-strip b{color:#676380}.trust-strip .line{width:25px;height:1px;background:#928ab5;flex:1;max-width:90px}
.access-section{display:grid;grid-template-columns:minmax(0,.85fr) minmax(340px,1.15fr);gap:clamp(35px,7vw,108px);padding:90px clamp(24px,7vw,98px) 98px;scroll-margin-top:22px}.access-intro{padding-top:18px}.access-intro .section-kicker{color:#706e83}.access-intro h2{max-width:450px;margin:0 0 23px;font-size:clamp(40px,4.3vw,63px);line-height:1.03;letter-spacing:-.07em}.access-intro>p:not(.section-kicker){max-width:420px;margin:0;color:#676280;font-size:16px;line-height:1.65}.access-benefits{display:grid;gap:11px;margin:35px 0 0;padding:0;list-style:none}.access-benefits li{display:flex;align-items:center;gap:11px;font-size:13px;font-weight:700}.access-benefits li:before{content:'';width:16px;height:16px;flex:none;border:1px solid #727087;background:linear-gradient(135deg,transparent 45%,#727087 46%,#727087 56%,transparent 57%) center/9px 9px no-repeat}
.access-panel{background:#fff;border:1px solid #e4e2ec;padding:clamp(25px,3.8vw,48px);box-shadow:10px 10px 0 #edebf2}.access-panel h3{margin:0 0 6px;font-size:28px;letter-spacing:-.055em}.access-panel .help{margin:0 0 27px;color:#6c6b7e;font-size:14px}.mail{display:grid;gap:10px}.mail label.f{font-size:14px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}.mail input[type=email]{width:100%;height:52px;padding:0 14px;border:1px solid #c9c5da;border-radius:0;background:#fff;color:#27223c;font:16px Arial,Helvetica,sans-serif}.mail input[type=email]::placeholder{color:#938bb6}.mail input[type=email]:focus-visible{outline:2px solid #676380;outline-offset:1px}.btn-row{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:4px}.mail button{font-family:inherit;cursor:pointer}.primary,.clinic{min-height:48px;padding:8px 10px;font-size:13px;font-weight:750}.primary{border:1px solid #28233d;background:#28233d;color:#fff}.primary:hover{background:#5f4e89}.clinic{display:inline-flex;justify-content:center;align-items:center;gap:6px;border:1px solid #9b91c1;background:#fff;color:#3b3355}.clinic:hover{background:#f3f2f7}.clinic svg{width:15px;height:15px;stroke:#676280}.primary:focus-visible,.clinic:focus-visible,.alt:focus-visible,.outline-link:focus-visible,.nav-action:focus-visible{outline:3px solid #938bb6;outline-offset:3px}.own{display:flex;align-items:flex-start;gap:9px;margin-top:10px;font-size:12px;line-height:1.5;color:#6e6d81}.own input{flex:none;width:16px;height:16px;margin:1px 0 0;accent-color:#5e4c89}.signup-note{margin:17px 0 0;color:#6c6b7e;font-size:12px;line-height:1.55}.signup-note strong{color:#28233d}.sep{display:flex;align-items:center;gap:12px;margin:22px 0 17px;color:#817c9d;font-size:12px}.sep:before,.sep:after{content:'';height:1px;background:#e3e1eb;flex:1}.alt{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:47px;border:1px solid #c6c2d8;text-decoration:none;font-size:13px;font-weight:750}.alt:hover{background:#f7f6fa}.google-note{margin:12px 0 0;font-size:12px;color:#75728b}.clinic-link{font-weight:700;text-underline-offset:3px}.error{padding:10px 12px;border:1px solid #c17f66;background:#fff1e9;color:#813d2d;font-size:13px;margin:0 0 16px}
.features-section{padding:62px clamp(24px,4.5vw,66px) 75px;background:#edecf2}.features-head{display:flex;align-items:end;justify-content:space-between;gap:20px;margin-bottom:32px}.features-head h2{max-width:600px;margin:0;font-size:clamp(34px,4.2vw,58px);line-height:1.05;letter-spacing:-.07em}.features-head p{max-width:250px;margin:0;color:#6d6c7f;font-size:13px}.features{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.feature{min-height:184px;padding:22px;background:#fbfafc;border-top:3px solid #676280}.feature small{font-size:12px;color:#6e6c81;font-weight:800}.feature h3{font-size:19px;letter-spacing:-.04em;margin:26px 0 8px}.feature p{margin:0;color:#737087;font-size:13px;line-height:1.5}.modules{display:flex;align-items:center;flex-wrap:wrap;gap:9px;margin-top:27px}.modules strong{font-size:11px;letter-spacing:.1em;text-transform:uppercase;margin-right:9px}.modules span{border:1px solid #bfbad4;padding:7px 10px;font-size:11px;font-weight:700}.footer-links a{text-decoration:none}
.specialty-section{position:relative;isolation:isolate;overflow:hidden;padding:88px clamp(24px,4.5vw,66px) 96px;background:#1a142a;color:#f5f4f8}
.specialty-section:before{content:"";position:absolute;z-index:-1;inset:0;background:radial-gradient(circle at 82% 8%,rgba(239,137,95,.15),transparent 34%),radial-gradient(circle at 14% 88%,rgba(109,79,143,.22),transparent 38%)}
.showcase-heading{display:flex;align-items:end;justify-content:space-between;gap:35px;margin-bottom:38px}.showcase-heading .section-kicker{color:#c2bcd6}.showcase-heading h2{max-width:730px;margin:0;font:normal clamp(39px,5.8vw,76px)/1.03 Georgia,"Times New Roman",serif;letter-spacing:-.055em}.showcase-heading p:last-child{max-width:240px;margin:0 0 5px;color:#c7c2d9;font-size:14px;line-height:1.6}
.specialty-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.specialty-card{position:relative;min-width:0;overflow:hidden;border:1px solid #473a6d;background:#26213a;transition:transform .35s ease,box-shadow .35s ease,border-color .35s ease}.specialty-card:hover{transform:translateY(-6px);border-color:#a399c6;box-shadow:0 20px 38px rgba(0,0,0,.24)}.specialty-card figure{position:relative;margin:0;aspect-ratio:1;overflow:hidden;background:#373050}.specialty-card figure img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .7s cubic-bezier(.2,.7,.2,1)}.specialty-card:hover figure img{transform:scale(1.065)}.specialty-card figure:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 68%,rgba(53,45,90,.13))}.specialty-number{position:absolute;z-index:1;top:12px;left:12px;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:#f7f6fa;color:#312a48;font-size:11px;font-weight:800;box-shadow:0 5px 12px rgba(0,0,0,.13)}.specialty-copy{padding:23px 20px 28px}.specialty-copy h3{margin:0 0 8px;font:normal 28px/1.1 Georgia,"Times New Roman",serif;letter-spacing:-.04em}.specialty-copy p{min-height:66px;margin:0;color:#cbc7db;font-size:14px;line-height:1.55}.specialty-copy .micro{display:block;margin-bottom:14px;color:#beb8d4;font-size:10px;font-weight:800;letter-spacing:.15em;text-transform:uppercase}
.specialty-outro{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:30px;padding-top:21px;border-top:1px solid #51417b;color:#d4d1e0;font-size:13px}.specialty-outro strong{color:#f4f3f8}.specialty-outro a{color:#f0eff4;text-underline-offset:4px;font-weight:700}
.practice-section{padding:88px clamp(24px,4.5vw,66px) 98px;background:#faf9fc}.practice-section .section-kicker{color:#716e84}.practice-heading{display:flex;align-items:end;justify-content:space-between;gap:28px;margin-bottom:35px}.practice-heading h2{max-width:700px;margin:0;font-size:clamp(38px,5vw,68px);line-height:1.04;letter-spacing:-.075em}.practice-heading p{max-width:270px;margin:0 0 5px;color:#706e84;font-size:14px;line-height:1.6}.practice-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:17px}.practice-card{display:grid;grid-template-columns:minmax(0,.42fr) minmax(0,.58fr);min-height:245px;border:1px solid #dedce7;background:#fff;overflow:hidden;transition:transform .35s ease,box-shadow .35s ease}.practice-card:hover{transform:translateY(-5px);box-shadow:0 18px 36px rgba(53,45,90,.12)}.practice-card figure{margin:0;overflow:hidden;background:#edecf2}.practice-card figure img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .7s cubic-bezier(.2,.7,.2,1)}.practice-card:hover figure img{transform:scale(1.06)}.practice-copy{display:flex;flex-direction:column;justify-content:center;padding:25px 24px}.practice-copy small{color:#797591;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}.practice-copy h3{margin:12px 0 11px;font:normal 28px/1.08 Georgia,"Times New Roman",serif;letter-spacing:-.05em}.practice-copy p{margin:0;color:#6e6c80;font-size:14px;line-height:1.58}.practice-note{margin:23px 0 0;color:#727087;font-size:12px;line-height:1.5}.practice-cta{display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:45px;padding:25px 29px;background:#ebeaf1;border-left:3px solid #6c6b7d}.practice-cta p{margin:0;font:normal 28px/1.15 Georgia,"Times New Roman",serif;letter-spacing:-.04em}.practice-cta a{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border:1px solid #2f2946;text-decoration:none;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}.practice-cta a:hover{background:#2f2946;color:#fff}
@supports(animation-timeline:view()){@media(prefers-reduced-motion:no-preference){.specialty-card,.practice-card{animation:tileReveal 1s both;animation-timeline:view();animation-range:entry 0% cover 24%}@keyframes tileReveal{from{opacity:.15;translate:0 28px}to{opacity:1;translate:0 0}}}}
.spotlight-panel{position:relative;overflow:hidden;border:1px solid #574582;border-radius:22px;background:#1d172f;box-shadow:0 30px 60px rgba(0,0,0,.25);margin-bottom:50px}
.spotlight-content{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:clamp(30px,5vw,70px);align-content:start;padding:clamp(28px,4vw,55px);background:radial-gradient(circle at 95% 95%,rgba(109,79,143,.22),transparent 47%),#1d172f}.spotlight-top{grid-column:1/-1;display:flex;justify-content:space-between;gap:20px;color:#c6c1d8;font-size:11px;letter-spacing:.12em;text-transform:uppercase;font-weight:700}.spotlight-content h3{grid-column:1;max-width:380px;margin:26px 0 0;color:#f8f7fb;font:normal clamp(31px,3.1vw,48px)/1.1 Georgia,"Times New Roman",serif;letter-spacing:-.05em}.spotlight-content>p{grid-column:1;max-width:395px;color:#c9c5da;font-size:15px;line-height:1.7}.spotlight-steps{grid-column:2;grid-row:2/span 3;align-self:center;display:grid;gap:0;margin:20px 0 0;padding:0;list-style:none}.spotlight-steps li{display:flex;align-items:baseline;justify-content:space-between;gap:14px;padding:16px 0;border-top:1px solid #55447f;color:#f2f1f6;font-size:15px;font-weight:600;transition:padding-left .25s ease,color .25s ease}.spotlight-steps li:last-child{border-bottom:1px solid #55447f}.spotlight-steps li:hover{padding-left:8px;color:#dbd9e5}.spotlight-steps span{color:#b3acce;font-size:11px;font-weight:800;letter-spacing:.1em}.spotlight-content a{grid-column:1;display:inline-flex;align-items:center;justify-content:center;justify-self:start;min-height:43px;margin-top:25px;padding:0 17px;border:1px solid #c4bfd7;border-radius:999px;color:#f5f4f8;text-decoration:none;font-size:12px;font-weight:700;transition:background .2s,color .2s}.spotlight-content a:hover{background:#f5f4f8;color:#201a32}
.faq-section{position:relative;overflow:hidden;padding:90px clamp(24px,4.5vw,66px) 95px;background:radial-gradient(circle at 86% 28%,#28233d 0,transparent 36%),#171228;color:#f2f1f6}.faq-section:before{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(135deg,rgba(255,255,255,.035),transparent 30%)}.faq-layout{position:relative;display:grid;grid-template-columns:minmax(0,.43fr) minmax(0,.57fr);gap:clamp(35px,6vw,85px)}.faq-intro .section-kicker{color:#b9b3d1}.faq-intro h2{margin:12px 0 22px;font:normal clamp(66px,9vw,126px)/.86 Georgia,"Times New Roman",serif;letter-spacing:-.085em}.faq-intro p:last-child{max-width:330px;color:#c5c0d8;font-size:15px;line-height:1.65}.faq-list{border-top:1px solid #645c83}.faq-item{border-bottom:1px solid #645c83}.faq-item summary{display:flex;align-items:center;justify-content:space-between;gap:18px;min-height:74px;padding:14px 0;color:#f2f1f6;list-style:none;cursor:pointer;font-size:16px;font-weight:600}.faq-item summary::-webkit-details-marker{display:none}.faq-item summary:after{content:"+";display:grid;place-items:center;flex:none;width:28px;height:28px;border-radius:50%;background:#eae9f1;color:#2a2540;font-size:18px;font-weight:400;line-height:1;transition:transform .28s ease,background .28s ease}.faq-item[open] summary:after{transform:rotate(45deg);background:#b7b1d0}.faq-item summary:focus-visible{outline:2px solid #bfbad4;outline-offset:3px}.faq-item .faq-answer{max-width:510px;padding:0 40px 22px 0;color:#cfcbdd;font-size:14px;line-height:1.7}.faq-item[open] .faq-answer{animation:faqAppear .32s ease both}@keyframes faqAppear{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}.faq-footer{position:relative;display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:55px;padding-top:20px;border-top:1px solid #53427c;color:#bab4d2;font-size:12px}.faq-footer a{color:#f5f4f8;font-weight:700;text-underline-offset:4px}
@supports(animation-timeline:view()){@media(prefers-reduced-motion:no-preference){.spotlight-panel,.faq-layout{animation:cinemaEnter 1s both;animation-timeline:view();animation-range:entry 0% cover 28%}@keyframes cinemaEnter{from{opacity:.2;translate:0 32px}to{opacity:1;translate:0 0}}}}
@media(max-width:850px){.spotlight-content{grid-template-columns:1fr}.spotlight-steps{grid-column:1;grid-row:auto}.faq-layout{grid-template-columns:1fr;gap:25px}.faq-intro h2{font-size:90px;margin-bottom:12px}}
@media(max-width:600px){.spotlight-panel{margin-bottom:38px;border-radius:16px}.spotlight-content{padding:24px}.spotlight-content h3{font-size:34px}.spotlight-content>p{font-size:14px}.spotlight-steps li{font-size:14px;padding-block:13px}.faq-section{padding:62px 20px 69px}.faq-intro h2{font-size:79px}.faq-item summary{min-height:70px;font-size:15px}.faq-footer{display:block;line-height:1.65}.faq-footer a{display:block;margin-top:10px}}
@media(prefers-reduced-motion:reduce){.spotlight-steps li,.spotlight-content a,.faq-item summary:after{transition:none!important}.spotlight-panel,.faq-layout,.faq-item[open] .faq-answer{animation:none!important;translate:none!important}}
@media(max-width:1050px){.specialty-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.specialty-copy p{min-height:0}.practice-card{grid-template-columns:minmax(0,.38fr) minmax(0,.62fr)}}
@media(max-width:750px){.showcase-heading,.practice-heading{display:block}.showcase-heading p:last-child,.practice-heading p{margin-top:16px;max-width:520px}.practice-grid{grid-template-columns:1fr}}
@media(max-width:600px){.specialty-section,.practice-section{padding:59px 20px 68px}.showcase-heading{margin-bottom:26px}.showcase-heading h2{font-size:43px}.specialty-grid{grid-template-columns:1fr;gap:16px}.specialty-card{display:grid;grid-template-columns:44% 56%;min-height:195px}.specialty-card figure{height:100%;aspect-ratio:auto}.specialty-card figure img{height:100%}.specialty-copy{padding:16px 17px}.specialty-copy .micro{font-size:9px;margin-bottom:9px}.specialty-copy h3{font-size:24px}.specialty-copy p{font-size:13px}.specialty-number{width:29px;height:29px;font-size:10px;top:9px;left:9px}.specialty-outro{display:block;line-height:1.6}.specialty-outro a{display:block;margin-top:10px}.practice-heading h2{font-size:43px}.practice-card{grid-template-columns:42% 58%;min-height:203px}.practice-copy{padding:16px}.practice-copy h3{font-size:23px;margin:8px 0}.practice-copy p{font-size:13px}.practice-cta{display:block;padding:23px}.practice-cta p{font-size:26px}.practice-cta a{margin-top:18px}}
@media(max-width:400px){.specialty-card,.practice-card{grid-template-columns:39% 61%}.specialty-copy h3,.practice-copy h3{font-size:21px}}
@media(prefers-reduced-motion:reduce){.specialty-card,.practice-card,.specialty-card figure img,.practice-card figure img{transition:none!important;animation:none!important;translate:none!important}}
@media(max-width:850px){.topbar{grid-template-columns:1fr auto}.nav{display:none}.access-section{gap:35px;padding-block:70px}.btn-row{grid-template-columns:1fr}}
@media(max-width:600px){body{background:#fbfafc}.canvas{width:100%;margin:0;box-shadow:none}.topbar{min-height:69px;padding-inline:20px}.brand{font-size:20px}.nav-action{padding:9px 11px;font-size:12px}h1{text-align:left;font-size:clamp(44px,11.5vw,66px);margin:0 0 25px}.trust-strip{padding:16px 20px;gap:7px 14px}.trust-strip .line{display:none}.trust-strip span{font-size:12px}.access-section{grid-template-columns:1fr;gap:20px;padding:24px 20px 44px}.access-panel{order:-1}.access-intro{order:1;padding:0}.access-intro h2{font-size:43px;margin-bottom:12px}.access-intro>p:not(.section-kicker){font-size:14px}.access-benefits{display:none}.access-panel{padding:22px;box-shadow:7px 7px 0 #edebf2}.access-panel h3{font-size:25px}.features-section{padding:48px 20px 56px}.features-head{display:block}.features-head h2{font-size:39px}.features-head p{margin-top:12px}.features{grid-template-columns:1fr}.feature{min-height:145px}.feature h3{margin-top:19px}.modules{margin-top:23px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
/* Apertura: un vacío a pantalla completa, sin marcos, de donde salen los cubos. */
.void{position:relative;isolation:isolate;display:flex;flex-direction:column;min-height:100vh;min-height:100svh;overflow:hidden;color:#f5f4f8;background:radial-gradient(ellipse 85% 48% at 50% 40%,rgba(109,79,143,.46),transparent 70%),radial-gradient(ellipse 70% 40% at 88% 78%,rgba(239,137,95,.20),transparent 70%),#0d0a16;touch-action:pan-y}
.void canvas{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.void .topbar{border:0;width:100%;max-width:1280px;margin:0 auto;padding-top:env(safe-area-inset-top)}.void .brand,.void .brand .word span{color:#f7f6fa}.void .brand svg{filter:grayscale(1) brightness(1.9)}.void .nav a{color:#dddae6}.void .nav-action{white-space:nowrap;color:#f5f4f8;border-color:rgba(233,231,240,.55)}.void .nav-action:hover{background:#f5f4f8;color:#120d1e}
.void-tooth{position:relative;flex:1 1 0;min-height:250px;margin:6px 4% 0;display:flex;justify-content:center}
.void-still{position:absolute;inset:4% 0;width:100%;height:92%;opacity:0;animation:stillIn .8s 1.6s forwards}@keyframes stillIn{to{opacity:.92}}.void.is-live .void-still{display:none}
.void-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.void-name{align-self:center;min-height:18px;margin:6px 0 0;color:#c9c5da;font-size:11px;font-weight:800;letter-spacing:.3em;text-transform:uppercase;text-align:center}
.void-copy{display:flex;flex-direction:column;align-items:center;padding:14px 22px calc(30px + env(safe-area-inset-bottom));text-align:center}
.void-copy h1{margin:0;color:#f9f8fb;font-size:clamp(40px,min(5.4vw,8.4vh),74px);line-height:1.02;letter-spacing:-.065em}.void-copy h1 em{font-family:Georgia,"Times New Roman",serif;font-weight:400;color:#dad7e4}
.void-copy p{max-width:520px;margin:13px 0 20px;color:#c8c4d9;font-size:16px;line-height:1.55}
.void-cta{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 26px;border-radius:999px;background:#f3f2f7;color:#150f23;text-decoration:none;font-size:13px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;transition:transform .2s,box-shadow .2s}.void-cta:hover{transform:translateY(-2px);box-shadow:0 10px 30px rgba(239,137,95,.38)}.void-cta:focus-visible,.void .nav-action:focus-visible{outline:3px solid #c4bfd7;outline-offset:3px}
@media(max-width:600px){.void-copy h1{font-size:clamp(38px,11.5vw,54px)}.void-copy p{font-size:15px;margin:11px 0 17px}}
@media(max-height:640px){.void-copy h1{font-size:36px}.void-copy p{display:none}.void-copy .void-cta{margin-top:14px}}
@media(prefers-reduced-motion:reduce){.void-cta{transition:none}}
/* La dentista queda libre: foto que se vuelve cubos según el sentido del desplazamiento, sin detener la página. Sin JavaScript se ven las dos fotos con su texto. */
.free{background:#fbfafc;color:#241f38}
.free-stick{position:relative;display:flex;flex-direction:column;align-items:center;padding:34px 0 46px}
.free canvas{display:none;position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.free-kicker{position:relative;z-index:1;margin:0 0 20px;padding:0 20px;color:#6d6c80;font-size:11px;font-weight:800;letter-spacing:.15em;text-transform:uppercase;text-align:center}
.free-frame{position:relative;width:100%;max-width:1280px}
.free-frame img{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;object-position:78% 0}
.free-frame .free-rest{margin-top:18px}
.free-copy{position:relative;z-index:1;display:grid;gap:34px;width:100%;max-width:640px;margin-top:34px;padding:0 22px;text-align:center}
.free-copy p{margin:0 0 4px;color:#655e82;font-size:16px;line-height:1.65}.free-copy .kicker{margin-bottom:10px;color:#28233e}.free-copy strong{color:#28233e}
.free-copy h2{margin:0 0 18px;font-size:clamp(32px,3.4vw,46px);line-height:1.06;letter-spacing:-.065em}.free-copy h2 em{font-family:Georgia,"Times New Roman",serif;font-weight:400;color:#645a84}
.free.is-still .free-work{display:none}.free.is-still .free-rest{margin-top:0}.free.is-still .free-copy{margin-top:34px}
.free.is-live .free-stick{overflow:hidden;padding:24px 0 20px}
.free.is-live canvas{display:block}.free.is-live .free-frame img{position:absolute;inset:0;height:100%;visibility:hidden}.free.is-live .free-rest{display:none}
.free.is-live .free-frame{width:min(100%,1280px,max(480px,calc((100svh - 320px)*16/9)));aspect-ratio:16/9}
.free.is-live .free-copy{display:block;height:218px;margin-top:20px}
.free.is-live .free-before,.free.is-live .free-after{position:absolute;left:22px;right:22px;top:0}.free.is-live .free-after{opacity:0;visibility:hidden}
@media(max-width:750px){.free-frame img{aspect-ratio:1;object-position:88% 0}.free.is-live .free-frame{width:min(100%,max(260px,calc(100svh - 300px)));aspect-ratio:1}.free.is-live .free-copy{height:224px;margin-top:16px}.free.is-live .free-copy p{font-size:15px;line-height:1.55}.free.is-live .free-copy .kicker{margin-bottom:7px}}
/* Al tocarla mientras trabaja, de su cabeza salen en blanco los datos de la atención (ejemplos ficticios) y se difuminan. */
.free-notes{display:none}.free.is-live .free-notes{display:block;position:absolute;inset:0;z-index:2;pointer-events:none}.free.is-live .free-frame{cursor:pointer;-webkit-tap-highlight-color:transparent}
.free-notes p{position:absolute;margin:0;opacity:0;color:#fff;font-size:17px;font-weight:700;line-height:1.35;text-align:center;white-space:nowrap;text-shadow:0 0 2px rgba(13,10,22,.9),0 1px 8px rgba(23,17,39,.85),0 0 20px rgba(42,37,64,.8)}
.free-notes p:before{content:'';position:absolute;z-index:-1;inset:-18px -28px;background:radial-gradient(closest-side,rgba(23,17,39,.66),rgba(42,37,64,.36) 55%,transparent)}
.free-notes small{display:block;font-size:10px;letter-spacing:.09em;text-transform:uppercase}
@media(max-width:750px){.free-notes p{font-size:14px}}
@media(max-width:380px){.free-kicker{font-size:10px;letter-spacing:.06em}.free.is-live .free-frame{width:min(100%,max(260px,calc(100svh - 312px)))}}
/* Colores de la aplicación (inspirados en Exocad): violeta, lavanda-gris y acento coral. */
.section-kicker,.access-intro .section-kicker,.practice-section .section-kicker,.free-kicker{color:#473a6d}
.showcase-heading .section-kicker,.faq-intro .section-kicker,.void-name{color:#f4a885}
.trust-strip b{color:#a8481f}.free-copy h2 em{color:#c95f35}.void-copy h1 em{color:#f4a885}
.void-cta,.primary{border:0;background:linear-gradient(135deg,#c95f35,#b2522c);color:#fff}.void-cta:hover,.primary:hover{background:linear-gradient(135deg,#b2522c,#9c4524);color:#fff}
.access-benefits li:before{border-color:#c95f35;background:linear-gradient(135deg,transparent 45%,#c95f35 46%,#c95f35 56%,transparent 57%) center/9px 9px no-repeat}
.practice-cta{background:linear-gradient(90deg,#f4f3f8,#fbeee8);border-left-color:#ef895f}
.specialty-section{background:linear-gradient(180deg,#2a2540,#171127)}.specialty-card:hover{border-color:#ef895f}
.faq-section{background:radial-gradient(circle at 86% 28%,rgba(201,118,90,.24),transparent 42%),linear-gradient(180deg,#171127,#0d0a16)}
.primary:focus-visible,.clinic:focus-visible,.alt:focus-visible,.outline-link:focus-visible,.nav-action:focus-visible,.void-cta:focus-visible{outline-color:#ef895f}
.brand svg{filter:none}.void .brand svg{filter:none}
/* Fondos claros como dentro de la aplicación: lavanda con resplandores coral y violeta, y tarjetas blancas. */
.canvas,.practice-section{background:#f3f1f7}.trust-strip{background:#e9e7f0}.sep,.practice-copy small,.practice-heading p,.practice-heading p:last-child,.practice-note,footer{color:#615f73}
.free,.access-section{background:radial-gradient(900px 420px at 95% -5%,rgba(239,137,95,.18),transparent 60%),radial-gradient(800px 500px at 0% 100%,rgba(109,79,143,.16),transparent 65%),#f3f1f7}
@media(max-width:600px){body{background:#f3f1f7}}
.pie{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;align-items:stretch;padding:34px clamp(14px,4.5vw,66px) 40px;background:#171127;color:#e9e7f0}
.pie-caja{border:1.5px solid #6d6491;border-radius:22px;padding:24px 24px 18px}
.pie h2{margin:0 0 10px;font-family:inherit;font-size:12px;font-weight:700;line-height:1.4;letter-spacing:.18em;text-transform:uppercase;color:#f4a885}
.pie a{display:flex;align-items:center;min-height:40px;margin:0;color:#f3f1f7;font-size:15px;font-weight:500;text-decoration:none;overflow-wrap:anywhere}
.pie a:hover,.pie a:focus-visible{text-decoration:underline;text-underline-offset:4px}
.pie-empresa{grid-column:1/-1;padding-block:22px;text-align:center}
.pie-correo{margin:2px 0 6px;color:#bdb7d3;font-size:13px;line-height:1.7;overflow-wrap:anywhere}.pie-correo span{color:#f3f1f7;user-select:all}
.pie-empresa p{margin:0;color:#bdb7d3;font-size:13px;line-height:1.7}.pie-empresa strong{color:#f3f1f7;white-space:nowrap}
.pie-empresa .pie-marca{margin-top:10px;color:#f3f1f7;font-size:13px;letter-spacing:.14em;text-transform:uppercase}
@media(max-width:750px){.pie{grid-template-columns:minmax(0,1fr);padding-top:24px}}
/* Botón flotante para preguntar al instante; la apertura y el pie le dejan espacio para que no tape nada. */
.wa{position:fixed;z-index:20;right:calc(14px + env(safe-area-inset-right,0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 15px;border-radius:999px;background:#25d366;color:#06260f;font-size:13px;font-weight:800;text-decoration:none;box-shadow:0 8px 22px rgba(13,10,22,.35)}
.wa:hover{background:#1fbd5a}.wa:focus-visible{outline:3px solid #ef895f;outline-offset:3px}
@media(max-width:600px){.void-copy{padding-bottom:calc(72px + env(safe-area-inset-bottom))}.pie{padding-bottom:calc(76px + env(safe-area-inset-bottom))}}
@media print{.wa{display:none}}
${PAPEL_CSS}
${VENTAJAS_CSS}</style></head>
<body><main>
<section class="void" id="inicio" aria-labelledby="titulo" data-diente="${mask.join(",")}">
<canvas aria-hidden="true"></canvas>
<header class="topbar">
<a class="brand" href="/" aria-label="SpeakDent, inicio">${MARK}<span class="word">Speak<span>Dent</span></span></a>
<nav class="nav" aria-label="Navegación principal"><a href="#especialidades">ESPECIALIDADES</a><a href="#herramientas">HERRAMIENTAS</a><a href="#preguntas">PREGUNTAS</a><a href="#acceso">ACCESO</a></nav>
<a class="nav-action" href="#acceso">Comenzar gratis</a>
</header>
<div class="void-tooth" aria-hidden="true">${toothStill(mask)}</div>
<span class="void-name" aria-hidden="true">Para cirujanos dentistas</span><span class="void-sr">Para cirujanos dentistas</span>
<div class="void-copy"><h1 id="titulo">Más tiempo.<br><em>Menos papeleo.</em></h1><p>Tu voz prepara la ficha. Tú decides qué se guarda.</p><a class="void-cta" href="#acceso">Entrar a SpeakDent</a></div>
</section>
<div class="canvas">
<div class="trust-strip" aria-label="Condiciones de acceso"><span><b>01</b> &nbsp; 100 % gratis, sin tarjeta</span><i class="line" aria-hidden="true"></i><span><b>02</b> &nbsp; 500 MB incluidos</span><i class="line" aria-hidden="true"></i><span><b>03</b> &nbsp; Espacio privado por profesional</span></div>
<section class="access-section" id="acceso" aria-labelledby="acceso-titulo"><div class="access-intro"><p class="section-kicker">Acceso a SpeakDent</p><h2 id="acceso-titulo">Tu espacio clínico empieza aquí.</h2><p>Entra con tu correo y un código de 6 dígitos. Si es tu primera vez, se crea tu espacio personal gratuito.</p><ul class="access-benefits"><li>Ficha clínica en tu consulta</li><li>Fotos y radiografías con 500 MB incluidos</li><li>Acceso a clínicas donde participas</li></ul></div>
<div class="access-panel"><h3>Ingresa a tu consulta</h3><p class="help">Escribe el correo que usarás en SpeakDent.</p>
${error ? `<p class="error" role="alert">${escape(error)}</p>` : ""}
<form class="mail" method="post" action="${EMAIL_LOGIN_PATH}" data-entrada-correo><label class="f" for="correo">Correo electrónico</label><input id="correo" name="correo" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="nombre@consulta.cl" required><div class="btn-row"><button class="primary" type="submit" name="entrada" value="personal" data-entrada="personal">Entrar a mi consulta</button><button class="clinic" type="submit" name="entrada" value="clinica" data-entrada="clinica">${BUILDING}Entrar a una clínica</button></div><label class="own"><input type="checkbox" name="equipo" value="compartido"><span>Es un computador que no es mío. La sesión se cierra a los 15 minutos sin uso y a las 2 horas.</span></label></form>
<p class="signup-note"><strong>¿Primera vez?</strong> Tu espacio personal incluye 500 MB para fotos y radiografías.</p><p class="sep" aria-hidden="true">o continúa con</p><a class="alt" href="${LOGIN_PATH}?entrada=personal" data-entrada="personal">${GOOGLE_G}Continuar con Google</a><p class="google-note">Si perteneces a una clínica, también puedes <a class="clinic-link" href="${LOGIN_PATH}?entrada=clinica" data-entrada="clinica">entrar con Google a ella</a>.</p></div></section>
</div>
<section class="free" data-libre aria-label="SpeakDent en la consulta diaria">
<div class="free-stick">
<canvas aria-hidden="true"></canvas>
<p class="free-kicker">SpeakDent / Tecnología para cirujanos dentistas</p>
<div class="free-frame"><img class="free-work" src="/portada/consulta-editorial.webp" width="1536" height="1024" alt="Cirujana dentista revisando una tableta en una consulta luminosa"><img class="free-rest" src="/portada/consulta-descanso.webp" width="1280" height="720" alt="La misma cirujana dentista descansando apoyada en el mesón, con las manos libres"></div>
<div class="free-notes" aria-hidden="true"><p><small>Acción realizada</small>Obturación pieza 1.6</p><p><small>Diagnóstico</small>Caries oclusal</p><p><small>Próxima cita</small>Jueves · 10:30</p><p><small>Costo del tratamiento</small>$85.000</p></div>
<div class="free-copy">
<div class="free-before"><p class="kicker">TU CONSULTA, MEJOR ORGANIZADA</p><p>Dicta la atención en tu ficha. SpeakDent prepara la evolución y los cambios del odontograma que correspondan. <strong>Tú revisas y apruebas; el odontograma se actualiza al guardar.</strong></p></div>
<div class="free-after"><p class="kicker">MENOS PAPELEO</p><h2>Tu ficha está lista.<br><em>El tiempo es tuyo.</em></h2><a class="outline-link" href="#acceso">Entrar a SpeakDent</a></div>
</div>
</div>
</section>
<div class="canvas">
${VENTAJAS_HTML}
<section class="specialty-section" id="especialidades" aria-labelledby="especialidades-titulo">
<div class="showcase-heading"><div><p class="section-kicker">Clínica / Especialidades</p><h2 id="especialidades-titulo">Cada disciplina,<br>su propio espacio.</h2></div><p>La información de cada tratamiento, organizada para seguir el caso sin perder el contexto.</p></div>
<div class="spotlight-panel" aria-label="Flujo de trabajo"><div class="spotlight-content"><div class="spotlight-top"><span>SpeakDent / Flujo de trabajo</span><span>01 — 03</span></div><h3>Tu voz prepara la ficha.<br>Tú decides qué se guarda.</h3><p>SpeakDent redacta una propuesta de evolución y prepara los hallazgos del odontograma a partir de lo dictado. Solo lo que apruebas se guarda y actualiza la ficha.</p><ol class="spotlight-steps"><li><span>01</span> Dicta la atención en tu ficha</li><li><span>02</span> Revisa evolución y odontograma</li><li><span>03</span> Aprueba y guarda los cambios</li></ol><a href="#acceso">Entrar a mi consulta</a></div></div>
<div class="specialty-grid">
<article class="specialty-card"><figure><img src="/portada/ortodoncia-editorial.webp" width="512" height="512" alt="Modelo dental con alineador transparente" loading="lazy" decoding="async"><span class="specialty-number" aria-hidden="true">01</span></figure><div class="specialty-copy"><span class="micro">Plan y controles</span><h3>Ortodoncia</h3><p>Fotos, diagnóstico, plan técnico y seguimiento de controles en la ficha.</p></div></article>
<article class="specialty-card"><figure><img src="/portada/implantologia-editorial.webp" width="512" height="512" alt="Implante dental y corona cerámica sobre piedra" loading="lazy" decoding="async"><span class="specialty-number" aria-hidden="true">02</span></figure><div class="specialty-copy"><span class="micro">Etapas e imágenes</span><h3>Implantología y rehabilitación</h3><p>Registra las etapas de implantes y su rehabilitación, con las imágenes clínicas en el mismo caso.</p></div></article>
<article class="specialty-card"><figure><img src="/portada/endodoncia-editorial.webp" width="512" height="512" alt="Instrumental endodóntico junto a un modelo de diente" loading="lazy" decoding="async"><span class="specialty-number" aria-hidden="true">03</span></figure><div class="specialty-copy"><span class="micro">Evolución por pieza</span><h3>Endodoncia</h3><p>Ordena diagnóstico, sesiones y evolución del tratamiento por pieza.</p></div></article>
<article class="specialty-card"><figure><img src="/portada/periodoncia-editorial.webp" width="512" height="512" alt="Sonda periodontal junto a un modelo dental" loading="lazy" decoding="async"><span class="specialty-number" aria-hidden="true">04</span></figure><div class="specialty-copy"><span class="micro">Dictado guiado</span><h3>Periodoncia</h3><p>Dicta el periodontograma por pieza y sitio: sondaje, margen y signos. Revisa las medidas y aplícalas al examen.</p></div></article>
</div><div class="specialty-outro"><span><strong>Y un odontograma general</strong> que acompaña la historia de cada paciente.</span><a href="#acceso">Conoce SpeakDent desde tu consulta</a></div>
</section>
<section class="practice-section" id="herramientas" aria-labelledby="herramientas-titulo"><div class="practice-heading"><div><p class="section-kicker">La práctica / De principio a fin</p><h2 id="herramientas-titulo">Más que una ficha clínica.</h2></div><p>Documentos, presupuestos y agenda conectados con el trabajo cotidiano de tu consulta.</p></div>
<div class="practice-grid">
<article class="practice-card" data-papel="cubos"><figure><img src="/portada/certificados-editorial.webp" width="887" height="887" alt="Documento profesional sobre una carpeta verde" loading="lazy" decoding="async">${PAPEL.certificados.capa}</figure><div class="practice-copy"><small>Documentación</small><h3>Certificados</h3><p>Prepara certificados vinculados a la ficha y revísalos antes de emitirlos.</p><p class="papel-lema">${PAPEL.certificados.lema}</p></div></article>
<article class="practice-card" data-papel="arrugar"><figure data-hoja="/portada/receta-hoja.webp"><img src="/portada/recetas-editorial.webp" width="512" height="512" alt="Papel de receta y medicamentos sobre una mesa" loading="lazy" decoding="async">${PAPEL.recetas.capa}</figure><div class="practice-copy"><small>Prescripción</small><h3>Recetas médicas</h3><p>Busca medicamentos en el catálogo precargado por principio activo o producto; tú completas la indicación.</p><p class="papel-lema">${PAPEL.recetas.lema}</p></div></article>
<article class="practice-card" data-papel="llenar"><figure><img src="/portada/presupuestos-editorial.webp" width="887" height="887" alt="Presupuesto ilustrativo con calculadora y modelo dental" loading="lazy" decoding="async">${PAPEL.presupuestos.capa}</figure><div class="practice-copy"><small>Tratamientos</small><h3>Presupuestos</h3><p>Presenta las prestaciones en PDF y sigue el avance del plan y sus pagos.</p><p class="papel-lema">${PAPEL.presupuestos.lema}</p></div></article>
<article class="practice-card" data-papel="avisar"><figure><img src="/portada/avisos-citas-editorial.webp" width="512" height="512" alt="Teléfono con calendario y símbolo de aviso de cita" loading="lazy" decoding="async">${PAPEL.citas.capa}</figure><div class="practice-copy"><small>Agenda</small><h3>Avisos de citas</h3><p>Envía confirmaciones por correo, automatízalas si lo activas o prepara el mensaje de WhatsApp para enviarlo.</p><p class="papel-lema">${PAPEL.citas.lema}</p></div></article>
</div><p class="practice-note">Las fotografías y documentos son ilustrativos; no muestran pacientes ni datos clínicos.</p><div class="practice-cta"><p>Menos tareas dispersas.<br>Más tiempo en la consulta.</p><a href="#acceso">Comenzar gratis</a></div></section>
<section class="faq-section" id="preguntas" aria-labelledby="preguntas-titulo"><div class="faq-layout"><div class="faq-intro"><p class="section-kicker">Respuestas / SpeakDent</p><h2 id="preguntas-titulo">FAQ</h2><p>Lo esencial para empezar a trabajar con tu consulta en SpeakDent.</p></div><div class="faq-list"><details class="faq-item"><summary>¿Puedo usar SpeakDent gratis?</summary><div class="faq-answer">Sí. El espacio personal incluye 500 MB para fotos y radiografías, sin tarjeta ni suscripción.</div></details><details class="faq-item"><summary>¿Cómo entro a mi consulta?</summary><div class="faq-answer">Escribe tu correo para recibir un código de 6 dígitos. También puedes continuar con Google o entrar a una clínica donde participas.</div></details><details class="faq-item"><summary>¿Puedo revisar antes de guardar?</summary><div class="faq-answer">Sí. SpeakDent redacta una propuesta de evolución y muestra los cambios sugeridos para el odontograma. Puedes corregirlos o rechazarlos antes de aprobar el guardado.</div></details><details class="faq-item"><summary>¿El odontograma se actualiza con el dictado?</summary><div class="faq-answer">Si el dictado incluye hallazgos dentales, SpeakDent propone los cambios correspondientes. El odontograma se actualiza solo con los hallazgos que apruebas al guardar.</div></details><details class="faq-item"><summary>¿También puedo dictar el periodontograma?</summary><div class="faq-answer">Sí. El dictado guiado recorre las piezas y los sitios, pide medidas como sondaje y margen gingival y muestra lo entendido. Tú revisas y aplicas esos valores al examen; no se guarda automáticamente.</div></details><details class="faq-item"><summary>¿Cómo se avisa a los pacientes de una cita?</summary><div class="faq-answer">Puedes enviar confirmaciones por correo; el envío automático es opcional y se activa desde la configuración. Para WhatsApp, SpeakDent prepara el mensaje y tú lo envías.</div></details></div></div><div class="faq-footer"><span>Tu práctica, con más espacio para lo importante.</span><a href="#acceso">Comenzar gratis</a></div></section>
<footer class="pie">
<div class="pie-caja"><h2>Contáctanos</h2><a href="/contacto">Enviar un mensaje</a><p class="pie-correo">También: <!--email_off--><span>${PUBLIC_CONTACT_EMAIL}</span><!--/email_off--></p></div>
<div class="pie-caja"><h2>Información</h2><a href="/acerca">Acerca de SpeakDent</a><a href="/privacidad">Política de privacidad</a><a href="/terminos">Términos de uso</a></div>
<div class="pie-caja pie-empresa"><p>SpeakDent es un sitio web de <strong>${COMPANY_NAME}</strong></p><p>RUT ${COMPANY_RUT} · ${COMPANY_LOCATION}</p><p class="pie-marca">© 2026 ${COMPANY_NAME}</p></div>
</footer>
</div></main><a class="wa" href="${PUBLIC_WHATSAPP_URL}" target="_blank" rel="noopener noreferrer" aria-label="Preguntar por WhatsApp (se abre en otra ventana)"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5Z"/></svg>WhatsApp</a><script src="/portada/diente-vacio.js?v=3" defer></script><script src="/portada/descanso.js?v=4" defer></script><script src="/portada/papel.js?v=3" defer></script></body></html>`;
}

/** Pantalla al salir de un equipo compartido: la sesión de SpeakDent ya se cerró; la de Google del navegador la cierra la persona. */
export function sharedLogoutPage(everywhere = false, viaEmail = false): string {
  return `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sesión cerrada · SpeakDent</title><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#eeedf3;background:#0d0a16}
main{max-width:440px;padding:28px;border-radius:20px;background:rgba(42,37,64,.82);border:1px solid rgba(189,183,211,.2);box-shadow:0 24px 60px rgba(13,10,22,.65)}h1{font-size:24px;margin:0 0 10px}p{color:#bdb7d3;margin:0 0 14px}
a{display:inline-flex;min-height:44px;align-items:center;padding:0 18px;border-radius:12px;font-weight:600;text-decoration:none;margin:4px 8px 0 0}
.go{background:#fff;color:#1a142a}.back{border:1px solid #5c4989;color:#eeedf3}</style></head>
<body><main>
<h1>${everywhere ? "Cerraste SpeakDent en todos tus equipos" : "Sesión de SpeakDent cerrada"}</h1>
${viaEmail ? `<p>${everywhere ? "Ya no queda ninguna sesión de SpeakDent abierta con tu correo." : "Entraste con tu correo y su código, así que en este computador no queda abierta ninguna cuenta ni sesión tuya."}</p>
<a class="go" href="/">Volver al inicio</a>
<p style="margin-top:18px;font-size:13px">Si en este computador abriste tu correo para leer el código, ciérralo también.</p>` : `<p>${everywhere ? "Ya no queda ninguna sesión de SpeakDent abierta con tu cuenta. SpeakDent no puede cerrar tu cuenta de Google: si este computador es ajeno, ciérrala también aquí." : "Este era un equipo compartido. Para que nadie más pueda entrar con tu cuenta desde este navegador, cierra también tu sesión de Google."}</p>
<a class="go" href="${GOOGLE_SIGN_OUT_URL}">Cerrar mi sesión de Google</a><a class="back" href="/">Volver al inicio</a>
<p style="margin-top:18px;font-size:13px">Consejo: en un computador ajeno abre una ventana de incógnito; al cerrarla, el navegador olvida todo.</p>`}
</main></body></html>`;
}
