"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isBackupDeferred } from "@/lib/backup-status";

type DriveStatus = {
  configured: boolean;
  connected: boolean;
  email?: string | null;
  lastRun?: { source: string; ranAt: string; ok: number; detail: string } | null;
  lastCheck?: { ranAt: string; detail: string } | null;
  mirrors?: Array<{ email: string; backedUp: number; total: number; lastVerifiedAt: string | null }>;
  failures?: Array<{ patientId: number; name: string; reason: string }>;
  accountProblems?: Array<{ email: string; mirror: boolean }>;
};
type SyncResult = { saved?: boolean; message?: string };
const fechaChile = (iso: string) => new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(iso));
type SyncResponse = {
  configured?: boolean;
  connected?: boolean;
  complete?: boolean;
  nextAfterPatientId?: number | null;
  results?: SyncResult[];
  error?: string;
};

/** La autorización de Google venció o fue revocada: solo se arregla volviendo a conectarla. */
export const needsReconnect = (lastRun: { ok: boolean | number; detail: string } | null | undefined, message = "") => /invalid_grant|venció|fue rechazada/.test(`${lastRun && !lastRun.ok ? lastRun.detail : ""} ${message}`);

export function GoogleDriveBackup() {
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  // Si la ficha cambió mientras se copiaba (p. ej. varios guardados seguidos del dictado), se reintenta sola.
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retries = useRef(0);

  // Después de cada intento se vuelve a preguntar qué fichas siguen sin copia.
  const refreshStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/drive/status", { cache: "no-store" });
      if (response.ok) {
        const next = await response.json() as DriveStatus;
        setStatus(next);
        return next;
      }
    } catch { /* se mantiene el último estado conocido */ }
    return null;
  }, []);

  const syncQueue = useCallback(async () => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setSyncError(false);
    let afterPatientId = 0;
    let complete = false;
    let failed = false;
    let deferred = false;
    let pages = 0;
    let lastMessage = "";
    try {
      while (!complete && pages < 30) {
        // Cada tramo es de pocas fichas; si la conexión falla un momento se reintenta una vez antes de rendirse.
        let result: SyncResponse | null = null;
        let lastError = "";
        for (let attempt = 0; attempt < 2 && !result; attempt++) {
          try {
            const response = await fetch("/api/drive/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ afterPatientId }),
              cache: "no-store",
              keepalive: true,
            });
            const body = await response.json().catch(() => ({})) as SyncResponse;
            if (!response.ok || !body.connected) throw new Error(body.error || "La cuenta de Drive no está conectada.");
            result = body;
          } catch (error) {
            lastError = error instanceof Error ? error.message : "sin conexión";
            if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 2500));
          }
        }
        if (!result) throw new Error(lastError || "sin conexión");
        const missed = (result.results ?? []).filter(item => !item.saved);
        const broken = missed.filter(item => !isBackupDeferred(item.message));
        if (missed.length > broken.length) deferred = true;
        if (broken.length) { failed = true; const bad = broken.find(item => item.message); if (bad?.message) lastMessage = bad.message; }
        complete = Boolean(result.complete);
        afterPatientId = Number(result.nextAfterPatientId || 0);
        pages += 1;
      }
      // Solo es error si una ficha de verdad no se pudo copiar. Con cientos de fichas el navegador no alcanza a revisarlas
      // todas en una visita (tope de 30 tandas): lo que no revisó lo sigue la revisión automática, no es un fallo.
      const success = !failed;
      setSyncError(!success);
      setMessage(!success
        ? "Hay fichas que no se pudieron respaldar. Puedes reintentar sin perder los cambios guardados." + (lastMessage ? " Motivo: " + lastMessage : "")
        : deferred
          ? "Una ficha se estaba editando mientras se copiaba; se copiará en el próximo intento."
          : complete
          ? "Los respaldos pendientes se sincronizaron con Google Drive."
          : "Se revisaron las fichas más recientes de esta visita; el resto lo revisa solo el respaldo automático cada 20 minutos.");
      return success && !deferred;
    } catch (error) {
      setSyncError(true);
      const reason = error instanceof Error ? error.message : "";
      setMessage("No se pudo completar el respaldo ahora. Las fichas siguen guardadas en Gestión Dental y el respaldo automático continúa cada 20 minutos." + (reason ? " Motivo: " + reason : ""));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
      void refreshStatus();
    }
  }, [refreshStatus]);

  useEffect(() => {
    let active = true;
    const onBackup = (event: Event) => {
      const detail = (event as CustomEvent<SyncResponse>).detail;
      if (!detail?.configured || !detail.connected) return;
      const result = detail.results?.[0];
      if (result?.saved) {
        setSyncError(false);
        setMessage("Respaldo actualizado en Google Drive.");
      } else {
        setSyncError(!isBackupDeferred(result?.message));
        // Sin más reintentos desde esta página no se promete uno: lo toma la revisión automática.
        setMessage("La ficha quedó guardada en Gestión Dental; el respaldo en Drive quedó pendiente. " + (retries.current < 3 ? "Se reintentará en unos segundos." : "Lo copiará la revisión automática (cada 20 minutos)."));
        if (retryTimer.current) clearTimeout(retryTimer.current);
        if (retries.current < 3) {
          retries.current += 1;
          retryTimer.current = setTimeout(() => {
            retryTimer.current = null;
            void syncQueue().then((ok) => { if (ok) retries.current = 0; });
          }, 8000 * retries.current);
        }
      }
      if (result?.saved) retries.current = 0;
      void refreshStatus();
    };
    window.addEventListener("gestion-dental:drive-backup", onBackup);
    // Al volver a la app (el celular la deja congelada) se pregunta de nuevo: no se muestra un aviso ya resuelto.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void refreshStatus().then(next => {
        if (!active || !next?.lastRun?.ok || running.current || retryTimer.current) return;
        retries.current = 0;
        setSyncError(false);
        setMessage("");
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    void (async () => {
      try {
        const response = await fetch("/api/drive/status", { cache: "no-store" });
        const next = await response.json() as DriveStatus;
        if (!active) return;
        setStatus(next);
        const query = new URLSearchParams(window.location.search);
        const outcome = query.get("drive");
        if (outcome === "connected") setMessage("Google Drive autorizado. Preparando los respaldos.");
        if (outcome === "denied") setMessage("No se autorizó Google Drive. Las fichas siguen guardándose en la aplicación.");
        if (outcome === "scope-missing") setMessage("Google no dio permiso para Drive. Vuelve a conectar y deja marcada la casilla que permite ver y crear archivos en Drive.");
        if (outcome === "mirror-connected") setMessage("Segunda cuenta de Drive conectada. Copiando las fichas también ahí.");
        if (outcome === "mirror-same") setMessage("Esa es la misma cuenta principal. Para la copia adicional elige otra cuenta de Google.");
        if (outcome === "error") setMessage("No se pudo completar la autorización de Google Drive. Puedes intentarlo otra vez.");
        if (outcome === "not-configured") setMessage("Google Drive todavía requiere configuración para esta aplicación.");
        if (outcome) {
          query.delete("drive");
          const suffix = query.toString();
          window.history.replaceState(null, "", window.location.pathname + (suffix ? "?" + suffix : "") + window.location.hash);
        }
        if (!next.connected) return;
        const key = "gestion-dental-drive-synced:" + (next.email || "account");
        const shouldSync = outcome === "connected" || outcome === "mirror-connected" || window.sessionStorage.getItem(key) !== "1";
        if (shouldSync) {
          const success = await syncQueue();
          if (success) window.sessionStorage.setItem(key, "1");
        }
      } catch {
        if (active) setMessage("No se pudo consultar la conexión con Google Drive.");
      }
    })();
    return () => {
      active = false;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      window.removeEventListener("gestion-dental:drive-backup", onBackup);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [syncQueue, refreshStatus]);

  if (!status) return null;
  if (!status.configured) {
    return (
      <section className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
        <strong>Respaldo en Google Drive pendiente de configuración.</strong>
        <span className="ml-1">Cuando se active para la clínica, cada profesional podrá autorizar su propia cuenta desde aquí. Esto no impide guardar fichas.</span>
      </section>
    );
  }
  if (!status.connected) {
    return (
      <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#b9dcda] bg-white px-4 py-4" aria-label="Conexión de Google Drive">
        <div>
          <p className="font-semibold text-[#4b3f5e]">Activa el respaldo automático en Google Drive</p>
          <p className="mt-1 text-sm text-[#646072]">La aplicación te pedirá permiso para guardar las fichas en el Drive de esta cuenta. Puedes seguir trabajando aunque no lo conectes ahora.</p>
          {message && <p className="mt-2 text-sm text-[#646072]" role="status">{message}</p>}
        </div>
        <a href="/api/drive/connect" className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#594775] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4b3b62]">
          Conectar Google Drive
        </a>
      </section>
    );
  }
  const failures = status.failures ?? [];
  const lastFailed = !!status.lastRun && !status.lastRun.ok && !isBackupDeferred(status.lastRun.detail);
  return (
    <section className="group relative mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-emerald-500" aria-label="Respaldo de Google Drive" role="status" tabIndex={0} data-testid="drive-backup-status">
      <div>
        <p className="font-semibold text-emerald-950">Respaldo automático activo en {status.email || "Google Drive"}.</p>
        {syncError && <p className="mt-1 text-xs text-rose-800" data-testid="drive-sync-error">Algunas fichas no se pudieron respaldar; toca aquí (o pasa el ratón) para ver el motivo.</p>}
        {status.lastRun && !status.lastRun.ok && status.lastRun.detail.includes("insufficientPermissions") && <p className="mt-1"><a href="/api/drive/connect" className="font-semibold text-emerald-950 underline">Volver a conectar Google Drive</a> y dejar marcada la casilla de Drive.</p>}
        {needsReconnect(status.lastRun, message) && <p className="mt-2"><a href="/api/drive/connect" className="inline-flex min-h-10 items-center rounded-lg bg-[#594775] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4b3b62]" data-testid="drive-reconnect">Volver a conectar Google Drive</a></p>}
        {lastFailed && <p className="mt-1 text-xs text-rose-800">El último respaldo falló; toca aquí (o pasa el ratón) para ver el detalle.</p>}
        {/* Detalle: solo al pasar el ratón (o al tocar / enfocar), para que el aviso ocupe una línea. */}
        <div className="absolute left-0 top-full z-30 hidden w-[min(34rem,92vw)] pt-1 group-hover:block group-focus-within:block group-focus:block" data-testid="drive-backup-details"><div className="rounded-xl border border-emerald-200 bg-white p-3 shadow-lg">
        {message && <p className="text-xs text-emerald-900" data-testid="drive-backup-message">{message}</p>}
        {(status.mirrors ?? []).map(mirror => <p key={mirror.email} className="mt-1 text-xs text-emerald-800">Copia adicional en {mirror.email}: {mirror.backedUp} de {mirror.total} fichas{mirror.lastVerifiedAt ? " (última " + fechaChile(mirror.lastVerifiedAt) + ")" : ""}.{mirror.backedUp < mirror.total ? " Las que faltan se copian solas en la revisión automática (cada 20 minutos)." : ""}</p>)}
        <p className="mt-1 text-xs"><a href="/api/drive/connect?mirror=1" className="text-emerald-900 underline">{(status.mirrors ?? []).length ? "Agregar otra cuenta de Drive" : "Respaldar también en otra cuenta de Drive"}</a></p>
        {status.lastRun && <p className={"mt-1 text-xs " + (lastFailed ? "text-rose-800" : "text-emerald-800")}>Último respaldo {status.lastRun.source === "cron" ? "automático" : status.lastRun.source === "guardado" ? "al guardar" : "manual"} ({fechaChile(status.lastRun.ranAt)}): {status.lastRun.ok ? "correcto" : status.lastRun.detail}</p>}
        <p className="mt-1 text-xs text-emerald-800" data-testid="drive-last-check">{status.lastCheck ? `Última revisión automática: ${fechaChile(status.lastCheck.ranAt)} (${status.lastCheck.detail}). Se revisa cada 20 minutos.` : "La revisión automática corre cada 20 minutos; aún no hay constancia de la primera."}</p>
        </div></div>
      </div>
      {(status.accountProblems ?? []).map(problem => (
        <div key={problem.email} className="order-last w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900" data-testid="drive-account-problem">
          <p className="font-semibold">No se está copiando en {problem.email}.</p>
          <p className="mt-1 text-xs">No se pudo entrar a esa cuenta de Drive. Si el aviso sigue, <a href={problem.mirror ? "/api/drive/connect?mirror=1" : "/api/drive/connect"} className="font-semibold underline">vuelve a conectarla</a>.</p>
        </div>
      ))}
      {failures.length > 0 && (
        <div className="order-last w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900" data-testid="drive-backup-failures">
          <p className="font-semibold">{failures.length === 1 ? "1 ficha sin respaldo al día en Drive" : `${failures.length} fichas sin respaldo al día en Drive`}</p>
          <ul className="mt-1 text-xs">{failures.slice(0, 5).map(item => <li key={item.patientId}><strong>{item.name}</strong>: {item.reason}</li>)}</ul>
          {failures.length > 5 && <p className="mt-1 text-xs">y {failures.length - 5} más.</p>}
          <p className="mt-1 text-xs">Las fichas siguen guardadas en Gestión Dental.</p>
        </div>
      )}
      {syncError && (
        <button type="button" onClick={() => void syncQueue()} disabled={busy} className="rounded-lg border border-emerald-300 bg-white px-3 py-2 font-semibold text-emerald-950 disabled:opacity-60">
          {busy ? "Sincronizando…" : "Reintentar respaldo"}
        </button>
      )}
    </section>
  );
}
