export const PAYMENT_SCHEDULE_FREQUENCIES = ["weekly", "biweekly", "monthly"] as const;
export type PaymentScheduleFrequency = typeof PAYMENT_SCHEDULE_FREQUENCIES[number];
export type PaymentScheduleStatus = "active" | "replaced";

export const PAYMENT_SCHEDULE_FREQUENCY_LABEL: Record<PaymentScheduleFrequency, string> = {
  weekly: "Semanal",
  biweekly: "Cada 2 semanas",
  monthly: "Mensual",
};

export type PaymentScheduleInstallment = {
  id: string;
  scheduleId: string;
  number: number;
  amount: number;
  dueOn: string;
};

export type PaymentSchedule = {
  id: string;
  patientId: number;
  budgetId: number;
  totalAmount: number;
  installmentCount: number;
  frequency: PaymentScheduleFrequency;
  firstDueOn: string;
  status: PaymentScheduleStatus;
  createdAt: string;
  installments: PaymentScheduleInstallment[];
};

export type PaymentScheduleAllocation = {
  id?: string;
  scheduleId: string;
  installmentId: string;
  paymentId: number;
  amount: number;
};

export type PlannedInstallment = { number: number; amount: number; dueOn: string };

function validIsoDate(value: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function dueDate(firstDueOn: string, offset: number, frequency: PaymentScheduleFrequency): string {
  const [year, month, day] = firstDueOn.split("-").map(Number);
  if (frequency === "weekly" || frequency === "biweekly") {
    const date = new Date(Date.UTC(year, month - 1, day + offset * (frequency === "weekly" ? 7 : 14)));
    return date.toISOString().slice(0, 10);
  }
  const targetMonth = month - 1 + offset;
  const targetYear = year + Math.floor(targetMonth / 12);
  const monthIndex = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, monthIndex, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Divide el saldo en cuotas enteras; los pesos sobrantes se agregan desde la primera cuota. */
export function buildPaymentInstallments(
  totalAmount: number,
  count: number,
  firstDueOn: string,
  frequency: PaymentScheduleFrequency,
): PlannedInstallment[] {
  if (!Number.isSafeInteger(totalAmount) || totalAmount < 1 || totalAmount > 1_000_000_000) return [];
  if (!Number.isInteger(count) || count < 2 || count > 36 || !validIsoDate(firstDueOn)) return [];
  if (!PAYMENT_SCHEDULE_FREQUENCIES.includes(frequency)) return [];
  const base = Math.floor(totalAmount / count);
  const extra = totalAmount % count;
  if (base < 1) return [];
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    amount: base + (index < extra ? 1 : 0),
    dueOn: dueDate(firstDueOn, index, frequency),
  }));
}

/** Imputa cualquier pago recibido a las cuotas pendientes más antiguas. */
export function distributePaymentAcrossPlan(
  amount: number,
  installments: PaymentScheduleInstallment[],
  existing: PaymentScheduleAllocation[],
): Array<{ installmentId: string; amount: number }> {
  let left = amount;
  if (!Number.isSafeInteger(amount) || amount <= 0) return [];
  const paidByInstallment = new Map<string, number>();
  for (const allocation of existing) {
    paidByInstallment.set(allocation.installmentId, (paidByInstallment.get(allocation.installmentId) ?? 0) + allocation.amount);
  }
  const allocations: Array<{ installmentId: string; amount: number }> = [];
  for (const installment of [...installments].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.number - b.number)) {
    if (left <= 0) break;
    const remaining = Math.max(0, installment.amount - (paidByInstallment.get(installment.id) ?? 0));
    const take = Math.min(left, remaining);
    if (take > 0) {
      allocations.push({ installmentId: installment.id, amount: take });
      left -= take;
    }
  }
  return allocations;
}
