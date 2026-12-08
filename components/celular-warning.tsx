import { celularWarning } from "@/lib/celular";

/** Línea de aviso bajo un campo de celular chileno. */
export function CelularWarning({ value }: { value: string }) {
  const warning = celularWarning(value);
  return warning ? <span role="status" data-testid="celular-warning" className="block text-xs font-medium text-amber-700">{warning}</span> : null;
}
