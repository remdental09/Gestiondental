"use client";

import { useEffect } from "react";

const retryKey = "gd-error-retry";
const retryWindow = 60_000;

export default function ErrorPage({ reset, unstable_retry }: {
  error: Error & { digest?: string };
  reset?: () => void;
  unstable_retry?: () => void;
}) {
  // Durante el fallo de render del servidor puede faltar el límite React
  // con su función reset. En ese caso la recarga queda a cargo del usuario.
  const retry = typeof reset === "function" ? reset :
    typeof unstable_retry === "function" ? unstable_retry : undefined;
  useEffect(() => {
    if (!retry) return;
    try {
      const last = Number(sessionStorage.getItem(retryKey));
      if (Date.now() - last < retryWindow) return;
    } catch { return; }
    const timer = window.setTimeout(() => {
      try { sessionStorage.setItem(retryKey, String(Date.now())); }
      catch { return; }
      retry();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [retry]);

  return <main className="mx-auto max-w-md p-8 text-center" role="alert">
    <h1 className="text-xl font-semibold">No pudimos abrir esta pantalla</h1>
    <p className="mt-2 text-sm text-[#646072]">Si estabas guardando un cambio, comprueba la ficha antes de repetirlo.</p>
    <div className="mt-5 flex flex-wrap justify-center gap-3">
      {retry && <button type="button" onClick={() => retry()} className="min-h-11 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white">Reintentar</button>}
      <button type="button" onClick={() => location.reload()} className="min-h-11 rounded-lg border border-[#ded6cf] px-4 text-sm font-semibold">Volver a cargar</button>
    </div>
  </main>;
}
