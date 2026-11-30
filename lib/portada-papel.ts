/** Efectos «del papel a lo digital» de las tarjetas de herramientas de la portada (animados por /portada/papel.js).
 *  Las capas son ilustraciones: sin nombres, cifras ni datos; el QR y la firma son dibujos y cada documento dice «Ejemplo». */

const QR = `<svg class="doc-qr" viewBox="0 0 17 17" aria-hidden="true"><path fill-rule="evenodd" d="M0 0h5v5h-5zM1 1v3h3v-3zM12 0h5v5h-5zM13 1v3h3v-3zM0 12h5v5h-5zM1 13v3h3v-3zM2 2h1v1h-1zM14 2h1v1h-1zM2 14h1v1h-1zM6 0h1v1h-1zM7 0h1v1h-1zM9 0h1v1h-1zM6 1h1v1h-1zM7 1h1v1h-1zM9 1h1v1h-1zM10 1h1v1h-1zM6 2h1v1h-1zM7 2h1v1h-1zM8 2h1v1h-1zM10 2h1v1h-1zM6 3h1v1h-1zM10 3h1v1h-1zM7 4h1v1h-1zM9 4h1v1h-1zM10 4h1v1h-1zM6 5h1v1h-1zM7 5h1v1h-1zM9 5h1v1h-1zM1 6h1v1h-1zM3 6h1v1h-1zM4 6h1v1h-1zM5 6h1v1h-1zM7 6h1v1h-1zM8 6h1v1h-1zM11 6h1v1h-1zM14 6h1v1h-1zM2 7h1v1h-1zM4 7h1v1h-1zM5 7h1v1h-1zM7 7h1v1h-1zM9 7h1v1h-1zM14 7h1v1h-1zM6 8h1v1h-1zM11 8h1v1h-1zM12 8h1v1h-1zM14 8h1v1h-1zM16 8h1v1h-1zM0 9h1v1h-1zM1 9h1v1h-1zM3 9h1v1h-1zM4 9h1v1h-1zM5 9h1v1h-1zM7 9h1v1h-1zM8 9h1v1h-1zM13 9h1v1h-1zM14 9h1v1h-1zM15 9h1v1h-1zM1 10h1v1h-1zM2 10h1v1h-1zM3 10h1v1h-1zM4 10h1v1h-1zM7 10h1v1h-1zM8 10h1v1h-1zM9 10h1v1h-1zM10 10h1v1h-1zM6 11h1v1h-1zM11 11h1v1h-1zM12 11h1v1h-1zM13 11h1v1h-1zM15 11h1v1h-1zM16 11h1v1h-1zM6 12h1v1h-1zM7 12h1v1h-1zM8 12h1v1h-1zM9 12h1v1h-1zM10 12h1v1h-1zM11 12h1v1h-1zM12 12h1v1h-1zM13 12h1v1h-1zM14 12h1v1h-1zM6 13h1v1h-1zM7 13h1v1h-1zM8 13h1v1h-1zM9 13h1v1h-1zM10 13h1v1h-1zM15 13h1v1h-1zM16 13h1v1h-1zM6 14h1v1h-1zM7 14h1v1h-1zM9 14h1v1h-1zM10 14h1v1h-1zM13 14h1v1h-1zM15 14h1v1h-1zM9 15h1v1h-1zM10 15h1v1h-1zM11 15h1v1h-1zM15 15h1v1h-1zM16 15h1v1h-1zM12 16h1v1h-1zM14 16h1v1h-1zM15 16h1v1h-1zM16 16h1v1h-1z"/></svg>`;
const FIRMA = `<div class="doc-firma"><svg viewBox="0 0 80 30"><path pathLength="1" d="M4 22c7-2 14-19 18-17 4 3-10 22-5 22s10-14 14-13c3 1-3 11 1 11s6-7 9-7-1 7 3 7c5 0 8-6 12-6 3 0 1 5 5 4 4 0 9-5 15-9"/></svg><span>Firma</span></div>`;

