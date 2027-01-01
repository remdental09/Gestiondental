/** Mantener la pantalla activa mientras la app visible usa Niza. Recupera locks revocados por iOS. */
type Sentinel = { release: () => Promise<void>; released?: boolean; addEventListener?: (type: "release", listener: () => void) => void };
export type AwakeEnv = { request?: () => Promise<Sentinel>; visible: () => boolean; onVisibility: (listener: () => void) => () => void; onRetry?: (listener: () => void) => () => void };
export function keepAwake(env: AwakeEnv): () => void {
  const request = env.request;
  if (!request) return () => {};
  let sentinel: Sentinel | null = null, pending = false, stopped = false;
  const release = (lock: Sentinel) => { void lock.release().catch(() => {}); };
  const acquire = async () => {
    if (stopped || pending || !env.visible() || (sentinel && !sentinel.released)) return;
    pending = true;
    try {
      const lock = await request();
      if (stopped || !env.visible()) release(lock);
      else { sentinel = lock; lock.addEventListener?.("release", () => { if (sentinel === lock) sentinel = null; }); }
    } catch { /* el sistema puede negar temporalmente el permiso; reintentar al volver/tocar */ }
    pending = false;
  };
  const off = env.onVisibility(() => { if (!env.visible() && sentinel) { const old = sentinel; sentinel = null; release(old); } else void acquire(); });
  const offRetry = env.onRetry?.(() => { void acquire(); });
  void acquire();
  return () => { stopped = true; off(); offRetry?.(); if (sentinel) release(sentinel); sentinel = null; };
}
