import { and, desc, eq } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { getDb } from "@/db";
import type { SpaceRoleName } from "@/app/chatgpt-auth";
import {
  appointments, budgets, evolutionDiagnoses, evolutions, patients, payments, paymentScheduleAllocations,
  paymentScheduleInstallments, paymentSchedules, periodontalExams, toothStatuses,
} from "@/db/schema";

type LegacyTable = "payments" | "evolution_diagnoses" | "payment_schedules" | "payment_schedule_installments"
  | "payment_schedule_allocations" | "payment_allocations" | "evolution_pieces" | "patient_intake_links" | "google_calendar_connections";

/** Drizzle encadena la causa de D1. Solo una tabla aditiva ausente equivale a una colección vacía. */
export function onMissingTable<T>(fallback: T, ...tables: LegacyTable[]) {
  return (cause: unknown): T => {
    let error = cause;
    for (let depth = 0; depth < 5 && error instanceof Error; depth++) {
      const missing = /^(?:D1_ERROR:\s*)?no such table:\s*(?:main\.)?([a-z_]+)(?::\s*SQLITE_ERROR)?$/i.exec(error.message.trim());
      if (missing && tables.some(table => table === missing[1].toLowerCase())) return fallback;
      error = error.cause;
    }
    throw cause;
  };
}

/**
 * La ficha individual y el inicio usan las mismas proyecciones, alcance y orden.
 * Agrupar en D1 las lecturas obligatorias de una sola ficha. No agrupar todas las
 * fichas en una respuesta D1 ni ligar su disponibilidad a las tablas opcionales.
 */
export async function loadRecordRows(db: ReturnType<typeof getDb>, ownerId: string, role: SpaceRoleName, patientId?: number) {
  const mine = (table: { ownerId: SQLiteColumn; patientId: SQLiteColumn }) => and(
    eq(table.ownerId, ownerId),
    patientId === undefined ? undefined : eq(table.patientId, patientId),
  );
  const administrative = [
    patientId === undefined
      ? db.select().from(patients).where(eq(patients.ownerId, ownerId)).orderBy(patients.name)
      : db.select().from(patients).where(and(eq(patients.ownerId, ownerId), eq(patients.id, patientId))).limit(1),
    db.select().from(budgets).where(mine(budgets)).orderBy(desc(budgets.id)),
    db.select().from(appointments).where(mine(appointments)).orderBy(appointments.day),
  ] as const;
  const clinical = [
    db.select().from(evolutions).where(mine(evolutions)).orderBy(desc(evolutions.clinicalDate), desc(evolutions.recordedAt)),
    db.select().from(periodontalExams).where(mine(periodontalExams)).orderBy(desc(periodontalExams.id)),
    db.select().from(toothStatuses).where(mine(toothStatuses)),
  ] as const;

  // Recepción tampoco necesita transferir notas, exámenes o diagnósticos desde D1.
  // El filtrado final de la respuesta se aplica igualmente en las dos rutas.
  const [[ps, bs, as], [ns, pe, ts], pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows] = await Promise.all([
    patientId === undefined ? Promise.all(administrative) : db.batch(administrative),
    role === "recepcion" ? [[], [], []] as const : patientId === undefined ? Promise.all(clinical) : db.batch(clinical),
    db.select().from(payments).where(mine(payments)).orderBy(desc(payments.paidOn), desc(payments.id)).catch(onMissingTable([], "payments")),
    role === "recepcion" ? [] : db.select().from(evolutionDiagnoses).where(mine(evolutionDiagnoses)).orderBy(evolutionDiagnoses.id).catch(onMissingTable([], "evolution_diagnoses")),
    db.select().from(paymentSchedules).where(mine(paymentSchedules)).orderBy(desc(paymentSchedules.createdAt)).catch(onMissingTable([], "payment_schedules")),
    db.select().from(paymentScheduleInstallments).where(mine(paymentScheduleInstallments)).orderBy(paymentScheduleInstallments.dueOn, paymentScheduleInstallments.number).catch(onMissingTable([], "payment_schedule_installments")),
    db.select().from(paymentScheduleAllocations).where(mine(paymentScheduleAllocations)).orderBy(paymentScheduleAllocations.createdAt).catch(onMissingTable([], "payment_schedule_allocations")),
  ]);
  return { ps, bs, as, ns, pe, ts, pays, dxs, scheduleRows, scheduleInstallmentRows, scheduleAllocationRows };
}
