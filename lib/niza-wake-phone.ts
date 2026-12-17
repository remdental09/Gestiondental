// «Niza, despierta» en el celular (Luis, 16-dic-2026): solo dentro de Niza manos libres y con la
// app a la vista. Ningún navegador de teléfono deja escuchar con la pantalla apagada o la app en
// segundo plano; al desbloquear (p. ej. con la cara) y volver la app al frente, la escucha se
// reactiva sola si la persona la dejó encendida.

export const PHONE_WAKE_KEY = "gd-niza-despierta-movil";

export function isPhoneUserAgent(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

export type PhoneWakePlace = {
  phone: boolean;
  // Pantalla del micrófono de Niza manos libres a la vista (no «Ir a SpeakDent»).
  handsFreeScreen: boolean;
  // La app está al frente (document.visibilityState === "visible").
  visible: boolean;
};

// Dónde puede escuchar la frase: en el computador como hasta ahora (también con la pestaña atrás);
// en el teléfono solo en manos libres y con la app al frente.
export function wakeListensHere({ phone, handsFreeScreen, visible }: PhoneWakePlace): boolean {
  if (!phone) return true;
  return handsFreeScreen && visible;
}

// Dónde se muestra el botón «Despertar a Niza»: en el teléfono solo en la pantalla del micrófono.
export function wakeControlHere({ phone, handsFreeScreen }: Pick<PhoneWakePlace, "phone" | "handsFreeScreen">): boolean {
  return !phone || handsFreeScreen;
}

// Reactivar sin tocar nada: la persona la dejó encendida en este teléfono, la app volvió al frente en
// manos libres, no hay conversación abierta y aún no se intentó en esta vuelta (evita reintentar sin fin
// si el navegador la rechaza).
export function shouldAutoArmPhoneWake(state: PhoneWakePlace & { remembered: boolean; armed: boolean; ready: boolean; triedThisVisit: boolean }): boolean {
  return state.phone && state.remembered && !state.armed && state.ready && !state.triedThisVisit
    && wakeListensHere(state);
}

export function rememberedPhoneWake(value: string | null): boolean {
  return value === "1";
}

export type PhoneKind = "iphone" | "android" | "otro";
export function phoneKind(userAgent: string): PhoneKind {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iphone";
  if (/Android/i.test(userAgent)) return "android";
  return "otro";
}

// Dirección que abre SpeakDent directo en la pantalla de Niza (la usa el atajo de Siri).
export function nizaShortcutUrl(origin: string): string {
  return origin.replace(/\/+$/, "") + "/?niza=1";
}
