import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isBackupDeferred } from "../lib/backup-status.ts";

test("si el respaldo queda pendiente (la ficha cambió durante la copia) se reintenta solo, con espera creciente y tope", () => {
  const ui = readFileSync(new URL("../components/google-drive-backup.tsx", import.meta.url), "utf8");
  assert.match(ui, /retries\.current < 3/);
  assert.match(ui, /setTimeout\(\(\) => \{[\s\S]{0,80}void syncQueue\(\)/);
  assert.match(ui, /8000 \* retries\.current/);
  assert.match(ui, /if \(retryTimer\.current\) clearTimeout\(retryTimer\.current\);\s*window\.removeEventListener/);
});

test("una ficha que se estaba editando no se muestra como falla, y al volver a la app se actualiza el aviso", () => {
  assert.equal(isBackupDeferred("ficha 1: La ficha cambió durante el respaldo; se copiará en el próximo intento."), true);
  assert.equal(isBackupDeferred("ficha 1: Google Drive HTTP 403"), false);
  assert.equal(isBackupDeferred(undefined), false);
  const ui = readFileSync(new URL("../components/google-drive-backup.tsx", import.meta.url), "utf8");
  assert.match(ui, /const lastFailed = .*!isBackupDeferred\(status\.lastRun\.detail\)/);
  assert.match(ui, /\{lastFailed && <p[^>]*>El último respaldo falló/);
  assert.match(ui, /addEventListener\("visibilitychange", onVisible\)/);
  assert.match(ui, /Lo copiará la revisión automática/);
});
