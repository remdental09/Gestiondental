/** Páginas públicas (sin inicio de sesión) exigidas por Google para publicar y verificar la app de OAuth: descripción, política de privacidad y términos de uso. */
import { COMPANY_LOCATION, COMPANY_NAME, COMPANY_RUT, PUBLIC_CONTACT_EMAIL } from "./company.ts";
import { CONTACT_MESSAGE_MAX, CONTACT_MESSAGE_MIN, CONTACT_TOPICS } from "./contact.ts";
export { PUBLIC_CONTACT_EMAIL };
export const PUBLIC_UPDATED = "30 de noviembre de 2026";
export const PRIVACY_UPDATED = "10 de diciembre de 2026";

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/** La dirección se muestra como texto (sin «mailto»); «email_off» evita que Cloudflare la oculte tras un script. */
const CONTACT_ADDRESS = `<!--email_off--><strong class="correo">${PUBLIC_CONTACT_EMAIL}</strong><!--/email_off-->`;
const CONTACT_LINK = `<a href="/contacto">formulario de contacto</a>`;

function layout(title: string, body: string) {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · SpeakDent</title>
<meta name="robots" content="index,follow">
<style>
body{margin:0;font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;color:#35343f;background:#f3f1f7}
main{max-width:760px;margin:0 auto;padding:32px 20px 64px}
.card{background:#fff;border:1px solid #dddbe6;border-radius:16px;padding:28px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:20px;margin:28px 0 8px;color:#473a6d}
p,li{color:#35343f}a{color:#5d4a8a;overflow-wrap:anywhere}small{color:#6b6a7c}
nav{margin-bottom:16px;font-size:14px}
footer{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:10px;margin-top:20px;font-size:14px}
footer div{border:1.5px solid #bdb7d3;border-radius:20px;padding:20px 22px}
footer h2{margin:0 0 8px;font-size:12px;letter-spacing:.16em;text-transform:uppercase}
footer a{display:block;padding:6px 0;overflow-wrap:anywhere}
.correo{user-select:all;overflow-wrap:anywhere}
footer .empresa{grid-column:1/-1;text-align:center}footer strong{white-space:nowrap}footer p{margin:2px 0;color:#615f73}
</style></head><body><main><nav><a href="/">SpeakDent</a> · <a href="/acerca">Acerca</a> · <a href="/privacidad">Política de privacidad</a> · <a href="/terminos">Términos de uso</a></nav><div class="card">${body}</div><footer>
<div><h2>Contáctanos</h2><a href="/contacto">Enviar un mensaje</a><p>También: ${CONTACT_ADDRESS}</p></div>
<div><h2>Información</h2><a href="/acerca">Acerca de</a><a href="/privacidad">Política de privacidad</a><a href="/terminos">Términos de uso</a></div>
<div class="empresa"><p>SpeakDent es un sitio web de <strong>${COMPANY_NAME}</strong></p><p>RUT ${COMPANY_RUT} · ${COMPANY_LOCATION}</p><p>© 2026 ${COMPANY_NAME}</p></div>
</footer></main></body></html>`;
}

export function aboutPage() {
  return layout("Acerca de", `
<h1>SpeakDent</h1>
<p><small>Ficha clínica odontológica con dictado asistido por inteligencia artificial</small></p>
<p>SpeakDent es una aplicación web para que cirujanos dentistas en Chile gestionen sus fichas clínicas: pacientes, odontograma, evoluciones, presupuestos, agenda e imágenes.</p>
<h2>Qué hace</h2>
<ul>
<li>Permite dictar por voz la atención del paciente y ordena el texto como evolución clínica, para que el profesional lo revise y confirme.</li>
<li>Mantiene el odontograma, los diagnósticos y las prestaciones del paciente.</li>
<li>Opcionalmente, guarda una copia de respaldo de cada ficha en el Google Drive del propio profesional.</li>
<li>Opcionalmente, muestra en su agenda las citas de su Google Calendar; crea, cambia y borra en ese calendario las citas que gestiona desde la aplicación; y envía desde su Gmail correos de su consulta, como confirmaciones de cita, presupuestos y documentos para sus pacientes.</li>
</ul>
<h2>Acceso</h2>
<p>El uso es para profesionales registrados. Cada profesional ingresa con su cuenta de Google y ve únicamente sus propias fichas. El uso es gratuito.</p>
<p>Más información sobre el tratamiento de datos en la <a href="/privacidad">Política de privacidad</a> y en los <a href="/terminos">Términos de uso</a>. Contacto: ${CONTACT_LINK} o ${CONTACT_ADDRESS}.</p>`);
}

export function privacyPage() {
  return layout("Política de privacidad", `
<h1>Política de privacidad</h1>
<p><small>Última actualización: ${PRIVACY_UPDATED}</small></p>
<p>Esta política explica qué datos trata <strong>SpeakDent</strong> (la «aplicación»), para qué los usa y cómo puedes controlarlos. Responsable del servicio: ${COMPANY_NAME}, RUT ${COMPANY_RUT}, ${COMPANY_LOCATION}. Contacto: ${CONTACT_LINK} o ${CONTACT_ADDRESS}.</p>

<h2>1. Datos que se tratan</h2>
<ul>
<li><strong>Datos del profesional:</strong> correo electrónico y nombre de su cuenta de Google al iniciar sesión, y los datos que el propio profesional ingresa al registrarse: nombre, apellido, RUT y especialidad.</li>
<li><strong>Datos clínicos de pacientes</strong> que el profesional registra: identificación, odontograma, diagnósticos, evoluciones, presupuestos, pagos, agenda e imágenes. Son datos sensibles y se tratan con reserva.</li>
<li><strong>Mensajes de contacto:</strong> el nombre, el correo y el texto que envíes por el formulario «Contáctanos», que se guardan en la plataforma, nos llegan por correo y se usan solo para atender tu requerimiento.</li>
<li><strong>Dictados por voz:</strong> el audio y su transcripción, usados para redactar la evolución clínica.</li>
<li><strong>Asistente de voz Niza (opcional):</strong> el audio de lo que le dices mientras la tienes abierta y lo que ella responde, para hacer en la aplicación lo que le pides.</li>
</ul>

<h2>2. Para qué se usan</h2>
<p>Únicamente para prestar el servicio al profesional: mantener su ficha clínica, transcribir y ordenar sus dictados, mostrar su agenda y, si lo autoriza, respaldar sus fichas. No se venden, no se usan para publicidad y no se comparten con terceros para fines propios de ellos.</p>

<h2>3. Datos de tu cuenta de Google</h2>
<ul>
<li><strong>Inicio de sesión:</strong> se usa el correo y el nombre de tu cuenta de Google solo para identificarte y separar tus fichas de las de otros profesionales.</li>
<li><strong>Google Drive (opcional, permiso <em>drive.file</em>):</strong> solo permite a la aplicación crear y leer los archivos y carpetas que ella misma crea. Con él crea una carpeta «Pacientes» en tu Drive y guarda allí una copia de cada ficha. Si lo eliges, también guarda allí, en una carpeta «SpeakDent CAD-CAM» ordenada por paciente, los escaneos 3D y diseños (archivos o carpetas completas) que subas desde el módulo CAD/CAM, y los lee de vuelta para mostrártelos. Con «Elegir de mi Drive» se abre el selector de Google y la app solo recibe acceso a los archivos que tú elijas ahí. No ve ni modifica ningún otro archivo de tu Drive.</li>
<li><strong>Google Calendar, lectura (opcional, permiso <em>calendar.readonly</em>):</strong> obtiene la lista de tus calendarios y lee los eventos de los que elijas, para mostrarlos en la agenda de la aplicación, actualizarlos periódicamente y avisarte de los cambios. La aplicación guarda de cada evento los datos de la agenda (como título, fecha y hora) y, si en su descripción o invitados hay un celular o un correo, guarda solo ese dato para reconocer al paciente. No modifica nada con este permiso.</li>
<li><strong>Google Calendar, citas (opcional, permiso <em>calendar.events</em>):</strong> crea, modifica y borra eventos en tu calendario cuando agendas, cambias o borras una cita desde la aplicación, incluidas las citas que ya estaban en Google Calendar, para que ambas agendas coincidan. El evento puede llevar el nombre y el celular del paciente, el box y el profesional. No borra calendarios ni cambia su configuración.</li>
<li><strong>Google Calendar, ajustes (opcional, permiso <em>calendar.calendarlist</em>):</strong> si eliges quitar avisos de eventos nuevos, la app consulta los ajustes del calendario principal de la cuenta elegida y desactiva únicamente ese correo. El cambio se aplica a todos los eventos nuevos de ese calendario. Conserva los demás avisos. Esta autorización se usa durante el cambio y no se guarda.</li>
<li><strong>Gmail, solo envío (opcional, permiso <em>gmail.send</em>):</strong> envía desde la cuenta que conectes los correos de tu consulta: confirmaciones de cita, presupuestos, documentos clínicos en PDF, enlaces para firmar consentimientos y la copia firmada a tus pacientes; la agenda semanal y las invitaciones a tu equipo; correos de prueba; y, solo como respaldo si falla el envío propio de la aplicación, códigos de ingreso y de seguridad. Algunos envíos son automáticos, como la copia de un consentimiento recién firmado o las confirmaciones y la agenda semanal cuando las activas. No lee, no busca ni borra tus correos.</li>
<li>Cada permiso se pide por separado y solo cuando activas la función correspondiente. Los tokens que se conservan se guardan cifrados y se usan únicamente para esa función.</li>
<li>Los datos obtenidos de Google se usan solo para mostrar o realizar estas funciones al propio profesional y a las personas de su equipo a las que dé acceso; la empresa no los lee, salvo con tu consentimiento expreso, por seguridad o por obligación legal.</li>
<li>Si usas el asistente de voz Niza y le pides revisar tu agenda, las citas que lee pueden incluir eventos tomados de tu Google Calendar (título, fecha y hora); esos datos se envían a OpenAI solo durante esa conversación y solo para responderte.</li>
<li>Si tú conectas y autorizas un asistente externo (por ejemplo, ChatGPT) a tu cuenta de SpeakDent, ese asistente recibe los datos de las fichas que le pidas, que pueden incluir citas tomadas de tu Google Calendar.</li>
<li>El uso que la aplicación hace de la información recibida de las APIs de Google cumple con la <a href="https://developers.google.com/terms/api-services-user-data-policy">Política de Datos de Usuario de los Servicios de API de Google</a>, incluidos los requisitos de uso limitado. Esos datos no se transfieren a terceros, salvo lo necesario para operar el servicio, ni se usan para publicidad ni para entrenar modelos de IA de uso general.</li>
</ul>

<h2>4. Proveedores que procesan datos</h2>
<ul>
<li><strong>Cloudflare:</strong> aloja la aplicación, controla el acceso y almacena la base de datos y las imágenes. Su servicio de IA (Workers AI) puede ordenar el texto de un dictado como respaldo de OpenAI.</li>
<li><strong>OpenAI:</strong> recibe el audio y el texto de los dictados para transcribirlos y estructurarlos mediante su API, únicamente para generar la evolución solicitada. Si usas el botón «Ayuda», recibe también la pregunta que escribes sobre el uso de la aplicación. Si en «Imágenes» está activada la opción «Verificar el tipo con IA», recibe además una copia reducida de cada imagen que agregas (salvo las ventanas de Blue Sky Plan, que la app reconoce sola), que puede mostrar datos impresos en ella, solo para reconocer de qué tipo es; puedes desactivarla en esa pantalla. Si usas «Pegar o subir informe», reenvías archivos a informes@speakdent.cl o los subes en «Imagenología recibida» o «Exámenes, pases y dispositivos médicos», recibe una copia del archivo (y, en los reenviados, el asunto y el texto del correo) para leer el centro o laboratorio, quien firma, la fecha, el tipo de examen y el nombre y RUT del paciente (estos dos solo sirven para sugerir la ficha); en los exámenes médicos y pases reenviados copia además su conclusión o indicaciones para que las revises. Si usas el asistente de voz Niza, recibe el audio de la conversación y los datos de la ficha o de la agenda que Niza consulta para cumplir lo que le pides. OpenAI no usa los datos enviados por su API para entrenar sus modelos.</li>
<li><strong>Google:</strong> inicio de sesión y, si los autorizas, respaldo en tu propio Drive, lectura, creación, cambio y borrado de citas en tu Calendar y envío de correos desde tu Gmail.</li>
</ul>

<h2>5. Seguridad y aislamiento</h2>
<p>El acceso exige autenticación. Cada profesional ve solo sus propias fichas. Las conexiones usan HTTPS y los tokens de Google se almacenan cifrados. Ningún sistema es infalible; ante un incidente que afecte tus datos te avisaremos.</p>

<h2>6. Conservación y eliminación</h2>
<p>Los datos se conservan mientras uses el servicio. Puedes solicitar la eliminación de tu cuenta y de tus datos desde el ${CONTACT_LINK} o escribiendo a ${CONTACT_ADDRESS}. Algunos datos clínicos pueden requerir conservarse por el plazo que la normativa chilena exija al profesional. Puedes desconectar Drive, Calendar o Gmail desde la aplicación, o revocar en cualquier momento el acceso desde tu cuenta de Google (<a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>); al revocarlo, la aplicación deja de usar esos datos.</p>

<h2>7. Tus derechos</h2>
<p>Puedes pedir acceso, rectificación o eliminación de tus datos personales, y oponerte a su tratamiento, escribiendo al correo de contacto. Si eres paciente, tu ficha es responsabilidad de tu profesional tratante; dirígete a él.</p>

<h2>8. Cambios</h2>
<p>Si esta política cambia, se actualizará esta página con una nueva fecha.</p>`);
}


export function termsPage() {
  return layout("Términos de uso", `
<h1>Términos de uso</h1>
<p><small>Última actualización: ${PUBLIC_UPDATED}</small></p>
<p>Estos términos regulan el uso de <strong>SpeakDent</strong> (la «aplicación»), disponible en speakdent.cl. Responsable del servicio: ${COMPANY_NAME}, RUT ${COMPANY_RUT}, ${COMPANY_LOCATION}. Contacto: ${CONTACT_LINK} o ${CONTACT_ADDRESS}.</p>

<h2>1. Quién puede usarla</h2>
<p>La aplicación está dirigida a profesionales de la odontología. Al registrarte declaras que los datos de tu registro (nombre, documento de identidad y especialidad) son verdaderos y que usarás la aplicación en el ejercicio de tu profesión.</p>

<h2>2. Servicio gratuito y en desarrollo</h2>
<p>El uso es gratuito y sin suscripción. La aplicación está en desarrollo activo: sus funciones pueden cambiar, y puede tener errores o interrupciones. Se entrega «tal como está», sin garantía de disponibilidad continua.</p>

<h2>3. Responsabilidad clínica</h2>
<p>La aplicación propone; el profesional confirma. La transcripción del dictado, la redacción de evoluciones, los diagnósticos sugeridos, las prestaciones y los cambios al odontograma o periodontograma son sugerencias que el profesional debe revisar antes de guardarlas. Las decisiones clínicas y el contenido final de la ficha son responsabilidad exclusiva del profesional tratante.</p>

<h2>4. Datos de los pacientes</h2>
<p>El profesional es responsable de contar con la base legal para registrar los datos de sus pacientes y de cumplir la normativa chilena aplicable a la ficha clínica y a los datos de salud. La aplicación trata esos datos solo para prestarle el servicio, según la <a href="/privacidad">Política de privacidad</a>.</p>

<h2>5. Respaldo</h2>
<p>El respaldo en Google Drive es una función opcional que depende de la conexión que autorices. Te recomendamos activarlo y revisar periódicamente que tus copias estén al día; la aplicación no reemplaza tus propias obligaciones de conservación de la ficha clínica.</p>

<h2>6. Uso adecuado</h2>
<p>No debes intentar acceder a fichas de otros profesionales, vulnerar la seguridad del servicio ni usarlo para fines ilícitos. Podemos suspender una cuenta que incumpla estos términos.</p>

<h2>7. Término de la cuenta</h2>
<p>Puedes dejar de usar la aplicación y pedir la eliminación de tu cuenta escribiendo al correo de contacto. Antes de eliminarla puedes exportar o respaldar tus fichas.</p>

<h2>8. Cambios</h2>
<p>Si estos términos cambian, se actualizará esta página con una nueva fecha. Se rigen por la legislación de Chile.</p>`);
}

const FORM_STYLE = `<style>form{display:grid;gap:14px;margin-top:18px}label{display:grid;gap:5px;font-weight:600;font-size:14px}
input,select,textarea{box-sizing:border-box;width:100%;min-height:44px;padding:10px 12px;border:1px solid #bdb7d3;border-radius:10px;background:#fff;color:#35343f;font:16px/1.4 inherit;font-family:inherit}
button{min-height:48px;border:0;border-radius:10px;background:#473a6d;color:#fff;font:700 15px/1 inherit;font-family:inherit;cursor:pointer}
.aviso{margin:16px 0 0;padding:12px 14px;border-radius:10px;border:1px solid #e8b4b4;background:#fdf0f0;color:#8c2f2f}.listo{border-color:#a9d9bd;background:#eefaf3;color:#1f6640}
.trampa{position:absolute;left:-9999px}</style>`;

/** speakdent.cl/contacto: formulario sin JavaScript. «sitio» es una casilla trampa para programas automáticos. */
export function contactPage({ sent = false, error = "", values = {} }: { sent?: boolean; error?: string; values?: { name?: string; email?: string; topic?: string; message?: string } } = {}) {
  const options = Object.entries(CONTACT_TOPICS).map(([key, label]) => `<option value="${key}"${values.topic === key ? " selected" : ""}>${label}</option>`).join("");
  const form = `<form method="post" action="/contacto" accept-charset="utf-8">
<label>Tu nombre<input name="nombre" autocomplete="name" required minlength="2" maxlength="120" value="${escape(values.name ?? "")}"></label>
<label>Tu correo<input name="correo" type="email" autocomplete="email" required maxlength="200" value="${escape(values.email ?? "")}"></label>
<label>Motivo<select name="tema">${options}</select></label>
<label>Tu mensaje<textarea name="mensaje" rows="6" required minlength="${CONTACT_MESSAGE_MIN}" maxlength="${CONTACT_MESSAGE_MAX}">${escape(values.message ?? "")}</textarea></label>
<div class="trampa" aria-hidden="true"><label>No completar<input name="sitio" tabindex="-1" autocomplete="off"></label></div>
<small>No incluyas datos de pacientes.</small>
<button type="submit">Enviar mensaje</button></form>`;
  return layout("Contáctanos", `${FORM_STYLE}
<h1>Contáctanos</h1>
${sent ? `<p class="aviso listo" role="status">Recibimos tu mensaje. Te responderemos al correo que indicaste.</p><p><a href="/">Volver a SpeakDent</a></p>` : `<p>Cuéntanos qué necesitas y te responderemos por correo.</p>${error ? `<p class="aviso" role="alert">${escape(error)}</p>` : ""}${form}`}
<p>Para otros asuntos también puedes escribirnos a ${CONTACT_ADDRESS}.</p>`);
}
