/**
 * ¿El navegador muestra un PDF dentro de la página? En el teléfono no: Android solo ofrece «Abrir» y el iPhone
 * deja ver la primera hoja, así que ahí la app dibuja las páginas.
 */
export function embeddedPdfWorks(browser: { userAgent: string; maxTouchPoints?: number; pdfViewerEnabled?: boolean }): boolean {
  if (browser.pdfViewerEnabled === false) return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(browser.userAgent)) return false;
  // El iPad se presenta como Mac; se reconoce por la pantalla táctil.
  return !(/Macintosh/i.test(browser.userAgent) && (browser.maxTouchPoints ?? 0) > 1);
}
