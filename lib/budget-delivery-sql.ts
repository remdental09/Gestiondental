/** Persistent send reservation: no automatic retry after a provider call may have happened. */
export const BUDGET_DELIVERY_TABLE_SQL="CREATE TABLE IF NOT EXISTS budget_mail_deliveries (seq INTEGER PRIMARY KEY AUTOINCREMENT, owner_id TEXT NOT NULL, patient_id INTEGER NOT NULL, budget_id INTEGER NOT NULL, receipt_id TEXT NOT NULL, document_key TEXT NOT NULL, pdf_digest TEXT NOT NULL, previous_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL CHECK(state IN ('reserved','sent','uncertain','verified_sent','verified_not_sent')), provider_id TEXT, reconciled_by TEXT, reconciled_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(owner_id,receipt_id), UNIQUE(owner_id,budget_id,document_key,previous_id))";
export const BUDGET_DELIVERY_ACTIVE_SQL="CREATE UNIQUE INDEX IF NOT EXISTS budget_mail_delivery_active ON budget_mail_deliveries(owner_id,budget_id) WHERE state IN ('reserved','uncertain')";
export const BUDGET_DELIVERY_RESERVE_SQL=`INSERT OR IGNORE INTO budget_mail_deliveries(owner_id,patient_id,budget_id,receipt_id,document_key,pdf_digest,previous_id,state,created_at,updated_at)
SELECT ?,?,?,?,?,?,?,'reserved',?,?
WHERE NOT EXISTS(SELECT 1 FROM budget_mail_deliveries WHERE owner_id=? AND budget_id=? AND state IN ('reserved','uncertain'))
AND (?='' OR ?=(SELECT receipt_id FROM budget_mail_deliveries WHERE owner_id=? AND patient_id=? AND budget_id=? AND document_key=? AND state IN ('sent','verified_sent','verified_not_sent') ORDER BY seq DESC LIMIT 1))
RETURNING receipt_id`;
