import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhoneUserAgent, wakeListensHere, wakeControlHere, shouldAutoArmPhoneWake, rememberedPhoneWake, phoneKind, nizaShortcutUrl } from '../lib/niza-wake-phone.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';

test('distingue teléfono de computador', () => {
  assert.equal(isPhoneUserAgent(IPHONE), true);
  assert.equal(isPhoneUserAgent(ANDROID), true);
  assert.equal(isPhoneUserAgent(PC), false);
  assert.equal(phoneKind(IPHONE), 'iphone');
  assert.equal(phoneKind(ANDROID), 'android');
  assert.equal(phoneKind(PC), 'otro');
});

test('en el computador escucha como antes, aun con la pestaña atrás', () => {
  assert.equal(wakeListensHere({ phone: false, handsFreeScreen: false, visible: false }), true);
  assert.equal(wakeControlHere({ phone: false, handsFreeScreen: false }), true);
});

test('en el teléfono solo escucha en manos libres y con la app al frente', () => {
  assert.equal(wakeListensHere({ phone: true, handsFreeScreen: true, visible: true }), true);
  assert.equal(wakeListensHere({ phone: true, handsFreeScreen: true, visible: false }), false, 'pantalla bloqueada o app atrás');
  assert.equal(wakeListensHere({ phone: true, handsFreeScreen: false, visible: true }), false, 'Ir a SpeakDent');
  assert.equal(wakeControlHere({ phone: true, handsFreeScreen: false }), false);
  assert.equal(wakeControlHere({ phone: true, handsFreeScreen: true }), true);
});

test('al desbloquear se reactiva sola una vez si la persona la dejó encendida', () => {
  const base = { phone: true, handsFreeScreen: true, visible: true, remembered: true, armed: false, ready: true, triedThisVisit: false };
  assert.equal(shouldAutoArmPhoneWake(base), true);
  assert.equal(shouldAutoArmPhoneWake({ ...base, remembered: false }), false, 'nunca la encendió o la durmió');
  assert.equal(shouldAutoArmPhoneWake({ ...base, armed: true }), false);
  assert.equal(shouldAutoArmPhoneWake({ ...base, ready: false }), false, 'conversación abierta');
  assert.equal(shouldAutoArmPhoneWake({ ...base, triedThisVisit: true }), false, 'no insiste si el navegador la rechazó');
  assert.equal(shouldAutoArmPhoneWake({ ...base, visible: false }), false);
  assert.equal(shouldAutoArmPhoneWake({ ...base, phone: false }), false, 'el computador no se arma solo');
});

test('preferencia guardada y dirección del atajo', () => {
  assert.equal(rememberedPhoneWake('1'), true);
  assert.equal(rememberedPhoneWake('0'), false);
  assert.equal(rememberedPhoneWake(null), false);
  assert.equal(nizaShortcutUrl('https://ejemplo.cl/'), 'https://ejemplo.cl/?niza=1');
});
