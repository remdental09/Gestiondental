-- Bitácora transaccional para toda escritura en payments a partir de esta migración.
-- El actor no se infiere: el evento general y payment_adjustments conservan el actor cuando existe.
CREATE TABLE IF NOT EXISTS finance_payment_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  payment_id INTEGER NOT NULL,
  patient_id INTEGER NOT NULL,
  budget_id INTEGER,
  action TEXT NOT NULL CHECK(action IN ('insert','update','delete')),
  before_amount INTEGER,
  after_amount INTEGER,
  before_method TEXT,
  after_method TEXT,
  before_day TEXT,
  after_day TEXT,
  at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS finance_payment_audit_owner_at ON finance_payment_audit(owner_id, at, id);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS finance_payment_audit_insert AFTER INSERT ON payments
BEGIN
  INSERT INTO finance_payment_audit(owner_id,payment_id,patient_id,budget_id,action,after_amount,after_method,after_day,at)
  VALUES(NEW.owner_id,NEW.id,NEW.patient_id,NEW.budget_id,'insert',NEW.amount,NEW.method,NEW.paid_on,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS finance_payment_audit_update AFTER UPDATE ON payments
WHEN OLD.amount IS NOT NEW.amount OR OLD.method IS NOT NEW.method OR OLD.paid_on IS NOT NEW.paid_on OR OLD.budget_id IS NOT NEW.budget_id OR OLD.patient_id IS NOT NEW.patient_id OR OLD.concept IS NOT NEW.concept
BEGIN
  INSERT INTO finance_payment_audit(owner_id,payment_id,patient_id,budget_id,action,before_amount,after_amount,before_method,after_method,before_day,after_day,at)
  VALUES(NEW.owner_id,NEW.id,NEW.patient_id,NEW.budget_id,'update',OLD.amount,NEW.amount,OLD.method,NEW.method,OLD.paid_on,NEW.paid_on,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS finance_payment_audit_delete AFTER DELETE ON payments
BEGIN
  INSERT INTO finance_payment_audit(owner_id,payment_id,patient_id,budget_id,action,before_amount,before_method,before_day,at)
  VALUES(OLD.owner_id,OLD.id,OLD.patient_id,OLD.budget_id,'delete',OLD.amount,OLD.method,OLD.paid_on,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
