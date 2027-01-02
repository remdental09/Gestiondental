/** SQL guards for budget/payment writes. A NOT NULL violation aborts every statement in the D1 batch. */
export const BUDGET_PAYMENT_INSERT_SQL = `INSERT INTO payments (owner_id,patient_id,budget_id,amount,method,concept,paid_on,request_id,created_at) VALUES (?,?,?,CASE WHEN EXISTS (SELECT 1 FROM budgets WHERE owner_id=? AND patient_id=? AND id=? AND items=?) AND (SELECT COUNT(*) FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=?)=? AND (SELECT COALESCE(SUM(amount),0) FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=?)=? AND ? <= ? - ? AND COALESCE((SELECT id FROM payment_schedules WHERE owner_id=? AND patient_id=? AND budget_id=? AND status='active' LIMIT 1),'')=? THEN ? ELSE NULL END,?,?,?,?,?)`;
export const BUDGET_PAYMENT_ALLOCATION_SQL = `INSERT INTO payment_allocations (owner_id,payment_id,budget_id,item_index,item_label,amount,created_at) SELECT ?,id,?,?,?,?,? FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=? AND request_id=?`;
export const BUDGET_SCHEDULE_ALLOCATION_SQL = `INSERT INTO payment_schedule_allocations (id,owner_id,patient_id,budget_id,schedule_id,installment_id,payment_id,amount,created_at) SELECT ?,?,?,?,?,?,id,?,? FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=? AND request_id=?`;

/** First statement in the schedule replacement batch; overflow aborts the entire transaction. */
export const BUDGET_SCHEDULE_GUARD_SQL = `SELECT CASE WHEN EXISTS (SELECT 1 FROM budgets WHERE owner_id=? AND patient_id=? AND id=? AND items=? AND title=? AND status=?) AND (SELECT COUNT(*) FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=?)=? AND (SELECT COALESCE(SUM(amount),0) FROM payments WHERE owner_id=? AND patient_id=? AND budget_id=?)=? AND (SELECT COUNT(*) FROM payment_schedules WHERE owner_id=? AND patient_id=? AND budget_id=? AND status='active')=? AND COALESCE((SELECT id FROM payment_schedules WHERE owner_id=? AND patient_id=? AND budget_id=? AND status='active' LIMIT 1),'')=? THEN 1 ELSE abs(-9223372036854775808) END`;

/**
 * Última sentencia de la misma transacción que reemplaza el plan. El SELECT
 * devuelve los datos leídos de D1. Una fila omitida o distinta fuerza el
 * rollback del lote, como la guarda inicial de concurrencia.
 */
export const BUDGET_SCHEDULE_READBACK_SQL = `
WITH active AS (
  SELECT * FROM payment_schedules
  WHERE owner_id=?1 AND patient_id=?2 AND budget_id=?3 AND status='active'
), parts AS (
  SELECT id, schedule_id AS scheduleId, number, amount, due_on AS dueOn
  FROM payment_schedule_installments
  WHERE owner_id=?1 AND patient_id=?2 AND budget_id=?3 AND schedule_id=?4
), expected AS (
  SELECT json_extract(value,'$.id') AS id, json_extract(value,'$.number') AS number,
         json_extract(value,'$.amount') AS amount, json_extract(value,'$.dueOn') AS dueOn
  FROM json_each(?10)
)
SELECT CASE WHEN (SELECT count(*) FROM active)=1
  AND EXISTS (SELECT 1 FROM active WHERE id=?4 AND total_amount=?5 AND installment_count=?6
              AND frequency=?7 AND first_due_on=?8 AND created_at=?9)
  AND (SELECT count(*) FROM parts)=?6
  AND NOT EXISTS (SELECT * FROM expected EXCEPT SELECT id,number,amount,dueOn FROM parts)
  THEN (SELECT json_object('id',id,'patientId',patient_id,'budgetId',budget_id,'totalAmount',total_amount,
    'installmentCount',installment_count,'frequency',frequency,'firstDueOn',first_due_on,
    'status',status,'createdAt',created_at,'installments',
    (SELECT json_group_array(json_object('id',id,'scheduleId',scheduleId,'number',number,
      'amount',amount,'dueOn',dueOn)) FROM (SELECT * FROM parts ORDER BY number))) FROM active)
  ELSE abs(-9223372036854775808) END AS receipt`;
