// Pestañas nuevas que abre Niza (22-dic-2026, Luis: «abrir ventanas emergentes»). Una orden por voz no cuenta como toque
// del usuario, así que el navegador puede bloquear la pestaña. window.open con «noopener» devuelve null tanto si abrió como
// si la bloqueó: Niza decía «Abrí…» sin saberlo. Aquí se abre de forma que el navegador diga la verdad, y se cuenta.

export const popupBlockedMessage = (label: string) => `El navegador bloqueó la pestaña nueva de «${label}»: no se abrió. Dile al profesional que permita una vez las ventanas emergentes de SpeakDent (aviso junto a la dirección del navegador, «Permitir siempre») y repite; no afirmes que se abrió.`;

/** Abre la dirección en otra pestaña, sin darle acceso a SpeakDent. false = el navegador la bloqueó. */
export function openNewTab(url: string): boolean {
  const tab = window.open(url, "_blank");
  if (!tab) return false;
  try { tab.opener = null; } catch { /* otra política del navegador: ya no hay acceso */ }
  return true;
}

export type NewTabs = { opened: number; blocked: number; stop(): void };

/** Cuenta las pestañas que abre la app mientras Niza pulsa: por window.open o por un enlace target="_blank". */
export function trackNewTabs(): NewTabs {
  const original = window.open;
  const tabs: NewTabs = { opened: 0, blocked: 0, stop() {
    if (window.open === tracked) window.open = original;
    window.removeEventListener?.("click", onLink);
  } };
  const tracked: typeof window.open = (url, target, features) => {
    const parts = (features ?? "").split(",").map(part => part.trim()).filter(Boolean);
    const isolated = parts.some(part => /^no(opener|referrer)\b/i.test(part));
    const rest = parts.filter(part => !/^no(opener|referrer)\b/i.test(part)).join(",");
    const tab = original.call(window, url, target, rest || undefined);
    if (tab) tabs.opened++; else tabs.blocked++;
    if (!isolated) return tab;
    if (tab) try { tab.opener = null; } catch { /* sin acceso */ }
    return null; // lo mismo que recibe la app con noopener
  };
  // Al final del recorrido del clic: el onClick de la app ya corrió y pudo cancelarlo.
  const onLink = (event: MouseEvent) => {
    if (event.isTrusted || event.defaultPrevented) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href][target="_blank"]') : null;
    if (!link || link.hasAttribute("download") || !/^https?:$/.test(link.protocol)) return;
    event.preventDefault();
    if (openNewTab(link.href)) tabs.opened++; else tabs.blocked++;
  };
  window.open = tracked;
  window.addEventListener?.("click", onLink);
  return tabs;
}
