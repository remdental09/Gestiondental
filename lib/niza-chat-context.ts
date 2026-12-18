import type { ChatTurn } from "../app/niza-chat-history-db";
type Turn = Pick<ChatTurn, "seq" | "user_text" | "assistant_text">;
const stop = new Set("para pero como esta este esto esos una unos unas del con por que los las el la de en un al si no me mi tu se es y a o".split(" "));
function words(s: string) {
  return new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{3,}/g)?.filter(w => !stop.has(w)) ?? []);
}
// Recuperación local y acotada. No requiere otra llamada al modelo.
export function chatContext(turns: Turn[], query: string): string {
  const recent = turns.slice(0, 4).reverse().map(t => ({
    usuario: t.user_text.slice(0, 1100), niza: (t.assistant_text ?? "").slice(0, 1700),
  }));
  const terms = words(query);
  const older = turns.slice(4).map(t => {
    const tokens = words(t.user_text + " " + (t.assistant_text ?? ""));
    let score = 0;
    for (const word of terms) if (tokens.has(word)) score++;
    return { t, score };
  }).filter(row => row.score > 0).sort((a, b) => b.score - a.score || b.t.seq - a.t.seq).slice(0, 2)
    .sort((a, b) => a.t.seq - b.t.seq).map(({ t }) => ({
      usuario: t.user_text.slice(0, 500), niza: (t.assistant_text ?? "").slice(0, 800),
    }));
  if (!recent.length && !older.length) return "";
  return JSON.stringify({ anteriores_relevantes: older, recientes: recent });
}
