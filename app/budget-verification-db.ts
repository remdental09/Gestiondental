import { mailDb } from "@/app/appointment-mail-db";
import { budgetAuthorOf, type TeamDb } from "@/app/clinic-team-db";
import { isVerifyToken, newVerifyToken } from "@/lib/document-verification";
import { budgetRecordHash, budgetVerificationCode, budgetVerificationUrl, type BudgetRecord } from "@/lib/budget-verification";

const need = () => { const db = mailDb(); if (!db) throw new Error("La base de datos no está disponible."); return db; };
let ready: Promise<unknown> | undefined;
async function ensureTable() {
  if (!ready) ready = need().prepare(`CREATE TABLE IF NOT EXISTS budget_verifications (
  token TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  budget_id INTEGER NOT NULL,
  professional_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  UNIQUE(owner_id, budget_id, professional_id, mode, content_hash)
);`).run().catch(error => { ready = undefined; throw error; });
  await ready;
}

type VerificationRow = { token: string; owner_id: string; budget_id: number; professional_id: string; mode: string; content_hash: string };

/** Stable across preview, print and email; concurrent renders reuse the winning opaque token. */
export async function registerBudgetVerification(ownerId: string, professionalId: string, budget: BudgetRecord, mode: string) {
  await ensureTable();
  const db = need();
  const hash = await budgetRecordHash(ownerId, professionalId, budget, mode);
  await db.prepare("INSERT INTO budget_verifications (token, owner_id, budget_id, professional_id, mode, content_hash) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner_id, budget_id, professional_id, mode, content_hash) DO NOTHING")
    .bind(newVerifyToken(), ownerId, budget.id, professionalId, mode, hash).run();
  const row = await db.prepare("SELECT token FROM budget_verifications WHERE owner_id=? AND budget_id=? AND professional_id=? AND mode=? AND content_hash=?")
    .bind(ownerId, budget.id, professionalId, mode, hash).first<{token:string}>();
  if (!row) throw new Error("No se pudo generar el QR del presupuesto.");
  return { url: budgetVerificationUrl(row.token), code: budgetVerificationCode(hash) };
}

/** Public lookup: the caller receives only the folio, code and current record comparison, never patient data. */
export async function lookupBudgetVerification(token: string) {
  if (!isVerifyToken(token)) return null;
  await ensureTable();
  const db = need();
  const row = await db.prepare("SELECT token, owner_id, budget_id, professional_id, mode, content_hash FROM budget_verifications WHERE token=?").bind(token).first<VerificationRow>();
  if (!row) return null;
  const budget = await db.prepare("SELECT id, patient_id AS patientId, title, items, created_at AS createdAt FROM budgets WHERE owner_id=? AND id=?").bind(row.owner_id,row.budget_id).first<BudgetRecord>();
  const currentAuthor = budget ? (await budgetAuthorOf(db as unknown as TeamDb, row.owner_id, row.budget_id)) || row.owner_id : null;
  const state = !budget ? "unavailable" : currentAuthor !== row.professional_id || await budgetRecordHash(row.owner_id, row.professional_id, budget, row.mode) !== row.content_hash ? "changed" : "current";
  return { folio: row.budget_id, code: budgetVerificationCode(row.content_hash), state };
}
