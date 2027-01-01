"use client";
import { useRef, useState } from "react";
import type { ChatConversation, ChatTurn } from "@/app/niza-chat-history-db";

type Page = { conversation: ChatConversation; rows: ChatTurn[]; next: number | null };
type List = { rows: ChatConversation[]; next: number | null };
class HistoryError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api/niza/chat/history" + path, { credentials: "same-origin", cache: "no-store", ...init });
  const body = await response.json() as T & { error?: string };
  if (!response.ok) throw new HistoryError(body.error || "No se pudo acceder al historial.", response.status);
  return body;
}
const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const page = (id: string, before?: number) => api<Page>("?id=" + encodeURIComponent(id) + (before ? "&before=" + before : ""));
const create = () => api<{ conversation: ChatConversation }>("", post({ action: "create" }));

export function useNizaChatHistory(onLoad: (rows: ChatTurn[]) => void, onPrepend: (rows: ChatTurn[]) => void, onSync: (rows: ChatTurn[]) => void) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const [older, setOlder] = useState<number | null>(null);
  const [more, setMore] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const revision = useRef("");
  const localVersion = useRef(0);
  const syncing = useRef(false);
  const operating = useRef(false);
  async function run(work: (ticket: number) => Promise<void>) {
    const ticket = ++generation.current;
    operating.current = true; setLoading(true); setError("");
    try { await work(ticket); }
    catch (cause) { if (generation.current === ticket) setError(cause instanceof Error ? cause.message : "No se pudo cargar el historial."); }
    finally { if (generation.current === ticket) { operating.current = false; setLoading(false); } }
  }
  async function activate(id: string, ticket: number) {
    const result = await page(id);
    if (ticket !== generation.current) return;
    selectedRef.current = id; revision.current = result.conversation.updated_at; setSelected(id); setOlder(result.next); onLoad(result.rows);
    setConversations(previous => previous.some(c => c.id === id) ? previous : [result.conversation, ...previous]);
  }
  function open() {
    return run(async ticket => {
      const list = await api<List>("");
      if (ticket !== generation.current) return;
      setConversations(list.rows); setMore(list.next);
      const id = selectedRef.current ?? list.rows[0]?.id;
      if (id) {
        try { await activate(id, ticket); return; }
        catch (cause) {
          if (!(cause instanceof HistoryError) || cause.status !== 404) throw cause;
          selectedRef.current = null; setSelected(null); setOlder(null); onLoad([]);
          if (list.rows[0] && list.rows[0].id !== id) { await activate(list.rows[0].id, ticket); return; }
        }
      }
      const fresh = await create();
      if (ticket !== generation.current) return;
      await activate(fresh.conversation.id, ticket);
    });
  }
  function select(id: string) { return run(ticket => activate(id, ticket)); }
  function newConversation() {
    return run(async ticket => {
      const fresh = await create();
      if (ticket !== generation.current) return;
      setConversations(previous => [fresh.conversation, ...previous]);
      await activate(fresh.conversation.id, ticket);
    });
  }
  function remove() {
    const id = selectedRef.current;
    if (!id) return Promise.resolve();
    return run(async ticket => {
      await api("?id=" + encodeURIComponent(id), { method: "DELETE" });
      if (ticket !== generation.current) return;
      selectedRef.current = null; setSelected(null); setOlder(null); onLoad([]);
      const list = await api<List>("");
      if (ticket !== generation.current) return;
      setConversations(list.rows); setMore(list.next);
      const next = list.rows[0]?.id ?? (await create()).conversation.id;
      if (ticket === generation.current) await activate(next, ticket);
    });
  }
  function loadOlder() {
    const id = selectedRef.current, before = older;
    if (!id || !before || loading) return Promise.resolve();
    return run(async ticket => {
      const result = await page(id, before);
      if (ticket !== generation.current || selectedRef.current !== id) return;
      setOlder(result.next); onPrepend(result.rows);
    });
  }
  function loadMore() {
    if (more === null || loading) return Promise.resolve();
    return run(async ticket => {
      const list = await api<List>("?offset=" + more);
      if (ticket !== generation.current) return;
      setConversations(previous => [...previous, ...list.rows.filter(row => !previous.some(c => c.id === row.id))]);
      setMore(list.next);
    });
  }
  function cancel() { generation.current++; operating.current = false; setLoading(false); }
  async function sync(canApply: () => boolean) {
    const id = selectedRef.current, version = localVersion.current, ticket = generation.current;
    if (!id || operating.current || syncing.current || !canApply()) return;
    syncing.current = true;
    try {
      const result = await api<Page | { unchanged: true }>("?id=" + encodeURIComponent(id) + "&since=" + encodeURIComponent(revision.current));
      if ("unchanged" in result || ticket !== generation.current || version !== localVersion.current || selectedRef.current !== id || !canApply()) return;
      revision.current = result.conversation.updated_at;
      setConversations(previous => [result.conversation, ...previous.filter(c => c.id !== id)]);
      onSync(result.rows);
    } catch (cause) {
      if (cause instanceof HistoryError && cause.status === 404 && ticket === generation.current && canApply()) void open();
    }
    finally { syncing.current = false; }
  }
  function noteMessage(text: string) {
    localVersion.current++;
    const id = selectedRef.current;
    setConversations(previous => {
      const current = previous.find(c => c.id === id);
      if (!current) return previous;
      const updated = { ...current, title: current.title === "Nueva conversación" ? text.replace(/\s+/g, " ").trim().slice(0, 70) : current.title, updated_at: new Date().toISOString() };
      return [updated, ...previous.filter(c => c.id !== id)];
    });
  }
  return { conversations, selected, selectedId: () => selectedRef.current, older, more, loading, error, open, select, newConversation, remove, loadOlder, loadMore, noteMessage, cancel, sync };
}
/** Fecha y hora de Chile, igual para mensajes y conversaciones: «29 dic 2026, 22:02». */
const stampParts = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function chatStamp(at: string) {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const part = Object.fromEntries(stampParts.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${part.day} ${part.month.replace(".", "")} ${part.year}, ${part.hour}:${part.minute}`;
}
export function chatTurnMessages(rows: ChatTurn[]) {
  return rows.flatMap<{ id: string; role: "user" | "assistant"; text: string; source: "text"; at?: string; audio?: ChatTurn["audio"] }>(row => {
    const user = { id: row.turn_id + "-u", role: "user" as const, text: row.user_text, source: "text" as const, at: row.created_at, ...(row.audio ? { audio: row.audio } : {}) };
    const answer = row.assistant_text ?? (row.status !== "complete" ? "Respuesta pendiente o interrumpida. Escribe «Continúa» en esta conversación para retomar. Si solicitaste una modificación, verifica su estado antes de repetirla." : "");
    return answer ? [user, { id: row.turn_id + "-a", role: "assistant" as const, text: answer, source: "text" as const, at: row.completed_at ?? undefined }] : [user];
  });
}
