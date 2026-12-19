import type { ChatTurn } from "../app/niza-chat-history-db";
type Turn = Pick<ChatTurn, "seq" | "user_text" | "assistant_text" | "status">;
const stop = new Set("para pero como esta este esto esos una unos unas del con por que los las el la de en un al si no me mi tu se es y a o".split(" "));
function words(s: string) {
  return new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{3,}/g)?.filter(w => !stop.has(w)) ?? []);
}
// Identifica una orden de continuación, no una autorización de repetir una escritura.
export function isChatContinuation(query:string):boolean {
  const text=query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim().replace(/^(?:niza|nisa) /,"").replace(/ por favor$/,"");
  return /^(?:continua|continue|continuar|sigue|seguir|retoma|retomar|prosigue|dale|adelante)(?: (?:con )?(?:lo anterior|lo pendiente|la tarea|donde quedamos|con eso|con lo que estabas haciendo))?$/.test(text);
}
const serializedTurn=(turn:Turn,userLimit:number,assistantLimit:number)=>({
  usuario:turn.user_text.slice(0,userLimit),
  niza:(turn.assistant_text??"").slice(0,assistantLimit),
  estado:turn.status,
});
// Solo cruza aclaraciones genéricas del propio chat (p. ej. «¿Qué tarea quieres que continúe?»).
// No reabre una tarea anterior tras una respuesta sustantiva o una orden diferente.
const genericClarification=(answer:string|null)=>!!answer&&/(?:que tarea (?:quieres|deseas) que continue|que (?:quieres|deseas) (?:que continue|continuar|retomar)|cual (?:es la tarea|tarea quieres))/i.test(answer.normalize("NFD").replace(/[\u0300-\u036f]/g,""));
function unfinishedTarget(turns:Turn[],query:string):Turn|undefined{
  if(!isChatContinuation(query))return undefined;
  for(const turn of turns.slice(0,4)){
    if(turn.status!=="complete"){
      if(isChatContinuation(turn.user_text))continue;
      return turn;
    }
    if(!isChatContinuation(turn.user_text)||!genericClarification(turn.assistant_text))return undefined;
  }
  return undefined;
}
// Recuperación local y acotada. No requiere otra llamada al modelo.
export function chatContext(turns: Turn[], query: string, skipLatest=false): string {
  const history=skipLatest?turns.slice(1):turns;
  const recent = history.slice(0, 4).reverse().map(t => serializedTurn(t,1100,1700));
  const terms = words(query);
  const older = history.slice(4).map(t => {
    const tokens = words(t.user_text + " " + (t.assistant_text ?? ""));
    let score = 0;
    for (const word of terms) if (tokens.has(word)) score++;
    return { t, score };
  }).filter(row => row.score > 0).sort((a, b) => b.score - a.score || b.t.seq - a.t.seq).slice(0, 2)
    .sort((a, b) => a.t.seq - b.t.seq).map(({ t }) => serializedTurn(t,500,800));
  if (!recent.length && !older.length) return "";
  const target=unfinishedTarget(turns,query);
  return JSON.stringify({ anteriores_relevantes: older, recientes: recent, ...(target?{tarea_pendiente:serializedTurn(target,4000,1700)}:{}) });
}
