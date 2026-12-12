-- Optional idempotency key for new budgets prepared by Niza. Existing rows are unchanged.
ALTER TABLE budgets ADD COLUMN creation_request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS budgets_owner_creation_request_idx ON budgets(owner_id, creation_request_id);
