-- Durable receipts are independent from budget trash and permanent deletion. Existing data are not modified.
CREATE TABLE IF NOT EXISTS budget_creation_requests (owner_id TEXT NOT NULL, request_id TEXT NOT NULL, patient_id INTEGER NOT NULL, budget_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(owner_id,request_id));
INSERT OR IGNORE INTO budget_creation_requests (owner_id,request_id,patient_id,budget_id,created_at) SELECT owner_id,creation_request_id,patient_id,id,created_at FROM budgets WHERE creation_request_id IS NOT NULL;
