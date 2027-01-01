import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { cameFromLogin, isInstallAsset, isInstalledDisplay, NIZA_RELAUNCH_HIDDEN_MS, searchWithoutNizaLaunch, shouldRelaunchNiza, shouldShowNizaLauncher, wantsNizaLaunch } from "../lib/install-app.ts";
import { INSTALL_HEAD, PORTADA_CSP, portadaPage } from "../lib/portada-page.ts";

const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));

test("el manifiesto permite instalar SpeakDent a pantalla completa", () => {
  assert.equal(manifest.name, "SpeakDent");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  const sizes = manifest.icons.map(icon => icon.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  for (const icon of [...manifest.icons, ...manifest.shortcuts.flatMap(item => item.icons)]) {
    assert.ok(existsSync(new URL("../public" + icon.src, import.meta.url)), icon.src);
    assert.ok(isInstallAsset(icon.src), "el ícono se sirve sin sesión: " + icon.src);
  }
  assert.ok(existsSync(new URL("../public/icons/apple-touch-icon.png", import.meta.url)));
});

test("atajo «Hablar con Niza» abre con ?niza=1", () => {
  const shortcut = manifest.shortcuts.find(item => item.name === "Hablar con Niza");
  assert.equal(shortcut.url, "/?niza=1");
  assert.ok(wantsNizaLaunch("?niza=1"));
  assert.ok(!wantsNizaLaunch("?seccion=agenda"));
  assert.equal(searchWithoutNizaLaunch("?niza=1"), "");
  assert.equal(searchWithoutNizaLaunch("?seccion=agenda&niza=1"), "?seccion=agenda");
});

test("la pantalla de Niza sale en la app instalada una vez por visita, nunca en el navegador sin atajo", () => {
  assert.equal(shouldShowNizaLauncher({ search: "", installed: true, shownThisVisit: false }), true);
  assert.equal(shouldShowNizaLauncher({ search: "", installed: true, shownThisVisit: true }), false);
  assert.equal(shouldShowNizaLauncher({ search: "", installed: false, shownThisVisit: false }), false);
  assert.equal(shouldShowNizaLauncher({ search: "?niza=1", installed: false, shownThisVisit: true }), true);
});

test("al volver tras un rato en segundo plano se ofrece Niza otra vez, salvo si ya está hablando", () => {
  assert.equal(shouldRelaunchNiza({ installed: true, hiddenMs: NIZA_RELAUNCH_HIDDEN_MS, nizaOpen: false }), true);
  assert.equal(shouldRelaunchNiza({ installed: true, hiddenMs: 60_000, nizaOpen: false }), false);
  assert.equal(shouldRelaunchNiza({ installed: true, hiddenMs: NIZA_RELAUNCH_HIDDEN_MS, nizaOpen: true }), false);
  assert.equal(shouldRelaunchNiza({ installed: false, hiddenMs: NIZA_RELAUNCH_HIDDEN_MS * 10, nizaOpen: false }), false);
});

test("modo instalado: Android (standalone) e iPhone (navigator.standalone)", () => {
  assert.equal(isInstalledDisplay(query => query === "(display-mode: standalone)"), true);
  assert.equal(isInstalledDisplay(() => false, true), true);
  assert.equal(isInstalledDisplay(() => false, false), false);
  assert.equal(isInstalledDisplay(() => false, undefined, "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile SpeakDentApp/1"), true, "la cápsula Android cuenta como app instalada");
  assert.equal(isInstalledDisplay(() => false, undefined, "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile"), false);
  assert.equal(isInstalledDisplay(() => { throw new Error("sin matchMedia"); }), false);
});

test("solo el manifiesto y los íconos quedan sin sesión", () => {
  assert.ok(isInstallAsset("/manifest.webmanifest"));
  assert.ok(isInstallAsset("/icons/icon-192.png"));
  assert.ok(!isInstallAsset("/icons/../api/clinical"));
  assert.ok(!isInstallAsset("/api/clinical"));
  assert.ok(!isInstallAsset("/icons/x.svg"));
});

test("la portada enlaza el manifiesto y su CSP lo permite (iPhone instala antes de entrar)", () => {
  assert.match(portadaPage(), /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.ok(portadaPage().includes(INSTALL_HEAD));
  assert.match(PORTADA_CSP, /manifest-src 'self'/);
});

test("sesión en el celular: 12 h en la app instalada, 3 h en el navegador; el computador no cambia", async () => {
  const { ownIdleMs, INSTALLED_PHONE_IDLE_MS, PHONE_IDLE_MS, OWN_IDLE_MS } = await import("../lib/session-store.ts");
  const { INSTALLED_APP_COOKIE_VALUE } = await import("../lib/install-app.ts");
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15";
  assert.equal(INSTALLED_PHONE_IDLE_MS, 12 * 3_600_000);
  assert.equal(ownIdleMs(iphone, true), INSTALLED_PHONE_IDLE_MS);
  assert.equal(ownIdleMs(iphone, false), PHONE_IDLE_MS);
  assert.equal(ownIdleMs(mac, true), OWN_IDLE_MS);
  assert.match(INSTALLED_APP_COOKIE_VALUE, /^gd_app=1; .*Secure/);
});

test("tras entrar de nuevo (Google, código o huella) se vuelve a ofrecer Niza aunque quede la marca de la visita", () => {
  const origin = "https://speakdent.cl";
  assert.equal(cameFromLogin("https://speakdent.cl/auth/llave", origin), true);
  assert.equal(cameFromLogin("https://speakdent.cl/auth/codigo", origin), true);
  assert.equal(cameFromLogin("https://accounts.google.com/", origin), true);
  assert.equal(cameFromLogin("https://speakdent.cl/?seccion=agenda", origin), false);
  assert.equal(cameFromLogin("", origin), false);
});

test("la pantalla del micrófono no se cierra al empezar a hablar: solo «Ir a SpeakDent» entra a la app", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(panel, /if \(sessionOpen\) setLauncher\(false\)/, "empezar a hablar no debe sacar de la pantalla");
  assert.match(panel, /if \(floating && launcher && !draft\) \{/, "la pantalla sigue visible con la conversación abierta");
  assert.match(panel, /\{!expandedChat && !sessionOpen && <button type="button" onClick=\{\(\) => chooseNizaMode\("pantalla", false\)\}/, "el botón a la app solo sale con la conversación terminada");
});

test("la pantalla del micrófono tiene un solo camino a la app: «Ir a SpeakDent» (sin «Usar con pantalla»), y deja el modo con pantalla", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(panel, /Usar con pantalla/);
  assert.doesNotMatch(panel, /niza-mode-screen/);
  assert.match(panel, /chooseNizaMode\("pantalla", false\)\} className="[^"]*bg-\[#e6ddf4\][^>]*niza-launcher-skip[^>]*><LayoutGrid[^>]*\/> Ir a SpeakDent/);
});

test("la pantalla del micrófono cabe sin desplazarse y «Ir a SpeakDent» queda fijo fuera de la zona que podría desplazarse", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const start = panel.indexOf('data-testid="niza-launcher"');
  const screen = panel.slice(start, panel.indexOf("if (compactView)", start));
  assert.match(panel.slice(start - 900, start), /h-dvh[^"]*overflow-hidden/, "la pantalla mide lo que mide el teléfono");
  const body = screen.indexOf('data-testid="niza-launcher-body"'), updated = screen.indexOf('data-testid="niza-launcher-updated"'), skip = screen.indexOf('data-testid="niza-launcher-skip"');
  assert.ok(body > 0 && body < updated && updated < skip);
  assert.match(screen.slice(updated, skip), /<\/>\}\s*<\/div>\s*\{!expandedChat && !sessionOpen && <button/, "el botón va después de cerrar la zona desplazable");
  assert.match(panel, /niza-locked-guide[\s\S]{0,400}absolute inset-x-0 bottom-full/, "la guía se abre encima, sin alargar la pantalla");
});

test("la pantalla del micrófono no es un diálogo (no encierra a las herramientas de voz) y el audio de Niza se reconecta al cambiar de pantalla", () => {
  const panel = readFileSync(new URL("../components/gpt-live-panel.tsx", import.meta.url), "utf8");
  const launcher = panel.slice(panel.indexOf('data-testid="niza-launcher"') - 600, panel.indexOf('data-testid="niza-launcher"') + 40);
  assert.doesNotMatch(launcher, /role="dialog"|aria-modal|alertdialog/);
  assert.match(panel, /const remote = event\.streams\[0\] \?\? new MediaStream\(\[event\.track\]\);/);
  assert.match(panel, /remoteStreamRef\.current = remote/);
  assert.match(panel, /audio\.srcObject !== stream\) \{ audio\.srcObject = stream/);
});
