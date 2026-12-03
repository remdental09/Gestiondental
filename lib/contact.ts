/**
 * «Contáctanos»: los mensajes se escriben en un formulario (en la aplicación o en speakdent.cl/contacto), quedan en la
 * plataforma y se avisan por correo al desarrollador (lib/contact-mail.ts). Sin enlaces «mailto»: la dirección se muestra solo como texto.
 */
export const CONTACT_TOPICS = { consulta: "Consulta", problema: "Algo no funciona", sugerencia: "Sugerencia", cuenta: "Mi cuenta o mis datos" } as const;
export type ContactTopic = keyof typeof CONTACT_TOPICS;
export const CONTACT_MESSAGE_MIN = 5;
export const CONTACT_MESSAGE_MAX = 2000;
export const CONTACT_REPLY_MAX = 4000;
/** Mensajes por persona cada 10 minutos, y tope diario del formulario abierto (para que nadie llene la base). */
export const CONTACT_PER_PERSON = 5;
export const CONTACT_WINDOW_MS = 10 * 60_000;
export const CONTACT_WEB_PER_DAY = 200;

export type ContactInput = { name: string; email: string; topic: ContactTopic; message: string };
export type ContactMessage = ContactInput & { id: number; source: "app" | "web"; createdAt: string; resolvedAt: string | null };

type Statement = { bind(...values: unknown[]): Statement; run(): Promise<unknown>; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }> };
export type ContactDb = { prepare(sql: string): Statement };

export const CONTACT_DDL = [
  "CREATE TABLE IF NOT EXISTS contact_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, owner_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, email TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT)",
  "CREATE INDEX IF NOT EXISTS contact_messages_email_idx ON contact_messages (email, created_at)",
];

const line = (value: unknown, max: number) => (typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const paragraphs = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").replace(/\n{3,}/g, "\n\n").trim() : "");

export function cleanContact(raw: { name?: unknown; email?: unknown; topic?: unknown; message?: unknown }): { ok: true; value: ContactInput } | { ok: false; error: string } {
  const name = line(raw.name, 120), email = line(raw.email, 200).toLowerCase(), message = paragraphs(raw.message);
  const topic = typeof raw.topic === "string" && Object.hasOwn(CONTACT_TOPICS, raw.topic) ? raw.topic as ContactTopic : "consulta";
  if (name.length < 2) return { ok: false, error: "Escribe tu nombre." };
  if (!/^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]{2,}$/.test(email)) return { ok: false, error: "Revisa tu correo: lo usamos para responderte." };
  if (message.length < CONTACT_MESSAGE_MIN) return { ok: false, error: "Escribe tu mensaje." };
  if (message.length > CONTACT_MESSAGE_MAX) return { ok: false, error: `El mensaje es muy largo: usa hasta ${CONTACT_MESSAGE_MAX} caracteres.` };
  return { ok: true, value: { name, email, topic, message } };
}

const ready = new WeakSet<ContactDb>();
async function ensure(db: ContactDb) {
  if (ready.has(db)) return;
  for (const sql of CONTACT_DDL) await db.prepare(sql).run();
  ready.add(db);
}

/** Guarda el mensaje; «limit» si esa persona (o el formulario abierto, en el día) ya llegó a su tope. Todo en una sola sentencia. */
export async function saveContact(db: ContactDb, input: ContactInput, from: { source: "app" | "web"; ownerId?: string }, now = Date.now()): Promise<"ok" | "limit"> {
  await ensure(db);
  const result = await db.prepare(
    "INSERT INTO contact_messages (source, owner_id, name, email, topic, message, created_at) SELECT ?, ?, ?, ?, ?, ?, ? " +
    "WHERE (SELECT COUNT(*) FROM contact_messages WHERE email = ? AND source = ? AND created_at >= ?) < ? " +
    "AND (? <> 'web' OR (SELECT COUNT(*) FROM contact_messages WHERE source = 'web' AND created_at >= ?) < ?)"
  ).bind(from.source, from.ownerId ?? "", input.name, input.email, input.topic, input.message, new Date(now).toISOString(),
    input.email, from.source, new Date(now - CONTACT_WINDOW_MS).toISOString(), CONTACT_PER_PERSON,
    from.source, new Date(now - 86_400_000).toISOString(), CONTACT_WEB_PER_DAY).run() as { meta?: { changes?: number } };
  return result.meta?.changes ? "ok" : "limit";
}

type Row = { id: number; source: "app" | "web"; name: string; email: string; topic: ContactTopic; message: string; created_at: string; resolved_at: string | null };

/** Primero lo pendiente, lo más nuevo arriba. Solo para el panel del desarrollador. */
export async function listContacts(db: ContactDb, limit = 200): Promise<ContactMessage[]> {
  await ensure(db);
  const { results } = await db.prepare("SELECT id, source, name, email, topic, message, created_at, resolved_at FROM contact_messages ORDER BY resolved_at IS NOT NULL, id DESC LIMIT ?").bind(limit).all<Row>();
  return results.map(row => ({ id: row.id, source: row.source, name: row.name, email: row.email, topic: row.topic, message: row.message, createdAt: row.created_at, resolvedAt: row.resolved_at }));
}

export async function pendingContacts(db: ContactDb): Promise<number> {
  await ensure(db);
  const row = await db.prepare("SELECT COUNT(*) AS total FROM contact_messages WHERE resolved_at IS NULL").bind().first<{ total: number }>();
  return Number(row?.total) || 0;
}

export async function getContact(db: ContactDb, id: number): Promise<ContactMessage | null> {
  await ensure(db);
  const row = await db.prepare("SELECT id, source, name, email, topic, message, created_at, resolved_at FROM contact_messages WHERE id = ?").bind(id).first<Row>();
  return row ? { id: row.id, source: row.source, name: row.name, email: row.email, topic: row.topic, message: row.message, createdAt: row.created_at, resolvedAt: row.resolved_at } : null;
}

export async function setContactResolved(db: ContactDb, id: number, resolved: boolean, now = Date.now()): Promise<boolean> {
  await ensure(db);
  const result = await db.prepare("UPDATE contact_messages SET resolved_at = ? WHERE id = ?").bind(resolved ? new Date(now).toISOString() : null, id).run() as { meta?: { changes?: number } };
  return Boolean(result.meta?.changes);
}
