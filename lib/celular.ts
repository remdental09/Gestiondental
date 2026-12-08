/**
 * Celular chileno desde un teléfono escrito a mano, listo para WhatsApp (569XXXXXXXX). Acepta los errores habituales de
 * una ficha: cero inicial («09…», «+56 09…»), «+56» repetido y dos números en la misma casilla (gana el primer celular).
 * Nunca completa dígitos que faltan: abrir el chat de otra persona es peor que pedir el número.
 */
const single = (text: string): string | null => {
  const national = text.replace(/\D/g, "").replace(/^0+/, "").replace(/^(?:560*)+(?=9\d{8}$)/, "");
  return /^9\d{8}$/.test(national) ? "56" + national : null;
};

export function chileMobile(phone: string | null | undefined): string | null {
  const value = phone ?? "";
  return single(value) ?? value.split(/[\/;,|]|\s+[-–oy]\s+/i).map(single).find(found => found !== null) ?? null;
}

/**
 * Aviso mientras se escribe un celular: en Chile son 9 dígitos y empieza con 9. Solo advierte, no impide guardar (la
 * ficha puede tener un fijo). Calla con el campo vacío, con un número usable o con prefijo de otro país.
 */
export function celularWarning(phone: string | null | undefined): string | null {
  const value = (phone ?? "").trim();
  if (!value || chileMobile(value)) return null;
  let digits = value.replace(/\D/g, "");
  if (/^(\+|00)/.test(value)) {
    digits = digits.replace(/^00/, "");
    if (!digits.startsWith("56")) return null;
    digits = digits.slice(2);
  } else if (digits.length > 9 && digits.startsWith("56")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  if (!digits) return null;
  if (digits.length < 9) return `Faltan dígitos: un celular tiene 9 (empieza con 9) y van ${digits.length}.`;
  if (digits.length > 9) return `Sobran dígitos: un celular tiene 9 y van ${digits.length}.`;
  return "Revisa el número: un celular empieza con 9.";
}
