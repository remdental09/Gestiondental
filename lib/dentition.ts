/** Vistas del odontograma y su distribución en pantalla (dentición permanente, temporal y mixta). */
export type Dentition = "permanent" | "mixed" | "primary";

export const PERMANENT_TEETH: readonly number[] = [18,17,16,15,14,13,12,11,21,22,23,24,25,26,27,28,48,47,46,45,44,43,42,41,31,32,33,34,35,36,37,38];
export const PRIMARY_TEETH: readonly number[] = [55,54,53,52,51,61,62,63,64,65,85,84,83,82,81,71,72,73,74,75];

/** Edades (años cumplidos) en que la ficha abre en la vista mixta. El profesional puede cambiar de vista. */
export const MIXED_AGE = { from: 6, to: 12 } as const;
export const defaultDentition = (age: number | null | undefined): Dentition =>
  typeof age === "number" && age >= MIXED_AGE.from && age <= MIXED_AGE.to ? "mixed" : "permanent";

/** `offset`: casillas vacías a cada lado para que la fila de temporales (10) quede centrada bajo las 16 permanentes: 5.5 bajo 1.5, 6.5 bajo 2.5. */
export type ArchRow = { key: string; label: string; teeth: readonly number[]; offset: number };

export const MIXED_ROWS: readonly ArchRow[] = [
  { key: "permanent-upper", label: "Permanentes superiores", teeth: PERMANENT_TEETH.slice(0, 16), offset: 0 },
  { key: "primary-upper", label: "Temporales superiores", teeth: PRIMARY_TEETH.slice(0, 10), offset: 3 },
  { key: "primary-lower", label: "Temporales inferiores", teeth: PRIMARY_TEETH.slice(10), offset: 3 },
  { key: "permanent-lower", label: "Permanentes inferiores", teeth: PERMANENT_TEETH.slice(16), offset: 0 },
];

export const teethOf = (dentition: Dentition): readonly number[] =>
  dentition === "permanent" ? PERMANENT_TEETH : dentition === "primary" ? PRIMARY_TEETH : MIXED_ROWS.flatMap(row => row.teeth);

/** Orden de las pestañas de cuadrante en el teléfono: superior derecho, superior izquierdo, inferior derecho, inferior izquierdo. */
export const QUADRANT_TABS = [
  { label: "Sup. derecho", permanent: 1, primary: 5, upper: true, right: true },
  { label: "Sup. izquierdo", permanent: 2, primary: 6, upper: true, right: false },
  { label: "Inf. derecho", permanent: 4, primary: 8, upper: false, right: true },
  { label: "Inf. izquierdo", permanent: 3, primary: 7, upper: false, right: false },
] as const;

export const quadrantTabOf = (tooth: number): number => {
  const quadrant = Math.floor(tooth / 10);
  const at = QUADRANT_TABS.findIndex(tab => tab.permanent === quadrant || tab.primary === quadrant);
  return at < 0 ? 0 : at;
};

/**
 * Filas de un cuadrante en el teléfono (8 casillas). En la vista mixta las temporales quedan junto a la línea media:
 * en los cuadrantes derechos se dejan 3 casillas vacías al inicio; en los izquierdos, ninguna.
 * Arriba se ven primero las permanentes; abajo, primero las temporales (igual que en la boca).
 */
export function quadrantRows(dentition: Dentition, tabIndex: number): { key: string; teeth: readonly number[]; offset: number }[] {
  const tab = QUADRANT_TABS[tabIndex] ?? QUADRANT_TABS[0];
  const inQuadrant = (list: readonly number[], quadrant: number) => list.filter(tooth => Math.floor(tooth / 10) === quadrant);
  const permanent = { key: "permanent", teeth: inQuadrant(PERMANENT_TEETH, tab.permanent), offset: 0 };
  const primary = { key: "primary", teeth: inQuadrant(PRIMARY_TEETH, tab.primary), offset: dentition === "mixed" && tab.right ? 3 : 0 };
  if (dentition === "permanent") return [permanent];
  if (dentition === "primary") return [primary];
  return tab.upper ? [permanent, primary] : [primary, permanent];
}
