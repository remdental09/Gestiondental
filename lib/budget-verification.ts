import { budgetPdfDigest } from "./budget-document-proof.ts";
import { shortCode } from "./document-verification.ts";

export type BudgetRecord = { id: number; patientId: number; title: string; items: string; createdAt: string };

/** The token identifies a saved budget record and mode, not a particular physical copy or PDF layout. */
export const budgetRecordHash = (ownerId: string, professionalId: string, budget: BudgetRecord, mode: string) =>
  budgetPdfDigest(new TextEncoder().encode(JSON.stringify([ownerId, professionalId, budget.id, budget.patientId, budget.title, budget.items, budget.createdAt, mode])));

export const budgetVerificationUrl = (token: string) => `https://speakdent.cl/api/verificar?b=${token}`;
export const budgetVerificationCode = shortCode;
