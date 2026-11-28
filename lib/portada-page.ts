/** Portada pública de speakdent.cl: presentación cinematográfica, propuesta gratuita y acceso seguro por correo o Google. No muestra ni pide datos clínicos. */
import { LOGIN_PATH, EMAIL_LOGIN_PATH, GOOGLE_SIGN_OUT_URL } from "./google-login.ts";

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export const PORTADA_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const BUILDING = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#fb923c" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-5h6v5M10 9h4M12 7v4"/></svg>`;
const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
const CHECK = `<svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="#5eead4" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 10.5 3.6 3.6L15.5 6.8"/></svg>`;

const MARK = `<svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="sdg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#99f6e4"/><stop offset="55%" stop-color="#5eead4"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs><path d="M13 8c-4 0-7 3.2-7 8 0 4.6 1.6 7.4 2.6 11.6.8 3.4 1.4 6.4 3.4 6.4 2.4 0 2.2-4.2 3.6-7.2.8-1.6 1.6-2.4 2.4-2.4s1.6.8 2.4 2.4c1.4 3 1.2 7.2 3.6 7.2 2 0 2.6-3 3.4-6.4C32.4 23.4 34 20.6 34 16c0-4.8-3-8-7-8-3 0-4.4 1.6-7 1.6S16 8 13 8z" fill="none" stroke="url(#sdg)" stroke-width="2.3" stroke-linejoin="round"/><path d="M2 20h5l2-5 3 10 3-7 2 2h2M38 20h-3" fill="none" stroke="#38bdf8" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/></svg>`;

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

