// Una única instancia en el proceso de ensayo para todas las pestañas.
// Ni apagar el micrófono ni recargar renueva el límite.
const { silentResponse, silentJson } = require("../lib/niza-silent-api.ts");
const MAX_CALLS = 40;
const MAX_AUDIO_SECONDS = 120;
const HZ = 16000;

function createTrialBudget({ now = Date.now } = {}) {
  let pending = false;
  const times = [];
  const textUsage = () => ({
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    missing: 0,
  });
  const luna = textUsage(),
    terra = textUsage();
  let samples = 0,
    audioCalls = 0;
  const calls = () => audioCalls + luna.calls + terra.calls;
  const usage = () => ({
    maxCalls: MAX_CALLS,
    maxAudioSeconds: MAX_AUDIO_SECONDS,
    calls: calls(),
    audioCalls,
    audioSeconds: samples / HZ,
    luna: { ...luna },
    terra: { ...terra },
  });

  async function respond(request, options) {
    const start = now();
    while (times.length && times[0] <= start - 60000) times.shift();
    if (pending)
      return silentJson(
        { error: "Espera a que termine la orden anterior" },
        429,
      );
    if (times.length >= 30)
      return silentJson({ error: "Límite de 30 solicitudes por minuto" }, 429);
    pending = true;
    times.push(start);
    try {
      return await run(request, options);
    } finally {
      pending = false;
    }
  }
  async function run(request, options) {
    const visual =
      request.headers.get("content-type")?.split(";")[0] === "application/json";
    const model = visual ? terra : luna;
    let denied = false,
      transcribed = false;
    const allowed = async (kind) => {
      // Antes de enviar voz tiene que caber también su interpretación. Si el
      // último clip acaba justo en el tope, permite terminar esa misma orden.
      const needed = kind === "audio" ? 2 : 1;
      if (
        calls() + needed > MAX_CALLS ||
        (!transcribed && samples >= MAX_AUDIO_SECONDS * HZ)
      )
        denied = true;
      return !denied;
    };
    const track = async (item) => {
      // La duración exacta se conoce tras validar el WAV, todavía antes del
      // envío. Se cuentan intentos aunque la conexión o el modelo fallen.
      if (item.audioSeconds !== undefined) {
        const size = Math.round(item.audioSeconds * HZ);
        if (
          !Number.isSafeInteger(size) ||
          size < 1 ||
          samples + size > MAX_AUDIO_SECONDS * HZ
        ) {
          denied = true;
          throw new Error("Audio fuera del límite de sesión");
        }
        samples += size;
        audioCalls++;
        transcribed = true;
      } else if (item.calls === 1) {
        model.calls++;
        model.missing++;
      } else if (
        [item.inputTokens, item.outputTokens].every(
          (n) => Number.isSafeInteger(n) && n >= 0,
        )
      ) {
        model.inputTokens += item.inputTokens;
        model.outputTokens += item.outputTokens;
        model.missing--;
      }
    };
    const result = await silentResponse(request, {
      ...options,
      allowed,
      track,
    });
    return denied
      ? silentJson(
          {
            error:
              "Límite de IA del ensayo. El control local sigue disponible.",
          },
          429,
        )
      : result;
  }
  return { usage, respond };
}
module.exports = { createTrialBudget };
