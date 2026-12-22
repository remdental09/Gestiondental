import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { patientIntakeLinks, patientIntakePublicLinks, patients } from "@/db/schema";
import { getDb } from "@/db";
import { hasFourNameParts } from "@/app/patient-identity";
import { isValidChileanRut, storedDocument } from "@/lib/patient-document";
import { isValidEmail } from "@/lib/appointment-mail";
import { newVerifyToken } from "@/lib/document-verification";
import { PHONE_COUNTRIES } from "@/lib/phone-countries";
import { queueIntakeReceipt } from "@/app/intake-receipt-mail";
import { loadIntakeSender } from "@/app/intake-sender";
import { INTAKE_CODE, intakePageTitle, intakePreviewTags, senderLabel } from "@/lib/intake-invite";
import { normalizeIntakeExtra, intakeExtraHasData } from "@/lib/intake-extra";
import { COMUNAS, REGIONES } from "@/lib/listas/comunas";
import { CIUDADES_Y_COMUNAS } from "@/lib/listas/ciudades";
import { OCUPACIONES } from "@/lib/listas/ocupaciones";
import { PAISES } from "@/lib/listas/nacionalidades";
import { HEALTH_CONSENT_TEXT, HEALTH_DECLARATION_TEXT, HEALTH_QUESTIONS, detailMax, PREGNANCY_OPTIONS, parseHealthDeclaration } from "@/lib/health-declaration";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};
const jsonHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const esc = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: jsonHeaders });
const fail = (message: string, status = 400) => json({ error: message }, status);
const hashToken = async (token: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
};
const tokenOk = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{32}$/.test(value);
const chileToday = (date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
function validBirthDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day || value > chileToday()) return false;
  const todayYear = Number(chileToday().slice(0, 4));
  return year >= todayYear - 125;
}
function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}
function capitalizeNamePart(value: string) {
  return value.replace(/(^|[\s'-])(\p{L})/gu, (_, separator: string, letter: string) => separator + letter.toUpperCase());
}
async function activeLink(token: unknown) {
  if (!tokenOk(token)) return null;
  const [row] = await getDb().select().from(patientIntakeLinks)
    .where(and(eq(patientIntakeLinks.tokenHash, await hashToken(token)), isNull(patientIntakeLinks.usedAt), gt(patientIntakeLinks.expiresAt, new Date().toISOString())))
    .limit(1);
  return row ?? null;
}

async function activePublicLink(token: unknown) {
  const short = typeof token === "string" && INTAKE_CODE.test(token);
  if (!short && !tokenOk(token)) return null;
  const [row] = await getDb().select().from(patientIntakePublicLinks)
    .where(eq(short ? patientIntakePublicLinks.shortCode : patientIntakePublicLinks.publicToken, token as string))
    .limit(1);
  return row ?? null;
}

function page(title: string, body: string, status = 200, script = "", head = "") {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const nonce = btoa(binary);
  const response = new Response(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>${head}</head><body style="margin:0;background:#f9f4ef;font-family:Arial,Helvetica,sans-serif;color:#37353e"><main style="max-width:560px;margin:0 auto;padding:20px"><section style="background:#fff;border:1px solid #efe9e3;border-radius:14px;padding:24px">${body}</section><p style="font-size:12px;line-height:1.5;color:#6e6b7b;margin:14px 4px">Este formulario recopila tus datos de identificación y contacto y una declaración de salud para preparar tu ficha. Tus respuestas de salud son datos sensibles: las ve solo el personal de la clínica, quedan en tu ficha clínica y el cirujano dentista las revisará contigo en la consulta. No reemplazan la evaluación del cirujano dentista.</p></main>${script ? `<script nonce="${nonce}">${script}</script>` : ""}</body></html>`,
    { status, headers: { ...headers, "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } },
  );
  return response;
}

const HEALTH_STYLE = `<style>.hq{border:1px solid #efe9e3;border-radius:12px;padding:12px;margin:10px 0 0}.hq legend{font-size:15px;font-weight:700;line-height:1.35;padding:0 4px}.yn{display:flex;gap:8px;margin-top:8px}.yn label{flex:1;position:relative}.yn input{position:absolute;opacity:0;inset:0}.yn span{display:block;text-align:center;padding:12px 6px;border:1px solid #ded6cf;border-radius:9px;font-size:16px;font-weight:700;background:#fff}.yn input:checked+span{background:#594775;border-color:#594775;color:#fff}.yn input:focus-visible+span{outline:3px solid #c9b8e3}.hq.missing{border-color:#a43542;background:#fff5f5}.hd{display:none;margin-top:8px}.hd.on{display:block}.pg{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.pg label{position:relative}.pg input{position:absolute;opacity:0;inset:0}.pg span{display:block;text-align:center;padding:11px 6px;border:1px solid #ded6cf;border-radius:9px;font-size:14px;font-weight:700;background:#fff}.pg input:checked+span{background:#594775;border-color:#594775;color:#fff}</style>`;

function healthSection(inputStyle: string) {
  const questions = HEALTH_QUESTIONS.map(q => `<fieldset class="hq" data-q="${q.id}"><legend>${esc(q.text)}</legend><div class="yn"><label><input type="radio" name="hq-${q.id}" value="si"><span>Sí</span></label><label><input type="radio" name="hq-${q.id}" value="no"><span>No</span></label></div>${q.detail ? `<label class="hd" id="hd-${q.id}" style="font-size:13px;font-weight:700">${esc(q.detail)}<textarea id="hdt-${q.id}" maxlength="${detailMax(q)}" rows="2" style="${inputStyle};resize:vertical;font-family:inherit"></textarea></label>` : ""}</fieldset>`).join("");
  const pregnancy = `<fieldset class="hq" data-q="embarazo"><legend>¿Estás embarazada o amamantando?</legend><div class="pg">${PREGNANCY_OPTIONS.map(([value, text]) => `<label><input type="radio" name="hq-embarazo" value="${value}"><span>${esc(text)}</span></label>`).join("")}</div></fieldset>`;
  return `<section id="health" style="margin-top:26px;padding-top:18px;border-top:2px solid #efe9e3"><p style="margin:0 0 4px;font-size:13px;color:#6e6b7b">Paso 2 de 2</p><h2 style="font-size:20px;margin:0 0 6px">Declaración de salud</h2><p style="font-size:14px;line-height:1.5;margin:0 0 4px">Tu salud general influye en tu tratamiento dental. Responde «Sí» o «No»; si es «Sí», cuéntanos un poco más.</p>${questions}${pregnancy}<label for="hSigner" style="display:block;margin-top:16px;font-size:14px;font-weight:700">Nombre de quien declara *<input id="hSigner" maxlength="120" autocomplete="name" style="${inputStyle}"></label><p style="font-size:12px;color:#6e6b7b;margin:5px 0 0">Si completas el formulario por un menor o por otra persona, escribe tu nombre y parentesco.</p><label style="display:flex;gap:10px;align-items:flex-start;margin-top:14px;font-size:14px;line-height:1.45"><input id="hAccept" type="checkbox" style="width:22px;height:22px;flex:0 0 22px;margin:1px 0 0"><span>${esc(HEALTH_DECLARATION_TEXT)} ${esc(HEALTH_CONSENT_TEXT)}</span></label><p id="hDate" style="font-size:12px;color:#6e6b7b;margin:8px 0 0"></p></section>`;
}

const invalidPage = () => page("Enlace no disponible", `<h1 style="font-size:21px;margin:0 0 8px">Este formulario ya no está disponible</h1><p style="margin:0;line-height:1.5">El enlace pudo vencer o ya fue utilizado. Solicita uno nuevo en la clínica.</p>`, 404);

const FORM_SCRIPT = String.raw`(function(){
var form=document.getElementById('intake'),msg=document.getElementById('msg'),button=document.getElementById('submit'),token=form.getAttribute('data-t')||'',publicToken=form.getAttribute('data-c')||'';
function show(text){msg.textContent=text;msg.style.display='block';}
function capitalizeWords(value){return value.replace(/(^|[\s'-])(\p{L})/gu,function(_,separator,letter){return separator+letter.toUpperCase();});}
function capitalizeField(event){var field=event.target,start=field.selectionStart,end=field.selectionEnd,next=capitalizeWords(field.value);if(next!==field.value){field.value=next;if(start!==null)field.setSelectionRange(start,end);}}
function formatRut(value){var compact=value.toUpperCase().replace(/[^0-9K]/g,'').slice(0,10);if(compact.length<2)return compact;var body=compact.slice(0,-1),dv=compact.slice(-1);return body.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+'-'+dv;}
function formatRutField(event){var field=event.target,old=field.value,start=field.selectionStart===null?old.length:field.selectionStart,before=old.slice(0,start).replace(/[^0-9K]/gi,'').length,next=formatRut(old);if(next!==old){field.value=next;var caret=0,seen=0;while(caret<next.length&&seen<before){if(/[0-9K]/i.test(next.charAt(caret)))seen++;caret++;}field.setSelectionRange(caret,caret);}}
var email=document.getElementById('email'),emailConfirm=document.getElementById('email2'),emailCheck=document.getElementById('emailCheck');
function emailsMatch(){var a=email.value.trim().toLowerCase(),b=emailConfirm.value.trim().toLowerCase(),started=!!a||!!b,match=!!a&&!!b&&a===b;emailConfirm.setCustomValidity(started&&!match?'Los correos electrónicos deben coincidir.':'');emailCheck.textContent=started&&!match?'Los correos no coinciden. Corrige ambos campos para continuar.':'Escribe el mismo correo en ambos campos.';emailCheck.style.color=started&&!match?'#a43542':'#6e6b7b';button.disabled=started&&!match;return match;}
email.addEventListener('input',emailsMatch);emailConfirm.addEventListener('input',emailsMatch);
['givenNames','firstSurname','secondSurname'].forEach(function(id){document.getElementById(id).addEventListener('input',capitalizeField);});
document.getElementById('rut').addEventListener('input',formatRutField);
document.getElementById('commune').addEventListener('input',function(e){var v=e.target.value.trim().toLowerCase(),opts=document.getElementById('dl-commune').options;for(var i=0;i<opts.length;i++){if(opts[i].value.toLowerCase()===v){document.getElementById('region').value=opts[i].label;return;}}});
function phoneValue(){
 var select=document.getElementById('phoneCountry'),raw=document.getElementById('phone').value.trim(),digits=raw.replace(/\D/g,''),international=/^(?:\+|00)/.test(raw);
 if(international){if(raw.startsWith('00'))digits=digits.slice(2);var options=Array.prototype.slice.call(select.options).sort(function(a,b){return b.getAttribute('data-dial-code').length-a.getAttribute('data-dial-code').length;});for(var i=0;i<options.length;i++){var dial=options[i].getAttribute('data-dial-code'),code=dial.replace(/\D/g,'');if(digits.startsWith(code)){select.value=options[i].value;var local=digits.slice(code.length);return dial+(local?' '+local:'');}}return '+'+digits;}
 var selected=select.options[select.selectedIndex],dial=selected.getAttribute('data-dial-code')||'+56',code=dial.replace(/\D/g,'');if(code&&digits.startsWith(code)&&digits.length>=code.length+8)digits=digits.slice(code.length);return dial+(digits?' '+digits:'');
}
function phoneWarning(value){
 if(value.indexOf('+56')!==0)return '';
 var digits=value.slice(3).replace(/\D/g,'').replace(/^0+/,'');
 if(!digits||/^9\d{8}$/.test(digits))return '';
 if(digits.length<9)return 'Faltan dígitos: un celular tiene 9 (empieza con 9) y van '+digits.length+'.';
 if(digits.length>9)return 'Sobran dígitos: un celular tiene 9 y van '+digits.length+'.';
 return 'Revisa el número: un celular empieza con 9.';
}
function checkPhone(){document.getElementById('phoneCheck').textContent=phoneWarning(phoneValue());}
document.getElementById('phone').addEventListener('input',checkPhone);document.getElementById('phoneCountry').addEventListener('change',checkPhone);
var questions=Array.prototype.slice.call(document.querySelectorAll('fieldset.hq'));
document.getElementById('hDate').textContent='Fecha de la declaración: '+new Intl.DateTimeFormat('es-CL',{timeZone:'America/Santiago',dateStyle:'long'}).format(new Date());
var signer=document.getElementById('hSigner'),signerTouched=false;signer.addEventListener('input',function(){signerTouched=true;});
['givenNames','firstSurname','secondSurname'].forEach(function(id){document.getElementById(id).addEventListener('input',function(){if(!signerTouched)signer.value=[document.getElementById('givenNames').value,document.getElementById('firstSurname').value,document.getElementById('secondSurname').value].filter(Boolean).join(' ');});});
questions.forEach(function(box){box.addEventListener('change',function(event){if(event.target.type!=='radio')return;box.classList.remove('missing');var q=box.getAttribute('data-q'),d=document.getElementById('hd-'+q),v=box.querySelector('input:checked');if(d){d.classList.toggle('on',!!v&&v.value==='si');if(v&&v.value==='si')document.getElementById('hdt-'+q).focus();}});});
function healthValues(){var answers={},pregnancy='',missing=null;questions.forEach(function(box){var q=box.getAttribute('data-q'),v=box.querySelector('input:checked');if(!v){box.classList.add('missing');if(!missing)missing=box;return;}if(q==='embarazo'){pregnancy=v.value;return;}var t=document.getElementById('hdt-'+q);answers[q]={a:v.value,d:v.value==='si'&&t?t.value:''};});return{missing:missing,value:{answers:answers,pregnancy:pregnancy,signer:signer.value,accepted:document.getElementById('hAccept').checked}};}
form.addEventListener('submit',function(event){event.preventDefault();msg.style.display='none';
var health=healthValues();if(health.missing){show('Responde todas las preguntas de la declaración de salud (marcadas en rojo).');health.missing.scrollIntoView({behavior:'smooth',block:'center'});return;}
if(signer.value.trim().length<3){show('Escribe el nombre de quien declara.');signer.focus();return;}
if(!health.value.accepted){show('Para enviar, marca la casilla de declaración y autorización.');document.getElementById('hAccept').focus();return;}
if(!emailsMatch()){show('Los correos electrónicos deben ser iguales. Revísalos antes de enviar.');emailConfirm.focus();return;}
var values={t:token,c:publicToken,names:capitalizeWords(document.getElementById('givenNames').value),firstSurname:capitalizeWords(document.getElementById('firstSurname').value),secondSurname:capitalizeWords(document.getElementById('secondSurname').value),rut:document.getElementById('rut').value,birthDate:document.getElementById('birth').value,email:email.value,emailConfirm:emailConfirm.value,phone:phoneValue(),website:document.getElementById('website').value,health:health.value,extra:{commune:document.getElementById('commune').value,region:document.getElementById('region').value,city:document.getElementById('city').value,occupation:document.getElementById('occupation').value,nationality:document.getElementById('nationality').value}};
values.name=[values.names,values.firstSurname,values.secondSurname].filter(Boolean).join(' ');
if(!values.names||!values.firstSurname||!values.secondSurname){show('Completa nombres, primer apellido y segundo apellido.');return;}
 button.disabled=true;button.textContent='Enviando…';
fetch('/api/ingreso-paciente',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(values)}).then(function(response){return response.json().then(function(data){return{ok:response.ok,data:data};});}).then(function(result){if(!result.ok){show(result.data.error||'No pudimos guardar tus datos. Revisa el formulario e intenta de nuevo.');button.textContent='Enviar mis datos';emailsMatch();return;}var card=document.getElementById('card');card.innerHTML='<h1 style="font-size:21px;margin:0 0 8px">Datos recibidos</h1><p style="margin:0;line-height:1.5">Gracias. Tus datos y tu declaración de salud quedaron guardados como preingreso pendiente. La clínica los revisará y los agregará a tu ficha; en la consulta el cirujano dentista confirmará contigo tus antecedentes.</p><p id="mailNote" style="margin:12px 0 0;font-size:14px;line-height:1.5;color:#6e6b7b"></p>';if(result.data.mailed)document.getElementById('mailNote').textContent='Te enviamos un correo a '+values.email.trim().toLowerCase()+' confirmando la recepción. Si no lo ves, revisa la carpeta de spam.';}).catch(function(){show('No hay conexión. Intenta de nuevo.');button.textContent='Enviar mis datos';emailsMatch();});
});})();`;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const token = params.get("t") ?? "";
  const publicToken = params.get("c") ?? "";
  const found = token ? await activeLink(token).catch(() => null) : null;
  const publicLink = token ? null : await activePublicLink(publicToken).catch(() => null);
  if ((token && !found) || (!token && !publicLink)) return invalidPage();
  // La vista previa de WhatsApp nombra a la clínica (o al profesional) dueña del enlace; si el perfil no carga, el formulario abre igual.
  const sender = await loadIntakeSender((found ?? publicLink)!.ownerId);
  const from = senderLabel(sender);
  const input = "display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:12px;border:1px solid #ded6cf;border-radius:8px;font-size:16px;background:#fff;color:#37353e";
  const label = (id: string, title: string, type: string, auto: string, extra = "") => `<label for="${id}" style="display:block;margin-top:14px;font-size:14px;font-weight:700">${title}<input id="${id}" name="${id}" type="${type}" autocomplete="${auto}" ${extra} style="${input}"></label>`;
  const phoneOptions = PHONE_COUNTRIES.map((country, index) => `<option value="${country.code}" data-dial-code="${country.dialCode}"${index === 0 ? " selected" : ""}>${esc(country.name)} (${country.dialCode})</option>`).join("");
  const phoneField = `<label for="phone" style="display:block;margin-top:14px;font-size:14px;font-weight:700">Número de teléfono *<span style="display:flex;gap:8px;margin-top:5px"><select id="phoneCountry" aria-label="País y código telefónico" autocomplete="tel-country-code" style="box-sizing:border-box;width:46%;max-width:220px;flex:0 0 46%;padding:10px;border:1px solid #ded6cf;border-radius:8px;font-size:14px;background:#fff;color:#37353e">${phoneOptions}</select><input id="phone" name="phone" type="tel" autocomplete="tel-national" maxlength="24" required inputmode="tel" placeholder="9 1234 5678" style="${input};flex:1;min-width:0;margin-top:0"></span></label><p id="phoneCheck" role="status" style="font-size:13px;font-weight:700;color:#b45309;margin:5px 0 0"></p><p style="font-size:12px;color:#6e6b7b;margin:5px 0 0">Chile (+56) aparece primero. Elige el país y escribe el número sin repetir el prefijo.</p>`;
  const list = (id: string, items: readonly string[]) => `<datalist id="${id}">${items.map(item => `<option value="${esc(item)}">`).join("")}</datalist>`;
  const suggest = (id: string, title: string, auto: string, listId: string, placeholder: string) => `<label for="${id}" style="display:block;margin-top:14px;font-size:14px;font-weight:700">${title}<input id="${id}" name="${id}" type="text" autocomplete="${auto}" list="${listId}" maxlength="80" placeholder="${esc(placeholder)}" autocapitalize="words" style="${input}"></label>`;
  const extraFields = `<p style="margin:22px 0 0;font-size:13px;color:#6e6b7b">Datos opcionales</p>${suggest("commune", "Comuna", "off", "dl-commune", "Empieza a escribir…")}${suggest("region", "Región", "address-level1", "dl-region", "Se completa al elegir la comuna")}${suggest("city", "Ciudad", "address-level2", "dl-city", "Ej. Santiago")}${suggest("occupation", "Ocupación u oficio", "organization-title", "dl-occupation", "Ej. profesora, estudiante, gasfíter")}${suggest("nationality", "Nacionalidad", "off", "dl-nationality", "Ej. Chilena, Peruana, Venezolana")}<p style="font-size:12px;color:#6e6b7b;margin:5px 0 0">Elige una sugerencia o escribe lo tuyo.</p>${`<datalist id="dl-commune">${COMUNAS.map(c => `<option value="${esc(c.nombre)}" label="${esc(c.region)}">`).join("")}</datalist>`}${list("dl-region", REGIONES)}${list("dl-city", CIUDADES_Y_COMUNAS)}${list("dl-occupation", [...new Set(OCUPACIONES)])}${list("dl-nationality", PAISES.map(p => p.gentilicio))}`;
  return page(intakePageTitle(sender),
    `${HEALTH_STYLE}<div id="card">${from ? `<p style="margin:0 0 10px;font-size:16px;font-weight:700;color:#594775">${esc(from)}</p>` : ""}<p style="margin:0 0 4px;font-size:13px;color:#6e6b7b">Formulario de ingreso · Paso 1 de 2</p><h1 style="font-size:22px;margin:0 0 8px">Completa tus datos y tu declaración de salud</h1><p style="font-size:14px;line-height:1.5;margin:0 0 16px">Así podremos preparar tu ficha antes de la atención. Toma unos 3 minutos.</p><form id="intake" data-t="${esc(token)}" data-c="${token ? "" : esc(publicToken)}">${label("givenNames", "Nombres *", "text", "given-name", "maxlength=100 required autocapitalize=words")}${label("firstSurname", "Primer apellido *", "text", "family-name", "maxlength=60 required autocapitalize=words")}${label("secondSurname", "Segundo apellido *", "text", "off", "maxlength=60 required autocapitalize=words")}<p style="font-size:12px;color:#6e6b7b;margin:5px 0 0">La primera letra de cada palabra se pondrá en mayúscula automáticamente.</p>${label("rut", "RUT / RUN", "text", "off", "maxlength=13 inputmode=text autocapitalize=characters") }<p style="font-size:12px;color:#6e6b7b;margin:5px 0 0">El guion y los puntos se agregan automáticamente. Si no tienes RUT chileno, deja este campo vacío.</p>${label("birth", "Fecha de nacimiento *", "date", "bday", "required")}${label("email", "Correo electrónico *", "email", "email", "maxlength=254 required inputmode=email autocapitalize=none")}${label("email2", "Repite tu correo electrónico *", "email", "email", "maxlength=254 required inputmode=email autocapitalize=none") }<p id="emailCheck" aria-live="polite" style="font-size:12px;color:#6e6b7b;margin:5px 0 0">Escribe el mismo correo en ambos campos.</p>${phoneField}${extraFields}${healthSection(input)}<label aria-hidden="true" style="position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden">Sitio web<input id="website" name="website" tabindex="-1" autocomplete="off"></label><p id="msg" role="alert" style="display:none;margin:14px 0 0;padding:10px;border-radius:8px;background:#fee2e2;color:#7f1d1d;font-size:14px"></p><button id="submit" type="submit" style="width:100%;margin-top:18px;padding:14px;border:0;border-radius:9px;background:#594775;color:#fff;font-size:16px;font-weight:700">Enviar mis datos</button></form></div>`,
    200, FORM_SCRIPT, intakePreviewTags(sender));
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return fail("Solicitud no permitida.", 403);
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 24_000) return fail("El formulario excede el tamaño permitido.", 413);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return fail("Revisa el formulario.");
  if (clean(body.website, 120)) return fail("No se pudo enviar el formulario.");
  const token = body.t;
  const hasPersonalToken = typeof token === "string" && token.length > 0;
  const found = hasPersonalToken ? await activeLink(token).catch(() => null) : null;
  const publicLink = hasPersonalToken ? null : await activePublicLink(body.c).catch(() => null);
  if (!found && !publicLink) return fail("Este enlace ya no está disponible. Solicita uno nuevo en la clínica.", 404);
  const ownerId = found?.ownerId ?? publicLink?.ownerId;
  if (!ownerId) return fail("Este enlace ya no está disponible. Solicita uno nuevo en la clínica.", 404);

  const names = capitalizeNamePart(clean(body.names, 100));
  const firstSurname = capitalizeNamePart(clean(body.firstSurname, 60));
  const secondSurname = capitalizeNamePart(clean(body.secondSurname, 60));
  const separatedName = [names, firstSurname, secondSurname].filter(Boolean).join(" ");
  const name = capitalizeNamePart(clean(separatedName || body.name, 180));
  const birthDate = clean(body.birthDate, 10);
  const rutInput = clean(body.rut, 30);
  const email = clean(body.email, 254).toLowerCase();
  const emailConfirm = clean(body.emailConfirm, 254).toLowerCase();
  const phone = clean(body.phone, 24);
  if (!hasFourNameParts(name) || (separatedName && (!names || !firstSurname || !secondSurname))) return fail("Completa nombres, primer apellido y segundo apellido.");
  if (!validBirthDate(birthDate)) return fail("Revisa la fecha de nacimiento.");
  if (rutInput && !isValidChileanRut(rutInput)) return fail("El RUT no es válido. Revísalo o deja el campo vacío si no tienes RUT chileno.");
  if (!isValidEmail(email)) return fail("Revisa el correo electrónico.");
  if (email !== emailConfirm) return fail("Los correos electrónicos no coinciden.");
  const phoneDigits = phone.replace(/\D/g, "");
  if (!/^\+[1-9][\d()\s.-]{6,23}$/.test(phone) || phoneDigits.length < 8 || phoneDigits.length > 15) return fail("Elige un país y revisa el número de teléfono.");

  const health = parseHealthDeclaration(body.health);
  if (!health.ok) return fail(health.error);
  const submittedHealth = JSON.stringify(health.value);
  const extra = normalizeIntakeExtra(body.extra);
  const submittedExtra = intakeExtraHasData(extra) ? JSON.stringify(extra) : null;

  const rut = rutInput ? storedDocument(rutInput, "rut") : null;
  const db = getDb();
  if (rut) {
    const [duplicate] = await db.select({ id: patients.id }).from(patients)
      .where(and(eq(patients.ownerId, ownerId), eq(patients.rut, rut))).limit(1);
    if (duplicate) return fail("Ya hay una ficha asociada a ese RUT. Comunícate con la clínica para actualizar tus datos.", 409);
    const [pending] = await db.select({ id: patientIntakeLinks.id }).from(patientIntakeLinks)
      .where(and(eq(patientIntakeLinks.ownerId, ownerId), eq(patientIntakeLinks.submittedRut, rut), isNull(patientIntakeLinks.patientId), isNotNull(patientIntakeLinks.usedAt))).limit(1);
    if (pending) return fail("Ya recibimos un preingreso con ese RUT. La clínica lo encontrará en «Nuevo paciente».", 409);
  }

  const usedAt = new Date().toISOString();
  let claimed: { id: number } | undefined;
  try {
    if (found) {
      [claimed] = await db.update(patientIntakeLinks).set({
        usedAt,
        submittedName: name,
        submittedBirthDate: birthDate,
        submittedRut: rut,
        submittedPhone: phone,
        submittedEmail: email,
        submittedHealth,
        submittedExtra,
      })
        .where(and(eq(patientIntakeLinks.id, found.id), isNull(patientIntakeLinks.usedAt), gt(patientIntakeLinks.expiresAt, usedAt)))
        .returning({ id: patientIntakeLinks.id });
    } else {
      const intakeToken = newVerifyToken();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      [claimed] = await db.insert(patientIntakeLinks).values({
        ownerId,
        tokenHash: await hashToken(intakeToken),
        expiresAt,
        createdAt: usedAt,
        usedAt,
        submittedName: name,
        submittedBirthDate: birthDate,
        submittedRut: rut,
        submittedPhone: phone,
        submittedEmail: email,
        submittedHealth,
        submittedExtra,
      }).returning({ id: patientIntakeLinks.id });
    }
  } catch {
    return fail("No pudimos guardar tus datos. Intenta de nuevo.", 503);
  }
  if (!claimed && found) return fail("Este enlace ya fue utilizado. Solicita uno nuevo en la clínica.", 409);
  // El paciente solo deja un preingreso pendiente. La ficha clínica se crea después,
  // cuando el equipo lo selecciona y completa el ingreso desde «Nuevo paciente».
  // Acuse de recibo por correo (sin datos clínicos). Ya quedó guardado: si el correo falla, se reintenta solo y no afecta al preingreso.
  const mailed = claimed ? await queueIntakeReceipt({ intakeId: claimed.id, ownerId, email, patientName: name, receivedAt: usedAt }) : false;
  return json({ ok: true, mailed });
}
