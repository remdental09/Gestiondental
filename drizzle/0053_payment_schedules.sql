CREATE TABLE payment_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  budget_id INTEGER NOT NULL REFERENCES budgets(id),
  total_amount INTEGER NOT NULL CHECK (total_amount > 0),
  installment_count INTEGER NOT NULL CHECK (installment_count BETWEEN 2 AND 36),
  frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly')),
  first_due_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replaced')),
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX payment_schedules_one_active_budget ON payment_schedules(owner_id, budget_id) WHERE status = 'active';
CREATE INDEX payment_schedules_patient_idx ON payment_schedules(owner_id, patient_id, budget_id, status);

CREATE TABLE payment_schedule_installments (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL REFERENCES payment_schedules(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  budget_id INTEGER NOT NULL REFERENCES budgets(id),
  number INTEGER NOT NULL CHECK (number >= 1),
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_on TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(schedule_id, number)
);
CREATE INDEX payment_schedule_installments_due_idx ON payment_schedule_installments(owner_id, schedule_id, due_on, number);

CREATE TABLE payment_schedule_allocations (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  budget_id INTEGER NOT NULL REFERENCES budgets(id),
  schedule_id TEXT NOT NULL REFERENCES payment_schedules(id),
  installment_id TEXT NOT NULL REFERENCES payment_schedule_installments(id),
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT NOT NULL
);
CREATE INDEX payment_schedule_allocations_payment_idx ON payment_schedule_allocations(owner_id, payment_id);
CREATE INDEX payment_schedule_allocations_installment_idx ON payment_schedule_allocations(owner_id, installment_id);
