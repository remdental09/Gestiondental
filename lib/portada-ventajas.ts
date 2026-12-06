/** Portada: ventajas de SpeakDent que aparecen tras la escena de la cirujana dentista. Solo texto e ilustraciones; no muestra pacientes ni datos clínicos. */
const P = "#473a6d";
const L = "#8b7fb0";
const C = "#ef895f";
const SOFT = "#e9e7f0";

const bars = [0, 1, 2, 3, 4].map((i) => `<rect class="adv-bar" style="animation-delay:${i * 0.18}s" x="${58 + i * 9}" y="44" width="5" height="32" rx="2.5" fill="${L}"/>`).join("");

const QR = [
  "1110111", "1010101", "1110111", "0001000", "1101011", "0110100", "1011101",
].flatMap((row, y) => [...row].map((on, x) => (on === "1" ? `<rect x="${26 + x * 8}" y="${20 + y * 8}" width="6" height="6" rx="1" fill="${P}"/>` : ""))).join("");

const ART = {
  dictado: `<svg viewBox="0 0 200 120" role="img" aria-label="Una onda de voz que se convierte en texto de la ficha"><circle cx="30" cy="60" r="17" fill="${P}"/><rect x="26" y="49" width="8" height="15" rx="4" fill="#fff"/><path d="M23 62a7 7 0 0 0 14 0M30 69v5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>${bars}<rect class="adv-line" style="animation-delay:.2s" x="112" y="38" width="76" height="6" rx="3" fill="${SOFT}"/><rect class="adv-line" style="animation-delay:.5s" x="112" y="52" width="58" height="6" rx="3" fill="${SOFT}"/><rect class="adv-line" style="animation-delay:.8s" x="112" y="66" width="68" height="6" rx="3" fill="${SOFT}"/><g class="adv-pop"><rect x="112" y="82" width="62" height="18" rx="9" fill="${C}"/><text x="143" y="95" text-anchor="middle" font-size="9.5" font-weight="700" fill="#fff">1.6 · Obturación</text></g></svg>`,
  historial: `<svg viewBox="0 0 220 120" role="img" aria-label="Línea de tiempo de una pieza: caries, obturación, corona e implante"><path d="M26 56H194" stroke="${SOFT}" stroke-width="5" stroke-linecap="round"/><path class="adv-draw" d="M26 56H194" stroke="${C}" stroke-width="5" stroke-linecap="round" fill="none" pathLength="1"/>${[26, 82, 138, 194].map((x, i) => `<circle class="adv-dot" style="animation-delay:${0.4 + i * 0.7}s" cx="${x}" cy="56" r="8" fill="#fff" stroke="${P}" stroke-width="3"/>`).join("")}${["Caries", "Obturación", "Corona", "Implante"].map((t, i) => `<text x="${[26, 82, 138, 194][i]}" y="86" text-anchor="middle" font-size="9.5" font-weight="700" fill="${P}">${t}</text>`).join("")}</svg>`,
  perio: `<svg viewBox="0 0 200 120" role="img" aria-label="Medidas del periodontograma que dibujan la encía y el hueso"><g>${[0, 1, 2].map((i) => `<rect x="${44 + i * 40}" y="8" width="32" height="22" rx="6" fill="#fff" stroke="${L}" stroke-width="1.5"/><text x="${60 + i * 40}" y="24" text-anchor="middle" font-size="13" font-weight="800" fill="${P}">${[3, 2, 4][i]}</text>`).join("")}</g><path d="M10 92Q50 84 100 92T190 92" fill="none" stroke="${L}" stroke-width="2.5" stroke-dasharray="5 5"/><g class="adv-gum"><path d="M12 62Q32 48 52 62T92 62T132 62T172 62T196 62V70H12Z" fill="#e7a3a3"/></g>${[0, 1, 2].map((i) => `<rect x="${34 + i * 42}" y="56" width="26" height="40" rx="11" fill="#fff" stroke="#d9d6e6" stroke-width="1.5"/>`).join("")}<rect x="10" y="98" width="180" height="14" rx="7" fill="${SOFT}"/></svg>`,
  correo: `<svg viewBox="0 0 200 120" role="img" aria-label="Un correo con un informe que viaja hasta la ficha del paciente"><rect x="118" y="20" width="68" height="82" rx="10" fill="#fff" stroke="#d9d6e6" stroke-width="1.5"/><rect x="128" y="32" width="30" height="6" rx="3" fill="${SOFT}"/><rect x="128" y="46" width="48" height="6" rx="3" fill="${SOFT}"/><rect x="128" y="60" width="40" height="6" rx="3" fill="${SOFT}"/><circle class="adv-ok" cx="170" cy="88" r="9" fill="${C}"/><path class="adv-ok" d="M165.500 88l3.200 3.200 6-6.400" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/><g class="adv-mail"><rect x="14" y="38" width="62" height="44" rx="8" fill="${P}"/><path d="M16 42l29 22 29-22" fill="none" stroke="#fff" stroke-width="2.500" stroke-linejoin="round"/></g></svg>`,
  implante: `<svg viewBox="0 0 200 120" role="img" aria-label="Un código QR que se escanea y deja marca, medidas y lote"><rect x="18" y="12" width="72" height="72" rx="8" fill="#fff" stroke="#d9d6e6" stroke-width="1.5"/>${QR}<rect class="adv-scan" x="18" y="12" width="72" height="3.500" rx="1.700" fill="${C}"/>${["Marca", "Medidas", "Lote"].map((t, i) => `<g class="adv-tag" style="animation-delay:${0.4 + i * 0.5}s"><rect x="112" y="${22 + i * 26}" width="74" height="20" rx="10" fill="${i === 0 ? P : SOFT}"/><text x="149" y="${36 + i * 26}" text-anchor="middle" font-size="10" font-weight="700" fill="${i === 0 ? "#fff" : P}">${t}</text></g>`).join("")}</svg>`,
  documento: `<svg viewBox="0 0 200 120" role="img" aria-label="Una hoja con firma y código QR de verificación"><rect x="52" y="8" width="96" height="104" rx="8" fill="#fff" stroke="#d9d6e6" stroke-width="1.5"/><rect x="64" y="22" width="44" height="6" rx="3" fill="${SOFT}"/><rect x="64" y="36" width="70" height="5" rx="2.500" fill="${SOFT}"/><rect x="64" y="48" width="62" height="5" rx="2.500" fill="${SOFT}"/><path class="adv-sign" d="M64 84c8-16 12 6 18-8s8 10 16-2 10 8 22-4" fill="none" stroke="${C}" stroke-width="2.500" stroke-linecap="round" pathLength="1"/><g fill="${P}"><rect x="118" y="88" width="6" height="6"/><rect x="127" y="88" width="6" height="6"/><rect x="118" y="97" width="6" height="6"/><rect x="136" y="97" width="6" height="6"/><rect x="127" y="106" width="6" height="2"/></g></svg>`,
};

