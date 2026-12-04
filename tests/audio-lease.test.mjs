import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { acquireAudioLease, releaseAudioLease } from '../lib/dictation/audio-lease.ts';
import { recordingSeconds } from '../lib/dictation/audio-policy.ts';

test('two workers compete atomically; expiry recovers a crash and stale cleanup cannot unlock a successor', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../drizzle/0048_audio_transcription_leases.sql', import.meta.url), 'utf8'));
  const worker = () => ({ prepare: sql => ({ bind: (...args) => ({
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => sqlite.prepare(sql).run(...args),
  }) }) });
  const a = worker(), b = worker();
  try {
    assert.deepEqual(await Promise.all([acquireAudioLease(a, 'owner', 'a', 1000), acquireAudioLease(b, 'owner', 'b', 1000)]), [true, false]);
    assert.equal(await acquireAudioLease(b, 'other', 'c', 1000), true);
    assert.equal(await acquireAudioLease(b, 'owner', 'b', 121000), true);
    await releaseAudioLease(a, 'owner', 'a');
    assert.equal(await acquireAudioLease(a, 'owner', 'd', 121001), false);
    await releaseAudioLease(b, 'owner', 'b');
    assert.equal(await acquireAudioLease(a, 'owner', 'd', 121002), true);
  } finally { sqlite.close(); }
});

test('recorded duration is independent of compression; legacy clients and invalid metadata are explicit', () => {
  assert.equal(recordingSeconds('60000', 500), 60);
  assert.equal(recordingSeconds('60000', 500000), 60);
  assert.equal(recordingSeconds(null, 8000), 1);
  for (const value of ['', 'NaN', '-1', 'Infinity', '250001', new Blob(['10'])]) assert.throws(() => recordingSeconds(value, 8000));
});
