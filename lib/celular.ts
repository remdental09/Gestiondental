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
