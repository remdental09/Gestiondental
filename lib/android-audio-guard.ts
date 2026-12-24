// Revisa las pistas de la sesión existente. El silencio natural no es una avería.
export type AudioNotice = "mic" | "voice" | null;
export function androidAudioGuard(env: {
  active: () => boolean;
  mic: () => MediaStreamTrack | null;
  audio: () => HTMLAudioElement | null;
  replace: () => Promise<boolean>;
  notify: (notice: AudioNotice) => void;
}) {
  let stopped = false, muted = 0, paused = 0, replacing = false;
  let previous: AudioNotice = null;
  let source: unknown, element: HTMLAudioElement | null = null;
  const active = () => !stopped && env.active();
  const play = (audio: HTMLAudioElement) => {
    // Leer paused de nuevo en el próximo ciclo, incluso si play queda pendiente.
    void audio.play().catch(() => undefined);
  };
  const replace = () => {
    if (replacing) return;
    replacing = true;
    void env.replace().catch(() => false).finally(() => { replacing = false; });
  };
  const blocked = (track: MediaStreamTrack | null) =>
    track?.readyState === "live" && track.enabled && track.muted;
  function check() {
    if (!active()) { muted = paused = 0; return; }
    const audio = env.audio();
    if (audio !== element || audio?.srcObject !== source) {
      element = audio;
      source = audio?.srcObject;
      paused = 0;
    }
    paused = audio?.srcObject && audio.paused ? paused + 1 : 0;
    muted = blocked(env.mic()) ? muted + 1 : 0;
    if (paused === 2 && audio) play(audio);
    if (muted === 4) replace();
    const notice = paused >= 3 ? "voice" : muted >= 4 ? "mic" : null;
    if (notice !== previous) env.notify(previous = notice);
  }
  function retry() {
    if (!active()) return;
    const audio = env.audio();
    // La llamada a play debe ocurrir dentro del gesto del usuario.
    if (audio?.srcObject && audio.paused) play(audio);
    else if (blocked(env.mic())) replace();
  }
  return { check, retry, stop() { stopped = true; } };
}