export function portadaPage(errorCode?: string | null): string {
  const error = errorCode ? (ERRORS[errorCode] ?? "No se pudo iniciar sesión. Vuelve a intentarlo.") : "";
  return `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>SpeakDent · Ficha clínica odontológica por voz · Acceso gratuito</title>
<meta name="description" content="Ficha clínica odontológica por voz para dentistas en Chile. Uso gratuito con 500 MB incluidos: dicta la atención y SpeakDent arma la evolución y el odontograma.">
<meta name="theme-color" content="#f5f9f8">
<style>
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:#f5f9f8}
body{font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#16333b;-webkit-font-smoothing:antialiased}
a{color:inherit}
.page{min-height:100vh;min-height:100dvh;overflow:hidden;background:radial-gradient(circle at 79% 18%,#dbf5ef 0,transparent 32%),#f5f9f8}
.shell{width:min(1160px,calc(100% - 48px));margin-inline:auto}
.topbar{height:92px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #dce9e7}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:23px;font-weight:760;letter-spacing:-.04em;text-decoration:none;color:#123d44}
.brand .word span{color:#138b83}.brand svg{width:36px;height:36px}
.top-right{display:flex;align-items:center;gap:26px;font-size:14px;color:#42626a}
.top-right a{text-decoration:none;font-weight:650}.top-right a:hover{text-decoration:underline;text-underline-offset:4px}
.top-pill{display:inline-flex;align-items:center;gap:7px;border:1px solid #b9e5db;border-radius:999px;background:#eaf8f4;padding:7px 12px;font-size:13px;font-weight:700;color:#087268}
.dot{width:7px;height:7px;border-radius:50%;background:#10a995}
.hero{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(380px,.92fr);align-items:center;gap:clamp(40px,7vw,112px);padding-block:clamp(55px,7.5vw,106px) 72px}
.intro{max-width:600px}
.eyebrow{margin:0 0 20px;font-size:13px;letter-spacing:.15em;text-transform:uppercase;font-weight:800;color:#138b83}
h1{font-size:clamp(42px,4.5vw,66px);line-height:1.07;letter-spacing:-.055em;font-weight:760;margin:0 0 24px;color:#14343a}
h1 em{font-style:normal;color:#098d81}
.lead{margin:0;max-width:570px;font-size:19px;line-height:1.6;color:#526c71}
.lead strong{color:#234a50;font-weight:700}
.proof{display:flex;flex-wrap:wrap;gap:12px 22px;margin-top:34px;color:#345960;font-size:14px;font-weight:620}
.proof span{display:inline-flex;align-items:center;gap:8px}.proof svg{flex:none}
.visual{position:relative;max-width:550px;margin-top:44px;border-radius:18px;background:#e3f2ef;border:1px solid #cce5df;padding:24px 25px;box-shadow:0 18px 44px rgba(29,91,87,.08)}
.visual:before{content:"";position:absolute;inset:12px;pointer-events:none;border:1px solid rgba(255,255,255,.65);border-radius:12px}
.visual-title{position:relative;margin:0 0 15px;font-size:12px;font-weight:780;letter-spacing:.11em;text-transform:uppercase;color:#427b77}
.flow{position:relative;display:flex;align-items:stretch;gap:9px}
.flow-item{flex:1;min-width:0;border-radius:12px;background:#fff;padding:15px 12px;box-shadow:0 4px 15px rgba(25,81,82,.06)}
.flow-item b{display:block;font-size:13px;color:#153d43}.flow-item small{display:block;font-size:11px;color:#6a8589;line-height:1.35;margin-top:4px}
.flow-num{display:grid;place-items:center;width:25px;height:25px;border-radius:7px;background:#e6f5f1;color:#138c81;font-size:12px;font-weight:800;margin-bottom:9px}
.card{background:#fff;border:1px solid #d7e7e4;border-radius:24px;padding:clamp(25px,3vw,38px);box-shadow:0 26px 60px rgba(29,78,76,.11),0 2px 8px rgba(29,78,76,.04)}
.card-kicker{display:inline-flex;align-items:center;gap:8px;margin-bottom:12px;color:#078b7e;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
.card-kicker:before{content:"";width:8px;height:8px;border-radius:50%;background:#16af9c}
.card h2{font-size:28px;line-height:1.2;letter-spacing:-.035em;color:#15373f;margin:0 0 8px}
.card-description{margin:0 0 26px;font-size:14px;color:#5e797d}
.mail{display:grid;gap:12px}.mail label.f{font-size:14px;font-weight:700;color:#264b51}
.mail input[type=email]{width:100%;min-height:54px;padding:0 16px;border:1px solid #bed3d3;border-radius:11px;background:#fcfefe;color:#17383e;font-size:16px;font-family:inherit}
.mail input[type=email]::placeholder{color:#8ba3a6}.mail input[type=email]:focus-visible{outline:3px solid #9ce1d5;border-color:#0e9386}
.btn-row{display:grid;gap:10px;margin-top:2px}.mail button{cursor:pointer;font-family:inherit}
.primary,.clinic{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:54px;width:100%;padding:0 16px;border-radius:11px;font-size:15px;font-weight:720;transition:background .15s,transform .15s}
.primary{border:1px solid #087c72;background:#087c72;color:#fff;box-shadow:0 8px 18px rgba(8,124,114,.16)}.primary:hover{background:#096b64}.primary:focus-visible,.clinic:focus-visible,.alt:focus-visible{outline:3px solid #83d7cb;outline-offset:2px}
.clinic{border:1px solid #c8dbd8;background:#fff;color:#244b51}.clinic:hover{background:#f1f9f7}
.clinic svg{stroke:#168e83}.own{display:flex;align-items:flex-start;gap:9px;margin-top:8px;color:#58757a;font-size:13px;line-height:1.5}.own input{flex:none;width:17px;height:17px;margin-top:2px;accent-color:#087c72}
.door-note{margin:0;font-size:13px;line-height:1.5;color:#718b8d}.signup-note{margin:18px 0 0;font-size:13px;line-height:1.5;color:#507273}.signup-note strong{color:#167d73}
.sep{display:flex;align-items:center;gap:12px;margin:20px 0;font-size:12px;color:#799497}.sep:before,.sep:after{content:"";height:1px;flex:1;background:#dbe8e5}
.alt{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:49px;border:1px solid #c9dcda;border-radius:11px;text-decoration:none;font-size:14px;font-weight:680;color:#264b51;background:#fff}.alt:hover{background:#f6faf9}
.clinic-link{font-weight:700;color:#087c72;text-underline-offset:3px}.google-note{margin-top:11px}
.error{margin:0 0 16px;padding:11px 13px;border-radius:10px;background:#fff2e9;border:1px solid #f6c8a5;color:#8b431e;font-size:14px}
.details{border-top:1px solid #dce9e7;padding-block:50px 62px}.details h2{margin:0 0 23px;font-size:26px;letter-spacing:-.035em;color:#173d43}.features{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:24px}.feature{border-left:2px solid #80cec3;padding-left:18px}.feature h3{font-size:16px;margin:0 0 6px;color:#1e4b50}.feature p{margin:0;color:#5c777b;font-size:14px;line-height:1.55}
.modules{margin:35px 0 0;display:flex;align-items:center;flex-wrap:wrap;gap:8px}.modules strong{font-size:13px;color:#56777a;margin-right:5px}.modules span{padding:6px 10px;background:#eaf5f2;border:1px solid #d2e8e2;border-radius:7px;color:#33625f;font-size:12px;font-weight:620}
footer{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-block:20px;border-top:1px solid #dce9e7;color:#6d8588;font-size:12px}footer a{text-decoration:none}footer a:hover{text-decoration:underline}
@media(max-width:850px){.hero{grid-template-columns:1fr;gap:36px;padding-block:52px}.intro{max-width:none}.visual{display:none}.card{max-width:600px}.features{gap:16px}}
@media(max-width:600px){.shell{width:min(100% - 36px,520px)}.topbar{height:70px}.brand{font-size:21px}.brand svg{width:32px;height:32px}.top-right>a{display:none}.top-pill{font-size:11px;padding:6px 9px}.hero{gap:27px;padding-block:38px 46px}.eyebrow{font-size:11px;margin-bottom:13px}h1{font-size:clamp(36px,9vw,47px);margin-bottom:15px}.lead{font-size:16px;line-height:1.5}.proof{margin-top:20px;gap:8px 17px;font-size:12px}.proof span:last-child{display:none}.card{padding:23px 19px;border-radius:18px}.card h2{font-size:24px}.card-description{margin-bottom:20px}.details{padding-block:36px 44px}.details h2{font-size:22px}.features{grid-template-columns:1fr;gap:21px}.modules{margin-top:27px}footer{align-items:flex-start;flex-direction:column;gap:8px}}
</style></head>
<body><main class="page">
<div class="shell">
<header class="topbar">
<a class="brand" href="/" aria-label="SpeakDent, inicio">${MARK}<span class="word">Speak<span>Dent</span></span></a>
<div class="top-right"><a href="/acerca">Conoce SpeakDent</a><span class="top-pill"><span class="dot" aria-hidden="true"></span>Acceso gratuito</span></div>
</header>
<div class="hero">
<section class="intro" aria-labelledby="titulo">
<p class="eyebrow">Plataforma clínica para odontólogos</p>
<h1 id="titulo">Menos tiempo en registros.<br><em>Más tiempo en consulta.</em></h1>
<p class="lead">Dicta la atención y SpeakDent te ayuda a redactar la evolución y actualizar el odontograma. <strong>Tu trabajo clínico, en un solo lugar.</strong></p>
<div class="proof" aria-label="Condiciones del acceso"><span>${CHECK}Gratis, sin tarjeta</span><span>${CHECK}500 MB incluidos</span><span>${CHECK}Espacio privado por profesional</span></div>
<div class="visual" aria-label="Flujo de trabajo de SpeakDent"><p class="visual-title">De la atención al registro</p><div class="flow"><div class="flow-item"><span class="flow-num">1</span><b>Dicta</b><small>Registra la atención con tu voz</small></div><div class="flow-item"><span class="flow-num">2</span><b>Revisa</b><small>Confirma la evolución propuesta</small></div><div class="flow-item"><span class="flow-num">3</span><b>Continúa</b><small>Ficha y odontograma al día</small></div></div></div>
</section>
<section class="card" aria-labelledby="acceso-titulo">
<span class="card-kicker">Tu espacio clínico</span>
<h2 id="acceso-titulo">Comienza con tu correo</h2>
<p class="card-description">Crea tu cuenta gratuita o entra a tu consulta. Te enviaremos un código de 6 dígitos.</p>
${error ? `<p class="error" role="alert">${escape(error)}</p>` : ""}
<form class="mail" method="post" action="${EMAIL_LOGIN_PATH}" data-entrada-correo>
<label class="f" for="correo">Correo electrónico</label>
<input id="correo" name="correo" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254" placeholder="nombre@consulta.cl" required>
<div class="btn-row"><button class="primary" type="submit" name="entrada" value="personal" data-entrada="personal">Entrar a mi consulta</button><button class="clinic" type="submit" name="entrada" value="clinica" data-entrada="clinica">${BUILDING}Entrar a una clínica</button></div>
<label class="own"><input type="checkbox" name="equipo" value="compartido"><span>Es un computador que no es mío. La sesión se cierra a los 15 minutos sin uso y a las 2 horas.</span></label>
</form>
<p class="signup-note"><strong>¿Primera vez?</strong> Tu espacio personal incluye 500 MB para fotos y radiografías, sin suscripción.</p>
<p class="sep" aria-hidden="true">o continúa con</p>
<a class="alt" href="${LOGIN_PATH}?entrada=personal" data-entrada="personal">${GOOGLE_G}Continuar con Google</a>
<p class="door-note google-note">Si perteneces a una clínica, también puedes <a class="clinic-link" href="${LOGIN_PATH}?entrada=clinica" data-entrada="clinica">entrar con Google a ella</a>.</p>
</section>
</div>
<section class="details" aria-labelledby="detalles-titulo"><h2 id="detalles-titulo">Una consulta mejor organizada</h2><div class="features"><div class="feature"><h3>Dictado clínico</h3><p>Registra lo ocurrido durante la atención y revisa la evolución antes de guardarla.</p></div><div class="feature"><h3>Odontograma conectado</h3><p>Consulta y actualiza los hallazgos dentales desde la misma ficha.</p></div><div class="feature"><h3>Tu información en orden</h3><p>Mantén fichas, fotografías y radiografías en tu espacio de trabajo.</p></div></div><div class="modules" aria-label="Áreas clínicas"><strong>Para tu práctica</strong><span>Odontograma</span><span>Endodoncia</span><span>Periodoncia</span><span>Implantología</span><span>Ortodoncia</span></div></section>
<footer><span>© SpeakDent · Plataforma clínica odontológica</span><span><a href="/acerca">Acerca</a> · <a href="/privacidad">Privacidad</a> · <a href="/terminos">Términos</a></span></footer>
</div>
</main></body></html>`;
}

