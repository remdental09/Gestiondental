import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const canRun = typeof nodeModule.registerHooks === "function";
test("OAuth de avisos exige la cuenta vinculada y no guarda otro token", { skip: !canRun && "registerHooks no disponible" }, async t => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const statement = () => ({
    bind(owner, id) { this.owner = owner; this.id = id; return this; },
    async run() { return {}; },
    async first() { return this.owner === "owner-a" && this.id === "account-a" ? { google_sub: "account-a", google_email: "clinic@example.com" } : null; },
  });
  globalThis.__calendarNotificationsEnv = {
    GOOGLE_DRIVE_CLIENT_ID: "test-client",
    GOOGLE_DRIVE_CLIENT_SECRET: "test-secret",
    DB: { prepare: statement },
  };
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export const env = globalThis.__calendarNotificationsEnv;", shortCircuit: true };
      if (specifier.startsWith("@/")) {
        const base = resolve(root, specifier.slice(2));
        const file = [base + ".ts", base + ".tsx", resolve(base, "index.ts"), base].find(existsSync);
        if (file) return next(pathToFileURL(file).href, context);
      }
      if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
        const base = resolve(dirname(fileURLToPath(context.parentURL)), specifier);
        const file = [base + ".ts", base + ".tsx", resolve(base, "index.ts"), base].find(existsSync);
        if (file) return next(pathToFileURL(file).href, context);
      }
      return next(specifier, context);
    },
  });
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; hooks.deregister(); delete globalThis.__calendarNotificationsEnv; });
  const { beginCalendarNotificationsConnect, finishGoogleDriveConnect } = await import("../app/drive-oauth.ts");
  const user = { userId: "owner-a", email: "login@example.com", displayName: "", fullName: null };
  const origin = "https://speakdent.cl";
  const start = await beginCalendarNotificationsConnect(new Request(origin + "/api/calendar-notifications/connect", { method: "POST" }), user, "account-a");
  assert.equal(start.status, 303);
  const authorization = new URL(start.headers.get("location"));
  assert.equal(authorization.searchParams.get("login_hint"), "clinic@example.com");
  assert.match(authorization.searchParams.get("scope"), /calendar\.calendarlist/);
  const cookies = start.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  const callback = () => new Request(origin + "/api/drive/callback?code=code&state=" + encodeURIComponent(authorization.searchParams.get("state")), { headers: { cookie: cookies } });
  let identity = "other-account";
  let writes = 0;
  let notices = [{ type: "eventCreation", method: "email" }, { type: "agenda", method: "email" }];
  globalThis.fetch = async (url, options = {}) => {
    const address = String(url);
    if (address === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "test-token", scope: "openid email https://www.googleapis.com/auth/calendar.calendarlist" });
    if (address === "https://openidconnect.googleapis.com/v1/userinfo") return Response.json({ sub: identity, email_verified: true });
    if (address.includes("/users/me/calendarList/")) {
      if (options.method === "PATCH") { writes++; notices = JSON.parse(options.body).notificationSettings.notifications; }
      return Response.json({ id: "calendar@example.com", etag: '"v1"', notificationSettings: { notifications: notices } });
    }
    throw Error("Solicitud inesperada");
  };
  const mismatch = await finishGoogleDriveConnect(callback(), user);
  assert.match(mismatch.headers.get("location"), /calendar-notifications-account-mismatch/);
  assert.equal(writes, 0);
  identity = "account-a";
  const success = await finishGoogleDriveConnect(callback(), user);
  assert.match(success.headers.get("location"), /calendar-notifications-disabled/);
  assert.equal(writes, 1);
  assert.deepEqual(notices, [{ type: "agenda", method: "email" }]);
  const otherOwner = await beginCalendarNotificationsConnect(new Request(origin + "/api/calendar-notifications/connect"), { ...user, userId: "owner-b" }, "account-a");
  assert.equal(otherOwner.status, 404);
});
