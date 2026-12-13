// A small, bounded light field rather than a CSS ring. Coordinates are logical
// pixels; the backing buffer is scaled to the device, with a 2x ceiling.
export const NIZA_HALO_STAGE = 240;
export const NIZA_BUTTON_RADIUS = 88;

export function haloLightField(level: number, time: number, reducedMotion = false) {
  const energy = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
  const strength = Math.pow(energy, 0.72);
  const motion = reducedMotion ? 0 : strength;
  const phase = Number.isFinite(time) ? time / 1000 : 0;
  return {
    strength,
    radius: reducedMotion ? 115 : 107 + 8 * strength,
    dx: motion === 0 ? 0 : motion * 2.5 * Math.sin(phase * 2.1),
    dy: motion === 0 ? 0 : motion * 2.5 * Math.cos(phase * 1.7),
  };
}

// Every layer reaches zero alpha inside the canvas, even at maximum energy.
// No border-radius clipping, filter overflow, or element scaling is involved.
export function drawNizaHalo(canvas: HTMLCanvasElement, level: number, time: number, reducedMotion: boolean) {
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const size = Math.round(NIZA_HALO_STAGE * dpr);
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const scale = size / NIZA_HALO_STAGE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, NIZA_HALO_STAGE, NIZA_HALO_STAGE);
  const field = haloLightField(level, time, reducedMotion);
  if (field.strength < 0.012) return;
  const center = NIZA_HALO_STAGE / 2;
  const paint = (x: number, y: number, radius: number, stops: Array<[number, string, number]>) => {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    for (const [distance, rgb, alpha] of stops) {
      gradient.addColorStop(distance / radius, "rgba(" + rgb + "," + (alpha * field.strength) + ")");
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, NIZA_HALO_STAGE, NIZA_HALO_STAGE);
  };
  // Main light: luminous blue at the button, a long smooth feather to nothing.
  const r = field.radius;
  paint(center, center, r, [
    [0, "68,145,255", 0.65],
    [NIZA_BUTTON_RADIUS - 3, "68,145,255", 0.65],
    [NIZA_BUTTON_RADIUS + 2, "60,132,246", 0.48],
    [NIZA_BUTTON_RADIUS + (r - NIZA_BUTTON_RADIUS) * 0.43, "91,153,255", 0.25],
    [NIZA_BUTTON_RADIUS + (r - NIZA_BUTTON_RADIUS) * 0.74, "122,178,255", 0.075],
    [r, "122,178,255", 0],
  ]);
  // Very subtle moving cyan light adds organic depth; it never forms a line.
  const accentRadius = r - 1;
  paint(center + field.dx, center + field.dy, accentRadius, [
    [0, "84,190,255", 0.25],
    [NIZA_BUTTON_RADIUS - 1, "84,190,255", 0.25],
    [NIZA_BUTTON_RADIUS + (accentRadius - NIZA_BUTTON_RADIUS) * 0.45, "84,190,255", 0.09],
    [accentRadius, "84,190,255", 0],
  ]);
}