/** Pantalla al salir de un equipo compartido: la sesión de SpeakDent ya se cerró; la de Google del navegador la cierra la persona. */
export function sharedLogoutPage(everywhere = false, viaEmail = false): string {
  return `<!doctype html>
<html lang="es-CL"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sesión cerrada · SpeakDent</title><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#e6eefc;background:#050814}
main{max-width:440px;padding:28px;border-radius:20px;background:rgba(15,23,42,.82);border:1px solid rgba(148,163,184,.2);box-shadow:0 24px 60px rgba(2,6,23,.65)}h1{font-size:24px;margin:0 0 10px}p{color:#aebbd4;margin:0 0 14px}
a{display:inline-flex;min-height:44px;align-items:center;padding:0 18px;border-radius:12px;font-weight:600;text-decoration:none;margin:4px 8px 0 0}
.go{background:#fff;color:#0f172a}.back{border:1px solid #475569;color:#e6eefc}</style></head>
<body><main>
<h1>${everywhere ? "Cerraste SpeakDent en todos tus equipos" : "Sesión de SpeakDent cerrada"}</h1>
${viaEmail ? `<p>${everywhere ? "Ya no queda ninguna sesión de SpeakDent abierta con tu correo." : "Entraste con tu correo y su código, así que en este computador no queda abierta ninguna cuenta ni sesión tuya."}</p>
<a class="go" href="/">Volver al inicio</a>
<p style="margin-top:18px;font-size:13px">Si en este computador abriste tu correo para leer el código, ciérralo también.</p>` : `<p>${everywhere ? "Ya no queda ninguna sesión de SpeakDent abierta con tu cuenta. SpeakDent no puede cerrar tu cuenta de Google: si este computador es ajeno, ciérrala también aquí." : "Este era un equipo compartido. Para que nadie más pueda entrar con tu cuenta desde este navegador, cierra también tu sesión de Google."}</p>
<a class="go" href="${GOOGLE_SIGN_OUT_URL}">Cerrar mi sesión de Google</a><a class="back" href="/">Volver al inicio</a>
<p style="margin-top:18px;font-size:13px">Consejo: en un computador ajeno abre una ventana de incógnito; al cerrarla, el navegador olvida todo.</p>`}
</main></body></html>`;
}
