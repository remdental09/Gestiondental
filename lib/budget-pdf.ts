import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import qrcode from "qrcode-generator";
import { budgetItemTotal, budgetPhases, budgetTotals, itemWhereText, type BudgetItem } from "./budget-plans.ts";
import { DEFAULT_FORMAT, clinicContactGroups, hexToRgb01, shade, tint, type BudgetFormat } from "./budget-format.ts";
import { SIGNATURE_BOX_CM, STAMP_BOX_CM, cmToPt, fitInBox } from "./signature-image.ts";
import { isStampMoved, movedSignatureCenter, placeMerged, placeSignature, placeStamp, stampOpacity, type PrintableStampLayout } from "./stamp-layout.ts";

/**
 * PDF del presupuesto / plan de tratamiento, con formato de presupuesto clínico: cabecera de la clínica, número y hora de emisión,
 * datos del paciente, detalle numerado con subtotales por fase, resumen, condiciones y firma.
 * Se genera sin pasar por la impresión del navegador (que dejaba páginas en blanco), así el mismo archivo sirve para descargar y enviar por correo.
 */
export type BudgetPdfMode = "detailed" | "total" | "no-prices";
export type BudgetPdfInput = {
  budget: { id?: number; title: string; date: string; isAlternative?: boolean; items: BudgetItem[] };
  patientName: string;
  /** RUT o documento de identidad del paciente (opcional). */
  patientDocument?: string;
  professionalName?: string;
  professionalSpecialty?: string;
  professionalDocument?: string;
  clinicName?: string;
  /** Correo de contacto de la clínica (opcional). */
  contactEmail?: string;
  mode?: BudgetPdfMode;
  /** Momento de emisión; por defecto, ahora. Se muestra en hora de Chile. */
  issuedAt?: Date;
  /** Formato propio del profesional (colores, nombre, datos, nota); por defecto, el de SpeakDent. */
  format?: BudgetFormat;
  /** Otros títulos del profesional (se muestran si el formato lo pide). */
  professionalTitles?: string;
  /** Logo de la clínica como data URL PNG o JPEG (WebP no se puede incrustar y se omite). */
  logo?: string;
  /** Firma o timbre dibujado/subido desde Documentación, incrustado junto a la firma profesional. */
  documentMark?: string;
  /** Timbre del profesional, bajo su firma y datos. */
  stampMark?: string;
  /** Posición y tamaño del timbre (medidos desde su lugar de siempre). */
  stampLayout?: PrintableStampLayout | null;
  /** QR del registro del presupuesto y, cuando existe, del RNPI del autor. */
  verification?: { url: string; code: string };
  habilitacion?: { url: string; regSis: string };
};

const PAGE_W = 595.28, PAGE_H = 841.89, M = 40, R = PAGE_W - M, FOOT = 52, BAND = 84;
const DEFAULT_INK = rgb(0.17, 0.16, 0.22), DEFAULT_MUTED = rgb(0.4, 0.39, 0.47), DEFAULT_LINE = rgb(0.87, 0.86, 0.91), WHITE = rgb(1, 1, 1);
const asRgb = ([r, g, b]: [number, number, number]) => rgb(r, g, b);
/** Colores del documento a partir del principal (cabecera, títulos) y el de acento (líneas y viñetas). */
export function pdfColors(format: BudgetFormat = DEFAULT_FORMAT) {
  if (format.palette === "blanco") return {
    PURPLE: rgb(0, 0, 0), DEEP: rgb(0, 0, 0), LILAC: rgb(0.32, 0.32, 0.32), PALE: WHITE, CORAL: rgb(0.33, 0.33, 0.33),
  };
  return {
    PURPLE: asRgb(hexToRgb01(format.primary)), DEEP: asRgb(shade(format.primary, 0.25)),
    LILAC: asRgb(tint(format.primary, 0.78)), PALE: asRgb(tint(format.primary, 0.95)), CORAL: asRgb(hexToRgb01(format.accent)),
  };
}

