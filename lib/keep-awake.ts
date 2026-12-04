/** Pide al navegador que no apague la pantalla; la recupera al volver a la app. Sin soporte, no hace nada. */
type Sentinel = { release: () => Promise<void> };
export type AwakeEnv = {
  request?: () => Promise<Sentinel>;
  visible: () => boolean;
  onVisibility: (listener: () => void) => () => void;
};

export function keepAwake(env: AwakeEnv): () => void {
  const request = env.request;
  if (!request) return () => {};
  let sentinel: Sentinel | null = null, pending = false, stopped = false;
  const release = (lock: Sentinel) => { void lock.release().catch(() => {}); };
  const acquire = async () => {
    if (stopped || pending || !env.visible()) return;
    pending = true;
    try {
      const lock = await request();
      if (stopped) release(lock);
      else { if (sentinel) release(sentinel); sentinel = lock; }
    } catch { /* batería baja o sin permiso: se sigue sin bloqueo */ }
    pending = false;
  };
  const off = env.onVisibility(() => { void acquire(); });
  void acquire();
  return () => { stopped = true; off(); if (sentinel) release(sentinel); sentinel = null; };
}
