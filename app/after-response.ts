/** Trabajo que sigue después de responder. Lo recibe quien ya guardó y verificó en SpeakDent, para no esperar a Google. */
export type Retain = (task: Promise<unknown>) => void;

/** `waitUntil` del Worker. Fuera de él (pruebas, otro entorno) devuelve undefined y quien llama espera como antes. */
export async function afterResponse(): Promise<Retain | undefined> {
  try {
    const { waitUntil } = await import("cloudflare:workers");
    return typeof waitUntil === "function" ? task => waitUntil(task) : undefined;
  } catch { return undefined; }
}