const money = (amount: number) => "$" + Math.round(amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const unitMoney = (amount: number) => "$" + amount.toLocaleString("es-CL", { maximumFractionDigits: 2 });
const CP1252_EXTRA = new Set(["–", "—", "‘", "’", "“", "”", "•", "…", "€"]);

/** Fecha y hora de emisión en hora de Chile: «16/11/2026» y «14:07». */
export function issuedParts(date: Date): { day: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" }).formatToParts(date).map(part => [part.type, part.value]));
  return { day: `${parts.day}/${parts.month}/${parts.year}`, time: `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}` };
}

/** Las fuentes estándar del PDF solo codifican Latin-1 (tildes y ñ sí); lo demás se reemplaza para no fallar. */
export function pdfSafe(text: string): string {
  return text.replace(/−/g, "-").replace(/[\r\n\t]+/g, " ").replace(/./gu, ch => {
    const code = ch.codePointAt(0)!;
    return (code >= 32 && code <= 255 && !(code >= 127 && code <= 159)) || CP1252_EXTRA.has(ch) ? ch : "?";
  });
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  let line = "";
  const push = (word: string) => {
    let rest = word;
    while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
      out.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    line = rest;
  };
  for (const word of pdfSafe(text).split(" ").filter(Boolean)) {
    const next = line ? line + " " + word : word;
    if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
    if (line) out.push(line);
    line = "";
    push(word);
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

/** Como wrap, pero con un máximo de líneas: si sobra texto, la última termina en «…» y nada se sale del ancho. */
export function fitLines(text: string, font: PDFFont, size: number, width: number, max: number): string[] {
  const lines = wrap(text, font, size, width);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  let last = kept[max - 1].trimEnd();
  while (last.length > 1 && font.widthOfTextAtSize(last + "…", size) > width) last = last.slice(0, -1).trimEnd();
  kept[max - 1] = last + "…";
  return kept;
}

/** Columna «Dónde se trabaja» del PDF: zona, piezas en FDI y chilena, y el detalle libre. */
export function itemZoneText(item: BudgetItem, showChile = true): string {
  return itemWhereText(item, { chile: showChile }) || "—";
}

/** Vector QR with a four-module quiet zone, independent of the document color palette. */
function drawBudgetQr(page: PDFPage, url: string, x: number, y: number, size: number) {
  const qr = qrcode(0, "M");
  qr.addData(url); qr.make();
  const count = qr.getModuleCount(), cell = size / (count + 8);
  page.drawRectangle({ x, y, width: size, height: size, color: WHITE });
  for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) {
    if (qr.isDark(row, col)) page.drawRectangle({ x: x + (col + 4) * cell, y: y + (count + 3 - row) * cell, width: cell, height: cell, color: rgb(0, 0, 0) });
  }
}

export async function buildBudgetPdf(input: BudgetPdfInput): Promise<Uint8Array> {
  const format = input.format ?? DEFAULT_FORMAT;
  const habilitacion = format.showHabilitacionQr ? input.habilitacion : undefined;
  const { PURPLE, DEEP, LILAC, PALE, CORAL } = pdfColors(format);
  const monochrome = format.palette === "blanco";
  const INK = monochrome ? rgb(0, 0, 0) : DEFAULT_INK;
  const MUTED = monochrome ? rgb(0.32, 0.32, 0.32) : DEFAULT_MUTED;
  const LINE = monochrome ? rgb(0.7, 0.7, 0.7) : DEFAULT_LINE;
  const headerInk = monochrome ? INK : WHITE;
  const nameInHeader = format.namePosition !== "firma", nameInSignature = format.namePosition !== "cabecera";
  // Los títulos libres van al final y acotados: si algo debe recortarse, nunca son el RUT ni el registro elegidos.
  const shortTitles = (value: string) => { const t = value.trim().replace(/\s+/g, " "); return t.length > 90 ? t.slice(0, 89).trimEnd() + "…" : t; };
  const credentialParts = [
    format.showRut && input.professionalDocument ? `RUT ${input.professionalDocument}` : "",
    format.showSpecialty ? input.professionalSpecialty : "",
    format.registry ? `Reg. ${format.registry}` : "",
    format.showTitles && input.professionalTitles ? shortTitles(input.professionalTitles) : "",
  ].filter((part): part is string => Boolean(part && part.trim()));
  const mode = input.mode ?? "detailed";
  const priced = mode === "detailed";
  // Una sola hora para todo el documento: con la misma emisión, el mismo PDF byte a byte.
  const issuedAt = input.issuedAt ?? new Date();
  const issued = issuedParts(issuedAt);
  const number = input.budget.id ? `N° ${input.budget.id}` : "";
  const docTitle = input.budget.isAlternative ? "Alternativa de tratamiento" : "Presupuesto de tratamiento";
  const clinic = format.clinic?.name || input.clinicName?.trim() || "Gestión Dental";
  // Datos de la clínica del profesional (dirección, teléfono…), donde él los quiera.
  // Dos grupos: [RUT, dirección] y [teléfono · correo · web]; cada uno con su espacio para que el teléfono y el correo siempre se vean.
  const clinicGroups = format.clinic ? clinicContactGroups(format.clinic) : [];
  const clinicParts = clinicGroups.flat();
  const placement = clinicParts.length ? format.clinicPlacement : "no";
  const groupLines = (font: PDFFont, size: number, width: number, perGroup: number) => clinicGroups.flatMap(group => fitLines(group.join(" · "), font, size, width, perGroup));

  const pdf = await PDFDocument.create();
  pdf.setTitle(pdfSafe(`${docTitle}${number ? " " + number : ""}`));
  pdf.setProducer("Gestión Dental");
  pdf.setCreationDate(issuedAt);
  // pdf-lib pone la fecha de modificación con el reloj; va comprimida y cambiaba el tamaño del PDF.
  pdf.setModificationDate(issuedAt);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const totals = budgetTotals(input.budget.items);
  const undefinedCount = input.budget.items.filter(item => item.amount === 0).length;

  let page!: PDFPage;
  let y = 0;
  const pages: PDFPage[] = [];
  const text = (value: string, x: number, size: number, font = regular, color = INK) => page.drawText(pdfSafe(value), { x, y, size, font, color });
  const right = (value: string, xRight: number, size: number, font = regular, color = INK) => {
    const safe = pdfSafe(value);
    page.drawText(safe, { x: xRight - font.widthOfTextAtSize(safe, size), y, size, font, color });
  };
  const rule = (x1: number, x2: number, thickness = 0.5, color = LINE) => page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
  const newPage = () => { page = pdf.addPage([PAGE_W, PAGE_H]); pages.push(page); y = PAGE_H - M; };
  // Con los datos de la clínica al pie, el pie sube para no acercarse al borde de la hoja (margen de impresoras).
  const footY = placement === "pie" ? FOOT + 16 : FOOT;
  const qrReserve = input.verification || habilitacion ? 84 : 0;
  const ensure = (needed: number, onNewPage?: () => void) => { if (y - needed < footY + 16 + qrReserve) { newPage(); onNewPage?.(); } };

  // ── Cabecera de la clínica (solo primera página). Se calcula todo antes de dibujar: la franja crece si hace falta.
  newPage();
  let logoImage: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
  if (format.showLogo && input.logo) {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(input.logo);
    if (match) {
      try {
        const bytes = Uint8Array.from(atob(match[2]), ch => ch.charCodeAt(0));
        logoImage = match[1] === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      } catch { /* logo dañado: se omite sin impedir el presupuesto */ }
    }
  }
  let documentMark: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
  if (input.documentMark) {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(input.documentMark);
    if (match) {
      try {
        const bytes = Uint8Array.from(atob(match[2]), ch => ch.charCodeAt(0));
        documentMark = match[1] === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      } catch { /* una imagen inválida no debe impedir emitir el presupuesto */ }
    }
  }
  let stampImage: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
  if (input.stampMark) {
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(input.stampMark);
    if (match) {
      try {
        const bytes = Uint8Array.from(atob(match[2]), ch => ch.charCodeAt(0));
        stampImage = match[1] === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      } catch { /* un timbre inválido no debe impedir emitir el presupuesto */ }
    }
  }
  // Firma y timbre unidos en una sola pieza (PNG): si el profesional la pidió y se puede incrustar, se dibuja ella sola.
  let mergedImage: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
  if (input.stampLayout?.merged && input.stampLayout.mergedMark && input.stampLayout.mergedBox) {
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(input.stampLayout.mergedMark);
    if (match) { try { mergedImage = await pdf.embedPng(Uint8Array.from(atob(match[1]), ch => ch.charCodeAt(0))); } catch { /* si falla, firma y timbre salen por separado */ } }
  }
  const LOGO_BOX = 56;
  const headerX = logoImage ? M + LOGO_BOX + 14 : M;
  // El nombre de la clínica se achica (hasta 13 pt) para no montarse sobre el título y el número de la derecha.
  const clinicW = R - 150 - headerX;
  let clinicSize = 19;
  while (clinicSize > 13 && bold.widthOfTextAtSize(pdfSafe(clinic), clinicSize) > clinicW) clinicSize -= 0.5;
  const clinicLine = fitLines(clinic, bold, clinicSize, clinicW, 1)[0];
  const textW = R - headerX - 170;
  const sub = [nameInHeader ? input.professionalName : "", ...(nameInHeader ? credentialParts : [])].filter(Boolean).join(" · ");
  const subLines = sub ? fitLines(sub, regular, 9.5, textW, 2) : [];
  const headerContact = placement === "cabecera" ? groupLines(regular, 8.5, textW, 2) : [];
  // El correo de envío no se repite si el de la clínica ya quedó escrito arriba.
  const showSender = Boolean(input.contactEmail) && !(format.clinic?.email && headerContact.join(" ").includes(pdfSafe(format.clinic.email)));
  const depth = 36 + (subLines.length ? 17 + 11 * (subLines.length - 1) : 0) + (showSender ? 13 : 0) + headerContact.length * 11;
  // Sin datos de la clínica arriba la franja es la de siempre (todo cabía en 84 pt); con ellos crece lo justo.
  const band = headerContact.length ? Math.max(BAND, depth + 16) : BAND;
  if (monochrome) {
    page.drawLine({ start: { x: M, y: PAGE_H - band - 3 }, end: { x: R, y: PAGE_H - band - 3 }, thickness: 0.6, color: CORAL });
  } else {
    page.drawRectangle({ x: 0, y: PAGE_H - band, width: PAGE_W, height: band, color: PURPLE });
    page.drawRectangle({ x: 0, y: PAGE_H - band - 3, width: PAGE_W, height: 3, color: CORAL });
  }
  if (logoImage) {
    const scale = Math.min((LOGO_BOX - 8) / logoImage.width, (LOGO_BOX - 8) / logoImage.height);
    const w = logoImage.width * scale, h = logoImage.height * scale, top = PAGE_H - band + (band - LOGO_BOX) / 2;
    page.drawRectangle({ x: M, y: top, width: LOGO_BOX, height: LOGO_BOX, color: WHITE });
    page.drawImage(logoImage, { x: M + (LOGO_BOX - w) / 2, y: top + (LOGO_BOX - h) / 2, width: w, height: h });
  }
  y = PAGE_H - 36; text(clinicLine, headerX, clinicSize, bold, headerInk);
  for (const [i, lineText] of subLines.entries()) { y -= i ? 11 : 17; text(lineText, headerX, 9.5, regular, LILAC); }
  if (showSender) { y -= 13; text(input.contactEmail!, headerX, 8.5, regular, LILAC); }
  for (const lineText of headerContact) { y -= 11; text(lineText, headerX, 8.5, regular, headerInk); }
  y = PAGE_H - 33; right(docTitle.toUpperCase(), R, 8, bold, LILAC);
  if (number) { y -= 19; right(number, R, 17, bold, headerInk); }
  y -= 14; right(`Emitido el ${issued.day} a las ${issued.time}`, R, 8.5, regular, LILAC);

  // ── Título y datos del paciente
  y = PAGE_H - band - 38; text(docTitle, M, 21, bold, DEEP);
  const titleLines = wrap(input.budget.title, regular, 10.5, R - M);
  for (const line of titleLines) { y -= 17; text(line, M, 10.5, regular, MUTED); }
  y -= 18;
  const boxTop = y, boxH = 52;
  page.drawRectangle({ x: M, y: boxTop - boxH, width: R - M, height: boxH, color: PALE, borderColor: LINE, borderWidth: 0.6 });
  const cell = (label: string, value: string | string[], x: number, width: number) => {
    y = boxTop - 17; text(label.toUpperCase(), x, 7, bold, MUTED);
    const lines = (Array.isArray(value) ? value : wrap(value || "—", bold, 10.5, width)).slice(0, 2);
    lines.forEach((line, i) => { y = boxTop - 32 - i * 12; text(line, x, 10.5, bold, INK); });
  };
  cell("Paciente", input.patientName, M + 14, 226);
  cell("Documento", input.patientDocument ?? "", M + 258, 96);
  cell("Fecha del plan", input.budget.date, M + 372, 62);
  cell("Emisión", [issued.day, `${issued.time} h`], M + 442, 70);
  y = boxTop - boxH - 6;
  if (placement === "paciente") {
    y -= 8;
    const lines = groupLines(regular, 8.5, R - M - 52, 1);
    text("CLÍNICA", M, 7, bold, MUTED);
    lines.forEach((lineText, i) => { if (i) y -= 11; text(lineText, M + 44, 8.5, regular, INK); });
    y -= 4;
  }

  // ── Alto de la firma (se calcula antes para reservar el espacio junto a las condiciones)
  const colW = 224;
  const sx = R - colW + 16;
  // Credenciales en líneas que no cortan un dato a la mitad (cada «RUT …» o «Reg. …» queda entero); un dato más ancho que la columna se parte.
  const credentialLines: string[] = [];
  for (const part of credentialParts.flatMap(item => wrap(item, regular, 8, R - sx))) {
    const last = credentialLines[credentialLines.length - 1];
    if (last && regular.widthOfTextAtSize(last + " · " + part, 8) <= R - sx) credentialLines[credentialLines.length - 1] = last + " · " + part;
    else credentialLines.push(part);
  }
  credentialLines.splice(4);
  // Datos de la clínica a la izquierda de la firma (si el profesional los quiere ahí).
  const blockW = sx - 24 - M;
  const signClinic = placement === "firma" ? [
    ...fitLines(clinic, bold, 9, blockW, 1).map(t => ({ t, f: bold, size: 9 })),
    ...clinicParts.flatMap(part => fitLines(part, regular, 8, blockW, part === [format.clinic.address, format.clinic.city].filter(Boolean).join(", ") ? 2 : 1)).map(t => ({ t, f: regular, size: 8 })),
  ] : [];
  const stampH = stampImage ? (isStampMoved(input.stampLayout) ? 0 : cmToPt(STAMP_BOX_CM.height) * Math.max(input.stampLayout?.scale ?? 1, 0.5) + 8) : 0;
  const signH = stampH + 80 + Math.max(62 + 13 + (nameInSignature ? 12 * credentialLines.length : 0), 10 + 11 * signClinic.length) + 8;

  // Condiciones y observaciones (se dibujan después)
  const notes = [
    ...(format.keepDefaultNotes ? [
      ...(priced || mode === "total" ? ["Valores expresados en pesos chilenos (CLP)."] : []),
      "Presupuesto informativo, sujeto a evaluación y confirmación del profesional tratante.",
      "El plan puede modificarse según la evolución clínica y la respuesta del paciente al tratamiento.",
    ] : []),
    ...format.note.split("\n").map(line => line.trim()).filter(Boolean),
  ];
  const noteLines = notes.map(note => wrap(note, regular, 8.5, R - M - 12));
  const noteRows = noteLines.reduce((sum, lines) => sum + lines.length, 0);
  if (mode === "total") {
    y -= 56; const label = "Total del presupuesto";
    page.drawText(label, { x: (PAGE_W - regular.widthOfTextAtSize(label, 11)) / 2, y, size: 11, font: regular, color: MUTED });
    y -= 38; const amount = money(totals.total);
    page.drawText(amount, { x: (PAGE_W - bold.widthOfTextAtSize(amount, 30)) / 2, y, size: 30, font: bold, color: PURPLE });
    y -= 12;
    if (undefinedCount) { const note = `No incluye ${undefinedCount} ${undefinedCount === 1 ? "prestación" : "prestaciones"} por definir`; y -= 10; page.drawText(note, { x: (PAGE_W - regular.widthOfTextAtSize(note, 9)) / 2, y, size: 9, font: regular, color: MUTED }); y -= 6; }
  } else {
    // columnas: # | tratamiento | zona | cant. | valor | dto. | total
    const cols = priced
      ? { num: M + 10, name: M + 30, nameW: 168, zone: M + 206, zoneW: 110, qty: M + 346, price: M + 410, disc: M + 454, total: R - 8 }
      : { num: M + 10, name: M + 30, nameW: 270, zone: M + 318, zoneW: R - 8 - (M + 318), qty: 0, price: 0, disc: 0, total: 0 };
    const header = () => {
      y -= 22;
      if (monochrome) page.drawRectangle({ x: M, y: y - 7, width: R - M, height: 22, borderColor: LINE, borderWidth: 0.6 });
      else page.drawRectangle({ x: M, y: y - 7, width: R - M, height: 22, color: PURPLE });
      const h = (value: string, x: number) => text(value.toUpperCase(), x, 7.5, bold, headerInk);
      h("N°", cols.num); h("Tratamiento", cols.name); h("Dónde se trabaja", cols.zone);
      if (priced) { right("CANT.", cols.qty, 7.5, bold, headerInk); right("P. UNIT.", cols.price, 7.5, bold, headerInk); right("DTO.", cols.disc, 7.5, bold, headerInk); right("TOTAL", cols.total, 7.5, bold, headerInk); }
      y -= 7;
    };
    y -= 8; header();
    const phases = budgetPhases(input.budget.items);
    let counter = 0;
    for (const phase of phases) {
      ensure(70, header);
      y -= 22;
      if (!monochrome) page.drawRectangle({ x: M, y: y - 6, width: R - M, height: 18, color: PALE });
      page.drawRectangle({ x: M, y: y - 6, width: 3, height: 18, color: CORAL });
      text(phase.name.toUpperCase(), M + 12, 8.5, bold, PURPLE);
      for (const item of phase.items) {
        counter++;
        const nameLines = wrap(item.label, regular, 10, cols.nameW);
        if (item.billingUnit && item.quantity !== undefined) nameLines.push(...wrap("Unidad: " + item.billingUnit, regular, 10, cols.nameW));
        const zoneLines = wrap(itemZoneText(item, format.showChile), regular, 9, cols.zoneW);
        const rows = Math.max(nameLines.length, zoneLines.length);
        ensure(rows * 13 + 16, header);
        y -= 19;
        const top = y;
        text(String(counter), cols.num, 9, regular, MUTED);
        nameLines.forEach((line, i) => { y = top - i * 13; text(line, cols.name, 10); });
        zoneLines.forEach((line, i) => { y = top - i * 13; text(line, cols.zone, 9, regular, MUTED); });
        y = top;
        if (priced) {
          right((item.quantity ?? 1).toLocaleString("es-CL", { maximumFractionDigits: 3 }), cols.qty, 8, regular, MUTED);
          right(item.amount > 0 ? unitMoney(item.unitPrice ?? item.amount) : "Por definir", cols.price, item.amount > 0 ? 8 : 8.5);
          right(item.discountAmount ? money(item.discountAmount) : item.discountPercent ? `${item.discountPercent.toLocaleString("es-CL")}%` : "—", cols.disc, 7, regular, MUTED);
          right(item.amount > 0 ? money(budgetItemTotal(item)) : "Por definir", cols.total, item.amount > 0 ? 10 : 8.5, bold);
        }
        y = top - (rows - 1) * 13 - 8;
        rule(M, R);
      }
      if (priced && phases.length > 1) {
        ensure(24, header);
        y -= 16; right(`Subtotal ${phase.name}`, cols.price + 14, 8.5, regular, MUTED);
        right(money(phase.items.reduce((sum, item) => sum + budgetItemTotal(item), 0)), cols.total, 9.5, bold, PURPLE);
        y -= 4;
      }
    }
    if (priced) {
      ensure((notes.length ? 96 : 96 + signH) + (undefinedCount ? 14 : 0)); // sin condiciones, el total y la firma van juntos: la firma nunca queda sola

      const boxX = R - 236, boxW = 236;
      y -= 14;
      const hasDiscount = totals.discount > 0;
      const top = y, height = hasDiscount ? 78 : 56;
      page.drawRectangle({ x: boxX, y: top - height, width: boxW, height, color: PALE, borderColor: LINE, borderWidth: 0.6 });
      page.drawRectangle({ x: boxX, y: top - height, width: boxW, height: monochrome ? 0.6 : 3, color: CORAL });
      y = top - 20; text("Subtotal", boxX + 14, 10, regular, MUTED); right(money(totals.subtotal), boxX + boxW - 14, 10);
      if (hasDiscount) { y -= 16; text("Descuentos", boxX + 14, 10, regular, MUTED); right("-" + money(totals.discount), boxX + boxW - 14, 10, regular, MUTED); }
      y -= hasDiscount ? 24 : 22; text("TOTAL", boxX + 14, 11, bold, DEEP); right(money(totals.total), boxX + boxW - 14, 16, bold, PURPLE);
      y = top - height - 4;
      if (undefinedCount) { y -= 10; right(`No incluye ${undefinedCount} ${undefinedCount === 1 ? "prestación" : "prestaciones"} por definir`, boxX + boxW, 8.5, regular, MUTED); y -= 4; }
    }
  }

  if (notes.length) {
    ensure(31 + noteRows * 12.5 + signH); // condiciones y firma siempre juntas, nunca la firma sola en otra hoja
    y -= 26; text("CONDICIONES Y OBSERVACIONES", M, 8, bold, PURPLE); y -= 5; rule(M, R, 0.8, LILAC);
    for (const lines of noteLines) for (const [i, line] of lines.entries()) { y -= 12.5; if (i === 0) text("•", M + 2, 8.5, bold, CORAL); text(line, M + 12, 8.5, regular, MUTED); }
  }

  // ── Firma del profesional
  ensure(signH);
  // Más aire sobre la línea: la firma se dibuja grande (recuadro ≈ 6,5 × 2,7 cm), escalada para llenarlo sin deformarse.
  y -= 80;
  const signTop = y;
  const signatureCenter = { x: sx + (R - sx) / 2, y: signTop - 58 + cmToPt(SIGNATURE_BOX_CM.height) / 2 };
  const mergedBox = mergedImage ? input.stampLayout?.mergedBox ?? null : null;
  if (mergedImage && mergedBox) page.drawImage(mergedImage, placeMerged(mergedBox, signatureCenter, page.getSize(), cmToPt));
  else if (documentMark) {
    const box = fitInBox(documentMark.width, documentMark.height, Math.min(cmToPt(SIGNATURE_BOX_CM.width), R - sx), cmToPt(SIGNATURE_BOX_CM.height));
    const moved = placeSignature(documentMark, { width: Math.min(cmToPt(SIGNATURE_BOX_CM.width), R - sx), height: cmToPt(SIGNATURE_BOX_CM.height) }, signatureCenter, input.stampLayout, page.getSize(), cmToPt);
    page.drawImage(documentMark, moved ?? { x: sx + (R - sx - box.width) / 2, y: signTop - 58, width: box.width, height: box.height });
  }
  y = signTop - 62; rule(sx, R);
  const signName = pdfSafe(nameInSignature && input.professionalName ? input.professionalName : nameInSignature ? "Profesional tratante" : "Firma del profesional tratante");
  let signSize = 9.5;
  while (signSize > 7 && bold.widthOfTextAtSize(signName, signSize) > R - sx) signSize -= 0.5;
  y -= 13; page.drawText(signName, { x: sx + Math.max(0, ((R - sx) - bold.widthOfTextAtSize(signName, signSize)) / 2), y, size: signSize, font: bold, color: INK });
  if (nameInSignature) for (const line of credentialLines) {
    y -= 12; page.drawText(line, { x: sx + ((R - sx) - regular.widthOfTextAtSize(line, 8)) / 2, y, size: 8, font: regular, color: MUTED });
  }
  signClinic.forEach((row, i) => { y = signTop - 10 - (i ? 3 : 0) - 11 * i; text(row.t, M, row.size, row.f, row.f === bold ? INK : MUTED); });
  let signEnd = signTop - Math.max(102, 18 + 11 * signClinic.length);
  // El timbre va bajo el nombre y los datos del profesional, centrado bajo su firma.
  if (stampImage && !mergedBox) {
    const slotWidth = Math.min(cmToPt(STAMP_BOX_CM.width), R - sx), slotHeight = cmToPt(STAMP_BOX_CM.height);
    const top = y - 6;
    const at = placeStamp(stampImage, { x: sx + (R - sx - slotWidth) / 2, y: top - slotHeight, width: slotWidth, height: slotHeight }, input.stampLayout, page.getSize(), cmToPt, movedSignatureCenter(signatureCenter, input.stampLayout, cmToPt));
    page.drawImage(stampImage, { ...at, opacity: stampOpacity(input.stampLayout) });
    if (!isStampMoved(input.stampLayout)) signEnd = Math.min(signEnd, top - at.height - 6);
  }
  y = signEnd;

  // Bloque de verificación reservado al pie de la última hoja, separado de la firma y de los datos de contacto.
  if (qrReserve) {
    const qrY = footY + 8, qrSize = 68, labelY = qrY + 46;
    page.drawLine({ start: { x: M, y: footY + qrReserve }, end: { x: R, y: footY + qrReserve }, thickness: 0.5, color: LINE });
    const label = (value: string, x: number, yy: number, font = regular) => page.drawText(pdfSafe(value), { x, y: yy, size: 8, font, color: INK });
    if (input.verification) {
      drawBudgetQr(page, input.verification.url, M, qrY, qrSize);
      label("VERIFICACIÓN DE PRESUPUESTO", M + qrSize + 5, labelY, bold);
      label("Escanee para consultar el registro.", M + qrSize + 5, labelY - 12);
      label("Código " + input.verification.code, M + qrSize + 5, labelY - 24);
    }
    if (habilitacion) {
      const hx = input.verification ? M + (R - M) / 2 : M;
      drawBudgetQr(page, habilitacion.url, hx, qrY, qrSize);
      label("HABILITACIÓN PROFESIONAL", hx + qrSize + 5, labelY, bold);
      label("Superintendencia de Salud", hx + qrSize + 5, labelY - 12);
      label("REG-SIS N° " + habilitacion.regSis, hx + qrSize + 5, labelY - 24);
    }
  }

  // ── Pie de cada página
  const footClinic = placement === "pie" ? groupLines(regular, 7.5, R - M, 1) : [];
  pages.forEach((p, index) => {
    p.drawLine({ start: { x: M, y: footY }, end: { x: R, y: footY }, thickness: 0.5, color: LINE });
    const foot = (value: string, x: number, size: number, font: PDFFont, color = MUTED, align: "left" | "right" = "left", yy = footY - 14) => {
      const safe = pdfSafe(value);
      p.drawText(safe, { x: align === "right" ? x - font.widthOfTextAtSize(safe, size) : x, y: yy, size, font, color });
    };
    const pageLabel = `Página ${index + 1} de ${pages.length}`;
    const owner = `${clinic}${input.professionalName && !clinic.includes(input.professionalName) ? " · " + input.professionalName : ""}`;
    foot(fitLines(owner, bold, 8, R - M - regular.widthOfTextAtSize(pageLabel, 8) - 14, 1)[0], M, 8, bold);
    foot(pageLabel, R, 8, regular, MUTED, "right");
    foot(`${docTitle}${number ? " " + number : ""} · Emitido el ${issued.day} a las ${issued.time}`, M, 7.5, regular, MUTED, "left", footY - 25);
    if (placement === "pie") footClinic.forEach((lineText, i) => foot(lineText, M, 7.5, regular, MUTED, "left", footY - 36 - 10 * i));
  });
  return pdf.save();
}

export const budgetPdfFileName = (budget: { id?: number; isAlternative?: boolean }) =>
  `${budget.isAlternative ? "Alternativa-de-tratamiento" : "Presupuesto-de-tratamiento"}${budget.id ? "-" + budget.id : ""}.pdf`;