/** Capa digital que va dentro de la foto de cada tarjeta y frase que la acompaña. Sin JavaScript no se muestran. */
export const PAPEL = {
  certificados: { lema: "Menos papel.<br>Todo digital. Gratis.", capa: `<div class="doc" aria-hidden="true"><div class="doc-hoja"><span class="doc-tipo">Certificado</span><span class="doc-ejemplo">Ejemplo</span><i style="width:86%"></i><i style="width:100%"></i><i style="width:94%"></i><i style="width:62%"></i><div class="doc-pie">${FIRMA}${QR}</div></div><span class="doc-listo"><b>✓</b> Digital</span></div>` },
  recetas: { lema: "Del papel al teléfono.<br>Lista para enviar.", capa: `<div class="doc doc-receta" aria-hidden="true"><div class="tel"><div class="tel-pantalla"><span class="tel-isla"></span><span class="doc-tipo">Receta</span><span class="doc-ejemplo">Ejemplo</span><b class="doc-rp">Rp.</b><i style="width:92%"></i><i style="width:70%"></i><i style="width:84%"></i><div class="doc-pie">${FIRMA}${QR}</div><span class="tel-enviar">Enviar <svg viewBox="0 0 16 16"><path d="M1 8 15 1.5 10.5 15 8 9.5Z"/></svg></span></div></div></div>` },
  presupuestos: { lema: "Del papel al PDF.<br>Listo para presentar.", capa: `<div class="doc doc-pdf" aria-hidden="true"><div class="hoja-pdf"><span class="hoja-blanca"></span><span class="hoja-titulo">Presupuesto</span><span class="hoja-ejemplo">Ejemplo</span><span class="hoja-sello">PDF</span><span class="hoja-tabla"></span><b data-fila="0" class="cab" style="left:9.5%;top:30.9%;width:24%;height:2.1%"></b><b data-fila="0" class="cab" style="left:76.5%;top:30.9%;width:12%;height:2.1%"></b><b data-fila="1" class="" style="left:9.5%;top:35.35%;width:46%;height:2.1%"></b><b data-fila="1.5" class="" style="left:78.8%;top:35.35%;width:11%;height:2.1%"></b><b data-fila="2" class="" style="left:9.5%;top:39.73%;width:34%;height:2.1%"></b><b data-fila="2.5" class="" style="left:80.8%;top:39.73%;width:9%;height:2.1%"></b><b data-fila="3" class="" style="left:9.5%;top:44.11%;width:52%;height:2.1%"></b><b data-fila="3.5" class="" style="left:77.8%;top:44.11%;width:12%;height:2.1%"></b><b data-fila="4" class="" style="left:9.5%;top:48.49%;width:29%;height:2.1%"></b><b data-fila="4.5" class="" style="left:79.8%;top:48.49%;width:10%;height:2.1%"></b><b data-fila="5" class="" style="left:9.5%;top:52.87%;width:43%;height:2.1%"></b><b data-fila="5.5" class="" style="left:78.8%;top:52.87%;width:11%;height:2.1%"></b><b data-fila="6" class="" style="left:9.5%;top:57.25%;width:38%;height:2.1%"></b><b data-fila="6.5" class="" style="left:81.8%;top:57.25%;width:8%;height:2.1%"></b><b data-fila="7" class="" style="left:9.5%;top:61.63%;width:48%;height:2.1%"></b><b data-fila="7.5" class="" style="left:77.8%;top:61.63%;width:12%;height:2.1%"></b><b data-fila="9" class="total" style="left:58%;top:72.2%;width:33%;height:3%"></b></div><span class="doc-listo"><b>✓</b> PDF listo</span></div>` },
  citas: { lema: "Menos llamadas.<br>Cita confirmada.", capa: `<svg class="doc-svg" viewBox="0 0 512 512" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="aviso-coral" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ef895f"/><stop offset="1" stop-color="#b2522c"/></linearGradient></defs><g transform="translate(266 213) rotate(-15)"><g class="dia"><rect x="-17" y="-15" width="34" height="30" rx="7" fill="url(#aviso-coral)"/></g><path class="visto" pathLength="1" d="M-8 0l6 6 11-12" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g><g transform="translate(306 336) rotate(-16)"><circle data-onda r="46" fill="none" stroke="#ef895f" stroke-width="4"/><circle data-onda r="46" fill="none" stroke="#8f74c9" stroke-width="3"/><circle data-onda r="46" fill="none" stroke="#ef895f" stroke-width="2"/><g class="tecla"><rect x="-50" y="-43" width="100" height="86" rx="26" fill="url(#aviso-coral)"/><g data-campana><path d="M0-25c-13 0-19 10-19 22 0 11-4 15-8 19-2 2-1 5 2 5h50c3 0 4-3 2-5-4-4-8-8-8-19 0-12-6-22-19-22Z" fill="#fff"/><circle cy="-27" r="4" fill="#fff"/><path d="M-8 24a8 8 0 0 0 16 0Z" fill="#fff"/></g></g></g></svg><div class="doc doc-aviso" aria-hidden="true"><div class="aviso-cita"><b>✓</b><span class="aviso-texto"><strong>Cita confirmada</strong><i></i></span><span class="doc-ejemplo">Ejemplo</span></div></div>` },
};

