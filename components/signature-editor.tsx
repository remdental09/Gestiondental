"use client";
/**
 * Firma o timbre del profesional, en su identificación (Configuración → Profesionales y «Mi identificación»).
 * Se dibuja con el dedo (iPhone) o se sube una imagen; se guarda recortada al trazo y se usa sola en todos sus
 * documentos: certificados, recetas, consentimientos y presupuestos.
 * `kind="timbre"`: el mismo editor para el timbre, que se sube como imagen y se imprime bajo la firma (misma protección por código).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Lock, Maximize2, Pencil, Save, Trash2 } from "lucide-react";
import { BASELINE_RATIO, DEFAULT_INK, SIGNATURE_INKS, backingSize, inkBounds, outputScale, strokeWidth, usableInk, worthTrimming } from "@/lib/signature-image";
import { StampPlacement } from "@/components/stamp-placement";

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => { const image = new window.Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error("No se pudo leer la imagen.")); image.src = src; });

/** Recorta el espacio en blanco alrededor del trazo de un canvas o imagen y devuelve un PNG (o "" si está vacío). */
export function trimToDataUrl(source: HTMLCanvasElement | HTMLImageElement): string {
  const width = source instanceof HTMLCanvasElement ? source.width : source.naturalWidth;
  const height = source instanceof HTMLCanvasElement ? source.height : source.naturalHeight;
  const work = document.createElement("canvas");
  work.width = width; work.height = height;
  const ctx = work.getContext("2d");
  if (!ctx || !width || !height) return "";
  ctx.drawImage(source, 0, 0);
  const bounds = inkBounds(ctx.getImageData(0, 0, width, height).data, width, height);
  if (!bounds) return "";
  const scale = outputScale(bounds);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(bounds.width * scale)); out.height = Math.max(1, Math.round(bounds.height * scale));
  const octx = out.getContext("2d");
  if (!octx) return "";
  octx.imageSmoothingQuality = "high";
  octx.drawImage(work, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

/** Firma lista para imprimir: la guardada, recortada al trazo (las firmas antiguas traían mucho blanco alrededor). */
export function useTrimmedMark(mark: string): string {
  const [trimmed, setTrimmed] = useState<{ source: string; value: string }>({ source: "", value: "" });
  useEffect(() => {
    if (!mark) return;
    let alive = true;
    void loadImage(mark).then(image => {
      const bounds = (() => { const c = document.createElement("canvas"); c.width = image.naturalWidth; c.height = image.naturalHeight; const x = c.getContext("2d"); if (!x) return null; x.drawImage(image, 0, 0); return inkBounds(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); })();
      const value = bounds && worthTrimming(bounds, image.naturalWidth, image.naturalHeight) ? trimToDataUrl(image) || mark : mark;
      if (alive) setTrimmed({ source: mark, value });
    }).catch(() => { if (alive) setTrimmed({ source: mark, value: mark }); });
    return () => { alive = false; };
  }, [mark]);
  return trimmed.source === mark ? trimmed.value : mark;
}

async function codeRequest(body: { action: "enviar" | "verificar"; code?: string }): Promise<{ to?: string }> {
  const response = await fetch("/api/documentos/imagen/codigo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json() as { to?: string; error?: string };
  if (!response.ok) throw new Error(result.error || "No se pudo completar.");
  return result;
}

class LockedError extends Error {}

export type MarkKind = "firma" | "timbre";

/** Textos del editor según sea la firma o el timbre (género y artículo distintos). */
const WORDS = {
  firma: { title: "Mi firma o timbre", noun: "firma", protectedTitle: "Firma protegida", change: "Cambiar firma", changeIt: "cambiarla o quitarla", changeShort: "cambiar o quitar tu firma" },
  timbre: { title: "Mi timbre", noun: "timbre", protectedTitle: "Timbre protegido", change: "Cambiar timbre", changeIt: "cambiarlo o quitarlo", changeShort: "cambiar o quitar tu timbre" },
} as const;

async function saveMark(value: string, kind: MarkKind = "firma"): Promise<string> {
  const response = await fetch("/api/documentos/imagen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(kind === "timbre" ? { stampMark: value } : { documentMark: value }) });
  const result = await response.json() as { documentMark?: string; stampMark?: string; locked?: boolean; error?: string };
  if (response.status === 403 && result.locked) throw new LockedError(result.error || (kind === "timbre" ? "Tu timbre está protegido." : "Tu firma está protegida."));
  const saved = kind === "timbre" ? result.stampMark : result.documentMark;
  if (!response.ok || typeof saved !== "string") throw new Error(result.error || `No se pudo guardar ${kind === "timbre" ? "el timbre" : "la firma"}.`);
  return saved;
}

type Point = { x: number; y: number };
type Stroke = { points: Point[]; color: string };
type Layer = HTMLImageElement | HTMLCanvasElement;
const layerSize = (layer: Layer) => layer instanceof HTMLImageElement ? { width: layer.naturalWidth, height: layer.naturalHeight } : { width: layer.width, height: layer.height };

/** Traza una línea suave (curvas por puntos medios) en coordenadas de pantalla. */
function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, width: number) {
  const { points } = stroke;
  if (!points.length) return;
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = stroke.color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 1) { ctx.lineTo(points[0].x + 0.01, points[0].y + 0.01); ctx.stroke(); return; }
  for (let i = 1; i < points.length - 1; i++) {
    const mid = { x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 };
    ctx.quadraticCurveTo(points[i].x, points[i].y, mid.x, mid.y);
  }
  const last = points[points.length - 1]; ctx.lineTo(last.x, last.y); ctx.stroke();
}

/**
 * Cuadro de firma grande: casi todo el ancho en iPhone (94vw, ≈235–260 px de alto), hasta 720 px en computador,
 * lienzo a la densidad real de la pantalla (trazo nítido), línea guía «Firme aquí» y modo pantalla completa.
 * Al guardar se recorta al trazo (lo que se imprime es solo la firma).
 */
export function SignatureEditor({ compact = false, kind = "firma" }: { compact?: boolean; kind?: MarkKind }) {
  const isStamp = kind === "timbre", words = WORDS[kind];
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const layer = useRef<Layer | null>(null);
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Stroke | null>(null);
  const inkRef = useRef(DEFAULT_INK);
  const [ink, setInk] = useState<string>(DEFAULT_INK);
  const size = useRef({ width: 0, height: 0, scale: 1 });
  const [mark, setMark] = useState<string | null>(null);
  const [hasImage, setHasImage] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [full, setFull] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Firma guardada = protegida: cambiarla o quitarla exige el código enviado al correo de la cuenta.
  const [locked, setLocked] = useState(false);
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);

  /** Redibuja todo: la imagen base (firma guardada, subida o trazos anteriores) y los trazos en curso. */
  const render = useCallback(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const { width, height, scale } = size.current;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingQuality = "high";
    if (layer.current) {
      const natural = layerSize(layer.current), pad = Math.min(16, width * 0.04);
      const fit = Math.min((width - pad * 2) / natural.width, (height - pad * 2) / natural.height);
      const w = natural.width * fit, h = natural.height * fit;
      // Apoya la firma sobre la línea guía, centrada.
      const y = Math.min(height - pad - h, Math.max(pad, height * BASELINE_RATIO - h * 0.85));
      ctx.drawImage(layer.current, (width - w) / 2, y, w, h);
    }
    const line = strokeWidth(width);
    for (const stroke of strokes.current) drawStroke(ctx, stroke, line);
    if (current.current) drawStroke(ctx, current.current, line);
  }, []);

  /** Junta lo dibujado en una sola imagen recortada (para cambiar de tamaño o pantalla completa sin perder nada). */
  const flatten = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !strokes.current.length) return;
    const work = document.createElement("canvas"); work.width = canvas.width; work.height = canvas.height;
    work.getContext("2d")?.drawImage(canvas, 0, 0);
    const bounds = inkBounds(work.getContext("2d")?.getImageData(0, 0, work.width, work.height).data ?? [], work.width, work.height, 2);
    strokes.current = [];
    if (!bounds) { layer.current = null; return; }
    const cut = document.createElement("canvas"); cut.width = bounds.width; cut.height = bounds.height;
    cut.getContext("2d")?.drawImage(work, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height);
    layer.current = cut;
  }, []);

  // El lienzo sigue el tamaño en pantalla a la densidad del dispositivo (3× en iPhone): trazo nítido.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fit = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      if (Math.round(rect.width) === Math.round(size.current.width) && Math.round(rect.height) === Math.round(size.current.height)) return;
      flatten();
      const backing = backingSize(rect.width, rect.height, window.devicePixelRatio);
      canvas.width = backing.width; canvas.height = backing.height;
      size.current = { width: rect.width, height: rect.height, scale: backing.scale };
      render();
    };
    fit();
    const observer = new ResizeObserver(fit); observer.observe(canvas);
    // Safari antiguo: además de touch-action, se bloquea el desplazamiento mientras se firma.
    // El timbre no se dibuja (se sube como imagen): su cuadro es solo vista y deja pasar el dedo para desplazar la ventana.
    const block = (event: TouchEvent) => event.preventDefault();
    if (!isStamp) { canvas.addEventListener("touchstart", block, { passive: false }); canvas.addEventListener("touchmove", block, { passive: false }); }
    return () => { observer.disconnect(); canvas.removeEventListener("touchstart", block); canvas.removeEventListener("touchmove", block); };
  }, [flatten, render, isStamp]);

  // Pantalla completa: la página de atrás no se mueve; Escape vuelve.
  useEffect(() => {
    if (!full) return;
    const html = document.documentElement, previous = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); setFull(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => { html.style.overflow = previous; window.removeEventListener("keydown", onKey, true); };
  }, [full]);

  useEffect(() => {
    let alive = true;
    void fetch("/api/documentos/imagen", { cache: "no-store" }).then(async response => {
      const data = await response.json() as { documentMark?: string; stampMark?: string; locked?: boolean; stampLocked?: boolean; error?: string };
      if (!response.ok) throw new Error(data.error || `No se pudo leer tu ${words.noun}.`);
      let saved = (isStamp ? data.stampMark : data.documentMark) ?? "";
      const lockedNow = isStamp ? !!data.stampLocked : !!data.locked;
      if (alive) setLocked(lockedNow);
      // Migración: la firma antigua (cuadro de 200 px con mucho blanco) se guarda recortada al trazo, una sola vez.
      if (saved && !lockedNow && !isStamp) {
        const image = await loadImage(saved);
        const c = document.createElement("canvas"); c.width = image.naturalWidth; c.height = image.naturalHeight;
        const x = c.getContext("2d");
        if (x) {
          x.drawImage(image, 0, 0);
          const bounds = inkBounds(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
          if (bounds && worthTrimming(bounds, c.width, c.height)) {
            const trimmed = trimToDataUrl(image);
            if (trimmed) saved = await saveMark(trimmed, kind).catch(() => saved);
          }
        }
      }
      if (alive) setMark(saved);
    }).catch(reason => { if (alive) { setMark(""); setError(reason instanceof Error ? reason.message : `No se pudo leer tu ${words.noun}.`); } });
    return () => { alive = false; };
  }, [isStamp, kind, words.noun]);

  // Muestra la firma guardada en el cuadro.
  useEffect(() => {
    if (!mark) return;
    let alive = true;
    void loadImage(mark).then(image => {
      if (!alive) return;
      layer.current = image; strokes.current = []; render();
      setHasImage(true); setDirty(false);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [mark, render]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button > 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    current.current = { points: [point(event)], color: inkRef.current }; render();
    setHasImage(true); setDirty(true); setError(""); setNotice("");
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!current.current) return;
    event.preventDefault();
    const native = event.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const rect = event.currentTarget.getBoundingClientRect();
    const events = native.getCoalescedEvents?.() ?? [];
    if (events.length) for (const e of events) current.current.points.push({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    else current.current.points.push(point(event));
    render();
  };
  /** Elegir un color: vale para lo que se firme desde ahora y recolorea lo ya firmado en este cuadro (sin guardar). */
  const pickInk = (value: string) => {
    if (!usableInk(value)) { setError("Ese color es muy claro y no se vería al imprimir. Elige uno más oscuro."); return; }
    setError("");
    inkRef.current = value; setInk(value);
    if (strokes.current.length) { for (const stroke of strokes.current) stroke.color = value; render(); setDirty(true); setNotice(""); }
  };
  const stop = () => { if (current.current) { strokes.current.push(current.current); current.current = null; } };
  const pickFile = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) { setError("Elige una imagen PNG, JPG o WebP de hasta 8 MB."); return; }
    try {
      const url = URL.createObjectURL(file);
      const image = await loadImage(url).finally(() => URL.revokeObjectURL(url));
      layer.current = image; strokes.current = []; render();
      setHasImage(true); setDirty(true); setError(""); setNotice("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo leer la imagen."); }
  };
  const clear = () => { layer.current = null; strokes.current = []; current.current = null; render(); setHasImage(false); setDirty(true); setError(""); setNotice(""); };
  const save = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      let documentMark = hasImage ? trimToDataUrl(canvas) : "";
      if (hasImage && !documentMark) throw new Error(isStamp ? "El cuadro está vacío: sube una imagen de tu timbre." : "El cuadro está vacío: firma con el dedo o sube una imagen.");
      if (documentMark.length > 400_000) {
        // Imagen subida con mucho detalle: se guarda como JPG sobre blanco.
        const image = await loadImage(documentMark);
        const flat = document.createElement("canvas"); flat.width = image.naturalWidth; flat.height = image.naturalHeight;
        const fctx = flat.getContext("2d"); if (!fctx) throw new Error("No se pudo preparar la imagen.");
        fctx.fillStyle = "#fff"; fctx.fillRect(0, 0, flat.width, flat.height); fctx.drawImage(image, 0, 0);
        documentMark = flat.toDataURL("image/jpeg", 0.85);
        if (documentMark.length > 400_000) throw new Error(isStamp ? "La imagen tiene demasiados detalles. Sube una foto del timbre más simple o con menos resolución." : "La imagen tiene demasiados detalles. Firma con el dedo o sube una imagen más simple.");
      }
      const saved = await saveMark(documentMark, kind);
      setMark(saved); setDirty(false); setFull(false); setLocked(!!saved); setCodeSentTo(null); setCode("");
      setNotice(isStamp ? (saved ? "Timbre guardado. Se imprime bajo tu firma en tus certificados, recetas, consentimientos y presupuestos." : "Timbre quitado de tus documentos.") : (saved ? "Firma guardada. Se usa sola en tus certificados, recetas, consentimientos y presupuestos." : "Firma quitada de tus documentos."));
    } catch (reason) {
      // El permiso venció (o ya se usó): se vuelve a pedir el código y lo dibujado queda en el cuadro.
      if (reason instanceof LockedError) { setLocked(true); setCodeSentTo(null); setCode(""); }
      setError(reason instanceof Error ? reason.message : `No se pudo guardar ${isStamp ? "el timbre" : "la firma"}.`);
    }
    finally { setSaving(false); }
  };

  const requestCode = async () => {
    setCodeBusy(true); setError(""); setNotice("");
    try { const sent = await codeRequest({ action: "enviar" }); setCodeSentTo(sent.to ?? "tu correo"); setCode(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo enviar el código."); }
    finally { setCodeBusy(false); }
  };
  const confirmCode = async () => {
    setCodeBusy(true); setError(""); setNotice("");
    try { await codeRequest({ action: "verificar", code }); setLocked(false); setCodeSentTo(null); setCode(""); setNotice(`Listo: tienes 10 minutos para ${words.changeShort}.`); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo verificar el código."); }
    finally { setCodeBusy(false); }
  };

  const big = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold disabled:opacity-50";
  return <section className={compact ? "space-y-2" : "rounded-xl border border-[#efe9e3] bg-white p-4"} data-testid={isStamp ? "stamp-editor" : "signature-editor"}>
    <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#f6efe8] text-[#594775]"><Pencil className="size-4" aria-hidden="true"/></span><div><h3 className="font-semibold">{words.title}</h3><p className="mt-0.5 text-sm text-[#646072]">{isStamp ? "Sube una foto o imagen de tu timbre. Se recorta sola y se imprime bajo tu firma (≈ 5 × 2,5 cm) en todos tus documentos." : "Firma con el dedo sobre la línea o sube una foto/imagen. Se recorta sola y se imprime grande (≈ 6,5 × 2,7 cm) en todos tus documentos."}</p></div></div>
    <div data-back={full ? "cerrar" : undefined} className={full ? "fixed inset-0 z-[70] flex flex-col gap-3 bg-[#f9f4ef] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]" : "mt-3"} data-testid="signature-pad-area" role={full ? "dialog" : undefined} aria-modal={full ? true : undefined} aria-label={full ? "Firma en pantalla completa" : undefined}>
      {full && <p className="text-center text-sm text-[#646072]">Gira el teléfono para tener más espacio. Firma sobre la línea.</p>}
      <div className={full ? "relative min-h-0 w-full flex-1" : isStamp ? "relative h-[clamp(140px,40vw,200px)] w-full sm:max-w-[720px]" : "relative left-1/2 h-[clamp(220px,60vw,260px)] w-[min(94vw,720px)] -translate-x-1/2 sm:left-0 sm:w-full sm:max-w-[720px] sm:translate-x-0 lg:h-[300px]"} data-testid="signature-pad">
        <canvas ref={canvasRef} aria-label={isStamp ? "Vista del timbre" : "Cuadro para firmar con el dedo"} onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} className={`absolute inset-0 block size-full select-none rounded-xl border-2 border-dashed border-[#beb9c8] bg-white ${locked || isStamp ? "pointer-events-none" : "touch-none cursor-crosshair"}`} style={{ WebkitUserSelect: "none", WebkitTouchCallout: "none" }}/>
        {!locked && !isStamp && <div aria-hidden="true" className="pointer-events-none absolute inset-x-5 flex items-end gap-2 border-b-2 border-[#9c98a8] pb-1 text-[#9c98a8]" style={{ top: `calc(${BASELINE_RATIO * 100}% - 1.75rem)`, height: "1.75rem" }} data-testid="signature-baseline"><span className="text-xl font-semibold leading-none">✕</span><span className="text-sm font-medium uppercase tracking-wider">Firme aquí</span></div>}
      </div>
      {!locked && !isStamp && <div className="mt-3" role="group" aria-label="Color de la firma" data-testid="signature-inks">
        <p className="mb-1.5 text-sm font-medium text-[#646072]">Color de la firma</p>
        <div className="flex flex-wrap items-center gap-2">
          {SIGNATURE_INKS.map(option => <button key={option.id} type="button" onClick={() => pickInk(option.value)} aria-pressed={ink === option.value} aria-label={option.label} title={option.label} data-testid={`signature-ink-${option.id}`} className={`relative flex size-11 items-center justify-center rounded-full border-2 bg-white ${ink === option.value ? "border-[#594775] ring-2 ring-[#594775]/30" : "border-[#e9e0d8]"}`}><span className="size-7 rounded-full" style={{ backgroundColor: option.value }}/>{ink === option.value && <Check className="absolute size-4 text-white" aria-hidden="true"/>}</button>)}
          <label className={`relative flex size-11 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 ${SIGNATURE_INKS.some(option => option.value === ink) ? "border-[#e9e0d8]" : "border-[#594775] ring-2 ring-[#594775]/30"}`} title="Otro color" data-testid="signature-ink-otro" style={{ background: "conic-gradient(#b91c1c, #c2410c, #4d7c0f, #0f766e, #1d4ed8, #9133bd, #b91c1c)" }}>
            <span className="sr-only">Elegir otro color</span>
            <input type="color" value={usableInk(ink) ? ink : "#2d263d"} onChange={event => pickInk(event.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" aria-label="Elegir otro color"/>
          </label>
        </div>
      </div>}
      {locked ? <div className="mt-3 space-y-2 rounded-xl border border-[#e9e0d8] bg-[#fbf8f5] p-3" data-testid="signature-locked">
        <p className="flex items-center gap-2 text-sm font-semibold text-[#594775]"><Lock className="size-4" aria-hidden="true"/>{words.protectedTitle}</p>
        {codeSentTo === null ? <>
          <p className="text-sm text-[#646072]">Para {words.changeIt} te enviamos un código al correo con que ingresaste.</p>
          <button type="button" disabled={codeBusy} onClick={() => void requestCode()} className={`${big} w-full border-2 border-[#594775] bg-white text-[#594775] hover:bg-[#f9f4ef]`} data-testid={isStamp ? "stamp-change" : "signature-change"}><Pencil className="size-5" aria-hidden="true"/>{codeBusy ? "Enviando…" : words.change}</button>
        </> : <>
          <p className="text-sm text-[#646072]">Te enviamos un código de 6 dígitos a <strong>{codeSentTo}</strong>. Vale 10 minutos.</p>
          <input value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" aria-label="Código de 6 dígitos" className="h-12 w-full rounded-xl border-2 border-[#e9e0d8] bg-white text-center text-2xl font-semibold tracking-[0.4em]" data-testid="signature-code"/>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={codeBusy} onClick={() => void requestCode()} className={`${big} border-2 border-[#e9e0d8] bg-white text-[#5b5769]`}>Reenviar</button>
            <button type="button" disabled={codeBusy || code.length !== 6} onClick={() => void confirmCode()} className={`${big} bg-[#594775] text-white hover:bg-[#4b3b62]`} data-testid="signature-code-confirm">{codeBusy ? "Verificando…" : "Confirmar"}</button>
          </div>
        </>}
      </div> : <>
      <div className={full ? "grid grid-cols-3 gap-2" : "mt-3 grid grid-cols-2 gap-2"}>
        <button type="button" onClick={clear} className={`${big} border-2 border-[#e9e0d8] bg-white text-[#5b5769] hover:bg-[#fbf8f5]`} data-testid="signature-clear"><Trash2 className="size-5" aria-hidden="true"/>Borrar</button>
        {full && <button type="button" onClick={() => setFull(false)} className={`${big} border-2 border-[#594775] bg-white text-[#594775] hover:bg-[#f9f4ef]`}><Check className="size-5" aria-hidden="true"/>Listo</button>}
        <button type="button" disabled={!dirty || saving} onClick={() => void save()} className={`${big} bg-[#594775] text-white hover:bg-[#4b3b62]`} data-testid="signature-save"><Save className="size-5" aria-hidden="true"/>{saving ? "Guardando…" : "Guardar"}</button>
      </div>
      {!full && <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {!isStamp && <button type="button" onClick={() => setFull(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#594775] px-3 text-sm font-semibold text-[#594775] hover:bg-[#f9f4ef]" data-testid="signature-fullscreen"><Maximize2 className="size-4" aria-hidden="true"/>Pantalla completa</button>}
        <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#e9e0d8] px-3 text-sm font-semibold text-[#646072] hover:bg-[#fbf8f5]"><ImagePlus className="size-4" aria-hidden="true"/>{isStamp ? "Subir imagen del timbre" : "Subir imagen"}</button>
      </div>}
      </>}
      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={event => { void pickFile(event.target.files?.[0]); event.target.value = ""; }}/>
    </div>
    {isStamp && mark && !dirty && <StampPlacement image={mark}/>}
    {mark === null && <p className="mt-2 text-xs text-[#646072]" role="status">Cargando tu firma…</p>}
    {error && <p role="alert" className="mt-2 text-sm text-rose-800">{error}</p>}{notice && !error && <p role="status" className="mt-2 text-sm text-emerald-900">{notice}</p>}
  </section>;
}
