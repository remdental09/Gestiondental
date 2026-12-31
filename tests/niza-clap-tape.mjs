/** Micrófono simulado con audio continuo: cada aplauso queda en su instante, como lo entrega AnalyserNode. */
export function clapTape(rate = 48000) {
  let claps = [], now = 0;
  return {
    clapAt(ms) { claps.push(ms); },
    /** Avanza hasta `time`; `clap` agrega un golpe recién oído, salvo que siga siendo el mismo. */
    advance(time, clap = false) {
      if (time < now) claps = [];
      now = time;
      if (clap && !claps.some(at => time - at < 60)) claps.push(time - 26);
    },
    read(out) {
      out.fill(0);
      for (const at of claps) {
        const from = Math.round(out.length - (now - at) * rate / 1000);
        for (let i = 0; i < rate * 0.02; i++) {
          if (from + i >= 0 && from + i < out.length) out[from + i] += Math.sin(2 * Math.PI * 2200 * i / rate) * 0.45 * Math.exp(-i / (rate * 0.004));
        }
      }
    },
  };
}