export const PAPEL_CSS = `.practice-card[data-papel],.practice-card[data-papel] figure{position:relative}
.practice-card[data-papel] figure img,.practice-card[data-papel]:hover figure img{transform:none}
.papel-canvas{position:absolute;left:0;top:0;width:100%;height:100%;z-index:2;pointer-events:none}
.practice-card .doc,.practice-copy .papel-lema{display:none}
.practice-card[data-papel="cubos"].is-papel figure img{visibility:hidden}
.is-papel .doc{display:flex;position:absolute;inset:0;flex-direction:column;align-items:center;justify-content:center;gap:9px;padding:10px 9px;background:radial-gradient(120% 70% at 100% 0%,rgba(239,137,95,.38),transparent 60%),linear-gradient(160deg,#3a2f5c,#171127)}
.doc-hoja{display:flex;flex-direction:column;align-items:flex-start;gap:6px;width:100%;max-width:168px;padding:12px 11px 10px;border-radius:9px;background:#fff;box-shadow:0 10px 24px rgba(0,0,0,.35)}
.doc-tipo{color:#28233d;font:normal 15px/1.1 Georgia,"Times New Roman",serif;letter-spacing:-.02em}
.doc-ejemplo{margin-bottom:3px;padding:2px 6px;border-radius:99px;background:#fbeee8;color:#9c4524;font-size:8px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
.doc-hoja i{display:block;height:4px;border-radius:2px;background:#dddae8}
.doc-pie{display:flex;align-items:flex-end;justify-content:space-between;gap:7px;width:100%;margin-top:10px}
.doc-firma{flex:1;min-width:0}.doc-firma svg{display:block;width:100%;height:auto}
.doc-firma path{fill:none;stroke:#473a6d;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1 1;stroke-dashoffset:calc(1 - var(--firma,1))}
.doc-firma span{display:block;border-top:1px solid #bdb7d3;padding-top:2px;color:#75728b;font-size:8px;text-align:center}
.doc-qr{flex:none;width:36%;max-width:48px;fill:#171127;opacity:var(--qr,1);transform:scale(calc(.6 + .4*var(--qr,1)))}
.doc-listo{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:99px;background:#fff;color:#28233d;font-size:11px;font-weight:800;opacity:var(--listo,1);translate:0 calc(8px*(1 - var(--listo,1)))}
.doc-listo b{display:grid;place-items:center;width:15px;height:15px;border-radius:50%;background:#c95f35;color:#fff;font-size:10px}
.practice-card.con-lema .practice-copy .papel-lema{display:block;margin-top:11px;color:#b2522c;font:italic 16px/1.3 Georgia,"Times New Roman",serif;opacity:0}
.practice-card.is-papel .practice-copy .papel-lema{opacity:var(--lema,1);translate:0 calc(10px*(1 - var(--lema,1)))}
.practice-card.con-lema.visto .practice-copy .papel-lema{opacity:1;translate:none}
.practice-card[data-papel] figure>:not(.papel-sombra),.practice-card[data-papel] .papel-canvas{transition:opacity .45s ease}
.practice-card[data-papel].reinicia figure>:not(.papel-sombra),.practice-card[data-papel].reinicia .papel-canvas{opacity:0}
.papel-canvas.papel-hoja{z-index:2}
.papel-sombra{position:absolute;left:0;top:0;z-index:1;border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.55),transparent);opacity:0;pointer-events:none}
.is-papel .doc.doc-receta{background:none;padding:10px 8px}
.doc-receta:before{content:"";position:absolute;inset:0;background:radial-gradient(120% 70% at 100% 0%,rgba(239,137,95,.38),transparent 60%),linear-gradient(160deg,#3a2f5c,#171127);opacity:var(--fondo,1)}
.tel{position:relative;width:100%;max-width:132px;padding:4px;border-radius:19px;background:#0b0814;box-shadow:0 12px 28px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.18);opacity:clamp(0,var(--tel,1)*3,1);translate:0 calc(240px*(1 - var(--tel,1)))}
.tel-pantalla{display:flex;flex-direction:column;align-items:flex-start;gap:5px;padding:7px 9px 9px;border-radius:15px;background:#fff}
.tel-isla{align-self:center;width:34px;height:8px;border-radius:99px;background:#0b0814;margin-bottom:3px}
.tel-pantalla .doc-ejemplo{margin-bottom:0}
.doc-rp{color:#473a6d;font:italic bold 14px/1 Georgia,"Times New Roman",serif}
.tel-pantalla i{display:block;height:4px;border-radius:2px;background:#dddae8}
.tel-pantalla .doc-pie{margin-top:5px}
.tel-enviar{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin-top:5px;padding:7px;border-radius:99px;background:linear-gradient(135deg,#c95f35,#b2522c);color:#fff;font-size:11px;font-weight:800;opacity:var(--listo,1);scale:calc(.8 + .2*var(--listo,1))}
.tel-enviar svg{width:11px;height:11px;fill:#fff}
.is-papel .doc.doc-pdf,.is-papel .doc.doc-aviso{background:none;padding:0}
.doc-pdf:before{content:"";position:absolute;inset:0;background:radial-gradient(120% 70% at 100% 0%,rgba(239,137,95,.38),transparent 60%),linear-gradient(160deg,#3a2f5c,#171127);opacity:var(--fondo,1)}
.hoja-pdf{position:absolute;left:0;top:0;width:300px;height:400px;transform-origin:0 0}
.hoja-pdf>*{position:absolute}
.hoja-blanca{inset:0;border-radius:6px;background:#fff;box-shadow:0 18px 40px rgba(0,0,0,.45);opacity:var(--blanco,1)}
.hoja-tabla{left:7%;top:29.7%;width:85.6%;height:35.2%;border:1.5px solid #cbc7db;background:linear-gradient(#e4e0ef,#e4e0ef) 0 0/100% 13% no-repeat,repeating-linear-gradient(180deg,transparent 0 12.43%,#f3f1f8 12.43% 24.86%) 0 100%/100% 87% no-repeat;opacity:var(--blanco,1)}
.hoja-tabla:after{content:"";position:absolute;left:77.5%;top:0;bottom:0;border-left:1.5px solid #cbc7db}
.hoja-titulo{left:8%;top:8%;color:#28233d;font:normal 36px/1 Georgia,"Times New Roman",serif;opacity:clamp(0,var(--blanco,1),1)}
.hoja-ejemplo{left:8%;top:19%;padding:4px 10px;border-radius:99px;background:#fbeee8;color:#9c4524;font-size:17px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;opacity:var(--blanco,1)}
.hoja-sello{right:0;top:0;padding:10px 14px;border-radius:0 6px 0 16px;background:#c95f35;color:#fff;font-size:24px;font-weight:800;letter-spacing:.08em;opacity:var(--sello,1);scale:calc(1.25 - .25*var(--sello,1));transform-origin:100% 0}
.hoja-pdf b{display:block;border-radius:3px;background:#4a4168;transform:scaleX(var(--f,1));transform-origin:0 50%}
.hoja-pdf b.cab{background:#28233d}
.hoja-pdf b.total{border-radius:4px;background:linear-gradient(90deg,#c95f35,#b2522c)}
.doc-pdf .doc-listo{position:absolute;left:50%;bottom:9px;translate:-50% calc(8px*(1 - var(--listo,1)));white-space:nowrap}
.doc-svg{display:none}
.is-papel .doc-svg{display:block;position:absolute;inset:0;width:100%;height:100%}
.doc-svg .tecla{opacity:var(--suena,1)}.doc-svg .dia{opacity:var(--dia,1)}
.doc-svg .visto{stroke-dasharray:1 1;stroke-dashoffset:calc(1 - var(--visto,1));opacity:clamp(0,var(--visto,1)*8,1)}
.is-papel .doc.doc-aviso{justify-content:flex-start}
.aviso-cita{display:flex;flex-direction:column;align-items:center;gap:6px;width:calc(100% - 14px);max-width:190px;margin-top:9px;padding:10px 8px;border-radius:16px;background:rgba(255,255,255,.96);box-shadow:0 12px 26px rgba(0,0,0,.4);text-align:center;opacity:clamp(0,var(--aviso,1)*3,1);translate:0 calc(-130px*(1 - var(--aviso,1)))}
.aviso-cita>b{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#c95f35;color:#fff;font-size:14px}
.aviso-texto{display:flex;flex-direction:column;align-items:center;gap:6px;width:100%}
.aviso-texto strong{color:#28233d;font-size:12px;line-height:1.2}
.aviso-texto i{display:block;width:70%;height:4px;border-radius:2px;background:#dddae8}
.aviso-cita .doc-ejemplo{margin:0}
`;