const CARDS = [
  { art: ART.dictado, small: "Dictado", title: "Habla y la ficha se llena", text: "Dicta la atención: SpeakDent prepara la evolución, propone el diagnóstico CIE-11 y los cambios del odontograma. Tú revisas y apruebas." },
  { art: ART.historial, small: "Odontograma", title: "Cada pieza con su historia", text: "Caries, obturación, corona, implante: el historial de cada pieza queda con sus fechas y su registro gráfico." },
  { art: ART.perio, small: "Periodontograma", title: "Periodontograma sencillo de alimentar", text: "Dicta o ingresa las medidas sitio por sitio y mira cómo se dibujan la encía y el hueso." },
  { art: ART.correo, small: "Imagenología y pases", title: "Exámenes que llegan solos", text: "Reenvía el informe por correo: la IA lo lee y lo deja ordenado en tu bandeja, con examen, centro y fecha. También los pases médicos." },
  { art: ART.implante, small: "Implantología", title: "Implantes con trazabilidad", text: "Escanea el QR o la etiqueta del implante o del injerto: marca, medidas y lote quedan en la ficha, con una hoja imprimible." },
  { art: ART.documento, small: "Documentos", title: "Documentos sin papel", text: "Receta, certificados y consentimientos con código QR de verificación; el paciente firma con el dedo desde su celular." },
];

const CHIPS = ["Agenda que se confirma sola", "Entras con Face ID o huella", "Respaldo en tu Drive", "Trabajo en equipo en tu clínica", "Importa desde otro sistema", "100 % gratis"];

export const VENTAJAS_HTML = `<section class="practice-section adv-section" id="ventajas" aria-labelledby="ventajas-titulo"><div class="practice-heading"><div><p class="section-kicker">Ventajas / Tecnología útil</p><h2 id="ventajas-titulo">Tú atiendes.<br>SpeakDent ordena.</h2></div><p>La IA propone, tú confirmas siempre.</p></div>
<div class="adv-grid">${CARDS.map((c, i) => `<article class="adv-card" style="--i:${i}"><figure aria-hidden="false">${c.art}</figure><div class="adv-copy"><small>${c.small}</small><h3>${c.title}</h3><p>${c.text}</p></div></article>`).join("")}</div>
<ul class="adv-chips" aria-label="Y además">${CHIPS.map((t) => `<li>${t}</li>`).join("")}</ul>
<div class="practice-cta"><p>Hecha para<br>cirujanos dentistas.</p><a href="#acceso">Comenzar gratis</a></div></section>`;

