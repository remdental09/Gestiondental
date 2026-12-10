// Puente entre la tarjeta «Lo que viene» de Inicio y Niza: la tarjeta calcula con los datos que la app ya cargó
// (agenda, pacientes, evoluciones) y Niza los lee desde aquí. Nada sale del navegador ni se guarda.
import type { PrepItem } from "./upcoming-prep.ts";

let provider: (() => PrepItem[]) | null = null;
export const setUpcomingProvider = (fn: (() => PrepItem[]) | null) => { provider = fn; };
/** null = la tarjeta no está montada (otra pantalla o sin datos cargados todavía). */
export const readUpcoming = (): PrepItem[] | null => provider ? provider() : null;
