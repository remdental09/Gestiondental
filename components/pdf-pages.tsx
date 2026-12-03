"use client";
import { useEffect, useRef, useState } from "react";

const MAX_PAGES = 30;

/** Las páginas de un PDF dibujadas en la pantalla, para los navegadores que no lo muestran incrustado. */
export function PdfPages({ url, title, className = "", openLink = false, onReady }: { url: string; title: string; className?: string; openLink?: boolean; onReady?: (url: string, drawn: boolean) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<{ url: string; total: number; failed: boolean } | null>(null);
  const ready = useRef(onReady);
  useEffect(() => { ready.current = onReady; });
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error("pdf");
        const { getDocumentProxy, registerImageDecoders } = await import("unpdf");
        // Sin ellos, una hoja escaneada (blanco y negro o JPEG 2000) sale en blanco sin avisar.
        registerImageDecoders();
        const pdf = await getDocumentProxy(new Uint8Array(await response.arrayBuffer()));
        try {
          // Se dibuja al doble del ancho visible para que se lea al ampliar con los dedos.
          const width = Math.min(1600, Math.max(320, box.current?.clientWidth ?? 360) * Math.min(2, window.devicePixelRatio || 1));
          const sheets: HTMLCanvasElement[] = [];
          for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES) && live; number++) {
            const page = await pdf.getPage(number);
            const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
            canvas.className = "block h-auto w-full bg-white shadow";
            canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", `Página ${number} de ${pdf.numPages}`);
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("canvas");
            await page.render({ canvasContext: ctx, viewport, canvas } as unknown as Parameters<typeof page.render>[0]).promise;
            sheets.push(canvas);
          }
          if (!live || !box.current) return;
          // Se reemplaza todo de una vez: al cambiar el diseño no parpadea.
          box.current.replaceChildren(...sheets);
          setState({ url, total: pdf.numPages, failed: false });
          ready.current?.(url, true);
        } finally { void pdf.cleanup(); }
      } catch {
        if (!live) return;
        box.current?.replaceChildren();
        setState({ url, total: 0, failed: true });
        ready.current?.(url, false);
      }
    })();
    return () => { live = false; };
  }, [url]);
  const current = state?.url === url ? state : null;
  return <div className={`overflow-y-auto overscroll-contain p-2 ${className}`} role="document" aria-label={title} data-testid="pdf-pages">
    {openLink && <p className="mb-2 text-center text-sm"><a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-[#473a6d] underline">Abrir el PDF completo</a></p>}
    {!state && <p role="status" className="p-3 text-center text-sm text-[#4f4e62]">Mostrando el PDF…</p>}
    {current?.failed && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">No se pudo mostrar la vista previa. <a href={url} target="_blank" rel="noreferrer" className="font-semibold underline">Abrir el PDF</a></p>}
    <div ref={box} className="space-y-2"/>
    {current && current.total > MAX_PAGES && <p className="p-2 text-center text-xs text-[#6b6a7c]">Se muestran las primeras {MAX_PAGES} de {current.total} páginas.</p>}
  </div>;
}