export const VENTAJAS_CSS = `
.adv-section{padding-bottom:84px}
.adv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:17px}
.adv-card{display:flex;flex-direction:column;border:1px solid #dedce7;background:#fff;overflow:hidden;transition:transform .35s ease,box-shadow .35s ease}
.adv-card:hover{transform:translateY(-4px);box-shadow:0 18px 36px rgba(53,45,90,.12)}
.adv-card figure{flex:none;margin:0;background:#f1eff7;aspect-ratio:5/3;display:flex;align-items:center;justify-content:center;padding:14px 18px}
.adv-card svg{display:block;width:100%;height:100%;font-family:inherit}
.adv-copy{padding:22px 24px 26px}
.adv-copy small{color:#797591;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
.adv-copy h3{margin:11px 0 10px;font:normal 26px/1.1 Georgia,"Times New Roman",serif;letter-spacing:-.04em}
.adv-copy p{margin:0;color:#6e6c80;font-size:14px;line-height:1.6}
.adv-chips{list-style:none;margin:26px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:10px}
.adv-chips li{border:1px solid #d5d1e3;background:#fff;color:#473a6d;border-radius:999px;padding:9px 16px;font-size:13px;font-weight:700}
.adv-section .practice-cta{margin-top:34px}
@media(max-width:1050px){.adv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:750px){.adv-grid{grid-template-columns:1fr}.adv-copy h3{font-size:24px}}
@media(prefers-reduced-motion:no-preference){
.adv-bar{transform-box:fill-box;transform-origin:center;animation:advBar 1.1s ease-in-out infinite}
.adv-line{transform-box:fill-box;transform-origin:left center;animation:advLine 3.6s ease-in-out infinite}
.adv-pop{animation:advPop 3.6s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
.adv-draw{stroke-dasharray:1;stroke-dashoffset:1;animation:advDraw 5s ease-in-out infinite}
.adv-dot{animation:advDot 5s ease-in-out infinite}
.adv-gum{animation:advGum 4s ease-in-out infinite}
.adv-mail{animation:advMail 4.5s ease-in-out infinite}
.adv-ok{animation:advOk 4.5s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
.adv-scan{animation:advScan 2.8s ease-in-out infinite}
.adv-tag{animation:advTag 4.5s ease-in-out infinite;transform-box:fill-box;transform-origin:left center}
.adv-sign{stroke-dasharray:1;stroke-dashoffset:1;animation:advDraw 4s ease-in-out infinite}
@keyframes advBar{0%,100%{transform:scaleY(.35)}50%{transform:scaleY(1)}}
@keyframes advLine{0%,12%{transform:scaleX(0)}40%,88%{transform:scaleX(1)}100%{transform:scaleX(0)}}
@keyframes advPop{0%,45%{opacity:0;transform:scale(.85)}60%,88%{opacity:1;transform:scale(1)}100%{opacity:0}}
@keyframes advDraw{0%,8%{stroke-dashoffset:1}60%,90%{stroke-dashoffset:0}100%{stroke-dashoffset:1}}
@keyframes advDot{0%,10%{fill:#fff}35%,90%{fill:#ef895f}100%{fill:#fff}}
@keyframes advGum{0%,100%{transform:translateY(-3px)}50%{transform:translateY(5px)}}
@keyframes advMail{0%,10%{transform:translateX(0);opacity:1}55%,70%{transform:translateX(98px) scale(.7);opacity:0}100%{transform:translateX(0);opacity:1}}
@keyframes advOk{0%,50%{opacity:0;transform:scale(.6)}65%,90%{opacity:1;transform:scale(1)}100%{opacity:0}}
@keyframes advScan{0%{transform:translateY(0)}50%{transform:translateY(68px)}100%{transform:translateY(0)}}
@keyframes advTag{0%,12%{opacity:0;transform:translateX(-8px)}30%,88%{opacity:1;transform:none}100%{opacity:0}}
}
@supports(animation-timeline:view()){@media(prefers-reduced-motion:no-preference){.adv-card{animation:tileReveal 1s both;animation-timeline:view();animation-range:entry 0% cover 24%}}}
@media(prefers-reduced-motion:reduce){.adv-card{transition:none}.adv-draw,.adv-sign{stroke-dashoffset:0}}
`;
