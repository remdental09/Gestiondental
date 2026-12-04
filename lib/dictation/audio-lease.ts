type LeaseDb = { prepare(sql: string): { bind(...args: unknown[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> } } };
/** Atomic across Worker instances. An expired request cannot release its successor. */
export async function acquireAudioLease(db: LeaseDb, owner: string, token: string, now = Date.now()): Promise<boolean> {
  const row = await db.prepare("INSERT INTO audio_transcription_leases (owner_id, token, expires_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at WHERE audio_transcription_leases.expires_at <= ? RETURNING token")
    .bind(owner, token, now + 120_000, now).first<{ token: string }>();
  return row?.token === token;
}
export async function releaseAudioLease(db: LeaseDb, owner: string, token: string): Promise<void> {
  await db.prepare("DELETE FROM audio_transcription_leases WHERE owner_id = ? AND token = ?").bind(owner, token).run();
}
